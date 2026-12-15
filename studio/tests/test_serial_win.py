#!/usr/bin/env python3
"""Unit tests for studio/serial_win.py using mocked Win32 kernel32 & winreg."""

from __future__ import annotations

import ctypes
import os
import pathlib
import struct
import sys
import threading
import types
import unittest
from unittest import mock

STUDIO_DIR = pathlib.Path(__file__).resolve().parent.parent
if str(STUDIO_DIR) not in sys.path:
    sys.path.insert(0, str(STUDIO_DIR))

import serial_win  # noqa: E402


def _make_response_frame(cmd: int, status: int, payload: bytes = b"") -> bytes:
    hdr = struct.pack(">HHH", cmd, status, len(payload))
    return (
        b"\x11\xef"
        + hdr
        + bytes([serial_win.calc_lrc(hdr)])
        + payload
        + bytes([serial_win.calc_lrc(payload)])
    )


class FakeKernel32:
    """In-memory mock of Win32 kernel32 serial APIs exercised via ctypes."""

    def __init__(
        self,
        rx_chunks: list[bytes] | None = None,
        max_write_chunk: int | None = None,
        fail_create: bool = False,
        fail_set_comm_state: bool = False,
        fail_write_stall: bool = False,
        last_error: int = 5,
    ):
        self.rx_chunks: list[bytes] = list(rx_chunks or [])
        self.tx_buffer = bytearray()
        self.max_write_chunk = max_write_chunk
        self.fail_create = fail_create
        self.fail_set_comm_state = fail_set_comm_state
        self.fail_write_stall = fail_write_stall
        self._last_error = last_error

        self.opened_paths: list[str] = []
        self.closed_handles: list[int] = []
        self.purge_calls: list[tuple[int, int]] = []
        self.last_dcb: serial_win.DCB | None = None
        self.last_timeouts: serial_win.COMMTIMEOUTS | None = None
        self.next_handle = 0x100

    def GetLastError(self) -> int:
        return self._last_error

    def CreateFileW(self, path, access, share, security, creation, flags, template):
        self.opened_paths.append(path)
        if self.fail_create:
            return serial_win.INVALID_HANDLE_VALUE
        handle = self.next_handle
        self.next_handle += 4
        return handle

    def GetCommState(self, handle, dcb_ptr) -> int:
        dcb = ctypes.cast(dcb_ptr, ctypes.POINTER(serial_win.DCB)).contents
        if dcb.DCBlength != ctypes.sizeof(serial_win.DCB):
            self._last_error = 87
            return 0
        dcb.BaudRate = 9600
        dcb.ByteSize = 7
        return 1

    def SetCommState(self, handle, dcb_ptr) -> int:
        if self.fail_set_comm_state:
            self._last_error = 87
            return 0
        dcb = ctypes.cast(dcb_ptr, ctypes.POINTER(serial_win.DCB)).contents
        snap = serial_win.DCB()
        ctypes.memmove(ctypes.byref(snap), ctypes.byref(dcb), ctypes.sizeof(serial_win.DCB))
        self.last_dcb = snap
        return 1

    def SetCommTimeouts(self, handle, timeouts_ptr) -> int:
        to = ctypes.cast(timeouts_ptr, ctypes.POINTER(serial_win.COMMTIMEOUTS)).contents
        snap = serial_win.COMMTIMEOUTS()
        ctypes.memmove(ctypes.byref(snap), ctypes.byref(to), ctypes.sizeof(serial_win.COMMTIMEOUTS))
        self.last_timeouts = snap
        return 1

    def PurgeComm(self, handle, flags) -> int:
        self.purge_calls.append((handle, flags))
        return 1

    def WriteFile(self, handle, buf, length, written_ptr, overlapped) -> int:
        written_out = ctypes.cast(written_ptr, ctypes.POINTER(serial_win.DWORD)).contents
        if self.fail_write_stall:
            written_out.value = 0
            return 1
        raw = ctypes.string_at(buf, length)
        n = min(len(raw), self.max_write_chunk) if self.max_write_chunk else len(raw)
        self.tx_buffer.extend(raw[:n])
        written_out.value = n
        return 1

    def ReadFile(self, handle, buf, length, read_ptr, overlapped) -> int:
        read_out = ctypes.cast(read_ptr, ctypes.POINTER(serial_win.DWORD)).contents
        if not self.rx_chunks:
            read_out.value = 0
            return 1
        head = self.rx_chunks.pop(0)
        take = head[:length]
        rest = head[length:]
        if rest:
            self.rx_chunks.insert(0, rest)
        ctypes.memmove(buf, take, len(take))
        read_out.value = len(take)
        return 1

    def CloseHandle(self, handle) -> int:
        self.closed_handles.append(handle)
        return 1


class _FakeRegKey:
    def __init__(self, node: dict):
        self.node = node

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return None


class FakeWinReg:
    """In-memory mock of Windows ``winreg`` supporting OpenKey/EnumKey/EnumValue/QueryValueEx."""

    HKEY_LOCAL_MACHINE = 0x80000002

    def __init__(self, tree: dict[str, dict]):
        # Keys are case-insensitive registry paths under HKLM
        self._tree = {k.upper(): v for k, v in tree.items()}

    def OpenKey(self, hkey: int, sub_key: str) -> _FakeRegKey:
        if hkey != self.HKEY_LOCAL_MACHINE:
            raise OSError("Unsupported root hive")
        norm = sub_key.upper()
        if norm not in self._tree:
            raise FileNotFoundError(sub_key)
        return _FakeRegKey(self._tree[norm])

    def EnumKey(self, key: _FakeRegKey, index: int) -> str:
        subkeys = key.node.get("subkeys", [])
        if index >= len(subkeys):
            raise OSError("No more subkeys")
        return subkeys[index]

    def EnumValue(self, key: _FakeRegKey, index: int):
        values = list(key.node.get("values", {}).items())
        if index >= len(values):
            raise OSError("No more values")
        name, val = values[index]
        return name, val, 1

    def QueryValueEx(self, key: _FakeRegKey, name: str):
        values = key.node.get("values", {})
        if name not in values:
            raise FileNotFoundError(name)
        return values[name], 1


class TestWin32StructuresAndFraming(unittest.TestCase):
    def test_win32_struct_sizes(self):
        self.assertEqual(ctypes.sizeof(serial_win.DCB), 28)
        self.assertEqual(ctypes.sizeof(serial_win.COMMTIMEOUTS), 20)

    def test_normalize_com_device_path(self):
        self.assertEqual(serial_win.normalize_com_device_path("COM3"), r"\\.\COM3")
        self.assertEqual(serial_win.normalize_com_device_path("com12"), r"\\.\COM12")
        self.assertEqual(serial_win.normalize_com_device_path(r"\\.\com7"), r"\\.\COM7")
        with self.assertRaises(ValueError):
            serial_win.normalize_com_device_path("   ")

    def test_calc_lrc_and_build_frame(self):
        frame = serial_win.build_frame(1000, b"\x01\x02")
        self.assertEqual(frame[:2], b"\x11\xef")
        hdr = struct.pack(">HHH", 1000, 0, 2)
        self.assertEqual(frame[2:8], hdr)
        self.assertEqual(frame[8], serial_win.calc_lrc(hdr))
        self.assertEqual(frame[9:11], b"\x01\x02")
        self.assertEqual(frame[11], serial_win.calc_lrc(b"\x01\x02"))
        # LRC property: (sum(bytes) + lrc) & 0xFF == 0
        self.assertEqual((sum(hdr) + frame[8]) & 0xFF, 0)
        self.assertEqual((sum(b"\x01\x02") + frame[11]) & 0xFF, 0)


class TestWinSerialPort(unittest.TestCase):
    def test_open_configures_115200_8n1_dtr_rts_and_closes(self):
        k32 = FakeKernel32()
        with serial_win.WinSerialPort("COM14", baudrate=115200, timeout=1.5, kernel32=k32) as sp:
            self.assertTrue(sp.is_open)
            self.assertEqual(k32.opened_paths, [r"\\.\COM14"])
            self.assertIsNotNone(k32.last_dcb)
            assert k32.last_dcb is not None
            self.assertEqual(k32.last_dcb.BaudRate, 115200)
            self.assertEqual(k32.last_dcb.ByteSize, 8)
            self.assertEqual(k32.last_dcb.Parity, serial_win.NOPARITY)
            self.assertEqual(k32.last_dcb.StopBits, serial_win.ONESTOPBIT)
            self.assertEqual(k32.last_dcb.Flags, serial_win.DCB_DEFAULT_FLAGS)
            self.assertIsNotNone(k32.last_timeouts)
            assert k32.last_timeouts is not None
            self.assertEqual(k32.last_timeouts.ReadTotalTimeoutConstant, 1500)
            self.assertEqual(k32.purge_calls, [(0x100, serial_win.PURGE_ALL)])
        self.assertFalse(sp.is_open)
        self.assertEqual(k32.closed_handles, [0x100])
        # Idempotent close
        sp.close()
        self.assertEqual(k32.closed_handles, [0x100])

    def test_open_invalid_handle_raises_oserror(self):
        k32 = FakeKernel32(fail_create=True, last_error=2)
        sp = serial_win.WinSerialPort("COM99", kernel32=k32)
        with self.assertRaises(OSError) as ctx:
            sp.open()
        self.assertEqual(ctx.exception.errno, 2)
        self.assertFalse(sp.is_open)
        self.assertEqual(k32.closed_handles, [])

    def test_config_failure_closes_handle_without_leak(self):
        k32 = FakeKernel32(fail_set_comm_state=True)
        sp = serial_win.WinSerialPort("COM5", kernel32=k32)
        with self.assertRaises(OSError):
            sp.open()
        self.assertFalse(sp.is_open)
        self.assertEqual(k32.closed_handles, [0x100])

    def test_partial_write_loops_until_complete(self):
        k32 = FakeKernel32(max_write_chunk=3)
        with serial_win.WinSerialPort("COM4", kernel32=k32) as sp:
            payload = b"0123456789ABCDEF"
            written = sp.write(payload)
            self.assertEqual(written, len(payload))
            self.assertEqual(bytes(k32.tx_buffer), payload)

    def test_write_stall_raises_timeout(self):
        k32 = FakeKernel32(fail_write_stall=True)
        with serial_win.WinSerialPort("COM4", kernel32=k32) as sp:
            with self.assertRaises(TimeoutError):
                sp.write(b"abc")

    def test_read_exact_reassembles_fragmented_chunks(self):
        k32 = FakeKernel32(rx_chunks=[b"\x11\xef", b"\x03\xe8", b"\x00\x68\x00\x02", b"\x00"])
        with serial_win.WinSerialPort("COM4", kernel32=k32) as sp:
            data = sp.read_exact(9, timeout=1.0)
            self.assertEqual(data, b"\x11\xef\x03\xe8\x00\x68\x00\x02\x00")

    def test_read_exact_times_out_when_stream_incomplete(self):
        k32 = FakeKernel32(rx_chunks=[b"\x11\xef"])
        with serial_win.WinSerialPort("COM4", kernel32=k32) as sp:
            with self.assertRaises(TimeoutError):
                sp.read_exact(9, timeout=0.05)

    def test_send_frame_roundtrip_and_lrc_validation(self):
        resp = _make_response_frame(1000, 0x68, b"\x02\x03")
        # Split across odd chunk boundaries to exercise streaming reassembly
        k32 = FakeKernel32(rx_chunks=[resp[:4], resp[4:10], resp[10:]])
        with serial_win.WinSerialPort("COM7", kernel32=k32) as sp:
            rcmd, status, payload = sp.send_frame(1000, b"", timeout=1.0)
            self.assertEqual(bytes(k32.tx_buffer), serial_win.build_frame(1000, b""))
            self.assertEqual((rcmd, status, payload), (1000, 0x68, b"\x02\x03"))

    def test_send_frame_rejects_bad_sof(self):
        bad = bytearray(_make_response_frame(1000, 0x68, b"\x02\x03"))
        bad[0] = 0xAA
        k32 = FakeKernel32(rx_chunks=[bytes(bad)])
        with serial_win.WinSerialPort("COM7", kernel32=k32) as sp:
            with self.assertRaises(ValueError):
                sp.send_frame(1000)

    def test_send_frame_rejects_bad_header_lrc(self):
        bad = bytearray(_make_response_frame(1000, 0x68, b"\x02\x03"))
        bad[8] ^= 0xFF
        k32 = FakeKernel32(rx_chunks=[bytes(bad)])
        with serial_win.WinSerialPort("COM7", kernel32=k32) as sp:
            with self.assertRaises(ValueError):
                sp.send_frame(1000)

    def test_send_frame_rejects_bad_payload_lrc(self):
        bad = bytearray(_make_response_frame(1000, 0x68, b"\x02\x03"))
        bad[-1] ^= 0xFF
        k32 = FakeKernel32(rx_chunks=[bytes(bad)])
        with serial_win.WinSerialPort("COM7", kernel32=k32) as sp:
            with self.assertRaises(ValueError):
                sp.send_frame(1000)


class TestWinRegDiscovery(unittest.TestCase):
    def _build_registry(self) -> FakeWinReg:
        return FakeWinReg({
            r"HARDWARE\DEVICEMAP\SERIALCOMM": {
                "values": {
                    r"\Device\USBSER000": "COM3",
                    r"\Device\USBSER001": "COM11",
                    r"\Device\USBSER002": "COM9",
                },
            },
            r"SYSTEM\CurrentControlSet\Enum\USB": {
                "subkeys": [
                    "VID_1915&PID_521F",
                    "VID_6868&PID_8686&MI_00",
                    "VID_6868&PID_8686",
                    "VID_10C4&PID_EA60",  # Unrelated CP210x bridge
                ],
            },
            # Active Nordic DFU/CDC port -> COM3
            r"SYSTEM\CurrentControlSet\Enum\USB\VID_1915&PID_521F": {
                "subkeys": ["NRF_DFU_01"],
            },
            r"SYSTEM\CurrentControlSet\Enum\USB\VID_1915&PID_521F\NRF_DFU_01": {
                "values": {"FriendlyName": "nRF52840 USB CDC (COM3)"},
            },
            r"SYSTEM\CurrentControlSet\Enum\USB\VID_1915&PID_521F\NRF_DFU_01\Device Parameters": {
                "values": {"PortName": "COM3"},
            },
            # Active ChameleonUltra composite port -> COM11
            r"SYSTEM\CurrentControlSet\Enum\USB\VID_6868&PID_8686&MI_00": {
                "subkeys": ["CU_ACTIVE_01"],
            },
            r"SYSTEM\CurrentControlSet\Enum\USB\VID_6868&PID_8686&MI_00\CU_ACTIVE_01": {
                "values": {"FriendlyName": "ChameleonUltra USB Serial (COM11)"},
            },
            r"SYSTEM\CurrentControlSet\Enum\USB\VID_6868&PID_8686&MI_00\CU_ACTIVE_01\Device Parameters": {
                "values": {"PortName": "COM11"},
            },
            # Unplugged historical ChameleonUltra port -> COM8 (NOT in SERIALCOMM!)
            r"SYSTEM\CurrentControlSet\Enum\USB\VID_6868&PID_8686": {
                "subkeys": ["CU_GHOST_99"],
            },
            r"SYSTEM\CurrentControlSet\Enum\USB\VID_6868&PID_8686\CU_GHOST_99": {
                "values": {"FriendlyName": "ChameleonUltra Old (COM8)"},
            },
            r"SYSTEM\CurrentControlSet\Enum\USB\VID_6868&PID_8686\CU_GHOST_99\Device Parameters": {
                "values": {"PortName": "COM8"},
            },
            # Unrelated CP210x active port -> COM9 (must be ignored)
            r"SYSTEM\CurrentControlSet\Enum\USB\VID_10C4&PID_EA60": {
                "subkeys": ["CP2102_01"],
            },
            r"SYSTEM\CurrentControlSet\Enum\USB\VID_10C4&PID_EA60\CP2102_01\Device Parameters": {
                "values": {"PortName": "COM9"},
            },
        })

    def test_discovery_prioritizes_6868_8686_and_filters_inactive_ghosts(self):
        wr = self._build_registry()
        ports = serial_win.list_chameleon_ports(winreg_mod=wr, only_active=True)
        self.assertEqual([p["port"] for p in ports], ["COM11", "COM3"])
        self.assertEqual(ports[0]["vid"], "6868")
        self.assertEqual(ports[0]["pid"], "8686")
        self.assertEqual(ports[1]["vid"], "1915")
        self.assertEqual(ports[1]["pid"], "521F")

        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop("CHAMELEON_PORT", None)
            self.assertEqual(serial_win.find_usb_port(winreg_mod=wr), "COM11")

    def test_discovery_all_includes_historical_when_only_active_false(self):
        wr = self._build_registry()
        ports = serial_win.list_chameleon_ports(winreg_mod=wr, only_active=False)
        self.assertEqual([p["port"] for p in ports], ["COM8", "COM11", "COM3"])

    def test_find_usb_port_honors_env_override(self):
        wr = FakeWinReg({})
        with mock.patch.dict(os.environ, {"CHAMELEON_PORT": "com15"}):
            self.assertEqual(serial_win.find_usb_port(winreg_mod=wr), "COM15")


class TestServerModuleIntegration(unittest.TestCase):
    def test_install_into_server_module_patches_transport(self):
        fake_mod = types.SimpleNamespace()

        class DummySerial:
            def __init__(self):
                self._lock = threading.Lock()

        fake_mod.find_usb_port = lambda: "/dev/cu.usbmodem0"
        fake_mod.ChameleonSerial = DummySerial

        serial_win.install_into_server_module(fake_mod)
        self.assertIs(fake_mod.find_usb_port, serial_win.find_usb_port)

        inst = DummySerial()
        resp = _make_response_frame(1000, 0x68, b"\x02\x03")
        k32 = FakeKernel32(rx_chunks=[resp])

        with mock.patch.object(serial_win, "find_usb_port", return_value="COM6"), \
             mock.patch.object(serial_win, "open_port", side_effect=lambda p: serial_win.WinSerialPort(p, kernel32=k32).open()):
            port, result = inst.run_session(lambda h: inst._send(h, 1000))
            self.assertEqual(port, "COM6")
            self.assertEqual(result, (1000, 0x68, b"\x02\x03"))
            self.assertEqual(k32.closed_handles, [0x100])


if __name__ == "__main__":
    unittest.main()
