#!/usr/bin/env python3
"""
Tarn (Norn Lab) — Local companion server for ChameleonUltra.
Stdlib-only HTTP + USB CDC serial bridge (no external dependencies).
"""

import argparse
import hashlib
import http.cookies
import http.server
import json
import math
import os
import pathlib
import re
import select
import struct
import subprocess
import tempfile
import termios
import threading
import time
import urllib.parse
import zipfile

try:
    from . import auth as auth_mod
except ImportError:
    import auth as auth_mod

try:
    from .card_intel import (
        EXTENDED_PUBLIC_KEYS,
        FAST_PUBLIC_KEYS,
        analyze_slot_dump,
        classify_card,
        decode_access_bits,
        decode_lf_bitstream,
        get_dictionary_meta,
        parse_dic_text,
    )
except ImportError:
    from card_intel import (
        EXTENDED_PUBLIC_KEYS,
        FAST_PUBLIC_KEYS,
        analyze_slot_dump,
        classify_card,
        decode_access_bits,
        decode_lf_bitstream,
        get_dictionary_meta,
        parse_dic_text,
    )

ROOT_DIR = pathlib.Path(__file__).resolve().parent.parent
BACKUPS_DIR = ROOT_DIR / "backups"
DIST_DIR = ROOT_DIR / "dist"
STUDIO_DIR = pathlib.Path(__file__).resolve().parent
WEB_DIR = STUDIO_DIR / "web"
STYLES_PATH = STUDIO_DIR / "card-styles.json"
KNOWN_CARDS_PATH = STUDIO_DIR / "known-cards.json"

# ChameleonUltra Protocol Command IDs (verified against v2.3.0 app_cmd.c / data_cmd.h)
CMD_GET_APP_VERSION = 1000
CMD_CHANGE_MODE = 1001
CMD_GET_DEVICE_MODE = 1002
CMD_SET_SLOT_ACTIVATED = 1003
CMD_SET_SLOT_TAG_TYPE = 1004
CMD_SET_SLOT_DATA_DEFAULT = 1005
CMD_SET_SLOT_ENABLE = 1006
CMD_SET_SLOT_TAG_NICK = 1007
CMD_GET_SLOT_TAG_NICK = 1008
CMD_SLOT_DATA_CONFIG_SAVE = 1009
CMD_ENTER_BOOTLOADER = 1010
CMD_GET_DEVICE_CHIP_ID = 1011
CMD_GET_DEVICE_ADDRESS = 1012
CMD_SAVE_SETTINGS = 1013
CMD_RESET_SETTINGS = 1014
CMD_SET_ANIMATION_MODE = 1015
CMD_GET_ANIMATION_MODE = 1016
CMD_GET_GIT_VERSION = 1017
CMD_GET_ACTIVE_SLOT = 1018
CMD_GET_SLOT_INFO = 1019
CMD_DELETE_SLOT_TAG_NICK = 1021
CMD_GET_ENABLED_SLOTS = 1023
CMD_DELETE_SLOT_SENSE_TYPE = 1024
CMD_GET_BATTERY_INFO = 1025
CMD_GET_DEVICE_MODEL = 1033
CMD_GET_DEVICE_CAPABILITIES = 1035

CMD_HF14A_SCAN = 2000
CMD_MF1_DETECT_PRNG = 2002
CMD_MF1_STATIC_NESTED_ACQUIRE = 2003
CMD_MF1_DARKSIDE_ACQUIRE = 2004
CMD_MF1_DETECT_NT_DIST = 2005
CMD_MF1_NESTED_ACQUIRE = 2006
CMD_MF1_AUTH_ONE_KEY_BLOCK = 2007
CMD_MF1_READ_ONE_BLOCK = 2008
CMD_MF1_WRITE_ONE_BLOCK = 2009
CMD_HF14A_RAW = 2010
CMD_MF1_CHECK_KEYS_OF_SECTORS = 2012
CMD_MF1_HARDNESTED_ACQUIRE = 2013
CMD_MF1_ENC_NESTED_ACQUIRE = 2014
CMD_MF1_CHECK_KEYS_ON_BLOCK = 2015
CMD_MF1_READ_SECTOR_BLOCKS = 2023
CMD_MF1_WRITE_SECTOR_BLOCKS = 2024
CMD_EM410X_SCAN = 3000
CMD_EM410X_WRITE_TO_T55XX = 3001
CMD_HIDPROX_WRITE_TO_T55XX = 3003

T55XX_NEW_KEY = b"\x20\x20\x66\x66"
T55XX_OLD_KEYS = (
    b"\x20\x20\x66\x66",
    b"\x51\x24\x36\x48",
    b"\x19\x92\x04\x27",
    b"\x00\x00\x00\x00",
)

CMD_MF1_WRITE_EMU_BLOCK_DATA = 4000
CMD_HF14A_SET_ANTI_COLL_DATA = 4001
CMD_MF1_SET_DETECTION_ENABLE = 4004
CMD_MF1_GET_DETECTION_COUNT = 4005
CMD_MF1_GET_DETECTION_LOG = 4006
CMD_MF1_GET_DETECTION_ENABLE = 4007
CMD_GET_POLLING_CONFIG = 1050
CMD_SET_POLLING_CONFIG = 1051
CMD_GET_STUDIO_SNAPSHOT = 1052
CMD_ATOMIC_CARD_SCAN = 1053
CMD_MF1_READ_EMU_BLOCK_DATA = 4008
CMD_HF14A_GET_ANTI_COLL_DATA = 4018
CMD_EM410X_SET_EMU_ID = 5000
CMD_EM410X_GET_EMU_ID = 5001
CMD_HIDPROX_GET_EMU_ID = 5003

PICC_AUTHENT1A = 0x60
PICC_AUTHENT1B = 0x61
FACTORY_DEFAULT_KEYS = ("FFFFFFFFFFFF", "A0A1A2A3A4A5", "D3F7F3F7F3F7", "000000000000")

# Alias kept for backwards compatibility; tiered public dictionaries live in card_intel.py.
DEFAULT_KEYSET = FAST_PUBLIC_KEYS

MF1_TYPES = (1000, 1001, 1002, 1003)
BIN_DIR = STUDIO_DIR / "bin"
SOLVER_NAMES = ("nested", "staticnested", "darkside", "mfkey32v2", "rf08s", "hardnested")
RF08S_BACKDOOR_KEYS = (
    bytes.fromhex("A396EFA4E24F"),
    bytes.fromhex("A31667A8CEC1"),
    bytes.fromhex("518B3354E760"),
)
HARDNESTED_VALID_SUMS = frozenset({
    0, 32, 56, 64, 80, 96, 104, 112, 120, 128, 136, 144, 152, 160, 176, 192, 200, 224, 256,
})

STATUS_SUCCESS = 0x68
STATUS_HF_TAG_OK = 0x00
STATUS_LF_TAG_OK = 0x40
STATUS_FLASH_READ_FAIL = 0x71


class NoCardError(ValueError):
    """Raised when card-presence operations find no physical tag on the reader antenna."""


class _StaticZeroDistError(Exception):
    """Raised when a static-nonce tag yields identical (nt, nt_enc) samples (dist=0)."""

TAG_NAMES = {
    0: "未配置",
    100: "EM410X (125kHz)",
    101: "EM410X Electra",
    200: "HID Prox",
    201: "ioProx",
    202: "Viking",
    203: "PAC",
    204: "Jablotron",
    205: "Idteck",
    206: "Farpointe Pyramid",
    1000: "MIFARE Mini",
    1001: "MIFARE Classic 1K",
    1002: "MIFARE Classic 2K",
    1003: "MIFARE Classic 4K",
    1100: "NTAG 213",
    1101: "NTAG 215",
    1102: "NTAG 216",
    1103: "MIFARE Ultralight",
    1104: "MIFARE Ultralight C",
    1105: "MIFARE Ultralight EV1 (48B)",
    1106: "MIFARE Ultralight EV1 (128B)",
    1107: "NTAG 210",
    1108: "NTAG 212",
    1200: "ISO14443-4",
    1300: "iCLASS / Seos",
}

DEFAULT_STYLES = {
    "0": {"icon": "office", "theme": "graphite"},
    "1": {"icon": "elevator", "theme": "navy"},
    "2": {"icon": "home", "theme": "silver"},
    "3": {"icon": "garage", "theme": "pine"},
    "4": {"icon": "card", "theme": "graphite"},
    "5": {"icon": "card", "theme": "graphite"},
    "6": {"icon": "card", "theme": "graphite"},
    "7": {"icon": "card", "theme": "graphite"},
}

DEMO_SLOTS = [
    {"slot": 0, "hf_type": 1001, "hf_name": "MIFARE Classic 1K", "hf_nick": "公司门禁卡", "hf_enabled": True, "hf_uid": "11 22 33 44", "lf_type": 100, "lf_name": "EM410X (125kHz)", "lf_nick": "公司门禁卡", "lf_enabled": True, "lf_uid": "01 02 03 04 05"},
    {"slot": 1, "hf_type": 1100, "hf_name": "NTAG 213", "hf_nick": "小区电梯卡", "hf_enabled": True, "hf_uid": "04 A1 B2 C3 D4 E5 F6", "lf_type": 0, "lf_name": "未配置", "lf_nick": "", "lf_enabled": False, "lf_uid": ""},
    {"slot": 2, "hf_type": 0, "hf_name": "未配置", "hf_nick": "", "hf_enabled": False, "hf_uid": "", "lf_type": 100, "lf_name": "EM410X (125kHz)", "lf_nick": "老单元门禁", "lf_enabled": True, "lf_uid": "00 1A 2B 3C 4D"},
    {"slot": 3, "hf_type": 1001, "hf_name": "MIFARE Classic 1K", "hf_nick": "地库道闸卡", "hf_enabled": True, "hf_uid": "AA BB CC DD", "lf_type": 0, "lf_name": "未配置", "lf_nick": "", "lf_enabled": False, "lf_uid": ""},
    {"slot": 4, "hf_type": 0, "hf_name": "未配置", "hf_nick": "", "hf_enabled": False, "hf_uid": "", "lf_type": 0, "lf_name": "未配置", "lf_nick": "", "lf_enabled": False, "lf_uid": ""},
    {"slot": 5, "hf_type": 0, "hf_name": "未配置", "hf_nick": "", "hf_enabled": False, "hf_uid": "", "lf_type": 0, "lf_name": "未配置", "lf_nick": "", "lf_enabled": False, "lf_uid": ""},
    {"slot": 6, "hf_type": 0, "hf_name": "未配置", "hf_nick": "", "hf_enabled": False, "hf_uid": "", "lf_type": 0, "lf_name": "未配置", "lf_nick": "", "lf_enabled": False, "lf_uid": ""},
    {"slot": 7, "hf_type": 0, "hf_name": "未配置", "hf_nick": "", "hf_enabled": False, "hf_uid": "", "lf_type": 0, "lf_name": "未配置", "lf_nick": "", "lf_enabled": False, "lf_uid": ""},
]


def calc_lrc(data: bytes) -> int:
    return (0x100 - (sum(data) & 0xFF)) & 0xFF


def build_frame(cmd: int, data: bytes = b"") -> bytes:
    sof = bytes([0x11, 0xEF])
    hdr = struct.pack(">HHH", cmd, 0, len(data))
    return sof + hdr + bytes([calc_lrc(hdr)]) + data + bytes([calc_lrc(data)])


def find_usb_port() -> str | None:
    dev_dir = pathlib.Path("/dev")
    candidates = sorted(str(p) for p in dev_dir.glob("cu.usbmodem*"))
    return candidates[0] if candidates else None


def load_styles() -> dict:
    if STYLES_PATH.exists():
        try:
            data = json.loads(STYLES_PATH.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                merged = json.loads(json.dumps(DEFAULT_STYLES))
                for k, v in data.items():
                    if k in merged and isinstance(v, dict):
                        for ik, iv in v.items():
                            if ik in ("icon", "theme"):
                                merged[k][ik] = iv
                            elif ik == "needs_data_read":
                                merged[k][ik] = bool(iv)
                return merged
        except Exception:
            pass
    return json.loads(json.dumps(DEFAULT_STYLES))


def save_styles(styles: dict):
    STYLES_PATH.write_text(json.dumps(styles, ensure_ascii=False, indent=2), encoding="utf-8")


def set_slot_needs_data_read(slot: int, needed: bool):
    styles = load_styles()
    key = str(int(slot))
    entry = styles.get(key) if isinstance(styles.get(key), dict) else {"icon": "card", "theme": "graphite"}
    entry["needs_data_read"] = bool(needed)
    styles[key] = entry
    save_styles(styles)


def t_msg(lang: str | None, zh: str, en: str) -> str:
    return en if str(lang or "").lower().startswith("en") else zh


def normalize_uid(uid_hex: str) -> str:
    return re.sub(r"\s+", "", str(uid_hex or "")).upper()


def format_uid_spaced(uid_bytes: bytes) -> str:
    return " ".join(f"{x:02X}" for x in uid_bytes)


def load_known_cards() -> dict:
    if KNOWN_CARDS_PATH.exists():
        try:
            data = json.loads(KNOWN_CARDS_PATH.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return data
        except Exception:
            pass
    return {}


def save_known_cards(data: dict):
    KNOWN_CARDS_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def parse_user_keys(raw_keys: list[str] | None, use_factory: bool, lang: str = "zh-CN") -> list[bytes]:
    """Validate and deduplicate up to 8 user-supplied 12-hex-char keys plus optional factory defaults."""
    seen: set[str] = set()
    parsed: list[bytes] = []
    if raw_keys:
        if len(raw_keys) > 8:
            raise ValueError(t_msg(lang, "单次最多输入 8 组已知密钥", "Maximum 8 known keys per request"))
        for item in raw_keys:
            cleaned = re.sub(r"[\s:-]+", "", str(item or "")).upper()
            if not cleaned:
                continue
            if not re.fullmatch(r"[0-9A-F]{12}", cleaned):
                raise ValueError(t_msg(
                    lang,
                    f"密钥格式无效（需 12 位十六进制字符）：{item}",
                    f"Invalid key format (requires 12 hex characters): {item}",
                ))
            if cleaned not in seen:
                seen.add(cleaned)
                parsed.append(bytes.fromhex(cleaned))
    if use_factory:
        for fk in FACTORY_DEFAULT_KEYS:
            if fk not in seen:
                seen.add(fk)
                parsed.append(bytes.fromhex(fk))
    return parsed


def friendly_card_type(hf_type: int, hf_enabled: bool, lf_type: int, lf_enabled: bool) -> str:
    has_hf = hf_type != 0 and hf_enabled
    has_lf = lf_type != 0 and lf_enabled
    if has_hf and has_lf:
        return "双频门禁卡"
    if has_hf:
        return "高频门禁卡"
    if has_lf:
        return "低频 ID 卡"
    if hf_type != 0 or lf_type != 0:
        return "已停用卡片"
    return "空卡位"


# ---------------------------------------------------------------------------
# MIFARE Classic key recovery (host-side half of the smart clone).
#
# The device only collects nonce material; the actual key search needs more
# memory and CPU than the nRF52840 has, so it runs here using the official
# solvers built from firmware-repo/software/src (see studio/tools/build_solvers.sh).
# ---------------------------------------------------------------------------

def mf1_sector_count(hf_type: int) -> int:
    return {1000: 5, 1001: 16, 1002: 32, 1003: 40}.get(hf_type, 0)


def mf1_first_block(sector: int) -> int:
    return sector * 4 if sector < 32 else 128 + (sector - 32) * 16


def mf1_trailer_block(sector: int) -> int:
    return mf1_first_block(sector) + (4 if sector < 32 else 16) - 1


def mf1_block_sector(block: int) -> int:
    return block // 4 if block < 128 else 32 + (block - 128) // 16


def mf1_skip_mask(sectors: int) -> bytes:
    """10-byte skip mask for MF1_CHECK_KEYS_OF_SECTORS: bit set = skip that key slot.

    Bit p (p = sector*2 + key_index, MSB-first) is set for every position beyond
    `sectors`, so the firmware never authenticates against non-existent trailers.
    """
    mask = bytearray(10)  # bit set = skip, zero = check this key slot
    for p in range(sectors * 2, 80):
        mask[p // 8] |= 1 << (7 - p % 8)
    return bytes(mask)


_KEY_RE = re.compile(r"[a-fA-F0-9]{12}")


def reconstruct_rf08s_nt(nt_hi16: int) -> int:
    """Reconstruct 32-bit clear nt from its 16-bit prefix returned by CMD 2014."""
    lo16 = _prng_next(nt_hi16 & 0xFFFF, 16) & 0xFFFF
    return ((nt_hi16 & 0xFFFF) << 16) | lo16


def hardnested_msb_parity_bit(nt_enc: int, par_enc: int) -> int:
    """Parity contribution of one nonce's MSB byte + its parity bit (cmdhfmfhard.c add_nonce)."""
    return _EVEN_PARITY_U8[(nt_enc >> 24) & 0xFF] ^ ((par_enc >> 3) & 1)


def _uid4_for_hardnested(uid: bytes) -> bytes:
    if len(uid) == 4:
        return uid
    if len(uid) == 7:
        return uid[3:7]
    if len(uid) == 10:
        return uid[6:10]
    raise ValueError(f"Unsupported UID length for HardNested: {len(uid)}")


def run_mf_solver(name: str, args: list[str], timeout: float = 120.0, lang: str = "zh-CN") -> list[str]:
    """Run one of studio/bin solvers, return distinct 12-hex keys from stdout."""
    exe = BIN_DIR / name
    if not exe.exists():
        tool = STUDIO_DIR / "tools" / "build_solvers.sh"
        if tool.exists():
            subprocess.run(["bash", str(tool)], capture_output=True, timeout=120)
    if not exe.exists():
        raise RuntimeError(t_msg(
            lang,
            f"求解器 {name} 不存在，且自动构建失败（需要 cc 与 firmware-repo/software/src）",
            f"Solver binary '{name}' is missing and auto-build failed (requires cc and firmware-repo/software/src)",
        ))
    proc = subprocess.run([str(exe)] + args, capture_output=True, text=True, timeout=timeout)
    keys: list[str] = []
    for m in _KEY_RE.finditer(proc.stdout):
        k = m.group(0).upper()
        if k not in keys:
            keys.append(k)
    return keys


# --- Minimal Crypto1 used to test a candidate key against detection-log records. ---
# Faithful port of firmware-repo/software/script/crypto1.py (mfkey32_is_reader_has_key).

_FILTER_A, _FILTER_B, _FILTER_C = 0x9E98, 0xB48E, 0xEC57E80A
_LFSR_POLY = 0xE882B0AD621
_EVEN_PARITY_U8 = [bin(i).count("1") & 1 for i in range(256)]
_U8_TO_ODD4 = [((i & 0x80) >> 4) + ((i & 0x20) >> 3) + ((i & 0x08) >> 2) + ((i & 0x02) >> 1) for i in range(256)]


def _parity48(x: int) -> int:
    v = (x >> 32) ^ (x >> 16) ^ x
    return _EVEN_PARITY_U8[((v >> 8) ^ v) & 0xFF]


def _prng_next(lfsr32: int, n: int = 1) -> int:
    x = ((lfsr32 & 0xFF) << 24) | ((lfsr32 & 0xFF00) << 8) | ((lfsr32 >> 8) & 0xFF00) | (lfsr32 >> 24)
    for _ in range(n):
        fb = _EVEN_PARITY_U8[0x2D & (x >> 16)]
        x = (fb << 31) | (x >> 1)
    return ((x & 0xFF) << 24) | ((x & 0xFF00) << 8) | ((x >> 8) & 0xFF00) | (x >> 24)


class _Crypto1:
    __slots__ = ("lfsr",)

    def __init__(self, key_bytes: bytes):
        # The reference implementation packs the key into the LFSR byte-reversed
        # (low byte first); feeding order then matches the wire conventions.
        self.lfsr = int.from_bytes(key_bytes[::-1], "big")

    def _filter(self) -> int:
        s = self.lfsr
        f = ((_FILTER_B >> _U8_TO_ODD4[(s >> 8) & 0xFF]) & 1)
        f |= ((_FILTER_A >> _U8_TO_ODD4[(s >> 16) & 0xFF]) & 1) << 1
        f |= ((_FILTER_A >> _U8_TO_ODD4[(s >> 24) & 0xFF]) & 1) << 2
        f |= ((_FILTER_B >> _U8_TO_ODD4[(s >> 32) & 0xFF]) & 1) << 3
        f |= ((_FILTER_A >> _U8_TO_ODD4[(s >> 40) & 0xFF]) & 1) << 4
        return (_FILTER_C >> f) & 1

    def _byte(self, byte_in: int, encrypted: bool) -> int:
        out = 0
        for i in range(8):
            ob = self._filter()
            fb = _parity48(_LFSR_POLY & self.lfsr) ^ ((byte_in >> i) & 1) ^ (ob if encrypted else 0)
            self.lfsr = (fb << 47) | (self.lfsr >> 1)
            out |= ob << i
        return out

    def u32(self, value: int, encrypted: bool = False) -> int:
        out = 0
        for shift in (24, 16, 8, 0):
            out |= self._byte((value >> shift) & 0xFF, encrypted) << shift
        return out


def mfkey32_reader_has_key(uid: int, nt: int, nr_enc: int, ar_enc: int, key_bytes: bytes) -> bool:
    """True if (uid, nt, nr_enc, ar_enc) is consistent with the given reader key."""
    s = _Crypto1(key_bytes)
    s.u32(uid ^ nt)
    s.u32(nr_enc, True)
    ks2 = s.u32(0)
    return (ar_enc ^ ks2) == _prng_next(nt, 64)


def solve_mfkey32_records(
    records: list[dict],
    dictionary: list[bytes],
    *,
    max_pairs: int = 500,
    lang: str = "zh-CN",
) -> dict[int, bytes]:
    """Solve mfkey32 auth records per (sector, key_type) with dedup and key propagation."""
    known = list(dictionary)
    recovered: dict[int, bytes] = {}
    groups: dict[tuple[int, bool], list[dict]] = {}
    seen_tuples: set[tuple[int, bool, bytes, bytes, bytes, bytes]] = set()
    for r in records:
        tup = (r["block"], bool(r["is_key_b"]), r["uid"], r["nt"], r["nr"], r["ar"])
        if tup in seen_tuples:
            continue
        seen_tuples.add(tup)
        groups.setdefault((r["block"], bool(r["is_key_b"])), []).append(r)

    for (block, is_kb), recs in sorted(groups.items()):
        pos = mf1_block_sector(block) * 2 + (1 if is_kb else 0)
        if pos in recovered:
            continue
        key = None
        for k in known:
            if all(
                mfkey32_reader_has_key(
                    int.from_bytes(r["uid"], "big"),
                    int.from_bytes(r["nt"], "big"),
                    int.from_bytes(r["nr"], "big"),
                    int.from_bytes(r["ar"], "big"),
                    k,
                )
                for r in recs
            ):
                key = k
                break
        if key is None:
            pairs = 0
            for i in range(len(recs)):
                for j in range(i + 1, len(recs)):
                    if pairs >= max_pairs:
                        break
                    pairs += 1
                    a, b = recs[i], recs[j]
                    args = [
                        a["uid"].hex(), a["nt"].hex(), a["nr"].hex(), a["ar"].hex(),
                        b["nt"].hex(), b["nr"].hex(), b["ar"].hex(),
                    ]
                    for cand in run_mf_solver("mfkey32v2", args, timeout=60.0, lang=lang):
                        cand_bytes = bytes.fromhex(cand)
                        if all(
                            mfkey32_reader_has_key(
                                int.from_bytes(r["uid"], "big"),
                                int.from_bytes(r["nt"], "big"),
                                int.from_bytes(r["nr"], "big"),
                                int.from_bytes(r["ar"], "big"),
                                cand_bytes,
                            )
                            for r in recs
                        ):
                            key = cand_bytes
                            break
                    if key is not None:
                        break
                if key is not None or pairs >= max_pairs:
                    break
        if key is not None:
            recovered[pos] = key
            if key not in known:
                known.append(key)
    return recovered


_DEFAULT_MF1_MFR_TAIL = bytes.fromhex("0804000162636465")


def build_safe_mf1_block0(
    uid: bytes,
    atqa: bytes,
    sak: int,
    existing_block0: bytes | None = None,
) -> tuple[bytes, bool]:
    """Build a valid 16-byte MF1 Block 0 with proper BCC (4B UID) or 7B layout."""
    if len(uid) not in (4, 7):
        raise ValueError(f"Unsupported MIFARE Classic UID length for Block 0: {len(uid)}")
    atqa_norm = (atqa or b"\x04\x00")[:2].ljust(2, b"\x00")
    sak_byte = sak & 0xFF
    base = bytearray(existing_block0) if (existing_block0 and len(existing_block0) == 16) else bytearray(16)
    repaired = False

    if len(uid) == 4:
        bcc = uid[0] ^ uid[1] ^ uid[2] ^ uid[3]
        tail = bytes(base[8:16])
        if not any(tail):
            tail = _DEFAULT_MF1_MFR_TAIL
        out = uid + bytes([bcc, sak_byte]) + atqa_norm + tail
        if not existing_block0 or len(existing_block0) != 16 or existing_block0[:8] != out[:8]:
            repaired = bool(existing_block0 and len(existing_block0) == 16 and existing_block0[4] != bcc)
        return out, repaired

    # 7-byte UID: NO BCC stored in Block 0 (UID[0..6], SAK@7, ATQA@8..9)
    tail = bytes(base[10:16])
    if not any(tail):
        tail = _DEFAULT_MF1_MFR_TAIL[:6]
    out = uid + bytes([sak_byte]) + atqa_norm + tail
    if existing_block0 and len(existing_block0) == 16 and existing_block0[:10] != out[:10]:
        repaired = True
    return out, repaired


def sanitize_mf1_trailer_for_write(trailer: bytes) -> tuple[bytes, bool]:
    """Guard against corrupted access bits that permanently brick a sector trailer."""
    if not trailer or len(trailer) != 16:
        return b"\xFF" * 6 + b"\xFF\x07\x80\x69" + b"\xFF" * 6, True
    decoded = decode_access_bits(trailer[6:9])
    if not decoded.get("valid"):
        out = bytearray(trailer)
        out[6:10] = b"\xFF\x07\x80\x69"
        return bytes(out), True
    return trailer, False


class ChameleonSerial:
    def __init__(self):
        self._lock = threading.Lock()
        self.demo_active_slot = 0
        self.demo_slots = json.loads(json.dumps(DEMO_SLOTS))
        # Last known good answers, served while a long task holds the serial lock
        # (keeps the 3s status poll from piling up blocked threads).
        self._last_status: dict | None = None
        self._last_slots: dict | None = None
        self._slot_uid_cache: list[dict] | None = None
        self._slot_uid_fp: str | None = None

    def _invalidate_caches(self):
        """Drop cached snapshots after a mutation so no poll can serve stale data."""
        self._last_status = None
        self._last_slots = None
        self._slot_uid_cache = None
        self._slot_uid_fp = None

    def _open_port(self, port: str) -> int:
        fd = os.open(port, os.O_RDWR | os.O_NOCTTY | os.O_NONBLOCK)
        try:
            attrs = termios.tcgetattr(fd)
            attrs[0] = attrs[1] = attrs[3] = 0
            attrs[2] = (attrs[2] & ~termios.PARENB) | termios.CS8 | termios.CREAD | termios.CLOCAL
            attrs[4] = attrs[5] = termios.B115200
            attrs[6][termios.VMIN] = 0
            attrs[6][termios.VTIME] = 1
            termios.tcsetattr(fd, termios.TCSANOW, attrs)
            termios.tcflush(fd, termios.TCIOFLUSH)
            return fd
        except Exception:
            os.close(fd)
            raise

    @staticmethod
    def _read_exact(fd: int, n: int, timeout: float = 2.0) -> bytes:
        buf = bytearray()
        deadline = time.monotonic() + timeout
        while len(buf) < n:
            rem = deadline - time.monotonic()
            if rem <= 0:
                raise TimeoutError(f"Serial read timeout ({len(buf)}/{n} bytes)")
            r, _, _ = select.select([fd], [], [], rem)
            if not r:
                raise TimeoutError(f"Serial select timeout ({len(buf)}/{n} bytes)")
            chunk = os.read(fd, n - len(buf))
            if not chunk:
                raise EOFError("Serial port closed")
            buf.extend(chunk)
        return bytes(buf)

    def _send(self, fd: int, cmd: int, data: bytes = b"", timeout: float = 2.0):
        os.write(fd, build_frame(cmd, data))
        hdr = self._read_exact(fd, 9, timeout=timeout)
        if hdr[0] != 0x11 or hdr[1] != 0xEF:
            raise ValueError(f"Invalid frame header: {hdr.hex()}")
        rcmd, status, length = struct.unpack(">HHH", hdr[2:8])
        payload = self._read_exact(fd, length, timeout=timeout) if length else b""
        _ = self._read_exact(fd, 1, timeout=timeout)
        return rcmd, status, payload

    def run_session(self, fn):
        with self._lock:
            port = find_usb_port()
            if not port:
                return None, None
            fd = self._open_port(port)
            try:
                return port, fn(fd)
            finally:
                os.close(fd)

    def run_session_nowait(self, fn):
        """Like run_session but returns (None, None) immediately when the serial lock
        is held by a long task, instead of queueing yet another blocked thread."""
        if not self._lock.acquire(blocking=False):
            return None, None
        try:
            port = find_usb_port()
            if not port:
                return None, None
            fd = self._open_port(port)
            try:
                return port, fn(fd)
            finally:
                os.close(fd)
        finally:
            self._lock.release()

    def get_status(self, lang: str = "zh-CN"):
        t0 = time.perf_counter()

        def _query(fd):
            _, st_ver, ver = self._send(fd, CMD_GET_APP_VERSION)
            _, st_git, git = self._send(fd, CMD_GET_GIT_VERSION)
            _, st_mod, mod = self._send(fd, CMD_GET_DEVICE_MODEL)
            _, st_act, act = self._send(fd, CMD_GET_ACTIVE_SLOT)
            _, st_bat, bat = self._send(fd, CMD_GET_BATTERY_INFO)
            _, st_mode, mode = self._send(fd, CMD_GET_DEVICE_MODE)
            _, st_info, info = self._send(fd, CMD_GET_SLOT_INFO)
            _, st_en, en = self._send(fd, CMD_GET_ENABLED_SLOTS)

            app_ver = f"v{ver[0]}.{ver[1]}" if st_ver == STATUS_SUCCESS and len(ver) >= 2 else "unknown"
            git_ver = git.decode("utf-8", errors="replace").strip("\x00") if st_git == STATUS_SUCCESS else ""
            model_code = mod[0] if st_mod == STATUS_SUCCESS and len(mod) >= 1 else 0
            model_name = "ChameleonUltra" if model_code == 0 else ("ChameleonLite" if model_code == 1 else f"Model-{model_code}")
            active_slot = act[0] if st_act == STATUS_SUCCESS and len(act) >= 1 else 0
            mv, pct = (struct.unpack(">HB", bat[:3]) if st_bat == STATUS_SUCCESS and len(bat) >= 3 else (0, 0))
            device_mode = "READER" if (st_mode == STATUS_SUCCESS and len(mode) >= 1 and mode[0] == 1) else "EMULATOR"
            det_count = 0
            _, st_det, det_raw = self._send(fd, CMD_MF1_GET_DETECTION_COUNT, timeout=1.5)
            if st_det == STATUS_SUCCESS and len(det_raw) == 4:
                val = struct.unpack("!I", det_raw)[0]
                det_count = 0 if val == 0xFFFFFFFF else val
            fp_src = bytes([active_slot]) + (info if st_info == STATUS_SUCCESS else b"") + (en if st_en == STATUS_SUCCESS else b"")
            fp = hashlib.sha1(fp_src).hexdigest()[:12]
            return {
                "model": model_name,
                "model_code": model_code,
                "app_version": app_ver,
                "git_version": git_ver,
                "active_slot": active_slot,
                "battery_mv": mv,
                "battery_pct": pct,
                "device_mode": device_mode,
                "slots_fingerprint": fp,
                "detection_log_count": det_count,
            }

        demo_fp = hashlib.sha1(
            json.dumps(
                [
                    self.demo_active_slot,
                    [(s["hf_type"], s["hf_enabled"], s["hf_nick"], s["lf_type"], s["lf_enabled"], s["lf_nick"]) for s in self.demo_slots],
                ],
                sort_keys=True,
                ensure_ascii=False,
            ).encode("utf-8")
        ).hexdigest()[:12]

        try:
            port, info = self.run_session_nowait(_query)
            if port is None and self._lock.locked():
                # A long task (or a parallel query) holds the serial: serve the last
                # known state instead of stacking another blocked poll thread.
                if self._last_status:
                    return {**self._last_status, "busy": True, "rtt_ms": 0.0}
                return {
                    "connected": True, "demo_mode": False, "port": None, "busy": True,
                    "rtt_ms": 0.0, "model": "", "model_code": 0, "app_version": "",
                    "git_version": "", "active_slot": 0, "battery_mv": 0, "battery_pct": 0,
                    "device_mode": "EMULATOR", "slots_fingerprint": None, "detection_log_count": 0,
                }
            rtt_ms = round((time.perf_counter() - t0) * 1000.0, 1)
            if port and info:
                fp = info.get("slots_fingerprint")
                if self._slot_uid_fp and fp and fp != self._slot_uid_fp:
                    self._slot_uid_cache = None
                    self._slot_uid_fp = None
                payload = {
                    "connected": True,
                    "demo_mode": False,
                    "port": port,
                    "rtt_ms": rtt_ms,
                    "busy": False,
                    **info,
                }
                self._last_status = dict(payload)
                return payload
        except Exception as exc:
            return {
                "connected": False,
                "demo_mode": True,
                "port": None,
                "error": str(exc),
                "rtt_ms": 0.0,
                "model": t_msg(lang, "ChameleonUltra (演示模式)", "ChameleonUltra (Demo Mode)"),
                "model_code": 0,
                "app_version": "v2.3",
                "git_version": "v2.3.0-demo",
                "active_slot": self.demo_active_slot,
                "battery_mv": 4080,
                "battery_pct": 88,
                "device_mode": "EMULATOR",
                "slots_fingerprint": demo_fp,
                "detection_log_count": 0,
            }

        return {
            "connected": False,
            "demo_mode": True,
            "port": None,
            "rtt_ms": 0.0,
            "model": t_msg(lang, "ChameleonUltra (演示模式)", "ChameleonUltra (Demo Mode)"),
            "model_code": 0,
            "app_version": "v2.3",
            "git_version": "v2.3.0-demo",
            "active_slot": self.demo_active_slot,
            "battery_mv": 4080,
            "battery_pct": 88,
            "device_mode": "EMULATOR",
            "slots_fingerprint": demo_fp,
            "detection_log_count": 0,
        }

    def get_slots(self):
        styles = load_styles()

        def _enrich(raw_slots):
            out = []
            for s in raw_slots:
                st = styles.get(str(s["slot"]), {"icon": "card", "theme": "graphite"})
                out.append({
                    **s,
                    "icon": st.get("icon", "card"),
                    "theme": st.get("theme", "graphite"),
                    "needs_data_read": bool(st.get("needs_data_read", False)) if (s.get("hf_type", 0) != 0 and s.get("hf_enabled", False)) else False,
                    "friendly_type": friendly_card_type(s["hf_type"], s["hf_enabled"], s["lf_type"], s["lf_enabled"]),
                })
            return out

        def _query(fd):
            _, st_act, act = self._send(fd, CMD_GET_ACTIVE_SLOT)
            active_slot = act[0] if st_act == STATUS_SUCCESS and act else 0
            _, st_info, info = self._send(fd, CMD_GET_SLOT_INFO)
            _, st_en, en = self._send(fd, CMD_GET_ENABLED_SLOTS)

            slots = []
            for s in range(8):
                hf_type, lf_type = (struct.unpack(">HH", info[s * 4 : (s + 1) * 4]) if st_info == STATUS_SUCCESS and len(info) >= 32 else (0, 0))
                hf_en = bool(en[s * 2]) if st_en == STATUS_SUCCESS and len(en) >= 16 else (hf_type != 0)
                lf_en = bool(en[s * 2 + 1]) if st_en == STATUS_SUCCESS and len(en) >= 16 else (lf_type != 0)
                _, st_hn, hn = self._send(fd, CMD_GET_SLOT_TAG_NICK, bytes([s, 2]))
                _, st_ln, ln = self._send(fd, CMD_GET_SLOT_TAG_NICK, bytes([s, 1]))
                slots.append({
                    "slot": s,
                    "hf_type": hf_type,
                    "hf_name": TAG_NAMES.get(hf_type, f"HF-{hf_type}"),
                    "hf_nick": hn.decode("utf-8", errors="replace") if st_hn == STATUS_SUCCESS else "",
                    "hf_enabled": hf_en,
                    "lf_type": lf_type,
                    "lf_name": TAG_NAMES.get(lf_type, f"LF-{lf_type}"),
                    "lf_nick": ln.decode("utf-8", errors="replace") if st_ln == STATUS_SUCCESS else "",
                    "lf_enabled": lf_en,
                })
            return {"active_slot": active_slot, "slots": _enrich(slots)}

        try:
            port, res = self.run_session_nowait(_query)
        except Exception as exc:
            if self._last_slots:
                return {**self._last_slots, "busy": True, "error": str(exc)}
            return {
                "demo_mode": True,
                "busy": False,
                "active_slot": self.demo_active_slot,
                "slots": _enrich(self.demo_slots),
                "error": str(exc),
            }
        if port is None and self._lock.locked():
            # Serial busy: serve the cache; before the first successful query exists,
            # return an honest warm-up payload rather than fake demo slots.
            if self._last_slots:
                return {**self._last_slots, "busy": True}
            return {"demo_mode": False, "busy": True, "active_slot": 0, "slots": []}
        if port and res:
            payload = {"demo_mode": False, "busy": False, **res}
            self._last_slots = dict(payload)
            return payload
        return {"demo_mode": True, "busy": False, "active_slot": self.demo_active_slot, "slots": _enrich(self.demo_slots)}

    def set_active_slot(self, slot: int):
        if not 0 <= slot <= 7:
            raise ValueError("slot must be 0..7")

        def _exec(fd):
            _, st, _ = self._send(fd, CMD_SET_SLOT_ACTIVATED, bytes([slot]))
            _, st_save, _ = self._send(fd, CMD_SLOT_DATA_CONFIG_SAVE)
            return st == STATUS_SUCCESS and st_save == STATUS_SUCCESS

        port, ok = self.run_session(_exec)
        if port:
            self._invalidate_caches()
            return {"ok": bool(ok), "demo_mode": False, "active_slot": slot}
        self.demo_active_slot = slot
        return {"ok": True, "demo_mode": True, "active_slot": slot}

    def set_slot_nick(self, slot: int, sense: int, nick: str):
        if not 0 <= slot <= 7:
            raise ValueError("slot must be 0..7")
        if sense not in (1, 2):
            raise ValueError("sense must be 1 (LF) or 2 (HF)")
        encoded = nick.encode("utf-8")[:32]

        def _exec(fd):
            _, st, _ = self._send(fd, CMD_SET_SLOT_TAG_NICK, bytes([slot, sense]) + encoded)
            _, st_save, _ = self._send(fd, CMD_SLOT_DATA_CONFIG_SAVE)
            return st == STATUS_SUCCESS and st_save == STATUS_SUCCESS

        port, ok = self.run_session(_exec)
        if port:
            self._invalidate_caches()
            return {"ok": bool(ok), "demo_mode": False}
        key = "hf_nick" if sense == 2 else "lf_nick"
        self.demo_slots[slot][key] = encoded.decode("utf-8", errors="replace")
        return {"ok": True, "demo_mode": True}

    def _collect_device_slot_uids(self, fd):
        """Read all 8 slots' UIDs & nicknames from emulator Flash/RAM and restore active slot."""
        _, st_act, act = self._send(fd, CMD_GET_ACTIVE_SLOT)
        prev_slot = act[0] if st_act == STATUS_SUCCESS and act else 0
        _, st_info, info = self._send(fd, CMD_GET_SLOT_INFO)
        records = []
        try:
            for s in range(8):
                hf_type, lf_type = (
                    struct.unpack(">HH", info[s * 4 : (s + 1) * 4])
                    if st_info == STATUS_SUCCESS and len(info) >= 32
                    else (0, 0)
                )
                _, st_hn, hn = self._send(fd, CMD_GET_SLOT_TAG_NICK, bytes([s, 2]))
                _, st_ln, ln = self._send(fd, CMD_GET_SLOT_TAG_NICK, bytes([s, 1]))
                hf_nick = hn.decode("utf-8", errors="replace") if st_hn == STATUS_SUCCESS else ""
                lf_nick = ln.decode("utf-8", errors="replace") if st_ln == STATUS_SUCCESS else ""

                hf_uid = ""
                lf_uid = ""
                if hf_type != 0 or lf_type in (100, 101):
                    self._send(fd, CMD_SET_SLOT_ACTIVATED, bytes([s]))
                    if hf_type != 0:
                        _, st_ac, ac = self._send(fd, CMD_HF14A_GET_ANTI_COLL_DATA)
                        if st_ac == STATUS_SUCCESS and len(ac) >= 1:
                            uid_len = ac[0]
                            if uid_len in (4, 7, 10) and len(ac) >= 1 + uid_len:
                                hf_uid = format_uid_spaced(ac[1 : 1 + uid_len])
                    if lf_type in (100, 101):
                        _, st_lf, lf = self._send(fd, CMD_EM410X_GET_EMU_ID)
                        if st_lf == STATUS_SUCCESS and len(lf) >= 7:
                            lf_uid = format_uid_spaced(lf[2:7])

                records.append({
                    "slot": s,
                    "hf_uid": hf_uid,
                    "lf_uid": lf_uid,
                    "nick": hf_nick or lf_nick,
                    "is_empty": hf_type == 0 and lf_type == 0,
                })
        finally:
            self._send(fd, CMD_SET_SLOT_ACTIVATED, bytes([prev_slot]))
        return records

    def _get_device_slot_uids(self, fd):
        if self._slot_uid_cache is not None:
            return self._slot_uid_cache
        records = self._collect_device_slot_uids(fd)
        self._slot_uid_cache = records
        if self._last_status:
            self._slot_uid_fp = self._last_status.get("slots_fingerprint")
        return records

    @staticmethod
    def _find_duplicate_and_empty(slot_records: list[dict], is_lf: bool, uid_hex: str, lang: str = "zh-CN"):
        suggested_slot = next((rec["slot"] for rec in slot_records if rec.get("is_empty")), None)
        target_norm = normalize_uid(uid_hex)
        duplicate = None

        for rec in slot_records:
            existing_uid = rec.get("lf_uid" if is_lf else "hf_uid", "")
            if existing_uid and normalize_uid(existing_uid) == target_norm:
                duplicate = {
                    "slot": rec["slot"],
                    "nick": rec.get("nick") or t_msg(lang, f"卡槽 {rec['slot'] + 1:02d}", f"Slot {rec['slot'] + 1:02d}"),
                    "source": "device",
                }
                break

        if duplicate is None:
            key = f"{'LF' if is_lf else 'HF'}:{target_norm}"
            known = load_known_cards()
            entry = known.get(key)
            if isinstance(entry, dict):
                duplicate = {
                    "slot": entry.get("slot"),
                    "nick": entry.get("nick", ""),
                    "source": "history",
                }

        return duplicate, suggested_slot

    def import_scanned_card(
        self,
        slot: int,
        freq: str,
        uid_hex: str,
        atqa: str,
        sak: str,
        nick: str,
        icon: str,
        theme: str,
        sector_keys: list[str] | None = None,
        use_factory_keys: bool = False,
        defer_decrypt: bool = False,
        lang: str = "zh-CN",
    ):
        if not 0 <= slot <= 7:
            raise ValueError("slot must be 0..7")
        uid_bytes = bytes.fromhex(normalize_uid(uid_hex))
        formatted_uid = format_uid_spaced(uid_bytes)
        clean_nick = (nick or t_msg(lang, "新卡片", "New Card")).strip().encode("utf-8")[:32]
        nick_str = clean_nick.decode("utf-8", errors="replace")
        is_lf = "LF" in freq.upper() or "125" in freq
        keys = parse_user_keys(sector_keys, bool(use_factory_keys), lang=lang)

        def _exec(fd):
            unlocked_sectors = 0
            sector_dumps: dict[int, bytes] = {}
            detection_enabled = False
            needs_decrypt = False
            if not is_lf:
                if len(uid_bytes) not in (4, 7, 10):
                    raise ValueError("HF UID must be 4, 7, or 10 bytes")
                sak_byte = int(sak or "08", 16) & 0xFF
                tag_type = {0x09: 1000, 0x08: 1001, 0x01: 1001, 0x10: 1002, 0x18: 1003}.get(sak_byte, 1100)

                # Optional legacy known-key / factory-default sector read (kept in RAM only)
                if tag_type == 1001 and keys and not defer_decrypt:
                    _, st_mode, mode_raw = self._send(fd, CMD_GET_DEVICE_MODE)
                    prev_mode = mode_raw[0] if st_mode == STATUS_SUCCESS and mode_raw else 0
                    try:
                        if prev_mode != 1:
                            self._send(fd, CMD_CHANGE_MODE, bytes([1]))
                        for sec in range(16):
                            base_blk = sec * 4
                            matched_key = None
                            matched_type = None
                            b0 = None
                            for k in keys:
                                for kt in (PICC_AUTHENT1A, PICC_AUTHENT1B):
                                    _, st_rd, blk_data = self._send(
                                        fd,
                                        CMD_MF1_READ_ONE_BLOCK,
                                        struct.pack("BB", kt, base_blk) + k,
                                        timeout=1.5,
                                    )
                                    if st_rd == STATUS_HF_TAG_OK and len(blk_data) == 16:
                                        matched_key = k
                                        matched_type = kt
                                        b0 = blk_data
                                        break
                                if matched_key is not None:
                                    break
                            if matched_key is not None and b0 is not None:
                                sec_buf = bytearray(b0)
                                ok_all = True
                                for off in range(1, 4):
                                    _, st_rd, blk_data = self._send(
                                        fd,
                                        CMD_MF1_READ_ONE_BLOCK,
                                        struct.pack("BB", matched_type, base_blk + off) + matched_key,
                                        timeout=1.5,
                                    )
                                    if st_rd == STATUS_HF_TAG_OK and len(blk_data) == 16:
                                        if off == 3:
                                            trailer = bytearray(blk_data)
                                            if matched_type == PICC_AUTHENT1A:
                                                trailer[0:6] = matched_key
                                            else:
                                                trailer[10:16] = matched_key
                                            sec_buf.extend(trailer)
                                        else:
                                            sec_buf.extend(blk_data)
                                    else:
                                        ok_all = False
                                        break
                                if ok_all and len(sec_buf) == 64:
                                    sector_dumps[sec] = bytes(sec_buf)
                    finally:
                        self._send(fd, CMD_CHANGE_MODE, bytes([0]))
                    unlocked_sectors = len(sector_dumps)

                self._send(fd, CMD_CHANGE_MODE, bytes([0]))
                atqa_bytes = bytes.fromhex((atqa or "0400").replace(" ", ""))[:2].ljust(2, b"\x00")
                anti_coll = bytes([len(uid_bytes)]) + uid_bytes + atqa_bytes + bytes([sak_byte, 0])
                self._send(fd, CMD_SET_SLOT_TAG_TYPE, struct.pack(">BH", slot, tag_type))
                self._send(fd, CMD_SET_SLOT_DATA_DEFAULT, struct.pack(">BH", slot, tag_type))
                self._send(fd, CMD_SET_SLOT_ENABLE, bytes([slot, 2, 1]))
                self._send(fd, CMD_SET_SLOT_ACTIVATED, bytes([slot]))
                self._send(fd, CMD_HF14A_SET_ANTI_COLL_DATA, anti_coll)
                for sec, sec_bytes in sector_dumps.items():
                    self._send(fd, CMD_MF1_WRITE_EMU_BLOCK_DATA, bytes([sec * 4]) + sec_bytes)

                write_nick = clean_nick
                if defer_decrypt and tag_type in MF1_TYPES:
                    self._send(fd, CMD_MF1_SET_DETECTION_ENABLE, bytes([1]))
                    detection_enabled = True
                    needs_decrypt = True
                    base = re.sub(r"[~?]$", "", nick_str).strip() or f"HF-{uid_bytes.hex().upper()}"
                    base_safe = base.encode("utf-8")[:31].decode("utf-8", errors="ignore").encode("utf-8")
                    write_nick = base_safe + b"?"
                self._send(fd, CMD_SET_SLOT_TAG_NICK, bytes([slot, 2]) + write_nick)
                total_sec = mf1_sector_count(tag_type)
            else:
                self._send(fd, CMD_CHANGE_MODE, bytes([0]))
                if len(uid_bytes) != 5:
                    raise ValueError("LF EM410X ID must be 5 bytes")
                self._send(fd, CMD_SET_SLOT_TAG_TYPE, struct.pack(">BH", slot, 100))
                self._send(fd, CMD_SET_SLOT_DATA_DEFAULT, struct.pack(">BH", slot, 100))
                self._send(fd, CMD_SET_SLOT_ENABLE, bytes([slot, 1, 1]))
                self._send(fd, CMD_SET_SLOT_ACTIVATED, bytes([slot]))
                self._send(fd, CMD_EM410X_SET_EMU_ID, uid_bytes)
                self._send(fd, CMD_SET_SLOT_TAG_NICK, bytes([slot, 1]) + clean_nick)
                total_sec = 0
            _, st_save, _ = self._send(fd, CMD_SLOT_DATA_CONFIG_SAVE)
            return {
                "ok": st_save == STATUS_SUCCESS,
                "unlocked_sectors": unlocked_sectors,
                "locked_sectors": (total_sec - unlocked_sectors) if (not is_lf and total_sec > 0) else 0,
                "detection_enabled": detection_enabled,
                "needs_decrypt": needs_decrypt,
            }

        styles = load_styles()
        styles[str(slot)] = {"icon": (icon or "card")[:16], "theme": theme or "graphite", "needs_data_read": False}
        save_styles(styles)

        port, res = self.run_session(_exec)
        if port:
            self._invalidate_caches()
            known = load_known_cards()
            known[f"{'LF' if is_lf else 'HF'}:{normalize_uid(uid_hex)}"] = {
                "slot": slot,
                "nick": nick_str,
                "uid_hex": formatted_uid,
                "freq": freq,
                "updated_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
            }
            save_known_cards(known)
            return {
                "ok": bool(res and res.get("ok")),
                "demo_mode": False,
                "slot": slot,
                "unlocked_sectors": res.get("unlocked_sectors", 0) if res else 0,
                "locked_sectors": res.get("locked_sectors", 0) if res else 0,
                "detection_enabled": bool(res.get("detection_enabled", False)) if res else False,
                "needs_decrypt": bool(res.get("needs_decrypt", False)) if res else False,
            }

        unlocked_sectors = 0
        locked_sectors = 0
        if is_lf:
            self.demo_slots[slot].update({
                "lf_type": 100, "lf_name": TAG_NAMES[100], "lf_nick": nick_str, "lf_enabled": True, "lf_uid": formatted_uid,
            })
        else:
            sak_byte = int(sak or "08", 16) & 0xFF
            tag_type = 1001 if sak_byte == 0x08 else 1100
            self.demo_slots[slot].update({
                "hf_type": tag_type, "hf_name": TAG_NAMES[tag_type], "hf_nick": nick_str, "hf_enabled": True, "hf_uid": formatted_uid,
            })
            if tag_type == 1001:
                if keys:
                    unlocked_sectors = 2 if bytes.fromhex("FFFFFFFFFFFF") in keys else 0
                locked_sectors = 16 - unlocked_sectors
        self.demo_active_slot = slot

        known = load_known_cards()
        known[f"{'LF' if is_lf else 'HF'}:{normalize_uid(uid_hex)}"] = {
            "slot": slot,
            "nick": nick_str,
            "uid_hex": formatted_uid,
            "freq": freq,
            "updated_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        }
        save_known_cards(known)

        return {
            "ok": True,
            "demo_mode": True,
            "slot": slot,
            "unlocked_sectors": unlocked_sectors,
            "locked_sectors": locked_sectors,
        }

    # ------------------------------------------------------------------
    # MIFARE Classic key completion (device collects nonces / checks keys,
    # this Mac runs the official solvers; nothing is persisted to disk).
    # ------------------------------------------------------------------

    @staticmethod
    def _key_blank(key: bytes) -> bool:
        return not any(key) or all(b == 0xFF for b in key)

    @staticmethod
    def _sak_sectors(sak: int):
        return {0x09: 5, 0x08: 16, 0x10: 32, 0x18: 40, 0x01: 16}.get(sak)

    def _active_uid(self, fd) -> bytes | None:
        _, st, ac = self._send(fd, CMD_HF14A_GET_ANTI_COLL_DATA, timeout=3.0)
        if st != STATUS_SUCCESS or len(ac) < 1:
            return None
        uid_len = ac[0]
        if uid_len not in (4, 7, 10) or len(ac) < 1 + uid_len:
            return None
        return ac[1 : 1 + uid_len]

    def _get_device_capabilities(self, fd) -> set[int]:
        _, st, raw = self._send(fd, CMD_GET_DEVICE_CAPABILITIES, timeout=2.0)
        if st != STATUS_SUCCESS or len(raw) < 2:
            return set()
        return {struct.unpack(">H", raw[i : i + 2])[0] for i in range(0, len(raw) - 1, 2)}

    def _read_slot_trailers(self, fd, sectors: int) -> dict[int, bytes]:
        trailers = {}
        total_blocks = 20 if sectors <= 5 else (64 if sectors <= 16 else (128 if sectors <= 32 else 256))
        full_blocks: dict[int, bytes] = {}
        batch_ok = True
        for start in range(0, total_blocks, 32):
            cnt = min(32, total_blocks - start)
            _, st, raw = self._send(fd, CMD_MF1_READ_EMU_BLOCK_DATA, bytes([start, cnt]), timeout=4.0)
            if st != STATUS_SUCCESS or len(raw) != cnt * 16:
                batch_ok = False
                break
            for i in range(cnt):
                full_blocks[start + i] = raw[i * 16 : (i + 1) * 16]
        if batch_ok:
            for sec in range(sectors):
                tblock = mf1_trailer_block(sec)
                if tblock in full_blocks:
                    trailers[sec] = full_blocks[tblock]
            return trailers
        for sec in range(sectors):
            tblock = mf1_trailer_block(sec)
            _, st, raw = self._send(fd, CMD_MF1_READ_EMU_BLOCK_DATA, bytes([tblock, 1]), timeout=3.0)
            if st == STATUS_SUCCESS and len(raw) == 16:
                trailers[sec] = raw
        return trailers

    def _write_slot_blocks_batched(self, fd, entries: list[tuple[int, bytes]]) -> None:
        ordered = sorted(entries, key=lambda x: x[0])
        i = 0
        while i < len(ordered):
            start_blk, first_data = ordered[i]
            buf = bytearray(first_data)
            cnt = 1
            j = i + 1
            while j < len(ordered) and ordered[j][0] == start_blk + cnt and cnt < 16:
                buf.extend(ordered[j][1])
                cnt += 1
                j += 1
            self._send(fd, CMD_MF1_WRITE_EMU_BLOCK_DATA, bytes([start_blk]) + bytes(buf), timeout=5.0)
            i = j

    def _build_dict(
        self,
        fd,
        slot: int,
        sectors_slot: int,
        user_keys: list[bytes],
        use_factory: bool = True,
        existing: dict[int, bytes] | None = None,
        dict_tier: str | None = None,
        custom_dic_keys: list[str] | None = None,
    ) -> list[bytes]:
        """Tiered public keys + user/custom keys + non-blank keys harvested from device slots."""
        max_dict_keys = 2000
        if dict_tier is None:
            tier = "fast" if use_factory else "none"
        else:
            tier = str(dict_tier).strip().lower()
            if tier not in ("none", "fast", "extended"):
                raise ValueError(f"Invalid dict_tier: {dict_tier}")

        keys: list[bytes] = []
        seen: set[bytes] = set()

        def add(key: bytes, *, allow_blank: bool):
            if not key or len(key) != 6:
                return
            if not allow_blank and self._key_blank(key):
                return
            if key in seen or len(keys) >= max_dict_keys:
                return
            seen.add(key)
            keys.append(key)

        for k in user_keys or ():
            add(k, allow_blank=True)

        if tier == "fast":
            for k in FAST_PUBLIC_KEYS:
                add(bytes.fromhex(k), allow_blank=True)
        elif tier == "extended":
            for k in EXTENDED_PUBLIC_KEYS:
                add(bytes.fromhex(k), allow_blank=True)

        if custom_dic_keys:
            for item in custom_dic_keys:
                if isinstance(item, (bytes, bytearray)):
                    add(bytes(item), allow_blank=True)
                else:
                    cleaned = re.sub(r"[\s:-]+", "", str(item or "")).upper()
                    if re.fullmatch(r"[0-9A-F]{12}", cleaned):
                        add(bytes.fromhex(cleaned), allow_blank=True)

        for trailer in (existing or {}).values():
            add(trailer[0:6], allow_blank=False)
            add(trailer[10:16], allow_blank=False)

        # Harvest: keys that open one slot usually open the others (same building).
        if len(keys) < max_dict_keys:
            _, st_info, info = self._send(fd, CMD_GET_SLOT_INFO)
            if st_info == STATUS_SUCCESS and len(info) >= 32:
                try:
                    for s in range(8):
                        if s == slot or len(keys) >= max_dict_keys:
                            continue
                        t = struct.unpack(">HH", info[s * 4 : (s + 1) * 4])[0]
                        if t not in MF1_TYPES:
                            continue
                        self._send(fd, CMD_SET_SLOT_ACTIVATED, bytes([s]))
                        for trailer in self._read_slot_trailers(fd, mf1_sector_count(t)).values():
                            add(trailer[0:6], allow_blank=False)
                            add(trailer[10:16], allow_blank=False)
                finally:
                    self._send(fd, CMD_SET_SLOT_ACTIVATED, bytes([slot]))
        return keys

    def _check_keys_of_sectors(
        self,
        fd,
        sectors: int,
        keys: list[bytes],
        lang: str = "zh-CN",
        show_progress: bool = True,
    ) -> dict[int, bytes]:
        """Multi-batch key check on the real card (80 keys/frame). Returns {sector*2+key_index: key_bytes}."""
        if not keys or sectors <= 0:
            return {}
        total_pairs = min(sectors * 2, 80)
        found: dict[int, bytes] = {}
        total_batches = (len(keys) + 79) // 80
        base_mask = mf1_skip_mask(sectors)

        for batch_idx, start in enumerate(range(0, len(keys), 80), 1):
            if all(p in found for p in range(total_pairs)):
                break
            batch = keys[start : start + 80]
            if show_progress:
                self._progress(
                    f"字典比对第 {batch_idx}/{total_batches} 批（{len(batch)} 把密钥，已解 {len(found)}/{total_pairs}）",
                    f"Dictionary batch {batch_idx}/{total_batches} ({len(batch)} keys, {len(found)}/{total_pairs} found)",
                    lang=lang,
                )
            mask_arr = bytearray(base_mask)
            for p in found:
                if 0 <= p < 80:
                    mask_arr[p // 8] |= 1 << (7 - p % 8)
            mask = bytes(mask_arr)
            payload = mask + b"".join(batch)
            bits = 80 - bin(int.from_bytes(mask, "big")).count("1")
            _, st, resp = self._send(
                fd,
                CMD_MF1_CHECK_KEYS_OF_SECTORS,
                payload,
                timeout=2.0 + (bits + 1) * len(batch) * 0.15,
            )
            if st != STATUS_HF_TAG_OK or len(resp) != 490:
                break
            for k_i, bit in enumerate("".join(f"{b:08b}" for b in resp[0:10])):
                if bit == "1" and k_i < total_pairs and k_i not in found:
                    found[k_i] = resp[10 + 6 * k_i : 16 + 6 * k_i]
            if all(p in found for p in range(total_pairs)):
                break
        return found

    def _auth_key(self, fd, block: int, ktype: int, key: bytes) -> bool:
        _, st, _ = self._send(fd, CMD_MF1_AUTH_ONE_KEY_BLOCK,
                              struct.pack("!BB6s", ktype, block, key), timeout=2.0)
        return st == STATUS_HF_TAG_OK

    def _read_block(self, fd, block: int, ktype: int, key: bytes) -> bytes | None:
        _, st, raw = self._send(fd, CMD_MF1_READ_ONE_BLOCK,
                                struct.pack("!BB6s", ktype, block, key), timeout=3.0)
        return raw if st == STATUS_HF_TAG_OK and len(raw) == 16 else None

    def _hf14a_raw(
        self,
        fd,
        data: bytes,
        *,
        bitlen: int | None = None,
        activate_rf: bool = False,
        wait_resp: bool = True,
        append_crc: bool = False,
        auto_select: bool = False,
        keep_rf: bool = True,
        check_resp_crc: bool = False,
        timeout_ms: int = 100,
    ) -> tuple[int, bytes]:
        opts = (
            ((1 if activate_rf else 0) << 7)
            | ((1 if wait_resp else 0) << 6)
            | ((1 if append_crc else 0) << 5)
            | ((1 if auto_select else 0) << 4)
            | ((1 if keep_rf else 0) << 3)
            | ((1 if check_resp_crc else 0) << 2)
        )
        blen = bitlen if bitlen is not None else len(data) * 8
        payload = struct.pack("!BHH", opts, timeout_ms, blen) + data
        _, st, resp = self._send(fd, CMD_HF14A_RAW, payload, timeout=(timeout_ms / 1000.0) + 1.5)
        return st, resp

    def _gen1a_unlock(self, fd) -> bool:
        st1, r1 = self._hf14a_raw(fd, b"\x40", bitlen=7, activate_rf=True, wait_resp=True, keep_rf=True)
        if st1 != STATUS_HF_TAG_OK or r1 != b"\x0a":
            return False
        st2, r2 = self._hf14a_raw(fd, b"\x43", bitlen=8, activate_rf=False, wait_resp=True, keep_rf=True)
        return st2 == STATUS_HF_TAG_OK and r2 == b"\x0a"

    def _gen1a_write_block(self, fd, block: int, block_data: bytes) -> bool:
        st1, r1 = self._hf14a_raw(fd, bytes([0xA0, block]), append_crc=True, wait_resp=True, keep_rf=True)
        if st1 != STATUS_HF_TAG_OK or r1 != b"\x0a":
            return False
        st2, r2 = self._hf14a_raw(fd, block_data, append_crc=True, wait_resp=True, keep_rf=True)
        return st2 == STATUS_HF_TAG_OK and r2 == b"\x0a"

    def _mf1_write_one_block(self, fd, block: int, ktype: int, key: bytes, block_data: bytes) -> bool:
        _, st, _ = self._send(
            fd,
            CMD_MF1_WRITE_ONE_BLOCK,
            struct.pack("!BB6s16s", ktype, block, key, block_data),
            timeout=2.5,
        )
        return st == STATUS_HF_TAG_OK

    def _prng_type(self, fd):
        _, st, raw = self._send(fd, CMD_MF1_DETECT_PRNG, timeout=8.0)
        return raw[0] if st == STATUS_HF_TAG_OK and raw else None

    def _nt_dist(self, fd, kblock: int, ktype: int, key: bytes):
        _, st, raw = self._send(fd, CMD_MF1_DETECT_NT_DIST,
                                struct.pack("!BB6s", ktype, kblock, key), timeout=12.0)
        if st == STATUS_HF_TAG_OK and len(raw) == 8:
            uid, dist = struct.unpack("!II", raw)
            return uid, dist
        return None

    def _nested_samples(self, fd, kblock, ktype, key, tblock, ttype):
        _, st, raw = self._send(fd, CMD_MF1_NESTED_ACQUIRE,
                                struct.pack("!BB6sBB", ktype, kblock, key, ttype, tblock), timeout=15.0)
        if st != STATUS_HF_TAG_OK:
            return []
        return list(struct.iter_unpack("!IIB", raw))

    def _static_samples(self, fd, kblock, ktype, key, tblock, ttype):
        _, st, raw = self._send(fd, CMD_MF1_STATIC_NESTED_ACQUIRE,
                                struct.pack("!BB6sBB", ktype, kblock, key, ttype, tblock), timeout=15.0)
        if st != STATUS_HF_TAG_OK or len(raw) < 20:
            return None, []
        return struct.unpack("!I", raw[0:4])[0], list(struct.iter_unpack("!II", raw[4:]))

    def _darkside_round(self, fd, first_recover: int):
        _, st, raw = self._send(fd, CMD_MF1_DARKSIDE_ACQUIRE,
                                struct.pack("!BBBB", PICC_AUTHENT1A, 3, first_recover, 30), timeout=330.0)
        if st != STATUS_HF_TAG_OK or not raw:
            return None, None
        if len(raw) == 1:
            return raw[0], None
        status, uid, nt1, par, ks1, nr, ar = struct.unpack("!BIIQQII", raw)
        return status, {"uid": uid, "nt1": nt1, "par": par, "ks1": ks1, "nr": nr, "ar": ar}

    def _darkside_attack(self, fd, max_rounds: int = 3, lang: str = "zh-CN"):
        samples = []
        first = 1
        for i in range(max_rounds + 1):
            status, obj = self._darkside_round(fd, first)
            first = 0
            if status != 0 or obj is None:
                print(f"[complete] darkside round {i}: status={status}", flush=True)
                break
            if obj["par"] != 0:  # NXP tag workaround, as in the official CLI
                samples.clear()
            samples.append(obj)
            args = [str(obj["uid"])]
            for s in samples:
                args += [str(s["nt1"]), str(s["ks1"]), str(s["par"]), str(s["nr"]), str(s["ar"])]
            for cand in run_mf_solver("darkside", args, timeout=120.0, lang=lang):
                if self._auth_key(fd, 3, PICC_AUTHENT1A, bytes.fromhex(cand)):
                    return cand.upper()
        return None

    def _solve_nested(self, fd, kblock, ktype, kkey, tblock, ttype, prng, lang: str = "zh-CN"):
        """One missing key: acquire nonce material on the device, solve on this Mac."""
        for _attempt in range(2):  # second round uses fresh samples
            if prng == 0:  # static nested (fixed-nonce card)
                uid, samples = self._static_samples(fd, kblock, ktype, kkey, tblock, ttype)
                if not samples:
                    continue
                if len(samples) >= 2 and len(set(samples)) == 1:
                    raise _StaticZeroDistError()
                args = [str(uid), str(ttype)]
                for nt, enc in samples:
                    args += [str(nt), str(enc)]
                tool = "staticnested"
            elif prng == 1:  # weak PRNG
                dist = self._nt_dist(fd, kblock, ktype, kkey)
                if dist is None:
                    return None
                duid, d = dist
                samples = self._nested_samples(fd, kblock, ktype, kkey, tblock, ttype)
                if len(samples) < 2:
                    continue
                args = [str(duid), str(d)]
                for nt, enc, par in samples:
                    args += [str(nt), str(enc), str(par)]
                tool = "nested"
            else:  # hard PRNG: no host solver in this build
                return None
            for cand in run_mf_solver(tool, args, timeout=180.0, lang=lang):
                if self._auth_key(fd, tblock, ttype, bytes.fromhex(cand)):
                    return cand.upper()
        return None

    def _check_keys_on_block(self, fd, block: int, key_type: int, keys: list[bytes]) -> bytes | None:
        """Check up to 83 candidate keys per firmware call against one block (CMD 2015)."""
        for off in range(0, len(keys), 83):
            batch = keys[off : off + 83]
            if not batch:
                continue
            payload = struct.pack("!BBB", block, key_type, len(batch)) + b"".join(batch)
            _, st, raw = self._send(fd, CMD_MF1_CHECK_KEYS_ON_BLOCK, payload, timeout=12.0)
            if st == STATUS_HF_TAG_OK and len(raw) == 7 and raw[0] == 1:
                return raw[1:7]
        return None

    def _rf08s_acquire_all(self, fd, sectors: int) -> tuple[int, list[dict]] | None:
        """Probe known FM11RF08S backdoor keys (starting_sector=0) and acquire per-sector nonces."""
        acq_sectors = max(1, min(sectors, 36))  # 4 + 36*14 = 508B <= 512B frame limit
        for bkey in RF08S_BACKDOOR_KEYS:
            # Fast 1-sector probe avoids long acquisition stalls on non-RF08S tags.
            _, st_probe, raw_probe = self._send(
                fd, CMD_MF1_ENC_NESTED_ACQUIRE, struct.pack("!6sBB", bkey, 1, 0), timeout=5.0
            )
            if st_probe != STATUS_HF_TAG_OK or len(raw_probe) < 18:
                continue
            raw_full = raw_probe
            if acq_sectors > 1:
                _, st_full, raw_acq = self._send(
                    fd, CMD_MF1_ENC_NESTED_ACQUIRE, struct.pack("!6sBB", bkey, acq_sectors, 0), timeout=30.0
                )
                if st_full == STATUS_HF_TAG_OK and len(raw_acq) >= 18:
                    raw_full = raw_acq
            uid_u32 = struct.unpack("!I", raw_full[:4])[0]
            entries = []
            off = 4
            while off + 14 <= len(raw_full):
                nt_a_hi = struct.unpack("!H", raw_full[off : off + 2])[0]
                par_a = raw_full[off + 2] & 0x0F
                nt_enc_a = struct.unpack("!I", raw_full[off + 3 : off + 7])[0]
                nt_b_hi = struct.unpack("!H", raw_full[off + 7 : off + 9])[0]
                par_b = raw_full[off + 9] & 0x0F
                nt_enc_b = struct.unpack("!I", raw_full[off + 10 : off + 14])[0]
                entries.append({
                    "sector": len(entries),
                    "nt_a": reconstruct_rf08s_nt(nt_a_hi),
                    "par_a": par_a,
                    "nt_enc_a": nt_enc_a,
                    "nt_b": reconstruct_rf08s_nt(nt_b_hi),
                    "par_b": par_b,
                    "nt_enc_b": nt_enc_b,
                })
                off += 14
            if entries:
                return uid_u32, entries
        return None

    def _rf08s_attack(
        self, fd, sectors: int, found: dict[int, bytes], caps: set[int], lang: str = "zh-CN"
    ) -> bool:
        """Recover keys via FM11RF08S backdoor (IACR 2024/1275) + 2015 on-device verification."""
        if caps and (CMD_MF1_ENC_NESTED_ACQUIRE not in caps or CMD_MF1_CHECK_KEYS_ON_BLOCK not in caps):
            return False
        self._progress(
            "探测 FM11RF08S 后门机制…",
            "Probing FM11RF08S backdoor…",
            lang=lang,
        )
        acquired = self._rf08s_acquire_all(fd, sectors)
        if not acquired:
            return False
        uid_u32, entries = acquired
        uid_hex = f"{uid_u32:08x}"
        recovered_any = False

        # Precompute filtered B candidates so sectors with smallest search space solve first.
        pending = []
        for entry in entries:
            sec = entry["sector"]
            if found.get(sec * 2) is not None and found.get(sec * 2 + 1) is not None:
                continue
            if entry["nt_a"] == entry["nt_b"]:
                continue
            cands_b = run_mf_solver(
                "rf08s",
                [
                    "filter",
                    uid_hex,
                    f"{entry['nt_a']:08x}",
                    f"{entry['nt_enc_a']:08x}",
                    f"{entry['par_a']:x}",
                    f"{entry['nt_b']:08x}",
                    f"{entry['nt_enc_b']:08x}",
                    f"{entry['par_b']:x}",
                    "b",
                ],
                timeout=60.0,
                lang=lang,
            )
            pending.append((len(cands_b), entry, cands_b))
        pending.sort(key=lambda item: item[0])

        for idx, (_cnt, entry, cands_b) in enumerate(pending):
            sec = entry["sector"]
            if found.get(sec * 2) is not None and found.get(sec * 2 + 1) is not None:
                continue
            tblock = mf1_trailer_block(sec)
            self._progress(
                f"FM11RF08S 后门解扇区 S{sec:02d}（{idx + 1}/{len(pending)}）",
                f"FM11RF08S backdoor sector S{sec:02d} ({idx + 1}/{len(pending)})",
                lang=lang,
            )

            kb = found.get(sec * 2 + 1)
            ka = found.get(sec * 2)
            if kb is None and cands_b:
                kb_hit = self._check_keys_on_block(
                    fd, tblock, PICC_AUTHENT1B, [bytes.fromhex(k) for k in cands_b]
                )
                if kb_hit is not None:
                    kb = kb_hit
                    found[sec * 2 + 1] = kb_hit
                    recovered_any = True
                    found.update(self._check_keys_of_sectors(fd, sectors, [kb_hit], lang=lang, show_progress=False))

            if ka is None:
                cands_a: list[str] = []
                if kb is not None:
                    cands_a = run_mf_solver(
                        "rf08s",
                        [
                            "onekey",
                            uid_hex,
                            f"{entry['nt_b']:08x}",
                            kb.hex(),
                            f"{entry['nt_a']:08x}",
                            f"{entry['nt_enc_a']:08x}",
                            f"{entry['par_a']:x}",
                        ],
                        timeout=30.0,
                        lang=lang,
                    )
                if not cands_a:
                    cands_a = run_mf_solver(
                        "rf08s",
                        [
                            "filter",
                            uid_hex,
                            f"{entry['nt_a']:08x}",
                            f"{entry['nt_enc_a']:08x}",
                            f"{entry['par_a']:x}",
                            f"{entry['nt_b']:08x}",
                            f"{entry['nt_enc_b']:08x}",
                            f"{entry['par_b']:x}",
                            "a",
                        ],
                        timeout=60.0,
                        lang=lang,
                    )
                if cands_a:
                    ka_hit = self._check_keys_on_block(
                        fd, tblock, PICC_AUTHENT1A, [bytes.fromhex(k) for k in cands_a]
                    )
                    if ka_hit is not None:
                        found[sec * 2] = ka_hit
                        recovered_any = True
                        found.update(self._check_keys_of_sectors(fd, sectors, [ka_hit], lang=lang, show_progress=False))

        return recovered_any

    def _hardnested_acquire(
        self,
        fd,
        uid: bytes,
        kblock: int,
        ktype: int,
        kkey: bytes,
        tblock: int,
        ttype: int,
        lang: str = "zh-CN",
        max_attempts: int = 3,
        max_runs: int = 80,
    ) -> bytes | None:
        """Acquire HardNested nonces until all 256 MSBs & a valid parity sum are observed."""
        uid4 = _uid4_for_hardnested(uid)
        header = uid4 + struct.pack("!BB", tblock, 0 if ttype == PICC_AUTHENT1A else 1)

        for attempt in range(max_attempts):
            slow = 1 if attempt >= 2 else 0
            raw_buf = bytearray()
            seen_msbs = [False] * 256
            unique_msb_count = 0
            msb_parity_sum = 0

            for run_idx in range(1, max_runs + 1):
                payload = struct.pack("!BBB6sBB", slow, ktype, kblock, kkey, ttype, tblock)
                _, st, chunk = self._send(fd, CMD_MF1_HARDNESTED_ACQUIRE, payload, timeout=30.0)
                if st != STATUS_HF_TAG_OK or len(chunk) < 9:
                    if st in (0x01, 0x02, 0x03):  # tag lost / auth error
                        break
                    continue

                usable_len = (len(chunk) // 9) * 9
                raw_buf.extend(chunk[:usable_len])
                for off in range(0, usable_len, 9):
                    nt1, nt2, par_packed = struct.unpack_from("!IIB", chunk, off)
                    par1 = (par_packed >> 4) & 0x0F
                    par2 = par_packed & 0x0F
                    for nt_val, par_val in ((nt1, par1), (nt2, par2)):
                        msb = (nt_val >> 24) & 0xFF
                        if not seen_msbs[msb]:
                            seen_msbs[msb] = True
                            unique_msb_count += 1
                            msb_parity_sum += hardnested_msb_parity_bit(nt_val, par_val)

                self._progress(
                    f"HardNested 采集随机数（{unique_msb_count}/256 MSB，第 {run_idx} 轮）",
                    f"HardNested collecting nonces ({unique_msb_count}/256 MSBs, run {run_idx})",
                    lang=lang,
                )
                if unique_msb_count == 256:
                    if msb_parity_sum in HARDNESTED_VALID_SUMS:
                        return header + bytes(raw_buf)
                    break  # Invalid parity sum; retry fresh nonce pool.
        return None

    def _solve_hardnested(
        self, fd, uid: bytes, kblock: int, ktype: int, kkey: bytes, tblock: int, ttype: int, lang: str = "zh-CN"
    ) -> str | None:
        """Collect HardNested nonces on device and run multi-core native hardnested solver."""
        exe = BIN_DIR / "hardnested"
        if not exe.exists():
            tool = STUDIO_DIR / "tools" / "build_solvers.sh"
            if tool.exists():
                subprocess.run(["bash", str(tool)], capture_output=True, timeout=120)
        if not exe.exists():
            return None

        blob = self._hardnested_acquire(fd, uid, kblock, ktype, kkey, tblock, ttype, lang=lang)
        if not blob:
            return None

        tsec = mf1_block_sector(tblock)
        kt_label = "A" if ttype == PICC_AUTHENT1A else "B"
        self._progress(
            f"HardNested 多核求解 S{tsec:02d} Key{kt_label}（约 5–60 秒）",
            f"HardNested multi-core solving S{tsec:02d} Key{kt_label} (5–60s)",
            lang=lang,
        )

        # hardnested_main.c creates "temp_nonces.txt" in CWD: isolate inside TemporaryDirectory.
        with tempfile.TemporaryDirectory(prefix="cu_hardnested_") as tmpdir:
            nonce_path = pathlib.Path(tmpdir) / "nonces.bin"
            nonce_path.write_bytes(blob)
            proc = subprocess.run(
                [str(exe), str(nonce_path)],
                cwd=tmpdir,
                capture_output=True,
                text=True,
                timeout=300.0,
            )

        for cand in re.findall(r"Key found:\s*([a-fA-F0-9]{12})", proc.stdout):
            if self._auth_key(fd, tblock, ttype, bytes.fromhex(cand)):
                return cand.upper()
        return None

    def _fetch_detection_logs(self, fd, count: int) -> list[dict]:
        records = []
        index = 0
        while index < count:
            _, st, resp = self._send(fd, CMD_MF1_GET_DETECTION_LOG, struct.pack("!I", index), timeout=5.0)
            if st != STATUS_SUCCESS:
                break
            n = len(resp) // 18
            if n == 0:
                break
            for i in range(n):
                block, bits, ruid, nt, nr, ar = struct.unpack_from("!BB4s4s4s4s", resp, i * 18)
                records.append({"block": block, "is_key_b": bool(bits & 1),
                                "uid": ruid, "nt": nt, "nr": nr, "ar": ar})
            index += n
        return records

    def _patch_slot_trailers(self, fd, sectors: int, existing: dict[int, bytes],
                             keys_by_pos: dict[int, bytes]) -> int:
        """Write recovered keys into the slot's trailers, keeping everything else."""
        patched = 0
        for sec in range(sectors):
            ka = keys_by_pos.get(sec * 2)
            kb = keys_by_pos.get(sec * 2 + 1)
            if ka is None and kb is None:
                continue
            arr = bytearray(existing.get(sec) or b"\xFF" * 6 + b"\xFF\x07\x80\x69" + b"\xFF" * 6)
            if ka is not None:
                arr[0:6] = ka
            if kb is not None:
                arr[10:16] = kb
            tblock = mf1_trailer_block(sec)
            _, st, _ = self._send(fd, CMD_MF1_WRITE_EMU_BLOCK_DATA, bytes([tblock]) + bytes(arr), timeout=5.0)
            if st == STATUS_SUCCESS:
                patched += 1
        return patched

    def _finish_slot(self, fd, slot: int, uid: bytes, complete: bool, any_keys: bool):
        """Detection switch, nickname marker and flash save. Emulator mode, slot active."""
        if complete:
            self._send(fd, CMD_MF1_SET_DETECTION_ENABLE, bytes([0]))  # also clears the log
        else:
            _, st_en, en = self._send(fd, CMD_MF1_GET_DETECTION_ENABLE)
            enabled = bool(en[0]) if st_en == STATUS_SUCCESS and en else False
            if not enabled:
                # Fresh detection session; in logs mode an existing log is kept intact.
                self._send(fd, CMD_MF1_SET_DETECTION_ENABLE, bytes([1]))
        _, st_n, n = self._send(fd, CMD_GET_SLOT_TAG_NICK, bytes([slot, 2]))
        nick = n.decode("utf-8", errors="replace") if st_n == STATUS_SUCCESS else ""
        base = re.sub(r"[~?]$", "", nick).strip()
        if not base:
            base = "HF-" + uid.hex().upper()
        new_nick = base + ("" if complete else ("~" if any_keys else "?"))
        self._send(fd, CMD_SET_SLOT_TAG_NICK, bytes([slot, 2]) + new_nick.encode("utf-8")[:32])
        self._send(fd, CMD_SLOT_DATA_CONFIG_SAVE)
        return new_nick

    def detection_count(self, slot: int, lang: str = "zh-CN"):
        if not 0 <= slot <= 7:
            raise ValueError("slot must be 0..7")

        def _exec(fd):
            _, st_info, info = self._send(fd, CMD_GET_SLOT_INFO)
            hf_type = struct.unpack(">HH", info[slot * 4 : (slot + 1) * 4])[0] if st_info == STATUS_SUCCESS and len(info) >= 32 else 0
            if hf_type not in MF1_TYPES:
                raise ValueError(t_msg(lang, "该卡位不是 MIFARE Classic 卡", "This slot is not a MIFARE Classic card"))
            _, st_act, act = self._send(fd, CMD_GET_ACTIVE_SLOT)
            prev_slot = act[0] if st_act == STATUS_SUCCESS and act else 0
            _, st_mode, mode_raw = self._send(fd, CMD_GET_DEVICE_MODE)
            prev_mode = mode_raw[0] if st_mode == STATUS_SUCCESS and mode_raw else 0
            try:
                if prev_mode == 1:  # emulation queries need emulator mode
                    self._send(fd, CMD_CHANGE_MODE, bytes([0]))
                if prev_slot != slot:
                    self._send(fd, CMD_SET_SLOT_ACTIVATED, bytes([slot]))
                uid = self._active_uid(fd)
                _, st, c = self._send(fd, CMD_MF1_GET_DETECTION_COUNT, timeout=3.0)
                count = struct.unpack("!I", c)[0] if st == STATUS_SUCCESS and len(c) == 4 else 0
                _, st_en, en = self._send(fd, CMD_MF1_GET_DETECTION_ENABLE, timeout=3.0)
                enabled = bool(en[0]) if st_en == STATUS_SUCCESS and en else False
                return {"ok": True, "count": count, "detection_enabled": enabled,
                        "hf_type": hf_type, "uid": uid.hex().upper() if uid else ""}
            finally:
                if prev_slot != slot:
                    self._send(fd, CMD_SET_SLOT_ACTIVATED, bytes([prev_slot]))
                if prev_mode == 1:
                    self._send(fd, CMD_CHANGE_MODE, bytes([1]))

        port, res = self.run_session(_exec)
        if port and res:
            return {"demo_mode": False, **res}
        raise ValueError(t_msg(lang, "未连接设备，演示模式不支持密钥补全", "Device disconnected — key recovery is unavailable in Demo Mode"))

    @staticmethod
    def _infer_stage(phase_zh: str) -> str:
        p = str(phase_zh or "").lower()
        if "字典" in p or "dict" in p:
            return "dict"
        if "darkside" in p or "后门" in p or "rf08s" in p or "探测" in p:
            return "probe"
        if "hardnested" in p or "nested" in p or "解密" in p or "反推" in p or "采集随机数" in p:
            return "crack"
        if "下载" in p or "解析侦测" in p or "logs" in p:
            return "logs_read"
        if "读取" in p:
            return "read"
        if "写入" in p or "同步" in p:
            return "write"
        return ""

    def _progress(self, phase_zh: str, phase_en: str | None = None, lang: str = "zh-CN", stage: str | None = None):
        en_text = phase_en or phase_zh
        COMPLETION_STATE["phase_zh"] = phase_zh
        COMPLETION_STATE["phase_en"] = en_text
        COMPLETION_STATE["phase"] = t_msg(lang, phase_zh, en_text)
        COMPLETION_STATE["stage"] = stage if stage is not None else self._infer_stage(phase_zh)
        print(f"[complete] {phase_zh}", flush=True)

    def complete_slot_keys(self, slot: int, mode: str = "card",
                           known_keys: list[str] | None = None, use_factory_keys: bool = True,
                           dict_tier: str | None = None, custom_dic_text: str | None = None,
                           lang: str = "zh-CN"):
        if not 0 <= slot <= 7:
            raise ValueError("slot must be 0..7")
        mode = "logs" if mode == "logs" else "card"
        user_keys = parse_user_keys(known_keys, False, lang=lang)
        if dict_tier is None:
            tier = "fast" if use_factory_keys else "none"
        else:
            if not isinstance(dict_tier, str):
                raise ValueError(t_msg(lang, "dict_tier 必须是字符串", "dict_tier must be a string"))
            tier = dict_tier.strip().lower()
            if tier not in ("none", "fast", "extended"):
                raise ValueError(t_msg(lang, f"无效的字典档位：{dict_tier}", f"Invalid dict_tier: {dict_tier}"))
        if custom_dic_text is not None and not isinstance(custom_dic_text, str):
            raise ValueError(t_msg(lang, "custom_dic_text 必须是字符串", "custom_dic_text must be a string"))
        dic_parsed = parse_dic_text(custom_dic_text, max_keys=2000) if custom_dic_text else None
        custom_dic_keys = dic_parsed["keys"] if dic_parsed else None

        with COMPLETION_GUARD:
            with AUTO_RECOVER_GUARD:
                if COMPLETION_STATE["running"] or AUTO_RECOVER_STATE["running"]:
                    raise ValueError(t_msg(lang, "已有补全任务正在进行，请等它结束再试", "A recovery task is already running — wait for it to finish"))
            COMPLETION_STATE.update(
                running=True, slot=slot, mode=mode,
                phase=t_msg(lang, "准备", "Preparing"),
                phase_zh="准备", phase_en="Preparing",
                stage="dict" if mode == "card" else "logs_read",
                started_at=time.time(), message="",
            )
        try:
            # Warm the poll caches so /api/status and /api/slots stay responsive
            # (from cache) while this task holds the serial lock.
            try:
                self.get_status(lang=lang)
                self.get_slots()
            except Exception:
                pass
            def _exec(fd):
                _, st_info, info = self._send(fd, CMD_GET_SLOT_INFO)
                hf_type = struct.unpack(">HH", info[slot * 4 : (slot + 1) * 4])[0] if st_info == STATUS_SUCCESS and len(info) >= 32 else 0
                if hf_type not in MF1_TYPES:
                    raise ValueError(t_msg(lang, "该卡槽不是 MIFARE Classic 卡，无法补全密钥", "This slot is not a MIFARE Classic card — key recovery not supported"))
                sectors_slot = mf1_sector_count(hf_type)
                _, st_act, act = self._send(fd, CMD_GET_ACTIVE_SLOT)
                prev_slot = act[0] if st_act == STATUS_SUCCESS and act else 0
                _, st_mode, mode_raw = self._send(fd, CMD_GET_DEVICE_MODE)
                prev_mode = mode_raw[0] if st_mode == STATUS_SUCCESS and mode_raw else 0
                try:
                    # Emulator phase: activate the slot, read its UID and stored trailers.
                    if prev_slot != slot:
                        self._send(fd, CMD_SET_SLOT_ACTIVATED, bytes([slot]))
                    uid = self._active_uid(fd)
                    if not uid:
                        raise ValueError(t_msg(lang, "读取槽位 UID 失败，请确认卡槽已配置", "Failed to read slot UID — make sure this slot is populated"))
                    existing = self._read_slot_trailers(fd, sectors_slot)
                    dictionary = self._build_dict(
                        fd, slot, sectors_slot, user_keys,
                        tier != "none", existing,
                        dict_tier=tier, custom_dic_keys=custom_dic_keys,
                    )
                    if mode == "logs":
                        return self._complete_from_logs(fd, slot, uid, sectors_slot, existing, dictionary, lang=lang)
                    return self._complete_from_card(fd, slot, uid, sectors_slot, existing, dictionary, lang=lang)
                finally:
                    if prev_slot != slot:
                        self._send(fd, CMD_SET_SLOT_ACTIVATED, bytes([prev_slot]))
                    if prev_mode == 1:
                        self._send(fd, CMD_CHANGE_MODE, bytes([1]))
                    elif prev_mode == 0:
                        self._send(fd, CMD_CHANGE_MODE, bytes([0]))

            port, res = self.run_session(_exec)
            if not port:
                raise ValueError(t_msg(lang, "未连接设备，演示模式不支持密钥补全", "Device disconnected — key recovery is unavailable in Demo Mode"))
            self._invalidate_caches()
            return {"demo_mode": False, "slot": slot, **(res or {})}
        finally:
            with COMPLETION_GUARD:
                COMPLETION_STATE["running"] = False
                COMPLETION_STATE["phase"] = ""
                COMPLETION_STATE["phase_zh"] = ""
                COMPLETION_STATE["phase_en"] = ""
                COMPLETION_STATE["stage"] = ""

    def _complete_from_card(self, fd, slot, uid, sectors_slot, existing, dictionary, lang: str = "zh-CN"):
        self._send(fd, CMD_CHANGE_MODE, bytes([1]))  # reader mode
        _, st_scan, scan = self._send(fd, CMD_HF14A_SCAN, timeout=3.0)
        if st_scan != STATUS_HF_TAG_OK or len(scan) < 5:
            raise NoCardError(t_msg(
                lang,
                "没有感应到实体卡：请把这张卡贴在设备背面读卡区再试",
                "No physical card detected: place the matching card flat on the back antenna and try again",
            ))
        uid_len = scan[0]
        card_uid = scan[1 : 1 + uid_len]
        sak = scan[3 + uid_len] if len(scan) > 3 + uid_len else 0
        if card_uid != uid:
            raise ValueError(t_msg(
                lang,
                f"卡与槽位不匹配：槽位是 {uid.hex().upper()}，卡是 {card_uid.hex().upper()}",
                f"Card mismatch: slot expects UID {uid.hex().upper()}, detected {card_uid.hex().upper()}",
            ))
        sectors = self._sak_sectors(sak) or sectors_slot
        sectors = max(1, min(sectors, 40))
        methods: list[str] = []
        found: dict[int, bytes] = {}

        t_start = time.monotonic()
        dict_ms = 0
        nested_ms = 0
        caps = self._get_device_capabilities(fd)
        can_burst_read = CMD_MF1_READ_SECTOR_BLOCKS in caps

        if dictionary:
            td0 = time.monotonic()
            self._progress(
                f"字典比对（{len(dictionary)} 把密钥 × {sectors} 个扇区，约需一两分钟）",
                f"Dictionary check ({len(dictionary)} keys x {sectors} sectors, may take 1–2 min)",
                lang=lang,
            )
            found = self._check_keys_of_sectors(fd, sectors, dictionary, lang=lang)
            dict_ms = int(round((time.monotonic() - td0) * 1000))
            if found:
                methods.append(t_msg(lang, "字典", "dictionary"))
        print(f"[complete] slot {slot} card {uid.hex().upper()} sectors={sectors} dict hits={len(found)}", flush=True)

        prng_cached: int | None = None
        if not found:
            tn0 = time.monotonic()
            prng_cached = self._prng_type(fd)
            if prng_cached in (0, 1):
                self._progress(
                    "darkside 攻击（无已知密钥时的首次突破口）",
                    "Darkside probe (recovering first key)",
                    lang=lang,
                )
                key = self._darkside_attack(fd, lang=lang)
                if key:
                    methods.append("darkside")
                    found[0] = bytes.fromhex(key)
                    found.update(self._check_keys_of_sectors(fd, sectors, [found[0]], lang=lang, show_progress=False))
            if not found:
                if self._rf08s_attack(fd, sectors, found, caps, lang=lang):
                    methods.append("rf08s")
            nested_ms += int(round((time.monotonic() - tn0) * 1000))

        if found and len(found) < sectors * 2:
            tn1 = time.monotonic()
            prng = prng_cached if prng_cached is not None else self._prng_type(fd)
            prng_cached = prng
            kpos = min(found)
            kblock, ktype, kkey = mf1_first_block(kpos // 2), PICC_AUTHENT1A if kpos % 2 == 0 else PICC_AUTHENT1B, found[kpos]
            missing = sorted(set(range(sectors * 2)) - set(found))
            if prng in (0, 1):
                tool_used = "staticnested" if prng == 0 else "nested"
                for i, pos in enumerate(missing):
                    if pos in found:
                        continue
                    self._progress(
                        f"{tool_used} 解密（第 {i + 1}/{len(missing)} 个缺口）",
                        f"{tool_used} solve ({i + 1}/{len(missing)} missing keys)",
                        lang=lang,
                    )
                    tblock = mf1_first_block(pos // 2)
                    ttype = PICC_AUTHENT1A if pos % 2 == 0 else PICC_AUTHENT1B
                    try:
                        key = self._solve_nested(fd, kblock, ktype, kkey, tblock, ttype, prng, lang=lang)
                    except _StaticZeroDistError:
                        print("[complete] pure static-nonce (dist=0) tag detected; skipping remaining staticnested rounds", flush=True)
                        break
                    if key:
                        found[pos] = bytes.fromhex(key)
                        # Propagate: one key often opens several sectors.
                        found.update(self._check_keys_of_sectors(fd, sectors, [found[pos]], lang=lang, show_progress=False))
                        if tool_used not in methods:
                            methods.append(tool_used)
                if prng == 0 and len(found) < sectors * 2:
                    if self._rf08s_attack(fd, sectors, found, caps, lang=lang) and "rf08s" not in methods:
                        methods.append("rf08s")
            elif prng == 2 and (not caps or CMD_MF1_HARDNESTED_ACQUIRE in caps):
                for i, pos in enumerate(missing):
                    if pos in found:
                        continue
                    self._progress(
                        f"HardNested 解密（第 {i + 1}/{len(missing)} 个缺口）",
                        f"HardNested solve ({i + 1}/{len(missing)} missing keys)",
                        lang=lang,
                    )
                    tblock = mf1_first_block(pos // 2)
                    ttype = PICC_AUTHENT1A if pos % 2 == 0 else PICC_AUTHENT1B
                    key = self._solve_hardnested(fd, uid, kblock, ktype, kkey, tblock, ttype, lang=lang)
                    if key:
                        found[pos] = bytes.fromhex(key)
                        found.update(self._check_keys_of_sectors(fd, sectors, [found[pos]], lang=lang, show_progress=False))
                        if "hardnested" not in methods:
                            methods.append("hardnested")
            nested_ms += int(round((time.monotonic() - tn1) * 1000))
            print(f"[complete] after nested phase: {len(found)}/{sectors * 2} keys", flush=True)

        # Dump whatever the found keys can read, then write it into the slot.
        tr0 = time.monotonic()
        self._progress(
            "扇区批量读取卡片数据" if can_burst_read else "读取卡片数据",
            "Burst-reading sector blocks" if can_burst_read else "Reading sector blocks",
            lang=lang,
        )
        sector_dumps: dict[int, dict[int, bytes]] = {}
        for sec in range(sectors):
            ka, kb = found.get(sec * 2), found.get(sec * 2 + 1)
            if ka is None and kb is None:
                continue
            first = mf1_first_block(sec)
            n = 4 if sec < 32 else 16
            tblock = first + n - 1
            blocks: dict[int, bytes] = {}
            if can_burst_read:
                for kt, key in ((k, v) for k, v in ((PICC_AUTHENT1A, ka), (PICC_AUTHENT1B, kb)) if v is not None):
                    if len(blocks) >= n:
                        break
                    _, st_sr, raw_sr = self._send(
                        fd,
                        CMD_MF1_READ_SECTOR_BLOCKS,
                        struct.pack("!BBB6s", first, n, kt, key),
                        timeout=4.5,
                    )
                    if st_sr == STATUS_HF_TAG_OK and len(raw_sr) == 2 + n * 16:
                        ok_mask = struct.unpack(">H", raw_sr[:2])[0]
                        for i in range(n):
                            if (ok_mask >> i) & 1 and (first + i) not in blocks:
                                blocks[first + i] = raw_sr[2 + i * 16 : 2 + (i + 1) * 16]
            else:
                trailer_raw = None
                if ka is not None:
                    trailer_raw = self._read_block(fd, tblock, PICC_AUTHENT1A, ka)
                if trailer_raw is None and kb is not None:
                    trailer_raw = self._read_block(fd, tblock, PICC_AUTHENT1B, kb)
                if trailer_raw is not None:
                    blocks[tblock] = trailer_raw
                for i in range(n - 1):
                    blk = first + i
                    for kt, key in ((PICC_AUTHENT1B, kb), (PICC_AUTHENT1A, ka)):
                        if key is None:
                            continue
                        data = self._read_block(fd, blk, kt, key)
                        if data is not None:
                            blocks[blk] = data
                            break
            if blocks:
                sector_dumps[sec] = blocks
        read_ms = int(round((time.monotonic() - tr0) * 1000))

        # Emulator phase: batch-write contiguous blocks while skipping unread blocks.
        tw0 = time.monotonic()
        self._progress("批量写入卡槽", "Batch-writing slot memory", lang=lang)
        self._send(fd, CMD_CHANGE_MODE, bytes([0]))
        slot_entries: list[tuple[int, bytes]] = []
        for sec, blocks in sector_dumps.items():
            tblk = mf1_trailer_block(sec)
            for blk, data in blocks.items():
                if blk != tblk:
                    slot_entries.append((blk, data))
        for sec in sorted(set(sector_dumps) | {s for s in range(sectors) if found.get(s * 2) is not None or found.get(s * 2 + 1) is not None}):
            arr = bytearray(existing.get(sec) or b"\xFF" * 6 + b"\xFF\x07\x80\x69" + b"\xFF" * 6)
            ka, kb = found.get(sec * 2), found.get(sec * 2 + 1)
            tblk = mf1_trailer_block(sec)
            if sec in sector_dumps and tblk in sector_dumps[sec]:
                arr[6:10] = sector_dumps[sec][tblk][6:10]
            if ka is not None:
                arr[0:6] = ka
            if kb is not None:
                arr[10:16] = kb
            slot_entries.append((tblk, bytes(arr)))
        self._write_slot_blocks_batched(fd, slot_entries)
        slot_write_ms = int(round((time.monotonic() - tw0) * 1000))
        complete = all(
            sec in sector_dumps
            and len(sector_dumps[sec]) == (4 if sec < 32 else 16)
            and found.get(sec * 2) is not None
            and found.get(sec * 2 + 1) is not None
            for sec in range(sectors)
        )
        nick = self._finish_slot(fd, slot, uid, complete, bool(found))
        if sector_dumps:
            set_slot_needs_data_read(slot, False)
        total_ms = int(round((time.monotonic() - t_start) * 1000))
        timings = {
            "total_ms": total_ms,
            "dict_ms": dict_ms,
            "nested_ms": nested_ms,
            "read_ms": read_ms,
            "slot_write_ms": slot_write_ms,
            "ble_mtu": 0,
            "fast_path": can_burst_read,
        }
        if complete:
            message = t_msg(
                lang,
                f"补全完成：{sectors}/{sectors} 个扇区全部打开",
                f"Complete: all {sectors}/{sectors} sectors unlocked and synced",
            )
        elif found:
            message = t_msg(
                lang,
                f"部分完成：已恢复 {len(found)} 把密钥并写入卡位，剩余扇区已开启侦测模式——拿卡到读卡器刷几次后，可用「侦测记录解密」继续",
                f"Partial: recovered {len(found)} keys and updated slot. Detection stays ON — tap the target reader a few times, then run Solve Detection Logs",
            )
        else:
            message = t_msg(
                lang,
                "未能打开任何扇区：已开启侦测模式，请拿卡到真实读卡器多刷几次，再用「侦测记录解密」恢复密钥",
                "No sectors unlocked yet: Detection Mode enabled — tap the target reader several times, then run Solve Detection Logs",
            )
        return {"ok": True, "mode": "card", "uid": uid.hex().upper(), "methods": methods,
                "keys_found": len(found), "prng_type": prng_cached,
                "hardnested_detected": bool(prng_cached == 2 and not complete and "hardnested" not in methods),
                "sectors_total": sectors, "sectors_open": sum(
                    1 for sec in range(sectors)
                    if found.get(sec * 2) is not None and found.get(sec * 2 + 1) is not None
                ), "complete": complete, "nick": nick, "timings": timings, "message": message}

    def _complete_from_logs(self, fd, slot, uid, sectors_slot, existing, dictionary, lang: str = "zh-CN"):
        _, st, c = self._send(fd, CMD_MF1_GET_DETECTION_COUNT, timeout=3.0)
        count = struct.unpack("!I", c)[0] if st == STATUS_SUCCESS and len(c) == 4 else 0
        if count == 0:
            raise ValueError(t_msg(
                lang,
                "侦测记录为空：先用这张卡在真实读卡器上刷几次（设备保持模拟该卡），再回来解密",
                "Detection log is empty: tap this card slot on the real reader a few times, then come back to solve",
            ))
        self._progress(f"下载侦测记录（{count} 条）", f"Downloading logs ({count} entries)", lang=lang)
        all_records = self._fetch_detection_logs(fd, count)
        self._progress(f"解析侦测记录（{len(all_records)} 条，配对求解）", f"Solving logs ({len(all_records)} entries)", lang=lang)
        uid4 = uid[-4:]
        records = [r for r in all_records if r["uid"] == uid4]
        if not records:
            seen = sorted({r["uid"].hex().upper() for r in all_records})[:5]
            raise ValueError(t_msg(
                lang,
                f"记录都不属于槽位 {uid.hex().upper()}（记录到的是 {', '.join(seen)}），请在设备上切换到该卡位再刷",
                f"No logs match slot UID {uid.hex().upper()} (found {', '.join(seen)}). Switch the device to this slot before tapping.",
            ))
        recovered = solve_mfkey32_records(records, dictionary, max_pairs=500, lang=lang)
        print(f"[complete] logs: {len(records)} records -> {len(recovered)} keys", flush=True)
        if not recovered:
            raise ValueError(t_msg(
                lang,
                "现有侦测记录不足以恢复密钥：请再多刷几次读卡器（每个扇区至少两次认证），然后再试",
                "Not enough detection samples to solve keys yet: tap the reader a few more times (at least twice per sector)",
            ))
        self._progress("写入卡槽", "Writing slot memory", lang=lang)
        self._patch_slot_trailers(fd, sectors_slot, existing, recovered)
        set_slot_needs_data_read(slot, True)
        # Completeness counts keys recovered now plus keys already stored in the slot
        # (incremental rounds: one tap session may only yield part of the keys).
        def have(pos):
            if pos in recovered:
                return True
            sec, idx = divmod(pos, 2)
            trailer = existing.get(sec)
            if trailer is None:
                return False
            key = trailer[0:6] if idx == 0 else trailer[10:16]
            return not self._key_blank(key)
        complete = all(have(sec * 2) and have(sec * 2 + 1) for sec in range(sectors_slot))
        nick = self._finish_slot(fd, slot, uid, complete, True)
        msg_zh = (
            f"从 {len(records)} 条侦测记录恢复 {len(recovered)} 把密钥并已写入卡位"
            + (
                "，全部扇区已打开（若门禁校验业务数据或需写入空白卡，请贴一下原卡点击「贴卡读取」1 秒补读数据）"
                if complete
                else "，其余密钥继续用读卡器多刷几次再解"
            )
        )
        msg_en = (
            f"Recovered {len(recovered)} keys from {len(records)} detection records and wrote to slot"
            + (
                " — all sectors unlocked (tap original card 1s via With Physical Card if reader checks data or before cloning)"
                if complete
                else " — tap the reader more times for remaining keys"
            )
        )
        return {"ok": True, "mode": "logs", "uid": uid.hex().upper(),
                "methods": ["mfkey32"] if recovered else [],
                "prng_type": None, "hardnested_detected": False,
                "records": len(records), "keys_found": len(recovered),
                "sectors_total": sectors_slot, "sectors_open": sum(
                    1 for sec in range(sectors_slot) if have(sec * 2) and have(sec * 2 + 1)
                ), "complete": complete, "needs_data_read": True, "nick": nick,
                "message": t_msg(lang, msg_zh, msg_en)}

    def _auto_recover_phase(self, phase_zh: str, phase_en: str):
        with AUTO_RECOVER_GUARD:
            AUTO_RECOVER_STATE["phase_zh"] = phase_zh
            AUTO_RECOVER_STATE["phase_en"] = phase_en

    def auto_recover_detection_logs(self, lang: str = "zh-CN", force: bool = False) -> dict:
        """Collect accumulated detection logs once, solve off-serial per matching slot, and patch back."""
        self._auto_recover_phase("读取设备侦测记录…", "Reading device detection logs…")

        def _collect(fd):
            _, st_act, act = self._send(fd, CMD_GET_ACTIVE_SLOT)
            prev_slot = act[0] if st_act == STATUS_SUCCESS and act else 0
            _, st_mode, mode_raw = self._send(fd, CMD_GET_DEVICE_MODE)
            prev_mode = mode_raw[0] if st_mode == STATUS_SUCCESS and mode_raw else 0
            try:
                if prev_mode == 1:
                    self._send(fd, CMD_CHANGE_MODE, bytes([0]))
                _, st_cnt, cnt_raw = self._send(fd, CMD_MF1_GET_DETECTION_COUNT, timeout=1.5)
                count = struct.unpack("!I", cnt_raw)[0] if st_cnt == STATUS_SUCCESS and len(cnt_raw) == 4 else 0
                if count == 0 or count == 0xFFFFFFFF:
                    return {"empty": True}
                all_records = self._fetch_detection_logs(fd, count)
                if not all_records:
                    return {"empty": True}
                _, st_info, info = self._send(fd, CMD_GET_SLOT_INFO)
                _, st_en, en = self._send(fd, CMD_GET_ENABLED_SLOTS)
                mf1_slots = []
                for s in range(8):
                    hf_type = struct.unpack(">HH", info[s * 4 : (s + 1) * 4])[0] if st_info == STATUS_SUCCESS and len(info) >= 32 else 0
                    if hf_type not in MF1_TYPES:
                        continue
                    hf_en = bool(en[s * 2]) if st_en == STATUS_SUCCESS and len(en) >= 16 else True
                    if not hf_en:
                        continue
                    self._send(fd, CMD_SET_SLOT_ACTIVATED, bytes([s]))
                    uid = self._active_uid(fd)
                    if not uid:
                        continue
                    sectors = mf1_sector_count(hf_type)
                    existing = self._read_slot_trailers(fd, sectors)
                    _, st_n, raw_n = self._send(fd, CMD_GET_SLOT_TAG_NICK, bytes([s, 2]))
                    nick = raw_n.decode("utf-8", errors="replace").strip() if st_n == STATUS_SUCCESS else ""
                    _, st_de, de_raw = self._send(fd, CMD_MF1_GET_DETECTION_ENABLE)
                    det_en = bool(de_raw[0]) if st_de == STATUS_SUCCESS and de_raw else False
                    mf1_slots.append({
                        "slot": s,
                        "uid": uid,
                        "sectors": sectors,
                        "existing": existing,
                        "nick": nick,
                        "det_en": det_en,
                    })
                return {"empty": False, "all_records": all_records, "mf1_slots": mf1_slots}
            finally:
                if prev_slot != 0 or st_act == STATUS_SUCCESS:
                    self._send(fd, CMD_SET_SLOT_ACTIVATED, bytes([prev_slot]))
                if prev_mode == 1:
                    self._send(fd, CMD_CHANGE_MODE, bytes([1]))

        port, snap = self.run_session(_collect)
        if not port or not snap or snap.get("empty"):
            return {"ok": True, "status": "noop", "records_total": 0, "updated_slots": [], "sig": ""}

        all_records = snap["all_records"]
        mf1_slots = snap["mf1_slots"]

        sig_hash = hashlib.sha1()
        for r in all_records:
            sig_hash.update(bytes([r["block"], 1 if r["is_key_b"] else 0]))
            sig_hash.update(r["uid"] + r["nt"] + r["nr"] + r["ar"])
        for s in mf1_slots:
            sig_hash.update(f"|{s['slot']}:{s['uid'].hex()}:{s['nick']}".encode("utf-8"))
        sig = sig_hash.hexdigest()[:16]

        with AUTO_RECOVER_GUARD:
            last_sig = AUTO_RECOVER_STATE.get("last_sig", "")
        if not force and sig and sig == last_sig:
            return {
                "ok": True,
                "status": "noop",
                "skipped": True,
                "records_total": len(all_records),
                "updated_slots": [],
                "sig": sig,
            }

        # Build fast public dict + keys harvested from device slots (pure CPU, no serial I/O).
        dictionary: list[bytes] = []
        seen_dict: set[bytes] = set()
        for khex in FAST_PUBLIC_KEYS:
            kb = bytes.fromhex(khex)
            if kb not in seen_dict:
                seen_dict.add(kb)
                dictionary.append(kb)
        for s in mf1_slots:
            for trailer in s["existing"].values():
                if len(trailer) != 16:
                    continue
                for kb in (trailer[0:6], trailer[10:16]):
                    if not self._key_blank(kb) and kb not in seen_dict and len(dictionary) < 2000:
                        seen_dict.add(kb)
                        dictionary.append(kb)

        to_write = []
        for s in mf1_slots:
            uid4 = s["uid"][-4:]
            slot_records = [r for r in all_records if r["uid"] == uid4]
            if not slot_records:
                continue
            self._auto_recover_phase(
                f"正在后台解析卡槽 {s['slot'] + 1:02d} 的 {len(slot_records)} 条侦测记录…",
                f"Auto-solving {len(slot_records)} logs for slot {s['slot'] + 1:02d}…",
            )
            recovered = solve_mfkey32_records(slot_records, dictionary, max_pairs=120, lang=lang)
            if not recovered:
                continue

            changed_keys: dict[int, bytes] = {}
            for pos, kb in recovered.items():
                sec, idx = divmod(pos, 2)
                if sec >= s["sectors"]:
                    continue
                trailer = s["existing"].get(sec)
                cur = (trailer[0:6] if idx == 0 else trailer[10:16]) if trailer and len(trailer) == 16 else None
                if cur != kb:
                    changed_keys[pos] = kb
                    if kb not in seen_dict and len(dictionary) < 2000:
                        seen_dict.add(kb)
                        dictionary.append(kb)

            def have(pos, _rec=recovered, _ex=s["existing"]):
                if pos in _rec:
                    return True
                sec, idx = divmod(pos, 2)
                trailer = _ex.get(sec)
                if trailer is None or len(trailer) != 16:
                    return False
                key = trailer[0:6] if idx == 0 else trailer[10:16]
                return not self._key_blank(key)

            sectors_open = sum(1 for sec in range(s["sectors"]) if have(sec * 2) and have(sec * 2 + 1))
            complete = all(have(sec * 2) and have(sec * 2 + 1) for sec in range(s["sectors"]))
            should_finish = bool(changed_keys) or (complete and (s["nick"].endswith(("?", "~")) or s["det_en"]))
            if should_finish:
                to_write.append({
                    **s,
                    "changed_keys": changed_keys,
                    "keys_found": len(changed_keys) if changed_keys else len(recovered),
                    "records": len(slot_records),
                    "sectors_open": sectors_open,
                    "complete": complete,
                })

        if not to_write:
            return {
                "ok": True,
                "status": "noop",
                "records_total": len(all_records),
                "updated_slots": [],
                "sig": sig,
            }

        self._auto_recover_phase("写入恢复密钥到设备卡槽…", "Writing recovered keys back to slots…")

        def _apply(fd):
            _, st_act, act = self._send(fd, CMD_GET_ACTIVE_SLOT)
            prev_slot = act[0] if st_act == STATUS_SUCCESS and act else 0
            _, st_mode, mode_raw = self._send(fd, CMD_GET_DEVICE_MODE)
            prev_mode = mode_raw[0] if st_mode == STATUS_SUCCESS and mode_raw else 0
            written = []
            try:
                if prev_mode == 1:
                    self._send(fd, CMD_CHANGE_MODE, bytes([0]))
                # Write incomplete slots first so no global detection-log clear runs before all slots patch.
                for item in sorted(to_write, key=lambda it: bool(it["complete"])):
                    self._send(fd, CMD_SET_SLOT_ACTIVATED, bytes([item["slot"]]))
                    if item["changed_keys"]:
                        self._patch_slot_trailers(fd, item["sectors"], item["existing"], item["changed_keys"])
                    new_nick = self._finish_slot(fd, item["slot"], item["uid"], item["complete"], True)
                    if item["changed_keys"]:
                        set_slot_needs_data_read(item["slot"], True)
                    written.append({
                        "slot": item["slot"],
                        "nick": new_nick,
                        "uid": item["uid"].hex().upper(),
                        "keys_found": item["keys_found"],
                        "sectors_open": item["sectors_open"],
                        "sectors_total": item["sectors"],
                        "complete": item["complete"],
                        "needs_data_read": bool(item["changed_keys"]),
                        "records": item["records"],
                    })
                return written
            finally:
                if st_act == STATUS_SUCCESS:
                    self._send(fd, CMD_SET_SLOT_ACTIVATED, bytes([prev_slot]))
                if prev_mode == 1:
                    self._send(fd, CMD_CHANGE_MODE, bytes([1]))

        port_w, updated = self.run_session(_apply)
        if not port_w or not updated:
            return {"ok": True, "status": "noop", "records_total": len(all_records), "updated_slots": [], "sig": sig}

        self._invalidate_caches()
        total_keys = sum(u["keys_found"] for u in updated)
        if len(updated) == 1:
            u0 = updated[0]
            msg_zh = (
                f"已自动从 {u0['records']} 条侦测记录恢复 {u0['keys_found']} 把密钥（卡槽 {u0['slot'] + 1:02d}）"
                + ("，全部扇区已打开" if u0["complete"] else f"（已开 {u0['sectors_open']}/{u0['sectors_total']} 扇区）")
            )
            msg_en = (
                f"Auto-recovered {u0['keys_found']} keys from {u0['records']} logs (Slot {u0['slot'] + 1:02d})"
                + (" — all sectors unlocked" if u0["complete"] else f" ({u0['sectors_open']}/{u0['sectors_total']} sectors open)")
            )
        else:
            slots_zh = "、".join(f"{u['slot'] + 1:02d}" for u in updated)
            slots_en = ", ".join(f"{u['slot'] + 1:02d}" for u in updated)
            msg_zh = f"已自动从 {len(all_records)} 条侦测记录为卡槽 {slots_zh} 恢复 {total_keys} 把密钥"
            msg_en = f"Auto-recovered {total_keys} keys across slots {slots_en} from {len(all_records)} logs"

        return {
            "ok": True,
            "status": "recovered",
            "records_total": len(all_records),
            "updated_slots": updated,
            "sig": sig,
            "message_zh": msg_zh,
            "message_en": msg_en,
        }

    def start_auto_recover_logs(self, lang: str = "zh-CN", force: bool = False) -> dict:
        """Start background auto-recovery if idle; returns immediately without blocking HTTP."""
        with COMPLETION_GUARD:
            with AUTO_RECOVER_GUARD:
                if COMPLETION_STATE["running"] or AUTO_RECOVER_STATE["running"]:
                    return {"started": False, "busy": True, "state": _auto_recover_snapshot_unlocked(lang)}
                AUTO_RECOVER_STATE["run_id"] = int(AUTO_RECOVER_STATE.get("run_id", 0)) + 1
                run_id = AUTO_RECOVER_STATE["run_id"]
                AUTO_RECOVER_STATE.update(
                    running=True,
                    status="running",
                    records_total=0,
                    phase_zh="正在后台读取侦测记录…",
                    phase_en="Reading detection logs in background…",
                    message_zh="",
                    message_en="",
                    updated_slots=[],
                    started_at=time.time(),
                    finished_at=0.0,
                )
                snap = _auto_recover_snapshot_unlocked(lang)

        def _worker():
            try:
                res = self.auto_recover_detection_logs(lang=lang, force=force)
                with AUTO_RECOVER_GUARD:
                    if AUTO_RECOVER_STATE.get("run_id") == run_id:
                        AUTO_RECOVER_STATE.update(
                            status=res.get("status", "noop"),
                            records_total=int(res.get("records_total", 0)),
                            updated_slots=list(res.get("updated_slots") or []),
                            message_zh=res.get("message_zh", ""),
                            message_en=res.get("message_en", ""),
                            last_sig=res.get("sig", "") or AUTO_RECOVER_STATE.get("last_sig", ""),
                        )
            except Exception as exc:
                print(f"[auto-recover] error: {exc}", flush=True)
                with AUTO_RECOVER_GUARD:
                    if AUTO_RECOVER_STATE.get("run_id") == run_id:
                        AUTO_RECOVER_STATE.update(
                            status="error",
                            message_zh=str(exc),
                            message_en=str(exc),
                        )
            finally:
                with AUTO_RECOVER_GUARD:
                    if AUTO_RECOVER_STATE.get("run_id") == run_id:
                        AUTO_RECOVER_STATE.update(
                            running=False,
                            phase_zh="",
                            phase_en="",
                            finished_at=time.time(),
                        )

        t = threading.Thread(target=_worker, name="chameleon-auto-recover", daemon=True)
        t.start()
        return {"started": True, "busy": False, "state": snap}

    def probe_writable_card(self, slot: int, band: str = "auto", lang: str = "zh-CN") -> dict:
        """Detect what writable blank card (Gen1A UID / Gen2 CUID / T5577) sits on the reader."""
        if not 0 <= slot <= 7:
            raise ValueError("slot must be 0..7")
        band = str(band or "auto").strip().lower()
        if band not in ("auto", "hf", "lf"):
            raise ValueError("band must be auto, hf, or lf")

        def _exec(fd):
            _, st_act, act = self._send(fd, CMD_GET_ACTIVE_SLOT)
            prev_slot = act[0] if st_act == STATUS_SUCCESS and act else 0
            _, st_info, info = self._send(fd, CMD_GET_SLOT_INFO)
            hf_type, lf_type = (
                struct.unpack(">HH", info[slot * 4 : (slot + 1) * 4])
                if st_info == STATUS_SUCCESS and len(info) >= 32
                else (0, 0)
            )
            eff_band = band
            if eff_band == "auto":
                if hf_type in MF1_TYPES:
                    eff_band = "hf"
                elif lf_type in (100, 200):
                    eff_band = "lf"
                elif hf_type != 0:
                    eff_band = "hf"
                else:
                    eff_band = "lf"

            slot_uid_len = 0
            try:
                if eff_band == "hf":
                    if hf_type not in MF1_TYPES:
                        raise ValueError(t_msg(
                            lang,
                            "当前卡槽的高频类型暂不支持实体卡写卡（仅支持 MIFARE Classic）",
                            "This slot's HF type does not support blank-card cloning (MIFARE Classic only)",
                        ))
                    self._send(fd, CMD_CHANGE_MODE, bytes([0]))
                    self._send(fd, CMD_SET_SLOT_ACTIVATED, bytes([slot]))
                    slot_uid = self._active_uid(fd)
                    slot_uid_len = len(slot_uid) if slot_uid else 4

                    self._send(fd, CMD_CHANGE_MODE, bytes([1]))
                    _, st_scan, scan = self._send(fd, CMD_HF14A_SCAN, timeout=2.5)
                    if st_scan != STATUS_HF_TAG_OK or len(scan) < 5:
                        raise NoCardError(t_msg(
                            lang,
                            "未检测到空白卡：请将空白 UID/CUID 卡贴在设备背面读卡区",
                            "No blank card detected: hold a writable UID/CUID card on the back antenna",
                        ))
                    uid_len = scan[0]
                    target_uid = scan[1 : 1 + uid_len]
                    target_sak = scan[3 + uid_len] if len(scan) > 3 + uid_len else 0
                    is_gen1a = self._gen1a_unlock(fd)
                    uid_match = (uid_len == slot_uid_len)
                    target_kind = "gen1a" if is_gen1a else ("cuid_or_s50" if target_sak in (0x08, 0x01, 0x09, 0x10, 0x18, 0x88) else "other_hf")
                    compatible = uid_match and target_kind in ("gen1a", "cuid_or_s50")
                    warning = ""
                    if not uid_match:
                        warning = t_msg(
                            lang,
                            f"卡号长度不匹配：卡槽为 {slot_uid_len} 字节，放上的卡片为 {uid_len} 字节，无法写满卡号",
                            f"UID length mismatch: slot is {slot_uid_len}-byte, target card is {uid_len}-byte",
                        )
                    elif target_kind == "other_hf":
                        warning = t_msg(
                            lang,
                            f"检测到非标准 M1 卡片 (SAK=0x{target_sak:02X})，可能不是可改号魔术卡",
                            f"Non-M1 SAK=0x{target_sak:02X}; target may not be a writable magic card",
                        )
                    msg = (
                        t_msg(lang, f"检测到 Gen1A 后门 UID 魔术卡（{uid_len} 字节），免密可强写全卡", f"Gen1A UID magic card detected ({uid_len}-byte) — direct backdoor write ready")
                        if target_kind == "gen1a"
                        else (
                            t_msg(lang, f"检测到标准 M1 / CUID 卡（UID {format_uid_spaced(target_uid)}），将按 CUID 协议写入并校验第 0 块", f"M1 / CUID card detected ({format_uid_spaced(target_uid)}) — will write & verify Block 0")
                            if target_kind == "cuid_or_s50"
                            else warning
                        )
                    )
                    return {
                        "ok": True,
                        "band": "hf",
                        "found": True,
                        "target_uid": format_uid_spaced(target_uid),
                        "target_uid_len": uid_len,
                        "slot_uid_len": slot_uid_len,
                        "target_sak": f"{target_sak:02X}",
                        "target_kind": target_kind,
                        "compatible": compatible,
                        "warning": warning,
                        "message": msg,
                    }

                # LF band (T5577)
                if lf_type not in (100, 200):
                    raise ValueError(t_msg(
                        lang,
                        "当前卡槽的低频类型暂不支持写入 T5577（支持 EM410X / HID Prox）",
                        "This slot's LF type does not support T5577 writing (EM410X / HID Prox only)",
                    ))
                self._send(fd, CMD_CHANGE_MODE, bytes([1]))
                _, st_lf, lf = self._send(fd, CMD_EM410X_SCAN, timeout=2.0)
                found_lf = st_lf == STATUS_LF_TAG_OK and len(lf) >= 5
                return {
                    "ok": True,
                    "band": "lf",
                    "found": found_lf,
                    "target_uid": format_uid_spaced(lf[:5]) if found_lf else "",
                    "target_kind": "t5577",
                    "compatible": True,
                    "warning": "",
                    "message": (
                        t_msg(lang, f"检测到低频卡（当前卡号 {format_uid_spaced(lf[:5])}），可写入为 T5577", f"LF tag readable ({format_uid_spaced(lf[:5])}) — ready to overwrite via T5577")
                        if found_lf
                        else t_msg(lang, "已准备就绪：全新空白 T5577 在首次写入前可能不主动发卡号，可直接贴紧后点击写入", "Ready: brand-new T5577 blanks stay silent until first write — keep flat and click Write")
                    ),
                }
            finally:
                self._send(fd, CMD_CHANGE_MODE, bytes([0]))
                if st_act == STATUS_SUCCESS:
                    self._send(fd, CMD_SET_SLOT_ACTIVATED, bytes([prev_slot]))

        port, res = self.run_session(_exec)
        if not port or not res:
            raise ValueError(t_msg(lang, "未连接设备，演示模式不支持写实体卡", "Device disconnected — card writing is unavailable in Demo Mode"))
        return {"demo_mode": False, **res}

    def write_slot_to_card(
        self,
        slot: int,
        band: str = "auto",
        target_mode: str = "auto",
        target_keys: list[str] | None = None,
        allow_non_magic: bool = False,
        lang: str = "zh-CN",
    ) -> dict:
        """Clone an emulator slot cleanly onto a physical writable UID/CUID or T5577 card."""
        if not 0 <= slot <= 7:
            raise ValueError("slot must be 0..7")
        band = str(band or "auto").strip().lower()
        target_mode = str(target_mode or "auto").strip().lower()
        if band not in ("auto", "hf", "lf"):
            raise ValueError("band must be auto, hf, or lf")
        if target_mode not in ("auto", "gen1a", "cuid"):
            raise ValueError("target_mode must be auto, gen1a, or cuid")

        parsed_target_keys = parse_user_keys(target_keys, True, lang=lang)

        with COMPLETION_GUARD:
            with AUTO_RECOVER_GUARD:
                if COMPLETION_STATE["running"] or AUTO_RECOVER_STATE["running"]:
                    raise ValueError(t_msg(lang, "已有读卡/补全/写卡任务正在运行，请稍候", "Another card task is currently running — please wait"))
            COMPLETION_STATE.update(
                running=True,
                slot=slot,
                mode="write",
                phase=t_msg(lang, "准备写卡", "Preparing card write"),
                phase_zh="准备写卡",
                phase_en="Preparing card write",
                started_at=time.time(),
                message="",
            )
        try:
            def _exec(fd):
                _, st_act, act = self._send(fd, CMD_GET_ACTIVE_SLOT)
                prev_slot = act[0] if st_act == STATUS_SUCCESS and act else 0
                _, st_info, info = self._send(fd, CMD_GET_SLOT_INFO)
                hf_type, lf_type = (
                    struct.unpack(">HH", info[slot * 4 : (slot + 1) * 4])
                    if st_info == STATUS_SUCCESS and len(info) >= 32
                    else (0, 0)
                )
                eff_band = band
                if eff_band == "auto":
                    if hf_type in MF1_TYPES:
                        eff_band = "hf"
                    elif lf_type in (100, 200):
                        eff_band = "lf"
                    elif hf_type != 0:
                        eff_band = "hf"
                    else:
                        eff_band = "lf"

                warnings: list[str] = []
                try:
                    self._send(fd, CMD_CHANGE_MODE, bytes([0]))
                    self._send(fd, CMD_SET_SLOT_ACTIVATED, bytes([slot]))

                    if eff_band == "lf":
                        if lf_type not in (100, 200):
                            raise ValueError(t_msg(lang, "该卡槽未配置可写入的 EM410X / HID Prox 低频卡", "No writable EM410X or HID Prox card in this slot"))
                        if lf_type == 100:
                            _, st_lf, lf_raw = self._send(fd, CMD_EM410X_GET_EMU_ID)
                            if st_lf != STATUS_SUCCESS or len(lf_raw) < 7:
                                raise ValueError(t_msg(lang, "读取槽位 EM410X 卡号失败", "Failed to read EM410X ID from slot"))
                            id_bytes = lf_raw[2:7]
                            cmd_w = CMD_EM410X_WRITE_TO_T55XX
                        else:
                            _, st_lf, lf_raw = self._send(fd, CMD_HIDPROX_GET_EMU_ID)
                            if st_lf != STATUS_SUCCESS or len(lf_raw) < 13:
                                raise ValueError(t_msg(lang, "读取槽位 HID Prox 卡号失败", "Failed to read HID Prox ID from slot"))
                            id_bytes = lf_raw[:13]
                            cmd_w = CMD_HIDPROX_WRITE_TO_T55XX

                        self._progress("正在烧录 T5577 低频空白卡", "Programming T5577 blank card", lang=lang)
                        self._send(fd, CMD_CHANGE_MODE, bytes([1]))
                        payload = id_bytes + T55XX_NEW_KEY + b"".join(T55XX_OLD_KEYS)
                        _, st_w, _ = self._send(fd, cmd_w, payload, timeout=5.0)
                        if st_w not in (STATUS_LF_TAG_OK, STATUS_SUCCESS):
                            raise NoCardError(t_msg(
                                lang,
                                f"T5577 写入失败 (status=0x{st_w:02X})：请将 125 kHz 空白 T5577 卡贴紧机身背面下半区再试",
                                f"T5577 write failed (status=0x{st_w:02X}): hold the blank T5577 card steady on the back LF coil",
                            ))

                        verified = False
                        if lf_type == 100:
                            self._progress("回读校验低频卡号", "Verifying written LF card", lang=lang)
                            _, st_chk, lf_chk = self._send(fd, CMD_EM410X_SCAN, timeout=2.5)
                            verified = st_chk == STATUS_LF_TAG_OK and len(lf_chk) >= 5 and lf_chk[-5:] == id_bytes
                        uid_str = format_uid_spaced(id_bytes)
                        msg = (
                            t_msg(lang, f"已成功写入 T5577（{uid_str}）并回读校验通过", f"Written to T5577 ({uid_str}) and verified")
                            if verified
                            else t_msg(lang, f"已完成 T5577 烧录（{uid_str}）", f"T5577 programming complete ({uid_str})")
                        )
                        return {
                            "ok": True,
                            "band": "lf",
                            "write_method": "t5577",
                            "uid": uid_str,
                            "blocks_written": 1,
                            "blocks_total": 1,
                            "verified": verified,
                            "warnings": warnings,
                            "message": msg,
                        }

                    # HF MF1 physical write
                    if hf_type not in MF1_TYPES:
                        raise ValueError(t_msg(lang, "该卡槽的高频类型不是 MIFARE Classic，不支持直接写卡", "Only MIFARE Classic slots support physical HF card writing"))
                    _, st_ac, ac = self._send(fd, CMD_HF14A_GET_ANTI_COLL_DATA)
                    if st_ac != STATUS_SUCCESS or len(ac) < 1:
                        raise ValueError(t_msg(lang, "读取卡槽防冲突数据失败", "Failed to read slot anti-collision data"))
                    uid_len = ac[0]
                    if uid_len not in (4, 7):
                        raise ValueError(t_msg(lang, f"暂仅支持 4 或 7 字节 UID 写卡（当前 {uid_len} 字节）", f"Only 4- or 7-byte UIDs supported (got {uid_len})"))
                    uid = ac[1 : 1 + uid_len]
                    atqa = ac[1 + uid_len : 3 + uid_len] if len(ac) >= 3 + uid_len else b"\x04\x00"
                    sak = ac[3 + uid_len] if len(ac) >= 4 + uid_len else 0x08

                    sectors = mf1_sector_count(hf_type)
                    block_count = 20 if hf_type == 1000 else (64 if hf_type == 1001 else (128 if hf_type == 1002 else 256))
                    blocks: list[bytes] = []
                    for start in range(0, block_count, 32):
                        cnt = min(32, block_count - start)
                        _, st_rd, raw = self._send(fd, CMD_MF1_READ_EMU_BLOCK_DATA, bytes([start, cnt]), timeout=4.0)
                        if st_rd != STATUS_SUCCESS or len(raw) != cnt * 16:
                            raise ValueError(t_msg(lang, f"读取卡槽第 {start} 块失败", f"Failed to read slot memory at block {start}"))
                        for i in range(cnt):
                            blocks.append(raw[i * 16 : (i + 1) * 16])

                    safe_b0, b0_repaired = build_safe_mf1_block0(uid, atqa, sak, blocks[0])
                    blocks[0] = safe_b0
                    if b0_repaired:
                        warnings.append(t_msg(lang, "已自动修正第 0 块卡号/BCC 校验字节，防止锁卡", "Auto-repaired Block 0 UID/BCC header for safe cloning"))

                    repaired_secs = []
                    for sec in range(sectors):
                        tblock = mf1_trailer_block(sec)
                        safe_tr, tr_rep = sanitize_mf1_trailer_for_write(blocks[tblock])
                        if tr_rep:
                            blocks[tblock] = safe_tr
                            repaired_secs.append(str(sec))
                    if repaired_secs:
                        warnings.append(t_msg(
                            lang,
                            f"已将扇区 {', '.join(repaired_secs[:4])} 异常控制位修复为安全出厂值 (FF078069)",
                            f"Sanitized invalid access bits to safe FF078069 in sector(s) {', '.join(repaired_secs[:4])}",
                        ))

                    self._progress("识别桌面上的空白卡", "Detecting blank writable card", lang=lang)
                    self._send(fd, CMD_CHANGE_MODE, bytes([1]))
                    _, st_scan, scan = self._send(fd, CMD_HF14A_SCAN, timeout=2.5)
                    if st_scan != STATUS_HF_TAG_OK or len(scan) < 5:
                        raise NoCardError(t_msg(
                            lang,
                            "未感应到空白卡：请将空白 UID/CUID 卡平贴设备背面读卡区",
                            "No blank card detected: hold a writable UID/CUID card flat on the back antenna",
                        ))
                    t_uid_len = scan[0]
                    if t_uid_len != len(uid):
                        raise ValueError(t_msg(
                            lang,
                            f"卡号长度不匹配：卡槽是 {len(uid)} 字节，放上的卡片是 {t_uid_len} 字节，请更换同规格空白卡",
                            f"UID length mismatch: slot is {len(uid)}-byte, blank card is {t_uid_len}-byte",
                        ))

                    write_method = ""
                    blocks_written = 0
                    slot_keys: list[bytes] = []
                    seen_sk = set(parsed_target_keys)
                    for sec in range(sectors):
                        tb = blocks[mf1_trailer_block(sec)]
                        for kb in (tb[0:6], tb[10:16]):
                            if not self._key_blank(kb) and kb not in seen_sk:
                                seen_sk.add(kb)
                                slot_keys.append(kb)

                    use_gen1a = False
                    if target_mode in ("auto", "gen1a"):
                        use_gen1a = self._gen1a_unlock(fd)
                        if target_mode == "gen1a" and not use_gen1a:
                            raise ValueError(t_msg(
                                lang,
                                "未检测到 Gen1A 后门指令 (0x40/0x43) 响应：请改用「自动 / CUID 模式」或更换 UID 后门卡",
                                "Card did not answer Gen1A backdoor (0x40/0x43): try Auto / CUID mode or a Gen1A UID card",
                            ))

                    if use_gen1a:
                        write_method = "gen1a"
                        for sec in range(sectors):
                            self._progress(f"Gen1A 写入扇区 {sec + 1}/{sectors}", f"Gen1A writing sector {sec + 1}/{sectors}", lang=lang)
                            first = mf1_first_block(sec)
                            cnt = 4 if sec < 32 else 16
                            for off in range(cnt):
                                blk = first + off
                                ok_b = self._gen1a_write_block(fd, blk, blocks[blk])
                                if not ok_b and self._gen1a_unlock(fd):
                                    ok_b = self._gen1a_write_block(fd, blk, blocks[blk])
                                if ok_b:
                                    blocks_written += 1
                                else:
                                    raise ValueError(t_msg(
                                        lang,
                                        f"Gen1A 写入第 {blk} 块失败（共成功 {blocks_written} 块），请保持卡片贴紧后重试",
                                        f"Gen1A write failed at block {blk} ({blocks_written} blocks written); keep card steady and retry",
                                    ))
                    else:
                        write_method = "cuid"
                        target_dict = list(parsed_target_keys)
                        seen_td = set(target_dict)
                        for khex in FAST_PUBLIC_KEYS:
                            kb = bytes.fromhex(khex)
                            if kb not in seen_td:
                                seen_td.add(kb)
                                target_dict.append(kb)
                        for kb in slot_keys:
                            if kb not in seen_td:
                                seen_td.add(kb)
                                target_dict.append(kb)

                        self._progress("验证空白卡现有扇区密钥", "Authenticating target card sectors", lang=lang)
                        t_found = self._check_keys_of_sectors(fd, sectors, target_dict, lang=lang, show_progress=True)
                        s0_keys = [(PICC_AUTHENT1B, t_found.get(1)), (PICC_AUTHENT1A, t_found.get(0))]
                        s0_keys = [(kt, kb) for kt, kb in s0_keys if kb is not None]
                        if not s0_keys:
                            raise ValueError(t_msg(
                                lang,
                                "未匹配到空白卡第 0 扇区的写入密钥，请在高级选项输入目标卡现有密钥后再写",
                                "Could not authenticate target Sector 0; provide the target card's current key in Advanced options",
                            ))

                        self._progress("正在写入第 0 块（卡号区）", "Writing Block 0 (UID)", lang=lang)
                        b0_ok = any(self._mf1_write_one_block(fd, 0, kt, kb, blocks[0]) for kt, kb in s0_keys)
                        if b0_ok:
                            blocks_written += 1
                        elif not allow_non_magic:
                            raise ValueError(t_msg(
                                lang,
                                "第 0 块（UID 卡号）拒绝写入：手边这张可能是普通不可改号 M1 卡，请换用可改号的 CUID / UID 魔术卡",
                                "Block 0 (UID) write rejected: target looks like a locked non-magic M1 card; swap to a CUID or UID magic card",
                            ))
                        else:
                            warnings.append(t_msg(
                                lang,
                                "第 0 块卡号未能修改（普通卡保护），已跳过仅写入后续扇区数据",
                                "Block 0 UID remained locked (non-magic card); wrote remaining sectors only",
                            ))

                        caps_w = self._get_device_capabilities(fd)
                        can_burst_write = CMD_MF1_WRITE_SECTOR_BLOCKS in caps_w
                        for sec in range(sectors):
                            self._progress(f"CUID 写入扇区 {sec + 1}/{sectors}", f"CUID writing sector {sec + 1}/{sectors}", lang=lang)
                            sec_cands = [(PICC_AUTHENT1A, t_found.get(sec * 2)), (PICC_AUTHENT1B, t_found.get(sec * 2 + 1))]
                            sec_cands = [(kt, kb) for kt, kb in sec_cands if kb is not None]
                            if not sec_cands:
                                warnings.append(t_msg(lang, f"空白卡 S{sec:02d} 无匹配密钥，已跳过", f"Target S{sec:02d} key unknown, skipped"))
                                continue
                            first = mf1_first_block(sec)
                            cnt = 4 if sec < 32 else 16
                            tblk = first + cnt - 1
                            if can_burst_write:
                                start_blk = 1 if sec == 0 else first
                                batch_cnt = (cnt - 1) if sec == 0 else cnt
                                payload_b = b"".join(blocks[start_blk + i] for i in range(batch_cnt))
                                p_kt, p_kb = sec_cands[0]
                                _, st_bw, raw_bw = self._send(
                                    fd,
                                    CMD_MF1_WRITE_SECTOR_BLOCKS,
                                    struct.pack("!BBB6s", start_blk, batch_cnt, p_kt, p_kb) + payload_b,
                                    timeout=5.0,
                                )
                                ok_mask = struct.unpack(">H", raw_bw[:2])[0] if st_bw == STATUS_HF_TAG_OK and len(raw_bw) >= 2 else 0
                                missing_idx = []
                                for i in range(batch_cnt):
                                    if (ok_mask >> i) & 1:
                                        blocks_written += 1
                                    else:
                                        missing_idx.append(i)
                                if missing_idx and len(sec_cands) > 1:
                                    s_kt, s_kb = sec_cands[1]
                                    data_fail = False
                                    for i in missing_idx:
                                        blk = start_blk + i
                                        if blk == tblk and data_fail:
                                            continue
                                        if self._mf1_write_one_block(fd, blk, s_kt, s_kb, blocks[blk]):
                                            blocks_written += 1
                                        elif blk != tblk:
                                            data_fail = True
                            else:
                                # Write data blocks BEFORE sector trailer so keys/permissions don't change mid-sector.
                                order = [first + off for off in range(cnt - 1) if (first + off) != 0] + [tblk]
                                for blk in order:
                                    if any(self._mf1_write_one_block(fd, blk, kt, kb, blocks[blk]) for kt, kb in sec_cands):
                                        blocks_written += 1

                    # Reset RF field then re-scan to verify UID matches slot.
                    self._progress("正在回读校验卡号", "Verifying written UID", lang=lang)
                    self._send(fd, CMD_CHANGE_MODE, bytes([0]))
                    self._send(fd, CMD_CHANGE_MODE, bytes([1]))
                    _, st_chk, scan_chk = self._send(fd, CMD_HF14A_SCAN, timeout=2.5)
                    verified = (
                        st_chk == STATUS_HF_TAG_OK
                        and len(scan_chk) >= 5
                        and scan_chk[1 : 1 + scan_chk[0]] == uid
                    )
                    uid_str = format_uid_spaced(uid)
                    msg = (
                        t_msg(
                            lang,
                            f"写卡完成：{blocks_written}/{block_count} 块已写入 {write_method.upper()} 卡（UID {uid_str} 回读校验通过）",
                            f"Write complete: {blocks_written}/{block_count} blocks written to {write_method.upper()} card (UID {uid_str} verified)",
                        )
                        if verified
                        else t_msg(
                            lang,
                            f"已写入 {blocks_written}/{block_count} 块（UID {uid_str} 回读未匹配，请复查）",
                            f"Wrote {blocks_written}/{block_count} blocks (UID {uid_str} read-back did not match — verify card)",
                        )
                    )
                    return {
                        "ok": blocks_written > 0,
                        "band": "hf",
                        "write_method": write_method,
                        "uid": uid_str,
                        "blocks_written": blocks_written,
                        "blocks_total": block_count,
                        "verified": verified,
                        "warnings": warnings,
                        "message": msg,
                    }
                finally:
                    self._send(fd, CMD_CHANGE_MODE, bytes([0]))
                    if st_act == STATUS_SUCCESS:
                        self._send(fd, CMD_SET_SLOT_ACTIVATED, bytes([prev_slot]))

            port, res = self.run_session(_exec)
            if not port or not res:
                raise ValueError(t_msg(lang, "未连接设备，演示模式不支持写实体卡", "Device disconnected — card writing is unavailable in Demo Mode"))
            return {"demo_mode": False, **res}
        finally:
            with COMPLETION_GUARD:
                COMPLETION_STATE["running"] = False
                COMPLETION_STATE["phase"] = ""
                COMPLETION_STATE["phase_zh"] = ""
                COMPLETION_STATE["phase_en"] = ""
                COMPLETION_STATE["stage"] = ""

    def clear_slot(self, slot: int):
        if not 0 <= slot <= 7:
            raise ValueError("slot must be 0..7")

        def _exec(fd):
            self._send(fd, CMD_DELETE_SLOT_SENSE_TYPE, bytes([slot, 2]))
            self._send(fd, CMD_DELETE_SLOT_SENSE_TYPE, bytes([slot, 1]))
            self._send(fd, CMD_DELETE_SLOT_TAG_NICK, bytes([slot, 2]))
            self._send(fd, CMD_DELETE_SLOT_TAG_NICK, bytes([slot, 1]))
            _, st_save, _ = self._send(fd, CMD_SLOT_DATA_CONFIG_SAVE)
            return st_save == STATUS_SUCCESS

        known = load_known_cards()
        filtered_known = {k: v for k, v in known.items() if not (isinstance(v, dict) and v.get("slot") == slot)}
        if len(filtered_known) != len(known):
            save_known_cards(filtered_known)
        set_slot_needs_data_read(slot, False)

        port, ok = self.run_session(_exec)
        if port:
            self._invalidate_caches()
            return {"ok": bool(ok), "demo_mode": False, "slot": slot}
        self.demo_slots[slot] = {
            "slot": slot,
            "hf_type": 0, "hf_name": "未配置", "hf_nick": "", "hf_enabled": False, "hf_uid": "",
            "lf_type": 0, "lf_name": "未配置", "lf_nick": "", "lf_enabled": False, "lf_uid": "",
        }
        return {"ok": True, "demo_mode": True, "slot": slot}

    def save_to_flash(self):
        def _exec(fd):
            _, st1, _ = self._send(fd, CMD_SLOT_DATA_CONFIG_SAVE)
            _, st2, _ = self._send(fd, CMD_SAVE_SETTINGS)
            return st1 == STATUS_SUCCESS and st2 == STATUS_SUCCESS

        port, ok = self.run_session(_exec)
        if port:
            self._invalidate_caches()
            return {"ok": bool(ok), "demo_mode": False}
        return {"ok": True, "demo_mode": True}

    def get_polling_config(self, lang: str = "zh-CN"):
        def _exec(fd):
            _, st, raw = self._send(fd, CMD_GET_POLLING_CONFIG, timeout=3.0)
            if st != STATUS_SUCCESS or len(raw) != 3:
                return None
            return {"enabled": bool(raw[0]), "interval_ms": (raw[1] << 8) | raw[2]}

        port, res = self.run_session(_exec)
        if port and res is not None:
            return {"demo_mode": False, **res}
        if port:
            raise ValueError(t_msg(lang, "设备不支持自动轮询，请先刷入 v4 (ux4) 或更新固件", "Device does not support auto-polling — flash v4 (ux4) or newer firmware"))
        raise ValueError(t_msg(lang, "未连接设备，无法读取自动轮询配置", "Device disconnected — cannot read auto-polling configuration"))

    def set_polling_config(self, enabled: bool, interval_ms: int, lang: str = "zh-CN"):
        interval_ms = int(interval_ms)
        if not 300 <= interval_ms <= 5000:
            raise ValueError(t_msg(lang, "轮换间隔需在 300–5000 毫秒之间", "Polling interval must be between 300 and 5000 ms"))

        def _exec(fd):
            payload = bytes([1 if enabled else 0, (interval_ms >> 8) & 0xFF, interval_ms & 0xFF])
            _, st, _ = self._send(fd, CMD_SET_POLLING_CONFIG, payload, timeout=3.0)
            return st == STATUS_SUCCESS

        port, ok = self.run_session(_exec)
        if port:
            self._invalidate_caches()
            return {"ok": bool(ok), "demo_mode": False, "enabled": bool(enabled), "interval_ms": interval_ms}
        raise ValueError(t_msg(lang, "未连接设备，演示模式不支持修改自动轮询配置", "Device disconnected — auto-polling settings unavailable in Demo Mode"))

    def read_slot_dump(self, slot: int, lang: str = "zh-CN"):
        if not 0 <= slot <= 7:
            raise ValueError("slot must be 0..7")

        def _read_lf_uid(fd, lf_type: int) -> str:
            if lf_type in (100, 101):
                _, st_lf, lf = self._send(fd, CMD_EM410X_GET_EMU_ID)
                if st_lf == STATUS_SUCCESS:
                    if len(lf) >= 7:
                        return format_uid_spaced(lf[2:7])
                    if len(lf) == 5:
                        return format_uid_spaced(lf[:5])
            elif lf_type == 200:
                _, st_lf, lf = self._send(fd, CMD_HIDPROX_GET_EMU_ID)
                if st_lf == STATUS_SUCCESS and len(lf) >= 3:
                    return format_uid_spaced(lf)
            return ""

        def _exec(fd):
            _, st_act, act = self._send(fd, CMD_GET_ACTIVE_SLOT)
            prev_slot = act[0] if st_act == STATUS_SUCCESS and act else 0
            _, st_info, info = self._send(fd, CMD_GET_SLOT_INFO)
            if st_info == STATUS_SUCCESS and len(info) >= 32:
                hf_type, lf_type = struct.unpack(">HH", info[slot * 4 : (slot + 1) * 4])
            else:
                hf_type, lf_type = 0, 0

            if hf_type == 0 and lf_type == 0:
                return {
                    "supported": False,
                    "reason": t_msg(
                        lang,
                        "该卡位为空卡位，暂无可透视数据。",
                        "This slot is empty; no card data to inspect.",
                    ),
                }

            if prev_slot != slot:
                self._send(fd, CMD_SET_SLOT_ACTIVATED, bytes([slot]))
            try:
                lf_uid_hex = _read_lf_uid(fd, lf_type) if lf_type != 0 else ""

                hf_uid_hex = ""
                atqa_hex = ""
                sak_hex = ""
                if hf_type != 0:
                    _, st_ac, ac = self._send(fd, CMD_HF14A_GET_ANTI_COLL_DATA)
                    if st_ac == STATUS_SUCCESS and len(ac) >= 1:
                        uid_len = ac[0]
                        if uid_len in (4, 7, 10) and len(ac) >= 1 + uid_len:
                            hf_uid_hex = format_uid_spaced(ac[1 : 1 + uid_len])
                            if len(ac) >= 3 + uid_len:
                                atqa_hex = ac[1 + uid_len : 3 + uid_len].hex().upper()
                            if len(ac) >= 4 + uid_len:
                                sak_hex = f"{ac[3 + uid_len]:02X}"

                if hf_type == 0 and lf_type in (100, 101, 200):
                    anatomy = analyze_slot_dump(
                        slot,
                        [],
                        hf_type=0,
                        lf_type=lf_type,
                        lf_uid_hex=lf_uid_hex,
                        demo_mode=False,
                    )
                    return {
                        "supported": True,
                        "kind": "lf",
                        "demo_mode": False,
                        "slot": slot,
                        "lf_type": lf_type,
                        "uid_hex": lf_uid_hex,
                        "anatomy": anatomy,
                    }

                if hf_type not in MF1_TYPES:
                    tname = TAG_NAMES.get(hf_type if hf_type != 0 else lf_type, hf_type)
                    chip = classify_card(
                        hf_type=hf_type,
                        lf_type=lf_type,
                        atqa=atqa_hex,
                        sak=sak_hex,
                        uid_hex=hf_uid_hex or lf_uid_hex,
                    )
                    anatomy = {
                        "chip": chip,
                        "diagnostics": list(chip.get("diagnostics", [])),
                    }
                    if lf_type:
                        anatomy["lf"] = decode_lf_bitstream(lf_type, lf_uid_hex)
                    return {
                        "supported": False,
                        "slot": slot,
                        "hf_type": hf_type,
                        "lf_type": lf_type,
                        "uid_hex": hf_uid_hex or lf_uid_hex,
                        "reason": t_msg(
                            lang,
                            f"该卡位当前高频类型为 {tname}，仅 MIFARE Classic 卡支持 16 储物柜透视。",
                            f"Current HF type is {tname}; only MIFARE Classic cards support sector-map inspection.",
                        ),
                        "anatomy": anatomy,
                    }

                block_count = 20 if hf_type == 1000 else 64
                blocks = []
                for start in range(0, block_count, 32):
                    cnt = min(32, block_count - start)
                    _, st_rd, raw = self._send(fd, CMD_MF1_READ_EMU_BLOCK_DATA, bytes([start, cnt]))
                    if st_rd != STATUS_SUCCESS:
                        return {
                            "supported": False,
                            "reason": t_msg(lang, f"读取块 {start} 失败 (status=0x{st_rd:02x})", f"Failed to read block {start} (status=0x{st_rd:02x})"),
                        }
                    for i in range(cnt):
                        blocks.append(raw[i * 16 : (i + 1) * 16])
                return {
                    "supported": True,
                    "kind": "mf1",
                    "blocks": blocks,
                    "hf_type": hf_type,
                    "lf_type": lf_type,
                    "lf_uid_hex": lf_uid_hex,
                    "sak": sak_hex,
                    "atqa": atqa_hex,
                }
            finally:
                if prev_slot != slot:
                    self._send(fd, CMD_SET_SLOT_ACTIVATED, bytes([prev_slot]))

        port, res = self.run_session(_exec)
        if not port:
            demo = self.demo_slots[slot]
            hf_type = int(demo.get("hf_type", 0))
            lf_type = int(demo.get("lf_type", 0))
            lf_uid_hex = demo.get("lf_uid", "")
            hf_uid_hex = demo.get("hf_uid", "")
            if hf_type == 0 and lf_type in (100, 101, 200):
                anatomy = analyze_slot_dump(
                    slot,
                    [],
                    hf_type=0,
                    lf_type=lf_type,
                    lf_uid_hex=lf_uid_hex,
                    demo_mode=True,
                )
                return {
                    "supported": True,
                    "kind": "lf",
                    "demo_mode": True,
                    "slot": slot,
                    "lf_type": lf_type,
                    "uid_hex": lf_uid_hex,
                    "anatomy": anatomy,
                }
            if hf_type not in MF1_TYPES:
                if hf_type == 0 and lf_type == 0:
                    return {
                        "supported": False,
                        "demo_mode": True,
                        "slot": slot,
                        "reason": t_msg(lang, "该卡位为空卡位，暂无可透视数据。", "This slot is empty; no card data to inspect."),
                    }
                tname = TAG_NAMES.get(hf_type, hf_type)
                chip = classify_card(hf_type=hf_type, lf_type=lf_type, uid_hex=hf_uid_hex or lf_uid_hex)
                return {
                    "supported": False,
                    "demo_mode": True,
                    "slot": slot,
                    "hf_type": hf_type,
                    "lf_type": lf_type,
                    "uid_hex": hf_uid_hex or lf_uid_hex,
                    "reason": t_msg(
                        lang,
                        f"该卡位当前高频类型为 {tname}，仅 MIFARE Classic 卡支持 16 储物柜透视。",
                        f"Current HF type is {tname}; only MIFARE Classic cards support sector-map inspection.",
                    ),
                    "anatomy": {"chip": chip, "diagnostics": list(chip.get("diagnostics", []))},
                }
            uid_bytes = bytes.fromhex(normalize_uid(hf_uid_hex or "DEADBEEF"))[:4].ljust(4, b"\x00")
            block0 = uid_bytes + bytes.fromhex("55880400C102030405060708090A0B0C")[:12]
            trailer_default = b"\x00" * 6 + bytes.fromhex("FF078069") + b"\x00" * 6
            total_blk = 20 if hf_type == 1000 else 64
            blocks = [block0 if idx == 0 else (trailer_default if idx % 4 == 3 else b"\x00" * 16) for idx in range(total_blk)]
            return self._format_dump(slot, blocks, demo_mode=True, hf_type=hf_type, lf_type=lf_type, lf_uid_hex=lf_uid_hex)
        if not res or not res.get("supported"):
            fallback_reason = t_msg(lang, "读取失败", "Read failed")
            out = {"supported": False, "demo_mode": False, "reason": res.get("reason", fallback_reason) if res else fallback_reason}
            if res and "anatomy" in res:
                for k in ("slot", "hf_type", "lf_type", "uid_hex", "anatomy"):
                    if k in res:
                        out[k] = res[k]
            return out
        if res.get("kind") == "lf":
            return res
        return self._format_dump(
            slot,
            res["blocks"],
            demo_mode=False,
            hf_type=res.get("hf_type", 1001),
            lf_type=res.get("lf_type", 0),
            lf_uid_hex=res.get("lf_uid_hex", ""),
            sak=res.get("sak", ""),
            atqa=res.get("atqa", ""),
        )

    @staticmethod
    def _format_dump(
        slot: int,
        blocks: list[bytes],
        demo_mode: bool,
        hf_type: int = 1001,
        lf_type: int = 0,
        lf_uid_hex: str = "",
        sak: str = "",
        atqa: str = "",
    ):
        sectors = []
        payload_bytes = bytearray()
        masked_blocks: list[bytes] = []
        common_default_keys = frozenset({
            b"\x00" * 6,
            b"\xff" * 6,
            bytes.fromhex("A0A1A2A3A4A5"),
            bytes.fromhex("D3F7D3F7D3F7"),
        })
        custom_key_empty_sectors = 0
        total_blocks = len(blocks)
        total_sectors = 32 + (total_blocks - 128) // 16 if total_blocks > 128 else total_blocks // 4
        for sec in range(total_sectors):
            first = sec * 4 if sec < 32 else 128 + (sec - 32) * 16
            blk_cnt = 4 if sec < 32 else 16
            sec_blocks = []
            sec_has_data = False
            sec_has_custom_key = False
            for off in range(blk_cnt):
                idx = first + off
                b = blocks[idx]
                if off == blk_cnt - 1:
                    if sec > 0 and (b[0:6] not in common_default_keys or b[10:16] not in common_default_keys):
                        sec_has_custom_key = True
                    access_bytes = b[6:10]
                    access_hex = access_bytes.hex().upper()
                    masked_blocks.append(b"\x00" * 6 + access_bytes + b"\x00" * 6)
                    sec_blocks.append({
                        "index": idx,
                        "is_trailer": True,
                        "access": access_hex,
                        "access_decoded": decode_access_bits(access_bytes),
                        "hex": None,
                    })
                else:
                    masked_blocks.append(b)
                    if sec > 0:
                        payload_bytes.extend(b)
                        if any(b):
                            sec_has_data = True
                    sec_blocks.append({"index": idx, "is_trailer": False, "hex": b.hex().upper()})
            if sec > 0 and sec_has_custom_key and not sec_has_data:
                custom_key_empty_sectors += 1
            sectors.append({"sector": sec, "blocks": sec_blocks})

        entropy = 0.0
        printable_ratio = 0.0
        if payload_bytes:
            counts = {}
            for byte in payload_bytes:
                counts[byte] = counts.get(byte, 0) + 1
            n = len(payload_bytes)
            entropy = round(-sum((c / n) * math.log2(c / n) for c in counts.values()), 2)
            if entropy == 0:
                entropy = 0.0
            printable_ratio = round(sum(1 for x in payload_bytes if 32 <= x < 127) / n * 100, 1)

        uid_bytes = blocks[0][:4] if blocks else b"\x00\x00\x00\x00"
        slot_flag = False if demo_mode else bool(load_styles().get(str(slot), {}).get("needs_data_read", False))
        needs_data_read = slot_flag or (custom_key_empty_sectors > 0 and not any(payload_bytes))
        anatomy = analyze_slot_dump(
            slot,
            masked_blocks,
            hf_type=hf_type,
            lf_type=lf_type,
            lf_uid_hex=lf_uid_hex,
            sak=sak,
            atqa=atqa,
            demo_mode=demo_mode,
        )
        return {
            "supported": True,
            "kind": "mf1",
            "demo_mode": demo_mode,
            "slot": slot,
            "uid_hex": " ".join(f"{x:02X}" for x in uid_bytes),
            "uid_dec_be": int.from_bytes(uid_bytes, "big"),
            "uid_dec_le": int.from_bytes(uid_bytes, "little"),
            "entropy": entropy,
            "printable_ratio": printable_ratio,
            "custom_key_empty_sectors": custom_key_empty_sectors,
            "needs_data_read": needs_data_read,
            "sectors": sectors,
            "anatomy": anatomy,
        }

    def _scan_once(self, fd, include_lf: bool = True, lang: str = "zh-CN"):
        """Execute reader scan (HF, optionally LF) and preserve original device mode."""
        _, st_mode, mode_raw = self._send(fd, CMD_GET_DEVICE_MODE)
        prev_mode = mode_raw[0] if st_mode == STATUS_SUCCESS and mode_raw else 0
        scan_res = {
            "found": False,
            "message": t_msg(
                lang,
                "没有感应到卡片，请将实体卡紧贴在变色龙背面中心后再试。",
                "No card detected — hold the physical card flat on the back antenna and try again.",
            ),
        }
        try:
            if prev_mode != 1:
                self._send(fd, CMD_CHANGE_MODE, bytes([1]))
            _, st_hf, hf = self._send(fd, CMD_HF14A_SCAN, timeout=1.5)
            if st_hf == STATUS_HF_TAG_OK and len(hf) >= 4:
                uid_len = hf[0]
                uid = hf[1 : 1 + uid_len]
                atqa = hf[1 + uid_len : 3 + uid_len]
                sak = hf[3 + uid_len] if len(hf) > 3 + uid_len else 0
                ats_len = hf[4 + uid_len] if len(hf) > 4 + uid_len else 0
                ats = hf[5 + uid_len : 5 + uid_len + ats_len] if ats_len and len(hf) >= 5 + uid_len + ats_len else b""
                atqa_hex = atqa.hex().upper()
                sak_hex = f"{sak:02X}"
                uid_spaced = format_uid_spaced(uid)
                card_guess = (
                    "高频门禁卡 (MIFARE Classic 1K)" if sak == 0x08
                    else ("高频门禁/标签 (NTAG)" if sak == 0x00 else f"高频卡 (SAK=0x{sak:02X})")
                )
                chip = classify_card(
                    atqa=atqa_hex,
                    sak=sak_hex,
                    ats=ats.hex().upper() if ats else "",
                    uid_hex=uid_spaced,
                )
                scan_res = {
                    "found": True,
                    "freq": "HF (13.56 MHz)",
                    "card_type": card_guess,
                    "uid_hex": uid_spaced,
                    "uid_dec": int.from_bytes(uid, "big") if len(uid) <= 8 else 0,
                    "atqa": atqa_hex,
                    "sak": sak_hex,
                    "chip": chip,
                    "diagnostics": chip["diagnostics"],
                }
            elif include_lf:
                _, st_lf, lf = self._send(fd, CMD_EM410X_SCAN, timeout=2.0)
                if st_lf == STATUS_LF_TAG_OK and len(lf) >= 5:
                    uid_spaced = format_uid_spaced(lf[:5])
                    chip = classify_card(lf_type=100, uid_hex=uid_spaced)
                    scan_res = {
                        "found": True,
                        "freq": "LF (125 kHz)",
                        "card_type": "低频 ID 卡 (EM410X)",
                        "uid_hex": uid_spaced,
                        "uid_dec": int.from_bytes(lf[:5], "big"),
                        "atqa": "",
                        "sak": "",
                        "chip": chip,
                        "diagnostics": chip["diagnostics"],
                    }
        finally:
            self._send(fd, CMD_CHANGE_MODE, bytes([0]))
        return scan_res

    def probe_card(self, include_lf: bool = False, lang: str = "zh-CN"):
        """Non-blocking card presence check for Auto-Sense HUD."""
        def _exec(fd):
            scan_res = self._scan_once(fd, include_lf=include_lf, lang=lang)
            if scan_res.get("found"):
                is_lf = "LF" in scan_res["freq"]
                records = self._get_device_slot_uids(fd)
                duplicate, suggested_slot = self._find_duplicate_and_empty(records, is_lf, scan_res["uid_hex"], lang=lang)
                scan_res["duplicate"] = duplicate
                scan_res["suggested_slot"] = suggested_slot
            return scan_res

        try:
            port, res = self.run_session_nowait(_exec)
        except Exception as exc:
            return {"demo_mode": False, "busy": False, "found": False, "error": str(exc)}
        if port is None and self._lock.locked():
            return {"demo_mode": False, "busy": True, "found": False}
        if not port:
            return {"demo_mode": True, "busy": False, "found": False}
        return {"demo_mode": False, "busy": False, **(res or {"found": False})}

    def quick_scan(self, demo_uid: str | None = None, lang: str = "zh-CN"):
        def _exec(fd):
            scan_res = self._scan_once(fd, include_lf=True, lang=lang)
            if scan_res.get("found"):
                is_lf = "LF" in scan_res["freq"]
                records = self._collect_device_slot_uids(fd)
                self._slot_uid_cache = records
                duplicate, suggested_slot = self._find_duplicate_and_empty(records, is_lf, scan_res["uid_hex"], lang=lang)
                scan_res["duplicate"] = duplicate
                scan_res["suggested_slot"] = suggested_slot
            return scan_res

        port, res = self.run_session(_exec)
        if not port:
            raw_hex = normalize_uid(demo_uid or "DE AD BE EF")
            uid_bytes = bytes.fromhex(raw_hex)
            uid_spaced = format_uid_spaced(uid_bytes)
            slot_records = [
                {
                    "slot": s["slot"],
                    "hf_uid": s.get("hf_uid", ""),
                    "lf_uid": s.get("lf_uid", ""),
                    "nick": s.get("hf_nick") or s.get("lf_nick") or "",
                    "is_empty": s["hf_type"] == 0 and s["lf_type"] == 0,
                }
                for s in self.demo_slots
            ]
            duplicate, suggested_slot = self._find_duplicate_and_empty(slot_records, False, uid_spaced, lang=lang)
            demo_chip = classify_card(atqa="0004", sak="08", uid_hex=uid_spaced)
            return {
                "demo_mode": True,
                "found": True,
                "freq": "HF (13.56 MHz)",
                "card_type": "高频门禁卡 (演示卡片)",
                "uid_hex": uid_spaced,
                "uid_dec": int.from_bytes(uid_bytes, "big") if len(uid_bytes) <= 8 else 0,
                "atqa": "0400",
                "sak": "08",
                "chip": demo_chip,
                "diagnostics": demo_chip["diagnostics"],
                "duplicate": duplicate,
                "suggested_slot": suggested_slot,
            }
        return {"demo_mode": False, **(res or {"found": False, "message": t_msg(lang, "扫描失败", "Scan failed")})}

    def export_metadata_backup(self):
        status = self.get_status()
        slots = self.get_slots()
        payload = {
            "exported_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
            "note": "Redacted slot & device configuration snapshot (no sector keys stored).",
            "status": status,
            "slots": slots,
        }
        out_path = BACKUPS_DIR / f"slots-snapshot-{time.strftime('%Y%m%d-%H%M%S')}.json"
        out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        return {"saved_path": str(out_path), "filename": out_path.name, "snapshot": payload}


def inspect_dfu_packages():
    items = []
    candidates = [
        ("stock", "官方原版回滚包 (v2.3.0)", BACKUPS_DIR / "ultra-dfu-app-v2.3.0-stock.zip"),
        ("custom", "极速稳健定制版 v2 (v2.3.0-ux)", DIST_DIR / "ultra-dfu-app-ux.zip"),
        ("custom", "极速稳健定制版 v3 (v2.3.0-ux3 · 长按A智能克隆)", DIST_DIR / "ultra-dfu-app-ux-v3.zip"),
        ("custom", "极速稳健定制版 v4 (v2.3.0-ux4 · 长按A智能克隆 + 读卡器场自动轮槽)", DIST_DIR / "ultra-dfu-app-ux-v4.zip"),
        ("custom", "极速稳健定制版 v5.1 (v2.3.0-ux5.1 · 双通道防撞包 + 极速BLE + 扇区批量读写)", DIST_DIR / "ultra-dfu-app-ux-v5.zip"),
    ]
    for kind, label, path in candidates:
        if path.exists():
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
            valid = False
            files = []
            try:
                with zipfile.ZipFile(path, "r") as zf:
                    valid = zf.testzip() is None
                    files = zf.namelist()
            except Exception:
                valid = False
            items.append({
                "kind": kind,
                "label": label,
                "exists": True,
                "filename": path.name,
                "path": str(path),
                "size_bytes": path.stat().st_size,
                "sha256": digest,
                "zip_valid": valid,
                "files": files,
            })
        else:
            items.append({
                "kind": kind,
                "label": label,
                "exists": False,
                "filename": path.name,
                "path": str(path),
            })
    return items


# Live state of the key-completion task (read without touching the serial lock, so the
# UI can show real progress while the task itself is running).
COMPLETION_STATE = {"running": False, "slot": None, "mode": "", "phase": "", "phase_zh": "", "phase_en": "", "started_at": 0.0, "message": ""}
COMPLETION_GUARD = threading.Lock()

AUTO_RECOVER_STATE = {
    "running": False,
    "run_id": 0,
    "status": "idle",
    "records_total": 0,
    "phase_zh": "",
    "phase_en": "",
    "message_zh": "",
    "message_en": "",
    "updated_slots": [],
    "started_at": 0.0,
    "finished_at": 0.0,
    "last_sig": "",
}
AUTO_RECOVER_GUARD = threading.RLock()


def _auto_recover_snapshot_unlocked(lang: str = "zh-CN") -> dict:
    snap = dict(AUTO_RECOVER_STATE)
    snap["updated_slots"] = [dict(x) for x in (AUTO_RECOVER_STATE.get("updated_slots") or [])]
    elapsed = (
        time.time() - snap["started_at"]
        if snap["running"]
        else max(0.0, (snap.get("finished_at") or 0.0) - (snap.get("started_at") or 0.0))
    )
    return {
        "running": bool(snap["running"]),
        "run_id": int(snap["run_id"]),
        "status": snap["status"],
        "records_total": int(snap["records_total"]),
        "phase": t_msg(lang, snap.get("phase_zh") or "", snap.get("phase_en") or ""),
        "message": t_msg(lang, snap.get("message_zh") or "", snap.get("message_en") or ""),
        "updated_slots": snap["updated_slots"],
        "elapsed": round(elapsed, 1),
    }


def _auto_recover_snapshot(lang: str = "zh-CN") -> dict:
    with AUTO_RECOVER_GUARD:
        return _auto_recover_snapshot_unlocked(lang)

BRIDGE = ChameleonSerial()
AUTH = auth_mod.AuthManager()


class StudioHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(WEB_DIR), **kwargs)

    def end_headers(self):
        if not str(getattr(self, "path", "")).startswith("/api/"):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, format, *args):
        pass

    def _auth_manager(self) -> auth_mod.AuthManager:
        return getattr(self.server, "auth_manager", None) or AUTH

    def _get_session_token(self) -> str | None:
        raw_cookie = self.headers.get("Cookie", "")
        if not raw_cookie:
            return None
        jar = http.cookies.SimpleCookie()
        try:
            jar.load(raw_cookie)
        except Exception:
            return None
        morsel = jar.get(auth_mod.SESSION_COOKIE_NAME)
        return morsel.value if morsel else None

    def _client_ip(self) -> str:
        if self.client_address and len(self.client_address) >= 1:
            return str(self.client_address[0])
        return "127.0.0.1"

    def _require_api_auth(self, method: str, path: str) -> bool:
        if not path.startswith("/api/"):
            return True
        if self._auth_manager().is_request_allowed(method, path, self._get_session_token()):
            return True
        self._send_json(401, {"error": "Authentication required", "code": "AUTH_REQUIRED"})
        return False

    def _send_json(self, code: int, obj: dict, extra_headers: list[tuple[str, str]] | None = None):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if extra_headers:
            for k, v in extra_headers:
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}
        if length > 1024 * 1024:
            raise ValueError("Request body too large")
        parsed = json.loads(self.rfile.read(length).decode("utf-8"))
        if not isinstance(parsed, dict):
            raise ValueError("JSON body must be an object")
        return parsed

    def _lang(self) -> str:
        hdr = self.headers.get("X-Studio-Lang") or self.headers.get("Accept-Language") or "zh-CN"
        return "en" if str(hdr).lower().startswith("en") else "zh-CN"

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        lang = self._lang()
        if not self._require_api_auth("GET", path):
            return
        if path == "/api/auth/status":
            return self._send_json(200, self._auth_manager().get_status(self._get_session_token()))
        if path == "/api/status":
            return self._send_json(200, BRIDGE.get_status(lang=lang))
        if path == "/api/slots":
            return self._send_json(200, BRIDGE.get_slots())
        if path == "/api/styles":
            return self._send_json(200, {"styles": load_styles()})
        if path == "/api/dictionaries":
            return self._send_json(200, get_dictionary_meta())
        if path.startswith("/api/slot/") and path.endswith("/dump"):
            parts = path.strip("/").split("/")
            if len(parts) == 4 and parts[2].isdigit():
                return self._send_json(200, BRIDGE.read_slot_dump(int(parts[2]), lang=lang))
            return self._send_json(400, {"error": "Invalid slot index"})
        m = re.fullmatch(r"/api/slot/(\d)/detection-count", path)
        if m:
            try:
                return self._send_json(200, BRIDGE.detection_count(int(m.group(1)), lang=lang))
            except Exception as exc:
                return self._send_json(400, {"error": str(exc)})
        if path == "/api/complete-status":
            with COMPLETION_GUARD:
                snap = dict(COMPLETION_STATE)
            elapsed = time.time() - snap["started_at"] if snap["running"] else 0.0
            phase = t_msg(lang, snap.get("phase_zh") or snap.get("phase") or "", snap.get("phase_en") or snap.get("phase") or "")
            return self._send_json(200, {**snap, "phase": phase, "elapsed": round(elapsed, 1)})
        if path == "/api/auto-recover/status":
            return self._send_json(200, _auto_recover_snapshot(lang))
        if path == "/api/settings/polling":
            try:
                return self._send_json(200, BRIDGE.get_polling_config(lang=lang))
            except Exception as exc:
                return self._send_json(400, {"error": str(exc), "needs_v4_firmware": True})
        if path == "/api/firmware/packages":
            return self._send_json(200, {"packages": inspect_dfu_packages()})
        if path == "/":
            self.path = "/index.html"
        return super().do_GET()

    def _handle_auth_post(self, path: str, body: dict) -> bool:
        if not path.startswith("/api/auth/"):
            return False
        mgr = self._auth_manager()
        token = self._get_session_token()
        ip = self._client_ip()
        try:
            if path == "/api/auth/setup/init":
                res = mgr.setup_init(token)
                self._send_json(200, res)
                return True
            if path == "/api/auth/setup/confirm":
                res, cookie = mgr.setup_confirm(
                    token,
                    setup_token=body.get("setup_token"),
                    username=body.get("username"),
                    password=body.get("password"),
                    recovery_confirm=body.get("recovery_confirm"),
                )
                self._send_json(200, res, extra_headers=[("Set-Cookie", cookie)])
                return True
            if path == "/api/auth/login":
                res, cookie = mgr.login(
                    ip,
                    username=body.get("username"),
                    password=body.get("password"),
                    totp_code=body.get("totp_code"),
                )
                headers = [("Set-Cookie", cookie)] if cookie else None
                self._send_json(200, res, extra_headers=headers)
                return True
            if path == "/api/auth/logout":
                res, cookie = mgr.logout(token)
                self._send_json(200, res, extra_headers=[("Set-Cookie", cookie)])
                return True
            if path == "/api/auth/toggle":
                res, cookie = mgr.toggle(
                    token,
                    enabled=body.get("enabled"),
                    password=body.get("password"),
                    totp_code=body.get("totp_code"),
                )
                headers = [("Set-Cookie", cookie)] if cookie else None
                self._send_json(200, res, extra_headers=headers)
                return True
            if path == "/api/auth/password/change":
                res, cookie = mgr.change_password(
                    token,
                    current_password=body.get("current_password"),
                    new_password=body.get("new_password"),
                    totp_code=body.get("totp_code"),
                )
                self._send_json(200, res, extra_headers=[("Set-Cookie", cookie)])
                return True
            if path == "/api/auth/mfa/setup":
                res = mgr.mfa_setup(token)
                self._send_json(200, res)
                return True
            if path == "/api/auth/mfa/enable":
                res = mgr.mfa_enable(token, totp_code=body.get("totp_code"))
                self._send_json(200, res)
                return True
            if path == "/api/auth/mfa/disable":
                res = mgr.mfa_disable(
                    token,
                    password=body.get("password"),
                    totp_code=body.get("totp_code"),
                    recovery_key=body.get("recovery_key"),
                )
                self._send_json(200, res)
                return True
            if path == "/api/auth/recovery/rotate/init":
                res = mgr.recovery_rotate_init(
                    token,
                    password=body.get("password"),
                    totp_code=body.get("totp_code"),
                )
                self._send_json(200, res)
                return True
            if path == "/api/auth/recovery/rotate/confirm":
                res = mgr.recovery_rotate_confirm(
                    token,
                    rotate_token=body.get("rotate_token"),
                    recovery_confirm=body.get("recovery_confirm"),
                )
                self._send_json(200, res)
                return True
            if path == "/api/auth/recover/init":
                res = mgr.recover_init(
                    ip,
                    username=body.get("username"),
                    recovery_key=body.get("recovery_key"),
                )
                self._send_json(200, res)
                return True
            if path == "/api/auth/recover/complete":
                res, cookie = mgr.recover_complete(
                    ip,
                    recover_token=body.get("recover_token"),
                    new_password=body.get("new_password"),
                    new_recovery_confirm=body.get("new_recovery_confirm"),
                    disable_mfa=body.get("disable_mfa", False),
                )
                self._send_json(200, res, extra_headers=[("Set-Cookie", cookie)])
                return True
            self._send_json(404, {"error": "Not found"})
            return True
        except auth_mod.AuthError as err:
            self._send_json(err.status, err.to_dict())
            return True

    def do_POST(self):
        path = urllib.parse.urlparse(self.path).path
        lang = self._lang()
        if not self._require_api_auth("POST", path):
            return
        try:
            body = self._read_json()
            if self._handle_auth_post(path, body):
                return
            if path == "/api/slots/active":
                return self._send_json(200, BRIDGE.set_active_slot(int(body["slot"])))
            if path == "/api/slots/nick":
                return self._send_json(200, BRIDGE.set_slot_nick(int(body["slot"]), int(body.get("sense", 2)), str(body.get("nick", ""))))
            if path == "/api/slots/import-scan":
                raw_keys = body.get("sector_keys")
                if raw_keys is not None and not isinstance(raw_keys, list):
                    raise ValueError("sector_keys must be a list")
                return self._send_json(200, BRIDGE.import_scanned_card(
                    int(body["slot"]),
                    str(body.get("freq", "HF")),
                    str(body["uid_hex"]),
                    str(body.get("atqa", "0400")),
                    str(body.get("sak", "08")),
                    str(body.get("nick", t_msg(lang, "新卡片", "New Card"))),
                    str(body.get("icon", "card")),
                    str(body.get("theme", "graphite")),
                    sector_keys=raw_keys,
                    use_factory_keys=bool(body.get("use_factory_keys", False)),
                    defer_decrypt=bool(body.get("defer_decrypt", False)),
                    lang=lang,
                ))
            if path == "/api/slots/clear":
                return self._send_json(200, BRIDGE.clear_slot(int(body["slot"])))
            if path == "/api/styles":
                slot_key = str(int(body["slot"]))
                styles = load_styles()
                prev = styles.get(slot_key, {}) if isinstance(styles.get(slot_key), dict) else {}
                styles[slot_key] = {
                    "icon": str(body.get("icon", "card"))[:16],
                    "theme": str(body.get("theme", "graphite")),
                    "needs_data_read": bool(prev.get("needs_data_read", False)),
                }
                save_styles(styles)
                return self._send_json(200, {"ok": True, "styles": styles})
            if path == "/api/slots/save":
                return self._send_json(200, BRIDGE.save_to_flash())
            m = re.fullmatch(r"/api/slot/(\d)/complete-keys", path)
            if m:
                raw_keys = body.get("known_keys")
                if raw_keys is not None and not isinstance(raw_keys, list):
                    raise ValueError("known_keys must be a list")
                raw_tier = body.get("dict_tier")
                if raw_tier is not None and not isinstance(raw_tier, str):
                    raise ValueError("dict_tier must be a string")
                custom_dic_text = body.get("custom_dic_text")
                if custom_dic_text is not None and not isinstance(custom_dic_text, str):
                    raise ValueError("custom_dic_text must be a string")
                return self._send_json(200, BRIDGE.complete_slot_keys(
                    int(m.group(1)),
                    str(body.get("mode", "card")),
                    raw_keys,
                    bool(body.get("use_factory_keys", True)),
                    dict_tier=raw_tier,
                    custom_dic_text=custom_dic_text,
                    lang=lang,
                ))
            m = re.fullmatch(r"/api/slot/(\d)/detection-count", path)
            if m:
                return self._send_json(200, BRIDGE.detection_count(int(m.group(1)), lang=lang))
            m = re.fullmatch(r"/api/slot/(\d)/probe-writable", path)
            if m:
                return self._send_json(200, BRIDGE.probe_writable_card(
                    int(m.group(1)),
                    band=str(body.get("band", "auto")),
                    lang=lang,
                ))
            m = re.fullmatch(r"/api/slot/(\d)/write-card", path)
            if m:
                raw_tkeys = body.get("target_keys")
                if raw_tkeys is not None and not isinstance(raw_tkeys, list):
                    raise ValueError("target_keys must be a list")
                return self._send_json(200, BRIDGE.write_slot_to_card(
                    int(m.group(1)),
                    band=str(body.get("band", "auto")),
                    target_mode=str(body.get("target_mode", "auto")),
                    target_keys=raw_tkeys,
                    allow_non_magic=bool(body.get("allow_non_magic", False)),
                    lang=lang,
                ))
            if path == "/api/read/probe":
                return self._send_json(200, BRIDGE.probe_card(include_lf=bool(body.get("include_lf", False)), lang=lang))
            if path == "/api/read/scan":
                return self._send_json(200, BRIDGE.quick_scan(demo_uid=body.get("demo_uid"), lang=lang))
            if path == "/api/settings/polling":
                enabled = bool(body.get("enabled"))
                interval = int(body.get("interval_ms", 1000))
                return self._send_json(200, BRIDGE.set_polling_config(enabled, interval, lang=lang))
            if path == "/api/backup/export":
                return self._send_json(200, BRIDGE.export_metadata_backup())
            if path == "/api/auto-recover-logs":
                return self._send_json(200, BRIDGE.start_auto_recover_logs(lang=lang, force=bool(body.get("force", False))))
            return self._send_json(404, {"error": "Not found"})
        except NoCardError as exc:
            return self._send_json(400, {"error": str(exc), "code": "NO_CARD"})
        except Exception as exc:
            return self._send_json(400, {"error": str(exc)})


def main():
    parser = argparse.ArgumentParser(description="Tarn (Norn Lab) local server")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument(
        "--reset-auth",
        action="store_true",
        help="Remove local authentication configuration (leaves card data and backups untouched) and exit.",
    )
    args = parser.parse_args()
    if args.reset_auth:
        removed = auth_mod.reset_auth_store()
        if removed:
            print(
                f"Tarn (Norn Lab) authentication reset: removed {auth_mod.DEFAULT_AUTH_STORE_PATH}. "
                "Card data, styles, and backups were not modified.",
                flush=True,
            )
        else:
            print(
                f"Tarn (Norn Lab) authentication is already reset ({auth_mod.DEFAULT_AUTH_STORE_PATH} not found). "
                "Card data, styles, and backups were not modified.",
                flush=True,
            )
        return
    server = http.server.ThreadingHTTPServer((args.host, args.port), StudioHandler)
    print(f"Tarn (Norn Lab) listening on http://{args.host}:{args.port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
