#!/usr/bin/env python3
"""
Pure-stdlib Windows USB CDC serial adapter for ChameleonUltra / ChameleonLite.

Zero third-party dependencies (no ``pyserial`` required):
- Serial I/O uses Win32 ``kernel32`` via ``ctypes`` (``CreateFileW``,
  ``GetCommState``, ``SetCommState``, ``SetCommTimeouts``, ``PurgeComm``,
  ``ReadFile``, ``WriteFile``, ``CloseHandle``).
- Automatic COM-port discovery uses ``winreg`` against
  ``HKLM\\SYSTEM\\CurrentControlSet\\Enum\\USB`` cross-referenced with active
  ports in ``HKLM\\HARDWARE\\DEVICEMAP\\SERIALCOMM`` for known ChameleonUltra
  VID/PIDs (``6868:8686`` application CDC and ``1915:521F`` nRF52840 DFU/CDC).

This module imports cleanly on non-Windows platforms so unit tests can mock
``kernel32`` and ``winreg`` on macOS/Linux.
"""

from __future__ import annotations

import ctypes
import os
import re
import struct
import sys
import time
from typing import Any, Callable

# ---------------------------------------------------------------------------
# Portable Win32 ctypes definitions (safe to import on macOS / Linux too)
# ---------------------------------------------------------------------------

DWORD = ctypes.c_uint32
WORD = ctypes.c_uint16
BYTE = ctypes.c_uint8
BOOL = ctypes.c_int
HANDLE = ctypes.c_void_p
LPVOID = ctypes.c_void_p
LPCWSTR = ctypes.c_wchar_p
LPDWORD = ctypes.POINTER(DWORD)

GENERIC_READ = 0x80000000
GENERIC_WRITE = 0x40000000
OPEN_EXISTING = 3
FILE_ATTRIBUTE_NORMAL = 0x00000080

# Exact pointer-width sentinel matching Win32 ((HANDLE)(LONG_PTR)-1)
INVALID_HANDLE_VALUE = ctypes.c_void_p(-1).value

NOPARITY = 0
ONESTOPBIT = 0

PURGE_TXABORT = 0x0001
PURGE_RXABORT = 0x0002
PURGE_TXCLEAR = 0x0004
PURGE_RXCLEAR = 0x0008
PURGE_ALL = PURGE_TXABORT | PURGE_RXABORT | PURGE_TXCLEAR | PURGE_RXCLEAR

MAXDWORD = 0xFFFFFFFF

# DCB.Flags bit positions (from Windows SDK winbase.h)
DCB_FLAG_BINARY = 1 << 0
DCB_FLAG_PARITY = 1 << 1
DCB_FLAG_DTR_ENABLE = 1 << 4   # DTR_CONTROL_ENABLE (bits 4..5 = 0b01)
DCB_FLAG_RTS_ENABLE = 1 << 12  # RTS_CONTROL_ENABLE (bits 12..13 = 0b01)
DCB_DEFAULT_FLAGS = DCB_FLAG_BINARY | DCB_FLAG_DTR_ENABLE | DCB_FLAG_RTS_ENABLE

# ChameleonUltra / ChameleonLite USB VID/PID pairs in priority order
CHAMELEON_VID_PIDS: tuple[tuple[str, str], ...] = (
    ("6868", "8686"),  # ChameleonUltra / ChameleonLite application USB CDC
    ("1915", "521F"),  # Nordic Semiconductor nRF52840 Open DFU / USB CDC
)

_USB_VID_PID_RE = re.compile(
    r"^VID_([0-9A-Fa-f]{4})&PID_([0-9A-Fa-f]{4})(?:&MI_[0-9A-Fa-f]{2})?$"
)
_COM_NUM_RE = re.compile(r"^COM(\d+)$", re.IGNORECASE)


class DCB(ctypes.Structure):
    """Win32 DCB structure (28 bytes, matches winbase.h)."""

    _fields_ = [
        ("DCBlength", DWORD),
        ("BaudRate", DWORD),
        ("Flags", DWORD),
        ("wReserved", WORD),
        ("XonLim", WORD),
        ("XoffLim", WORD),
        ("ByteSize", BYTE),
        ("Parity", BYTE),
        ("StopBits", BYTE),
        ("XonChar", ctypes.c_char),
        ("XoffChar", ctypes.c_char),
        ("ErrorChar", ctypes.c_char),
        ("EofChar", ctypes.c_char),
        ("EvtChar", ctypes.c_char),
        ("wReserved1", WORD),
    ]


class COMMTIMEOUTS(ctypes.Structure):
    """Win32 COMMTIMEOUTS structure (20 bytes, matches winbase.h)."""

    _fields_ = [
        ("ReadIntervalTimeout", DWORD),
        ("ReadTotalTimeoutMultiplier", DWORD),
        ("ReadTotalTimeoutConstant", DWORD),
        ("WriteTotalTimeoutMultiplier", DWORD),
        ("WriteTotalTimeoutConstant", DWORD),
    ]


# ---------------------------------------------------------------------------
# Protocol framing helpers (mirrors studio/server.py)
# ---------------------------------------------------------------------------

FRAME_SOF = b"\x11\xef"


def calc_lrc(data: bytes) -> int:
    """Compute ChameleonUltra 1-byte two's-complement LRC checksum."""
    return (0x100 - (sum(data) & 0xFF)) & 0xFF


def build_frame(cmd: int, data: bytes = b"") -> bytes:
    """Encode a ChameleonUltra command frame: SOF + header + hdr_lrc + data + data_lrc."""
    hdr = struct.pack(">HHH", cmd, 0, len(data))
    return FRAME_SOF + hdr + bytes([calc_lrc(hdr)]) + data + bytes([calc_lrc(data)])


# ---------------------------------------------------------------------------
# Win32 kernel32 binding helper
# ---------------------------------------------------------------------------

def _load_kernel32() -> Any:
    """Load and bind Win32 kernel32 serial APIs with explicit ctypes signatures."""
    if not hasattr(ctypes, "WinDLL"):
        raise OSError("Win32 kernel32 serial transport is only available on Windows")

    k32 = ctypes.WinDLL("kernel32", use_last_error=True)

    k32.CreateFileW.argtypes = [
        LPCWSTR, DWORD, DWORD, LPVOID, DWORD, DWORD, HANDLE,
    ]
    k32.CreateFileW.restype = HANDLE

    k32.GetCommState.argtypes = [HANDLE, ctypes.POINTER(DCB)]
    k32.GetCommState.restype = BOOL

    k32.SetCommState.argtypes = [HANDLE, ctypes.POINTER(DCB)]
    k32.SetCommState.restype = BOOL

    k32.SetCommTimeouts.argtypes = [HANDLE, ctypes.POINTER(COMMTIMEOUTS)]
    k32.SetCommTimeouts.restype = BOOL

    k32.PurgeComm.argtypes = [HANDLE, DWORD]
    k32.PurgeComm.restype = BOOL

    k32.ReadFile.argtypes = [HANDLE, LPVOID, DWORD, LPDWORD, LPVOID]
    k32.ReadFile.restype = BOOL

    k32.WriteFile.argtypes = [HANDLE, LPVOID, DWORD, LPDWORD, LPVOID]
    k32.WriteFile.restype = BOOL

    k32.CloseHandle.argtypes = [HANDLE]
    k32.CloseHandle.restype = BOOL

    return k32


def _get_win_error(kernel32: Any) -> int:
    """Retrieve the last Win32 error code (supports both real ctypes and mocks)."""
    get_last = getattr(kernel32, "GetLastError", None)
    if callable(get_last):
        try:
            err = int(get_last())
            if err:
                return err
        except Exception:
            pass
    if hasattr(ctypes, "get_last_error"):
        return int(ctypes.get_last_error())
    return 0


def _raise_win_error(action: str, port: str, kernel32: Any) -> None:
    err = _get_win_error(kernel32)
    raise OSError(err, f"{action} failed on {port} (Win32 error {err})")


def normalize_com_device_path(port: str) -> str:
    """Convert ``COM12`` / ``com3`` into the Win32 device namespace path ``\\\\.\\COM12``."""
    cleaned = str(port or "").strip()
    if not cleaned:
        raise ValueError("COM port name must not be empty")
    if cleaned.startswith("\\\\.\\"):
        suffix = cleaned[4:]
        if _COM_NUM_RE.match(suffix):
            return f"\\\\.\\{suffix.upper()}"
        return cleaned
    if _COM_NUM_RE.match(cleaned):
        return f"\\\\.\\{cleaned.upper()}"
    return f"\\\\.\\{cleaned}"


# ---------------------------------------------------------------------------
# Windows Registry COM-port discovery (winreg, zero external deps)
# ---------------------------------------------------------------------------

def _import_winreg() -> Any | None:
    try:
        import winreg  # type: ignore[import-not-found]
        return winreg
    except ImportError:
        return None


def list_active_com_ports(winreg_mod: Any | None = None) -> set[str]:
    """Return currently active COM port names (e.g. ``{'COM3', 'COM7'}``) from SERIALCOMM."""
    wr = winreg_mod if winreg_mod is not None else _import_winreg()
    if wr is None:
        return set()

    active: set[str] = set()
    try:
        with wr.OpenKey(wr.HKEY_LOCAL_MACHINE, r"HARDWARE\DEVICEMAP\SERIALCOMM") as key:
            idx = 0
            while True:
                try:
                    _, val, _ = wr.EnumValue(key, idx)
                    if isinstance(val, str) and val.strip():
                        active.add(val.strip().upper())
                    idx += 1
                except OSError:
                    break
    except OSError:
        return set()
    return active


def _com_sort_key(port_name: str) -> tuple[int, str]:
    m = _COM_NUM_RE.match(port_name)
    return (int(m.group(1)), port_name) if m else (10**9, port_name)


def list_chameleon_ports(
    winreg_mod: Any | None = None,
    only_active: bool = True,
    vid_pids: tuple[tuple[str, str], ...] = CHAMELEON_VID_PIDS,
) -> list[dict[str, str]]:
    """Discover ChameleonUltra / ChameleonLite USB CDC COM ports from Windows Registry.

    Enumerates ``HKLM\\SYSTEM\\CurrentControlSet\\Enum\\USB\\VID_xxxx&PID_yyyy...``
    and reads ``Device Parameters\\PortName``. When ``only_active=True`` (default),
    only ports currently active in ``HARDWARE\\DEVICEMAP\\SERIALCOMM`` are returned.
    Results are ordered by ``vid_pids`` priority (``6868:8686`` before ``1915:521F``)
    and then ascending COM number.
    """
    wr = winreg_mod if winreg_mod is not None else _import_winreg()
    if wr is None:
        return []

    priority_map = {
        (vid.upper(), pid.upper()): idx
        for idx, (vid, pid) in enumerate(vid_pids)
    }
    active_ports = list_active_com_ports(wr) if only_active else set()
    if only_active and not active_ports:
        return []

    found: list[tuple[int, tuple[int, str], dict[str, str]]] = []
    seen_ports: set[str] = set()
    usb_root_path = r"SYSTEM\CurrentControlSet\Enum\USB"

    try:
        with wr.OpenKey(wr.HKEY_LOCAL_MACHINE, usb_root_path) as usb_root:
            dev_idx = 0
            while True:
                try:
                    dev_key_name = wr.EnumKey(usb_root, dev_idx)
                    dev_idx += 1
                except OSError:
                    break

                match = _USB_VID_PID_RE.match(dev_key_name)
                if not match:
                    continue
                vid, pid = match.group(1).upper(), match.group(2).upper()
                prio = priority_map.get((vid, pid))
                if prio is None:
                    continue

                dev_path = f"{usb_root_path}\\{dev_key_name}"
                try:
                    with wr.OpenKey(wr.HKEY_LOCAL_MACHINE, dev_path) as dev_key:
                        inst_idx = 0
                        while True:
                            try:
                                inst_name = wr.EnumKey(dev_key, inst_idx)
                                inst_idx += 1
                            except OSError:
                                break

                            inst_path = f"{dev_path}\\{inst_name}"
                            port_name = ""
                            friendly_name = ""

                            try:
                                with wr.OpenKey(
                                    wr.HKEY_LOCAL_MACHINE,
                                    f"{inst_path}\\Device Parameters",
                                ) as params_key:
                                    raw_port, _ = wr.QueryValueEx(params_key, "PortName")
                                    if isinstance(raw_port, str):
                                        port_name = raw_port.strip().upper()
                            except OSError:
                                continue

                            if not port_name or not _COM_NUM_RE.match(port_name):
                                continue
                            if only_active and port_name not in active_ports:
                                continue
                            if port_name in seen_ports:
                                continue

                            try:
                                with wr.OpenKey(wr.HKEY_LOCAL_MACHINE, inst_path) as inst_key:
                                    raw_fn, _ = wr.QueryValueEx(inst_key, "FriendlyName")
                                    if isinstance(raw_fn, str):
                                        friendly_name = raw_fn.strip()
                            except OSError:
                                pass

                            seen_ports.add(port_name)
                            found.append((
                                prio,
                                _com_sort_key(port_name),
                                {
                                    "port": port_name,
                                    "vid": vid,
                                    "pid": pid,
                                    "instance": inst_name,
                                    "friendly_name": friendly_name,
                                },
                            ))
                except OSError:
                    continue
    except OSError:
        return []

    found.sort(key=lambda item: (item[0], item[1]))
    return [item[2] for item in found]


def find_usb_port(winreg_mod: Any | None = None) -> str | None:
    """Return the first active ChameleonUltra COM port (e.g. ``'COM7'``), or ``None``.

    Honors the optional ``CHAMELEON_PORT`` environment variable override when set.
    """
    override = os.environ.get("CHAMELEON_PORT", "").strip()
    if override:
        return override.upper() if _COM_NUM_RE.match(override) else override
    ports = list_chameleon_ports(winreg_mod=winreg_mod, only_active=True)
    return ports[0]["port"] if ports else None


# ---------------------------------------------------------------------------
# WinSerialPort — pure ctypes Win32 serial session object
# ---------------------------------------------------------------------------

class WinSerialPort:
    """Drop-in pure-stdlib Windows serial port built directly on ``kernel32``."""

    def __init__(
        self,
        port: str,
        baudrate: int = 115200,
        timeout: float = 2.0,
        kernel32: Any | None = None,
    ):
        self.port = str(port).strip()
        self.device_path = normalize_com_device_path(self.port)
        self.baudrate = int(baudrate)
        self.timeout = float(timeout)
        self._k32 = kernel32 if kernel32 is not None else _load_kernel32()
        self._handle: int | None = None
        self._last_read_timeout_ms: int | None = None

    @property
    def is_open(self) -> bool:
        return self._handle is not None

    def open(self) -> "WinSerialPort":
        """Open the COM port, configure 115200 8N1 + DTR/RTS, set timeouts, and purge."""
        if self._handle is not None:
            return self

        handle = self._k32.CreateFileW(
            self.device_path,
            GENERIC_READ | GENERIC_WRITE,
            0,  # Exclusive access required for COM ports
            None,
            OPEN_EXISTING,
            FILE_ATTRIBUTE_NORMAL,
            None,
        )
        handle_val = handle.value if isinstance(handle, ctypes.c_void_p) else handle
        if handle_val is None or handle_val == 0 or handle_val == INVALID_HANDLE_VALUE or handle_val == -1:
            _raise_win_error("CreateFileW", self.port, self._k32)

        self._handle = handle_val
        try:
            dcb = DCB()
            dcb.DCBlength = ctypes.sizeof(DCB)
            if not self._k32.GetCommState(self._handle, ctypes.byref(dcb)):
                _raise_win_error("GetCommState", self.port, self._k32)

            dcb.BaudRate = self.baudrate
            dcb.ByteSize = 8
            dcb.Parity = NOPARITY
            dcb.StopBits = ONESTOPBIT
            dcb.Flags = DCB_DEFAULT_FLAGS
            if not self._k32.SetCommState(self._handle, ctypes.byref(dcb)):
                _raise_win_error("SetCommState", self.port, self._k32)

            self._apply_timeouts(self.timeout)

            if not self._k32.PurgeComm(self._handle, PURGE_ALL):
                _raise_win_error("PurgeComm", self.port, self._k32)
        except Exception:
            self.close()
            raise

        return self

    def _apply_timeouts(self, read_timeout_s: float) -> None:
        if self._handle is None:
            raise OSError("Serial port is not open")
        read_ms = max(1, min(int(read_timeout_s * 1000.0), 60000))
        if self._last_read_timeout_ms == read_ms:
            return
        timeouts = COMMTIMEOUTS(
            ReadIntervalTimeout=20,
            ReadTotalTimeoutMultiplier=0,
            ReadTotalTimeoutConstant=read_ms,
            WriteTotalTimeoutMultiplier=0,
            WriteTotalTimeoutConstant=max(1000, read_ms),
        )
        if not self._k32.SetCommTimeouts(self._handle, ctypes.byref(timeouts)):
            _raise_win_error("SetCommTimeouts", self.port, self._k32)
        self._last_read_timeout_ms = read_ms

    def purge(self) -> None:
        """Flush pending RX and TX buffers."""
        if self._handle is None:
            raise OSError("Serial port is not open")
        if not self._k32.PurgeComm(self._handle, PURGE_ALL):
            _raise_win_error("PurgeComm", self.port, self._k32)

    def write(self, data: bytes) -> int:
        """Write all bytes in ``data`` to the COM port."""
        if self._handle is None:
            raise OSError("Serial port is not open")
        if not data:
            return 0

        total_written = 0
        view = memoryview(data)
        while total_written < len(view):
            chunk = bytes(view[total_written:])
            buf = ctypes.create_string_buffer(chunk, len(chunk))
            written = DWORD(0)
            ok = self._k32.WriteFile(
                self._handle,
                buf,
                len(chunk),
                ctypes.byref(written),
                None,
            )
            if not ok:
                _raise_win_error("WriteFile", self.port, self._k32)
            if written.value == 0:
                raise TimeoutError(
                    f"Serial write stalled on {self.port} ({total_written}/{len(view)} bytes)"
                )
            total_written += written.value
        return total_written

    def read(self, n: int, timeout: float | None = None) -> bytes:
        """Read up to ``n`` bytes with an optional per-call timeout (seconds)."""
        if self._handle is None:
            raise OSError("Serial port is not open")
        if n <= 0:
            return b""
        if timeout is not None:
            self._apply_timeouts(timeout)

        buf = ctypes.create_string_buffer(n)
        bytes_read = DWORD(0)
        ok = self._k32.ReadFile(
            self._handle,
            buf,
            n,
            ctypes.byref(bytes_read),
            None,
        )
        if not ok:
            _raise_win_error("ReadFile", self.port, self._k32)
        return buf.raw[: bytes_read.value]

    def read_exact(self, n: int, timeout: float = 2.0) -> bytes:
        """Read exactly ``n`` bytes before ``timeout`` seconds elapse, or raise TimeoutError."""
        if self._handle is None:
            raise OSError("Serial port is not open")
        if n == 0:
            return b""

        buf = bytearray()
        deadline = time.monotonic() + timeout
        while len(buf) < n:
            rem = deadline - time.monotonic()
            if rem <= 0:
                raise TimeoutError(f"Serial read timeout ({len(buf)}/{n} bytes)")
            # Cap each kernel32 wait slice so overall deadline stays tight
            chunk = self.read(n - len(buf), timeout=min(rem, 0.25))
            if chunk:
                buf.extend(chunk)
        return bytes(buf)

    def send_frame(
        self,
        cmd: int,
        data: bytes = b"",
        timeout: float = 2.0,
    ) -> tuple[int, int, bytes]:
        """Send a ChameleonUltra command frame and validate/return ``(rcmd, status, payload)``."""
        self.write(build_frame(cmd, data))
        hdr = self.read_exact(9, timeout=timeout)
        if hdr[0] != 0x11 or hdr[1] != 0xEF:
            raise ValueError(f"Invalid frame header: {hdr.hex()}")
        if hdr[8] != calc_lrc(hdr[2:8]):
            raise ValueError(
                f"Header LRC mismatch: got 0x{hdr[8]:02X}, expected 0x{calc_lrc(hdr[2:8]):02X}"
            )
        rcmd, status, length = struct.unpack(">HHH", hdr[2:8])
        payload = self.read_exact(length, timeout=timeout) if length else b""
        data_lrc_raw = self.read_exact(1, timeout=timeout)
        expected_data_lrc = calc_lrc(payload)
        if data_lrc_raw[0] != expected_data_lrc:
            raise ValueError(
                f"Payload LRC mismatch: got 0x{data_lrc_raw[0]:02X}, "
                f"expected 0x{expected_data_lrc:02X}"
            )
        return rcmd, status, payload

    def close(self) -> None:
        """Close the Win32 handle if currently open (idempotent)."""
        if self._handle is not None:
            handle = self._handle
            self._handle = None
            self._last_read_timeout_ms = None
            self._k32.CloseHandle(handle)

    def __enter__(self) -> "WinSerialPort":
        return self.open()

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        self.close()


# ---------------------------------------------------------------------------
# Drop-in functional adapter for studio/server.py integration
# ---------------------------------------------------------------------------

def open_port(
    port: str,
    baudrate: int = 115200,
    timeout: float = 2.0,
    kernel32: Any | None = None,
) -> WinSerialPort:
    """Open and configure a Windows COM port, returning an open ``WinSerialPort``."""
    return WinSerialPort(port, baudrate=baudrate, timeout=timeout, kernel32=kernel32).open()


def close_port(handle: WinSerialPort | Any) -> None:
    """Close a ``WinSerialPort`` handle."""
    if handle is not None:
        handle.close()


def write_all(handle: WinSerialPort, data: bytes) -> int:
    """Write ``data`` to an open ``WinSerialPort``."""
    return handle.write(data)


def read_exact(handle: WinSerialPort, n: int, timeout: float = 2.0) -> bytes:
    """Read exactly ``n`` bytes from an open ``WinSerialPort``."""
    return handle.read_exact(n, timeout=timeout)


def send_command(
    handle: WinSerialPort,
    cmd: int,
    data: bytes = b"",
    timeout: float = 2.0,
) -> tuple[int, int, bytes]:
    """Send a ChameleonUltra command frame over an open ``WinSerialPort``."""
    return handle.send_frame(cmd, data=data, timeout=timeout)


def install_into_server_module(server_mod: Any) -> None:
    """Wire Windows pure-stdlib serial transport into a loaded ``studio/server.py`` module.

    Replaces POSIX ``find_usb_port`` and ``ChameleonSerial`` low-level transport
    methods (``_open_port``, ``_read_exact``, ``_send``, ``run_session``,
    ``run_session_nowait``) without touching protocol logic or HTTP routes.
    """
    server_mod.find_usb_port = find_usb_port

    serial_cls = getattr(server_mod, "ChameleonSerial", None)
    if serial_cls is None:
        return

    def _win_open_port(self: Any, port: str) -> WinSerialPort:
        return open_port(port)

    @staticmethod  # type: ignore[misc]
    def _win_read_exact(handle: WinSerialPort, n: int, timeout: float = 2.0) -> bytes:
        return read_exact(handle, n, timeout=timeout)

    def _win_send(
        self: Any,
        handle: WinSerialPort,
        cmd: int,
        data: bytes = b"",
        timeout: float = 2.0,
    ) -> tuple[int, int, bytes]:
        return send_command(handle, cmd, data=data, timeout=timeout)

    def _win_run_session(self: Any, fn: Callable[[WinSerialPort], Any]) -> tuple[str | None, Any]:
        with self._lock:
            port = find_usb_port()
            if not port:
                return None, None
            handle = self._open_port(port)
            try:
                return port, fn(handle)
            finally:
                close_port(handle)

    def _win_run_session_nowait(self: Any, fn: Callable[[WinSerialPort], Any]) -> tuple[str | None, Any]:
        if not self._lock.acquire(blocking=False):
            return None, None
        try:
            port = find_usb_port()
            if not port:
                return None, None
            handle = self._open_port(port)
            try:
                return port, fn(handle)
            finally:
                close_port(handle)
        finally:
            self._lock.release()

    serial_cls._open_port = _win_open_port
    serial_cls._read_exact = _win_read_exact
    serial_cls._send = _win_send
    serial_cls.run_session = _win_run_session
    serial_cls.run_session_nowait = _win_run_session_nowait


if __name__ == "__main__":
    if sys.platform != "win32":
        print("serial_win.py: non-Windows platform detected; run unit tests via unittest.")
    else:
        ports = list_chameleon_ports()
        if not ports:
            print("No active ChameleonUltra COM ports found.")
        else:
            for item in ports:
                print(
                    f"{item['port']} (VID_{item['vid']}&PID_{item['pid']}) "
                    f"{item['friendly_name']}"
                )
