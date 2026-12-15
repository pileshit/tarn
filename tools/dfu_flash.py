#!/usr/bin/env python3
"""Minimal USB-serial DFU client for the ChameleonUltra bootloader.

Mirrors the official ChameleonUltraGUI Dart implementation (SLIP framing,
createObject/writeObject/execute/calcChecSum sequence, PRN=0 blind streaming
with end-of-object CRC validation and block retry). Usage:

    dfu_flash.py /dev/cu.usbmodemXXX <package.zip>
"""
import os
import struct
import sys
import termios
import time
import zipfile
import zlib

SLIP_END, SLIP_ESC, SLIP_ESC_END, SLIP_ESC_ESC = 0xC0, 0xDB, 0xDC, 0xDD
OP_CREATE, OP_SETPRN, OP_CHECKSUM, OP_EXECUTE, OP_READOBJ, OP_MTU, OP_WRITE = 0x01, 0x02, 0x03, 0x04, 0x06, 0x07, 0x08
RESP_CODE = 0x60
OBJ_COMMAND, OBJ_DATA = 0x01, 0x02


def slip_encode(data: bytes) -> bytes:
    out = bytearray()
    for b in data:
        if b == SLIP_END:
            out += bytes((SLIP_ESC, SLIP_ESC_END))
        elif b == SLIP_ESC:
            out += bytes((SLIP_ESC, SLIP_ESC_ESC))
        else:
            out.append(b)
    out.append(SLIP_END)
    return bytes(out)


class SlipReader:
    def __init__(self):
        self.buf = bytearray()
        self.esc = False
        self.clearing = False

    def feed(self, byte: int):
        if self.clearing:
            if byte == SLIP_END:
                self.buf = bytearray()
                self.clearing = False
            return None
        if self.esc:
            if byte == SLIP_ESC_END:
                self.buf.append(SLIP_END)
            elif byte == SLIP_ESC_ESC:
                self.buf.append(SLIP_ESC)
            else:
                self.clearing = True  # invalid escape: drop until end
            self.esc = False
            return None
        if byte == SLIP_END:
            frame = bytes(self.buf)
            self.buf = bytearray()
            return frame
        if byte == SLIP_ESC:
            self.esc = True
            return None
        self.buf.append(byte)
        return None


class DFU:
    def __init__(self, port: str):
        self.fd = os.open(port, os.O_RDWR | os.O_NOCTTY)
        attrs = termios.tcgetattr(self.fd)
        attrs[0] = attrs[1] = attrs[3] = 0
        attrs[2] = (attrs[2] & ~termios.PARENB) | termios.CS8 | termios.CREAD | termios.CLOCAL
        attrs[4] = attrs[5] = termios.B115200
        attrs[6][termios.VMIN] = 0
        attrs[6][termios.VTIME] = 0
        termios.tcsetattr(self.fd, termios.TCSANOW, attrs)
        termios.tcflush(self.fd, termios.TCIOFLUSH)
        self.reader = SlipReader()
        self.mtu = 2051  # GUI fallback value

    def _read_frame(self, timeout: float) -> bytes:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            try:
                chunk = os.read(self.fd, 4096)
            except BlockingIOError:
                chunk = b""
            if chunk:
                for byte in chunk:
                    frame = self.reader.feed(byte)
                    if frame:
                        return frame
            else:
                time.sleep(0.002)
        raise TimeoutError("no DFU response")

    def cmd(self, op: int, data: bytes = b"", timeout: float = 3.0) -> bytes:
        termios.tcflush(self.fd, termios.TCIFLUSH)
        self.reader = SlipReader()
        os.write(self.fd, slip_encode(bytes([op]) + data))
        frame = self._read_frame(timeout)
        if len(frame) < 3 or frame[0] != RESP_CODE:
            raise RuntimeError(f"bad DFU response: {frame.hex()}")
        if frame[1] != op:
            raise RuntimeError(f"DFU response opcode mismatch: got {frame[1]:02x}, want {op:02x}")
        if frame[2] != 0x01:
            raise RuntimeError(f"DFU error: code 0x{frame[2]:02x} data {frame[3:].hex()}")
        return frame[3:]

    def write_chunk(self, data: bytes):
        os.write(self.fd, slip_encode(bytes([OP_WRITE]) + data))

    def handshake(self):
        # Ping until the link answers cleanly. Ping is idempotent and clears the
        # bootloader out of any half-finished transfer state from earlier runs.
        ping = None
        for _ in range(6):
            termios.tcflush(self.fd, termios.TCIFLUSH)
            self.reader = SlipReader()
            try:
                ping = self.cmd(0x09, bytes([0xB1]), timeout=1.0)
            except Exception:
                ping = None
            if ping is not None:
                break
            time.sleep(0.5)
        if ping is None:
            raise RuntimeError("bootloader not responding to ping")
        self.cmd(OP_SETPRN, bytes([0x00]))
        try:
            self.mtu = struct.unpack("<H", self.cmd(OP_MTU))[0]
        except Exception as exc:
            print(f"  MTU query failed ({exc}), fallback 2051")
        if self.mtu == 0:
            self.mtu = 2051
        print(f"  serial MTU = {self.mtu}")

    def select_object(self, obj_type: int) -> dict:
        resp = self.cmd(OP_READOBJ, bytes([obj_type, 0x00, 0x00, 0x00]))
        max_size, offset, crc = struct.unpack("<III", resp[:12])
        return {"maxSize": max_size, "offset": offset, "crc": crc}

    def flash_object(self, obj_type: int, payload: bytes):
        max_size = self.select_object(obj_type)["maxSize"]
        crc = 0
        offset = 0
        while offset < len(payload):
            block_len = min(len(payload) - offset, max_size)
            backup_crc = crc
            for attempt in range(10):
                self.cmd(OP_CREATE, bytes([obj_type]) + struct.pack("<I", block_len))
                crc_run = crc
                try:
                    pos = offset
                    while pos < offset + block_len:
                        piece = payload[pos:min(pos + (self.mtu - 1) // 2 - 1, offset + block_len)]
                        self.write_chunk(piece)
                        pos += len(piece)
                        crc_run = zlib.crc32(piece, crc_run)
                    resp = self.cmd(OP_CHECKSUM)
                    got_off, got_crc = struct.unpack("<II", resp)
                    if got_off != offset + block_len or got_crc != crc_run:
                        raise RuntimeError(f"offset/crc mismatch: got {got_off}/0x{got_crc:08x}, want {offset + block_len}/0x{crc_run:08x}")
                except (RuntimeError, TimeoutError) as exc:
                    print(f"  block at {offset}: retry {attempt + 1} ({exc})")
                    max_size = self.select_object(obj_type)["maxSize"]
                    crc = backup_crc
                    continue
                self.cmd(OP_EXECUTE)
                break
            else:
                raise RuntimeError(f"object {obj_type}: unrecoverable block at {offset}")
            crc = crc_run
            offset += block_len
            done = offset * 100.0 / len(payload)
            print(f"  object 0x{obj_type:02x}: {offset}/{len(payload)} bytes ({done:.0f}%)", flush=True)


def main():
    port, package = sys.argv[1], sys.argv[2]
    with zipfile.ZipFile(package) as zf:
        dat = zf.read("application.dat")
        bin_bytes = zf.read("application.bin")
    print(f"package: dat={len(dat)}B bin={len(bin_bytes)}B")
    dfu = DFU(port)
    print("handshake...")
    dfu.handshake()
    print("flashing init packet (0x01)...")
    dfu.flash_object(OBJ_COMMAND, dat)
    print("flashing application (0x02)...")
    dfu.flash_object(OBJ_DATA, bin_bytes)
    print("done, device reboots into the new firmware")
    os.close(dfu.fd)


if __name__ == "__main__":
    main()
