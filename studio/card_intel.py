"""
Chameleon Studio — Card Intelligence, Public Key Dictionaries & Anatomy Engine.

Pure Python 3 stdlib module (zero external dependencies).
Provides:
  1. Tiered strictly-public open-source MIFARE Classic key dictionaries and
     in-memory `.dic` parser (`FAST_PUBLIC_KEYS`, `EXTENDED_PUBLIC_KEYS`,
     `parse_dic_text`, `get_dictionary_meta`).
  2. Bit-exact NXP MF1S50/70 access-bit decoder (`decode_access_bits`).
  3. NXP MAD v1/v2 directory & NFC Forum Type-MIFARE NDEF TLV parsers
     (`decode_mad`, `decode_ndef`).
  4. LF bitstream decoders for EM410X & HID Prox (`decode_lf_bitstream`).
  5. Card fingerprinting, copyability & diagnostic engine (`classify_card`,
     `analyze_slot_dump`).
"""

from __future__ import annotations

import re

MAX_CUSTOM_KEYS = 2000

# ---------------------------------------------------------------------------
# 1. Clean Tiered Open-Source Public Key Dictionaries
# ---------------------------------------------------------------------------

_FAST_PUBLIC_KEY_SEED: tuple[str, ...] = (
    "FFFFFFFFFFFF",
    "A0A1A2A3A4A5",
    "D3F7D3F7D3F7",
    "D3F7F3F7F3F7",
    "000000000000",
    "B0B1B2B3B4B5",
    "4D3A99C351DD",
    "1A982C7E459A",
    "AAFF489B94F8",
    "714C5C886E97",
    "587EE5F9350F",
    "A0478CC39091",
    "5CAD78F8BA12",
    "E98106E29A3E",
    "010203040506",
    "112233445566",
    "123456123456",
    "D0D1D2D3D4D5",
    "C0C1C2C3C4C5",
    "0123456789AB",
    "5A5A5A5A5A5A",
    "1234567890AB",
    "ABCDEF123456",
    "A1B2C3D4E5F6",
    "111111111111",
    "222222222222",
    "333333333333",
    "444444444444",
    "555555555555",
    "666666666666",
    "777777777777",
    "888888888888",
    "999999999999",
)

# Strictly public open-source standards, NXP AN10927 / AN1304 / MIFARE SDK
# documentation defaults, MAD/NDEF/NFC Forum keys, eval-kit constants, and
# weak sequential / nibble / ASCII patterns. Zero private commercial,
# transit, building, or vendor property keys.
_EXTENDED_PUBLIC_KEY_EXTRA: tuple[str, ...] = (
    # NXP AN10927 / AN1304 / MIFARE SDK / MAD / NFC Forum public defaults
    "E0E1E2E3E4E5",
    "F0F1F2F3F4F5",
    "A0B0C0D0E0F0",
    "A1B1C1D1E1F1",
    "A2B2C2D2E2F2",
    "A3B3C3D3E3F3",
    "A4B4C4D4E4F4",
    "A5B5C5D5E5F5",
    "A6B6C6D6E6F6",
    "A7B7C7D7E7F7",
    "A8B8C8D8E8F8",
    "A9B9C9D9E9F9",
    "B0A0B0A0B0A0",
    "B1B2B3B4B5B6",
    "C1C2C3C4C5C6",
    "D1D2D3D4D5D6",
    "E1E2E3E4E5E6",
    "F1F2F3F4F5F6",
    "00A1A2A3A4A5",
    "A0A1A2A3A400",
    "B0B1B2B3B400",
    "D3F7D3F70000",
    "0000D3F7D3F7",
    "010203040500",
    "112233445500",
    "ABCDEF000000",
    "544553543132",  # "TEST12"
    # Public eval-kit / CS / mathematical / well-known placeholder patterns
    "FEEDFACECAFE",
    "DEADBEEFCAFE",
    "CAFED00DDEED",
    "314159265359",
    "CAFEBABECAFE",
    "DEADBEEF0000",
    "CAFEBABE0000",
    "FEEDFACE0000",
    "0000DEADBEEF",
    "0000CAFEBABE",
    "0000FEEDFACE",
    "BEEFBEEFBEEF",
    "FACEFACEFACE",
    "DEADDEADDEAD",
    "C0DEC0DEC0DE",
    "BAD0BAD0BAD0",
    "BAADF00DBAAD",
    "DEADC0DECAFE",
    "FEEDBEEFCAFE",
    "133713371337",
    "271828182845",
    "161803398874",
    "141421356237",
    "173205080756",
    "011235813213",  # Fibonacci digits
    "012345678901",
    "123456789012",
    "098765432109",
    "987654321098",
    # Homogeneous hex nibbles & alternating bit patterns
    "AAAAAAAAAAAA",
    "BBBBBBBBBBBB",
    "CCCCCCCCCCCC",
    "DDDDDDDDDDDD",
    "EEEEEEEEEEEE",
    "A5A5A5A5A5A5",
    "55AA55AA55AA",
    "AA55AA55AA55",
    "0F0F0F0F0F0F",
    "F0F0F0F0F0F0",
    "0FF00FF00FF0",
    "F00FF00FF00F",
    "00FF00FF00FF",
    "FF00FF00FF00",
    "0000FFFFFFFF",
    "FFFFFFFF0000",
    "000000FFFFFF",
    "FFFFFF000000",
    "00000000FFFF",
    "FFFF00000000",
    "123412341234",
    "432143214321",
    "567856785678",
    "90AB90AB90AB",
    "ABCDABCDABCD",
    "EFEFEFEFEFEF",
    "010101010101",
    "020202020202",
    "030303030303",
    "040404040404",
    "050505050505",
    "060606060606",
    "070707070707",
    "080808080808",
    "090909090909",
    "101010101010",
    "202020202020",
    "303030303030",
    "404040404040",
    "505050505050",
    "606060606060",
    "707070707070",
    "808080808080",
    "909090909090",
    "A0A0A0A0A0A0",
    "B0B0B0B0B0B0",
    "C0C0C0C0C0C0",
    "D0D0D0D0D0D0",
    "E0E0E0E0E0E0",
    "121212121212",
    "232323232323",
    "343434343434",
    "454545454545",
    "565656565656",
    "676767676767",
    "787878787878",
    "898989898989",
    "9A9A9A9A9A9A",
    "ABABABABABAB",
    "BCBCBCBCBCBC",
    "CDCDCDCDCDCD",
    "DEDEDEDEDEDE",
    # Sequential & reverse-sequential patterns
    "000102030405",
    "020304050607",
    "030405060708",
    "040506070809",
    "05060708090A",
    "060504030201",
    "050403020100",
    "090807060504",
    "102030405060",
    "605040302010",
    "01030507090B",
    "00020406080A",
    "112233112233",
    "445566445566",
    "778899778899",
    "AABBCCDDEEFF",
    "FFEEDDCCBBAA",
    "FEDCBA987654",
    "ABCDEFABCDEF",
    "FEDCBAFEDCBA",
    "001122334455",
    "66778899AABB",
    "CCDDEEFF0011",
    "13579BDF0246",
    "2468ACE01357",
    # Low-index & high-index boundary keys
    "000000000001",
    "000000000002",
    "000000000003",
    "000000000004",
    "000000000005",
    "000000000006",
    "000000000007",
    "000000000008",
    "000000000009",
    "00000000000A",
    "000000000010",
    "0000000000FF",
    "000000000100",
    "000000001234",
    "000000123456",
    "010000000000",
    "FFFFFFFFF000",
    "FFFFFFFFFFFE",
    "FFFFFFFFFFFD",
    "FFFFFFFFFFF0",
    "FFFFFFFFFF00",
    "FFFFFFFF0001",
    # Common 6-char ASCII weak/default/demo words in hex
    "303030303030",  # "000000"
    "313131313131",  # "111111"
    "323232323232",  # "222222"
    "333333333333",  # "333333"
    "343434343434",  # "444444"
    "353535353535",  # "555555"
    "363636363636",  # "666666"
    "373737373737",  # "777777"
    "383838383838",  # "888888"
    "393939393939",  # "999999"
    "313233343536",  # "123456"
    "363534333231",  # "654321"
    "313233313233",  # "123123"
    "313131323232",  # "111222"
    "303030313131",  # "000111"
    "343536343536",  # "456456"
    "373839373839",  # "789789"
    "414141414141",  # "AAAAAA"
    "464646464646",  # "FFFFFF"
    "414243444546",  # "ABCDEF"
    "616263646566",  # "abcdef"
    "4D4946415245",  # "MIFARE"
    "4E46434B4559",  # "NFCKEY"
    "53595354454D",  # "SYSTEM"
    "414343455353",  # "ACCESS"
    "4D4153544552",  # "MASTER"
    "5055424C4943",  # "PUBLIC"
    "534543524554",  # "SECRET"
    "4B45594B4559",  # "KEYKEY"
    "544553543030",  # "TEST00"
    "544553543031",  # "TEST01"
    "44454D4F3030",  # "DEMO00"
    "44454D4F3031",  # "DEMO01"
    "41444D494E30",  # "ADMIN0"
    "41444D494E31",  # "ADMIN1"
    "504153535744",  # "PASSWD"
    "554E4C4F434B",  # "UNLOCK"
    "515745525459",  # "QWERTY"
    "53414D504C45",  # "SAMPLE"
    "4E5850303030",  # "NXP000"
    "4E5850313233",  # "NXP123"
    "434152443030",  # "CARD00"
    "434152443031",  # "CARD01"
    "4C4F434B3030",  # "LOCK00"
    "4F50454E3030",  # "OPEN00"
    "444F4F523030",  # "DOOR00"
    "555345523030",  # "USER00"
)


def _dedup_hex_keys(seq: tuple[str, ...]) -> tuple[str, ...]:
    seen: set[str] = set()
    out: list[str] = []
    for k in seq:
        norm = k.strip().upper()
        if re.fullmatch(r"[0-9A-F]{12}", norm) and norm not in seen:
            seen.add(norm)
            out.append(norm)
    return tuple(out)


FAST_PUBLIC_KEYS: tuple[str, ...] = _dedup_hex_keys(_FAST_PUBLIC_KEY_SEED)
EXTENDED_PUBLIC_KEYS: tuple[str, ...] = _dedup_hex_keys(
    FAST_PUBLIC_KEYS + _EXTENDED_PUBLIC_KEY_EXTRA
)

_HEX12_RE = re.compile(r"^[0-9A-F]{12}$")


def parse_dic_text(text: str, max_keys: int = MAX_CUSTOM_KEYS) -> dict:
    """Parse in-memory `.dic`/`.txt` key dictionary text into deduplicated 12-hex keys.

    Strips `#`, `//`, and `;` comments plus whitespace/separators (`:`, `-`, spaces).
    Returns `{"keys": list[str], "valid_count": int, "ignored_lines": int, "truncated": bool}`.
    """
    if max_keys < 0:
        max_keys = 0
    keys: list[str] = []
    seen: set[str] = set()
    ignored_lines = 0
    truncated = False

    for raw_line in str(text or "").splitlines():
        line = raw_line
        for marker in ("#", "//", ";"):
            idx = line.find(marker)
            if idx != -1:
                line = line[:idx]
        line = line.strip()
        if not line:
            continue
        cleaned = re.sub(r"[\s:-]+", "", line).upper()
        if not _HEX12_RE.fullmatch(cleaned):
            ignored_lines += 1
            continue
        if cleaned in seen:
            continue
        if len(keys) >= max_keys:
            truncated = True
            continue
        seen.add(cleaned)
        keys.append(cleaned)

    return {
        "keys": keys,
        "valid_count": len(keys),
        "ignored_lines": ignored_lines,
        "truncated": truncated,
    }


def get_dictionary_meta() -> dict:
    """Return metadata counts for the built-in public key dictionaries."""
    return {
        "fast_count": len(FAST_PUBLIC_KEYS),
        "extended_count": len(EXTENDED_PUBLIC_KEYS),
        "max_custom_keys": MAX_CUSTOM_KEYS,
    }


# ---------------------------------------------------------------------------
# 2. MIFARE Classic Access-Bit Decoder (NXP MF1S50/70 / firmware parity)
# ---------------------------------------------------------------------------

_DATA_ACCESS_TABLE: dict[int, dict] = {
    0: {
        "read": "A|B", "write": "A|B", "inc": "A|B", "dec": "A|B",
        "is_transport": True, "is_read_only": False, "is_locked": False,
        "summary_zh": "出厂传输配置：Key A/B 均可读写及增减值",
        "summary_en": "Transport config: R/W/Inc/Dec with Key A or B",
    },
    1: {
        "read": "A|B", "write": "B", "inc": "never", "dec": "never",
        "is_transport": False, "is_read_only": False, "is_locked": False,
        "summary_zh": "读写块：Key A/B 可读，仅 Key B 可写",
        "summary_en": "R/W block: Read A|B, Write Key B only",
    },
    2: {
        "read": "A|B", "write": "never", "inc": "never", "dec": "never",
        "is_transport": False, "is_read_only": True, "is_locked": False,
        "summary_zh": "只读块：Key A/B 可读，不可写入",
        "summary_en": "Read-only: Read A|B, write disabled",
    },
    3: {
        "read": "A|B", "write": "B", "inc": "B", "dec": "A|B",
        "is_transport": False, "is_read_only": False, "is_locked": False,
        "summary_zh": "钱包值块：Key B 充值/写入，Key A/B 可扣款",
        "summary_en": "Value block: Key B write/inc, A|B read/dec",
    },
    4: {
        "read": "A|B", "write": "never", "inc": "never", "dec": "A|B",
        "is_transport": False, "is_read_only": False, "is_locked": False,
        "summary_zh": "只减值块：Key A/B 可读与扣款，不可充值",
        "summary_en": "Decrement-only value block: A|B read/dec, no inc/write",
    },
    5: {
        "read": "B", "write": "never", "inc": "never", "dec": "never",
        "is_transport": False, "is_read_only": True, "is_locked": False,
        "summary_zh": "只读块：仅 Key B 可读，不可写入",
        "summary_en": "Read-only (Key B): Read B only, write disabled",
    },
    6: {
        "read": "B", "write": "B", "inc": "never", "dec": "never",
        "is_transport": False, "is_read_only": False, "is_locked": False,
        "summary_zh": "私有读写块：仅 Key B 可读可写",
        "summary_en": "Private R/W: Read/Write Key B only",
    },
    7: {
        "read": "never", "write": "never", "inc": "never", "dec": "never",
        "is_transport": False, "is_read_only": False, "is_locked": True,
        "summary_zh": "完全锁定：Key A/B 均不可读写",
        "summary_en": "Locked: No read/write access with any key",
    },
}

_TRAILER_ACCESS_TABLE: dict[int, dict] = {
    0: {
        "key_a_write": "A", "access_read": "A", "access_write": "never",
        "key_b_read": "A", "key_b_write": "A",
        "key_b_readable": True, "permanently_locked": True,
        "summary_zh": "Key A 可改密钥且可直接读取 Key B；访问控制位已永久锁定",
        "summary_en": "Key A writes keys & reads Key B; access bits permanently locked",
    },
    1: {
        "key_a_write": "B", "access_read": "A|B", "access_write": "never",
        "key_b_read": "never", "key_b_write": "B",
        "key_b_readable": False, "permanently_locked": True,
        "summary_zh": "Key B 可改密钥（Key B 隐藏）；访问控制位已永久锁定",
        "summary_en": "Key B writes keys (Key B hidden); access bits permanently locked",
    },
    2: {
        "key_a_write": "never", "access_read": "A", "access_write": "never",
        "key_b_read": "A", "key_b_write": "never",
        "key_b_readable": True, "permanently_locked": True,
        "summary_zh": "密钥与控制位均只读锁定，且 Key A 可读取 Key B",
        "summary_en": "Keys & access bits locked; Key B readable via Key A",
    },
    3: {
        "key_a_write": "never", "access_read": "A|B", "access_write": "never",
        "key_b_read": "never", "key_b_write": "never",
        "key_b_readable": False, "permanently_locked": True,
        "summary_zh": "尾块完全永久锁定：密钥与访问控制位均不可改写",
        "summary_en": "Trailer permanently locked: keys and access bits immutable",
    },
    4: {
        "key_a_write": "A", "access_read": "A", "access_write": "A",
        "key_b_read": "A", "key_b_write": "A",
        "key_b_readable": True, "permanently_locked": False,
        "summary_zh": "出厂传输配置：Key A 可改密钥与控制位，且可直接读取 Key B",
        "summary_en": "Transport config: Key A controls all; Key B readable as data",
    },
    5: {
        "key_a_write": "never", "access_read": "A|B", "access_write": "B",
        "key_b_read": "never", "key_b_write": "never",
        "key_b_readable": False, "permanently_locked": False,
        "summary_zh": "仅 Key B 可改控制位，A/B 密钥本身不可改写",
        "summary_en": "Key B writes access bits; Key A/B cannot be changed",
    },
    6: {
        "key_a_write": "B", "access_read": "A|B", "access_write": "B",
        "key_b_read": "never", "key_b_write": "B",
        "key_b_readable": False, "permanently_locked": False,
        "summary_zh": "标准生产配置：Key B 隐藏且掌控密钥与控制位改写权限",
        "summary_en": "Standard production config: Key B hidden & controls trailer writes",
    },
    7: {
        "key_a_write": "never", "access_read": "A|B", "access_write": "never",
        "key_b_read": "never", "key_b_write": "never",
        "key_b_readable": False, "permanently_locked": True,
        "summary_zh": "尾块完全永久锁定：密钥与访问控制位均不可改写",
        "summary_en": "Trailer permanently locked: keys and access bits immutable",
    },
}


def decode_access_bits(access_bytes: bytes) -> dict:
    """Decode NXP MF1S50/70 4-byte sector trailer access bytes [b6, b7, b8, gpb].

    Matches firmware `GetAccessCondition()` / `mf1_decode_access()` bit layout:
      C1x = b7[7:4], C2x = b8[3:0], C3x = b8[7:4]
      ~C1x = b6[3:0], ~C2x = b6[7:4], ~C3x = b7[3:0]
      condition = (C3 << 2) | (C2 << 1) | C1
    Also accepts 3 bytes (defaulting GPB to 0x00).
    """
    raw = bytes(access_bytes)
    if len(raw) not in (3, 4):
        raise ValueError(f"access_bytes must be 3 or 4 bytes, got {len(raw)}")

    b6, b7, b8 = raw[0], raw[1], raw[2]
    gpb = raw[3] if len(raw) == 4 else 0x00
    raw_hex = raw[:3].hex().upper()
    gpb_hex = f"{gpb:02X}"

    c1_inv = b6 & 0x0F
    c2_inv = (b6 >> 4) & 0x0F
    c3_inv = b7 & 0x0F
    c1_all = (b7 >> 4) & 0x0F
    c2_all = b8 & 0x0F
    c3_all = (b8 >> 4) & 0x0F

    valid = (
        ((~c1_all) & 0x0F) == c1_inv
        and ((~c2_all) & 0x0F) == c2_inv
        and ((~c3_all) & 0x0F) == c3_inv
    )

    if not valid:
        blocks = [
            {
                "index": i,
                "bits": "???",
                "condition": -1,
                "read": "never",
                "write": "never",
                "inc": "never",
                "dec": "never",
                "is_transport": False,
                "is_read_only": False,
                "is_locked": True,
                "summary_zh": "控制位反码校验失败，禁止访问",
                "summary_en": "Access bits corrupted; access denied",
            }
            for i in range(3)
        ]
        trailer = {
            "bits": "???",
            "condition": -1,
            "key_a_write": "never",
            "access_read": "never",
            "access_write": "never",
            "key_b_read": "never",
            "key_b_write": "never",
            "key_b_readable": False,
            "permanently_locked": True,
            "summary_zh": "控制位反码校验失败，尾块不可写",
            "summary_en": "Access bits corrupted; trailer locked",
        }
        return {
            "valid": False,
            "corrupted": True,
            "raw_hex": raw_hex,
            "gpb_hex": gpb_hex,
            "blocks": blocks,
            "trailer": trailer,
            "summary_zh": "访问控制位校验失败（反码不匹配，该扇区在实卡上可能永久锁死）",
            "summary_en": "Access bits complement check failed (corrupted; sector may be permanently locked on card)",
        }

    blocks = []
    for i in range(3):
        c1 = (c1_all >> i) & 1
        c2 = (c2_all >> i) & 1
        c3 = (c3_all >> i) & 1
        cond = (c3 << 2) | (c2 << 1) | c1
        spec = _DATA_ACCESS_TABLE[cond]
        blocks.append({
            "index": i,
            "bits": f"{c1}{c2}{c3}",
            "condition": cond,
            "read": spec["read"],
            "write": spec["write"],
            "inc": spec["inc"],
            "dec": spec["dec"],
            "is_transport": spec["is_transport"],
            "is_read_only": spec["is_read_only"],
            "is_locked": spec["is_locked"],
            "summary_zh": spec["summary_zh"],
            "summary_en": spec["summary_en"],
        })

    tc1 = (c1_all >> 3) & 1
    tc2 = (c2_all >> 3) & 1
    tc3 = (c3_all >> 3) & 1
    tcond = (tc3 << 2) | (tc2 << 1) | tc1
    tspec = _TRAILER_ACCESS_TABLE[tcond]
    trailer = {
        "bits": f"{tc1}{tc2}{tc3}",
        "condition": tcond,
        "key_a_write": tspec["key_a_write"],
        "access_read": tspec["access_read"],
        "access_write": tspec["access_write"],
        "key_b_read": tspec["key_b_read"],
        "key_b_write": tspec["key_b_write"],
        "key_b_readable": tspec["key_b_readable"],
        "permanently_locked": tspec["permanently_locked"],
        "summary_zh": tspec["summary_zh"],
        "summary_en": tspec["summary_en"],
    }

    if all(b["is_transport"] for b in blocks) and tcond == 4:
        summary_zh = "出厂默认传输配置（Key A 可控全部，Key B 可读）"
        summary_en = "Factory transport config (Key A full control, Key B readable)"
    elif tspec["permanently_locked"] and tcond in (3, 7):
        summary_zh = "尾块已永久锁定（密钥与控制位均不可改）"
        summary_en = "Trailer permanently locked (keys and access bits immutable)"
    elif tcond == 6:
        summary_zh = f"生产保护配置（Key B 隐藏；数据块 {','.join(b['bits'] for b in blocks)}）"
        summary_en = f"Production config (Key B hidden; data {','.join(b['bits'] for b in blocks)})"
    else:
        summary_zh = f"尾块 {trailer['bits']}（{'Key B 可读' if tspec['key_b_readable'] else 'Key B 隐藏'}）"
        summary_en = f"Trailer {trailer['bits']} ({'Key B readable' if tspec['key_b_readable'] else 'Key B hidden'})"

    return {
        "valid": True,
        "corrupted": False,
        "raw_hex": raw_hex,
        "gpb_hex": gpb_hex,
        "blocks": blocks,
        "trailer": trailer,
        "summary_zh": summary_zh,
        "summary_en": summary_en,
    }


# ---------------------------------------------------------------------------
# 3. NXP MAD v1/v2 & NFC Forum Type-MIFARE NDEF Parsers
# ---------------------------------------------------------------------------

def _crc8_mad(data: bytes) -> int:
    """NXP AN10787 MAD CRC-8: poly 0x1D (x^8+x^4+x^3+x^2+1), preset 0xC7."""
    crc = 0xC7
    for byte in data:
        crc ^= byte
        for _ in range(8):
            if crc & 0x80:
                crc = ((crc << 1) ^ 0x1D) & 0xFF
            else:
                crc = (crc << 1) & 0xFF
    return crc


_MAD_AID_LABELS: dict[int, tuple[str, str]] = {
    0x0000: ("空闲扇区", "Free"),
    0x0001: ("损坏扇区", "Defect"),
    0x0002: ("保留", "Reserved"),
    0x0003: ("附加目录信息", "Additional Directory Info"),
    0x0004: ("持卡人信息", "Card Holder Info"),
    0x0005: ("不适用", "Not Applicable"),
    0x03E1: ("NFC Forum NDEF", "NFC Forum NDEF"),
}


def _aid_entry(sector: int, aid_val: int) -> dict:
    zh, en = _MAD_AID_LABELS.get(
        aid_val,
        (f"应用 0x{aid_val:04X}", f"Application 0x{aid_val:04X}"),
    )
    return {
        "sector": sector,
        "aid": f"0x{aid_val:04X}",
        "label_zh": zh,
        "label_en": en,
    }


def decode_mad(blocks: list[bytes]) -> dict:
    """Detect NXP MAD v1 (Sector 0) and MAD v2 (Sector 0 + Sector 16) directory."""
    empty = {
        "present": False,
        "version": None,
        "crc_ok": None,
        "multi_app": False,
        "entries": [],
    }
    if not blocks or len(blocks) < 4 or len(blocks[3]) < 10:
        return empty

    gpb = blocks[3][9]
    da = bool(gpb & 0x80)
    adv = gpb & 0x03
    if not da or adv not in (1, 2):
        return empty

    multi_app = bool(gpb & 0x40)
    mad1 = bytes(blocks[1]) + bytes(blocks[2])
    if len(mad1) < 32:
        return empty

    crc1_ok = _crc8_mad(mad1[1:32]) == mad1[0]
    entries = [
        _aid_entry(sec, (mad1[2 + (sec - 1) * 2] << 8) | mad1[3 + (sec - 1) * 2])
        for sec in range(1, 16)
    ]

    crc_ok = crc1_ok
    if adv == 2 and len(blocks) >= 68:
        mad2 = bytes(blocks[64]) + bytes(blocks[65]) + bytes(blocks[66])
        if len(mad2) >= 48:
            crc2_ok = _crc8_mad(mad2[1:48]) == mad2[0]
            crc_ok = crc1_ok and crc2_ok
            for idx in range(23):
                sec = 17 + idx
                aid_val = (mad2[2 + idx * 2] << 8) | mad2[3 + idx * 2]
                entries.append(_aid_entry(sec, aid_val))

    return {
        "present": True,
        "version": adv,
        "crc_ok": crc_ok,
        "multi_app": multi_app,
        "entries": entries,
    }


_URI_PREFIXES: tuple[str, ...] = (
    "",                            # 0x00
    "http://www.",                 # 0x01
    "https://www.",                # 0x02
    "http://",                     # 0x03
    "https://",                    # 0x04
    "tel:",                        # 0x05
    "mailto:",                     # 0x06
    "ftp://anonymous:anonymous@",  # 0x07
    "ftp://ftp.",                  # 0x08
    "ftps://",                     # 0x09
    "sftp://",                     # 0x0A
    "smb://",                      # 0x0B
    "nfs://",                      # 0x0C
    "ftp://",                      # 0x0D
    "dav://",                      # 0x0E
    "news:",                       # 0x0F
    "telnet://",                   # 0x10
    "imap:",                       # 0x11
    "rtsp://",                     # 0x12
    "urn:",                        # 0x13
    "pop:",                        # 0x14
    "sip:",                        # 0x15
    "sips:",                       # 0x16
    "tftp:",                       # 0x17
    "btspp://",                    # 0x18
    "btl2cap://",                  # 0x19
    "btgoep://",                   # 0x1A
    "tcpobex://",                  # 0x1B
    "irdaobex://",                 # 0x1C
    "file://",                     # 0x1D
    "urn:epc:id:",                 # 0x1E
    "urn:epc:tag:",                # 0x1F
    "urn:epc:pat:",                # 0x20
    "urn:epc:raw:",                # 0x21
    "urn:epc:",                    # 0x22
    "urn:nfc:",                    # 0x23
    "",                            # 0x24 (RFU)
)

_TNF_NAMES: dict[int, str] = {
    0: "Empty",
    1: "NFC Well-Known",
    2: "MIME Media",
    3: "Absolute URI",
    4: "NFC External",
    5: "Unknown",
    6: "Unchanged",
    7: "Reserved",
}


def _iter_user_data_blocks(blocks: list[bytes], mad: dict | None) -> bytes:
    """Collect user data bytes (excluding sector trailers and MAD directory sectors)."""
    total_blocks = len(blocks)
    sector_count = 32 + (total_blocks - 128) // 16 if total_blocks > 128 else total_blocks // 4

    target_sectors: list[int] | None = None
    if mad and mad.get("present"):
        ndef_secs = [
            int(e["sector"])
            for e in mad.get("entries", [])
            if str(e.get("aid", "")).upper() == "0X03E1"
        ]
        if ndef_secs:
            target_sectors = ndef_secs

    buf = bytearray()
    for sec in range(1, sector_count):
        if target_sectors is not None:
            if sec not in target_sectors:
                continue
        elif mad and mad.get("present") and mad.get("version") == 2 and sec == 16:
            continue
        first = sec * 4 if sec < 32 else 128 + (sec - 32) * 16
        blk_cnt = 4 if sec < 32 else 16
        for off in range(blk_cnt - 1):  # Exclude trailer (last block of sector)
            idx = first + off
            if idx < total_blocks:
                buf.extend(blocks[idx])
    return bytes(buf)


def _parse_ndef_message(payload: bytes) -> list[dict]:
    records: list[dict] = []
    pos = 0
    n = len(payload)
    while pos < n:
        hdr = payload[pos]
        pos += 1
        me = bool(hdr & 0x40)
        sr = bool(hdr & 0x10)
        il = bool(hdr & 0x08)
        tnf = hdr & 0x07

        if pos >= n:
            break
        type_len = payload[pos]
        pos += 1

        if sr:
            if pos >= n:
                break
            plen = payload[pos]
            pos += 1
        else:
            if pos + 4 > n:
                break
            plen = int.from_bytes(payload[pos : pos + 4], "big")
            pos += 4

        id_len = 0
        if il:
            if pos >= n:
                break
            id_len = payload[pos]
            pos += 1

        if pos + type_len + id_len + plen > n:
            break
        rec_type = payload[pos : pos + type_len]
        pos += type_len
        pos += id_len  # skip record ID
        rec_payload = payload[pos : pos + plen]
        pos += plen

        tnf_label = _TNF_NAMES.get(tnf, "Unknown")
        type_str = rec_type.decode("ascii", errors="replace")

        if tnf == 0:  # Empty
            records.append({"tnf": tnf_label, "type": "", "kind": "other", "lang": "", "value": ""})
        elif tnf == 1 and rec_type == b"U":
            if rec_payload:
                code = rec_payload[0]
                prefix = _URI_PREFIXES[code] if code < len(_URI_PREFIXES) else ""
                uri_body = rec_payload[1:].decode("utf-8", errors="replace")
                val = prefix + uri_body
            else:
                val = ""
            records.append({"tnf": tnf_label, "type": "U", "kind": "uri", "lang": "", "value": val})
        elif tnf == 1 and rec_type == b"T":
            if rec_payload:
                status = rec_payload[0]
                is_utf16 = bool(status & 0x80)
                lang_len = status & 0x3F
                lang = rec_payload[1 : 1 + lang_len].decode("ascii", errors="replace")
                text_raw = rec_payload[1 + lang_len :]
                val = text_raw.decode("utf-16" if is_utf16 else "utf-8", errors="replace")
            else:
                lang, val = "", ""
            records.append({"tnf": tnf_label, "type": "T", "kind": "text", "lang": lang, "value": val})
        elif tnf == 2:
            if type_str.startswith("text/") or type_str in ("application/json", "application/xml"):
                val = rec_payload.decode("utf-8", errors="replace")
            else:
                printable = sum(1 for b in rec_payload if 32 <= b < 127)
                val = (
                    rec_payload.decode("utf-8", errors="replace")
                    if rec_payload and printable / len(rec_payload) >= 0.8
                    else rec_payload.hex().upper()
                )
            records.append({"tnf": tnf_label, "type": type_str, "kind": "mime", "lang": "", "value": val})
        elif tnf == 3:
            val = type_str or rec_payload.decode("utf-8", errors="replace")
            records.append({"tnf": tnf_label, "type": type_str, "kind": "uri", "lang": "", "value": val})
        else:
            printable = sum(1 for b in rec_payload if 32 <= b < 127)
            val = (
                rec_payload.decode("utf-8", errors="replace")
                if rec_payload and printable / len(rec_payload) >= 0.8
                else rec_payload.hex().upper()
            )
            records.append({"tnf": tnf_label, "type": type_str, "kind": "other", "lang": "", "value": val})

        if me:
            break
    return records


def decode_ndef(blocks: list[bytes], mad: dict | None = None) -> list[dict]:
    """Scan user data blocks for NFC Forum Type-MIFARE NDEF TLV (0x03) records."""
    if not blocks or len(blocks) < 8:
        return []
    raw = _iter_user_data_blocks(blocks, mad)
    if not raw:
        return []

    records: list[dict] = []
    pos = 0
    n = len(raw)
    while pos < n:
        tag = raw[pos]
        pos += 1
        if tag == 0x00:  # NULL TLV
            continue
        if tag == 0xFE:  # Terminator TLV
            break
        if pos >= n:
            break
        length = raw[pos]
        pos += 1
        if length == 0xFF:
            if pos + 2 > n:
                break
            length = int.from_bytes(raw[pos : pos + 2], "big")
            pos += 2
        if pos + length > n:
            break
        tlv_payload = raw[pos : pos + length]
        pos += length
        if tag == 0x03 and length > 0:
            records.extend(_parse_ndef_message(tlv_payload))
    return records


# ---------------------------------------------------------------------------
# 4. LF Bitstream Decoders (EM410X & HID Prox)
# ---------------------------------------------------------------------------

def _even_parity_ok(val: int) -> bool:
    return (val.bit_count() & 1) == 0


def _odd_parity_ok(val: int) -> bool:
    return (val.bit_count() & 1) == 1


def decode_lf_bitstream(lf_type: int, uid_hex: str) -> dict:
    """Decode 125kHz LF bitstream/UID details for EM410X (100/101) and HID Prox (200)."""
    cleaned = re.sub(r"[^0-9A-Fa-f]", "", str(uid_hex or "")).upper()
    if len(cleaned) % 2 == 1:
        cleaned = "0" + cleaned
    raw = bytes.fromhex(cleaned) if cleaned else b""
    spaced = " ".join(f"{b:02X}" for b in raw)

    if lf_type in (100, 101):
        padded = raw[:5].rjust(5, b"\x00")
        b0, b1, b2, b3, b4 = padded[0], padded[1], padded[2], padded[3], padded[4]
        dec_32 = int.from_bytes(padded[1:5], "big")
        dec_40 = int.from_bytes(padded[0:5], "big")
        dec_24 = int.from_bytes(padded[2:5], "big")
        wg_cn = int.from_bytes(padded[3:5], "big")
        return {
            "lf_type": lf_type,
            "protocol": "EM410X Electra" if lf_type == 101 else "EM410X",
            "uid_hex": " ".join(f"{b:02X}" for b in padded),
            "uid_compact": padded.hex().upper(),
            "customer_id": b0,
            "customer_id_hex": f"0x{b0:02X}",
            "dec_32": dec_32,
            "dec_32_str": f"{dec_32:010d}",
            "dec_40": dec_40,
            "dec_40_str": f"{dec_40:013d}",
            "dec_24": dec_24,
            "fmt_8h10d": f"{dec_32:010d}",
            "fmt_10h13d": f"{dec_40:013d}",
            "fmt_6h8d": f"{dec_24:08d}",
            "wiegand26": {
                "fc": b2,
                "cn": wg_cn,
                "fc_hex": f"0x{b2:02X}",
                "cn_hex": f"0x{wg_cn:04X}",
                "fmt_6h8d": f"{dec_24:08d}",
            },
            "parity_note_zh": "EM4100 64-bit Manchester 帧（9 bit 帧头 + 10×4 数据 + 行偶校验 + 4 位列偶校验 + 停止位）",
            "parity_note_en": "EM4100 64-bit Manchester frame (9-bit header + 10x4 nibbles + row/col even parity + stop bit)",
        }

    if lf_type == 200:
        if len(raw) == 13:
            # ChameleonUltra unpacked hidprox_get_data format:
            # [format(1B), fc(4B), cn(5B), il(1B), oem(2B)]
            fmt_code = raw[0]
            fc = int.from_bytes(raw[1:5], "big")
            cn = int.from_bytes(raw[5:10], "big")
            il = raw[10]
            oem = int.from_bytes(raw[11:13], "big")
            raw_dec = int.from_bytes(raw, "big")
            return {
                "lf_type": lf_type,
                "protocol": "HID Prox",
                "format": "H10301 (26-bit)" if fmt_code == 1 else f"HID Format #{fmt_code}",
                "uid_hex": spaced,
                "uid_compact": cleaned,
                "raw_dec": raw_dec,
                "facility_code": fc,
                "card_number": cn,
                "issue_level": il,
                "oem": oem,
                "wiegand26": {
                    "fc": fc & 0xFF,
                    "cn": cn & 0xFFFF,
                    "parity_ok": True,
                },
            }

        raw_dec = int.from_bytes(raw, "big") if raw else 0
        if len(raw) == 3:
            fc = raw[0]
            cn = int.from_bytes(raw[1:3], "big")
            parity_ok = None
        else:
            frame26 = raw_dec & 0x3FFFFFF
            fc = (frame26 >> 17) & 0xFF
            cn = (frame26 >> 1) & 0xFFFF
            even_half = (frame26 >> 13) & 0x1FFF
            odd_half = frame26 & 0x1FFF
            parity_ok = _even_parity_ok(even_half) and _odd_parity_ok(odd_half)

        return {
            "lf_type": lf_type,
            "protocol": "HID Prox",
            "format": "H10301 (26-bit)",
            "uid_hex": spaced,
            "uid_compact": cleaned,
            "raw_dec": raw_dec,
            "facility_code": fc,
            "card_number": cn,
            "wiegand26": {
                "fc": fc,
                "cn": cn,
                "parity_ok": parity_ok,
            },
        }

    return {
        "lf_type": lf_type,
        "protocol": f"LF ({lf_type})",
        "uid_hex": spaced,
        "uid_compact": cleaned,
        "raw_dec": int.from_bytes(raw, "big") if raw else 0,
    }


# ---------------------------------------------------------------------------
# 5. Card Anatomy Fingerprinting & Slot Dump Analysis
# ---------------------------------------------------------------------------

_PRNG_LABELS: dict[int, str] = {
    0: "static",
    1: "weak",
    2: "hard",
}

_COPYABILITY_TEXT: dict[str, tuple[str, str]] = {
    "full": ("可完整克隆", "Full Clone Supported"),
    "partial_uid_only": ("仅支持 UID / 部分扇区", "Partial / UID-Only"),
    "emulation_uid_only": ("仅 UID / 防冲突模拟", "UID / Anti-Collision Emulation Only"),
    "unsupported_crypto": ("加密硬件卡（不支持破译）", "Encrypted Hardware Card (Unsupported)"),
}


def _norm_hex(val: str) -> str:
    return re.sub(r"[^0-9A-Fa-f]", "", str(val or "")).upper()


def _atqa_variants(atqa_hex: str) -> set[str]:
    norm = _norm_hex(atqa_hex)
    if len(norm) == 4:
        return {norm, norm[2:4] + norm[0:2]}
    return {norm} if norm else set()


def _diag(
    severity: str,
    code: str,
    title_zh: str,
    title_en: str,
    detail_zh: str,
    detail_en: str,
) -> dict:
    return {
        "severity": severity,
        "code": code,
        "title_zh": title_zh,
        "title_en": title_en,
        "detail_zh": detail_zh,
        "detail_en": detail_en,
    }


def classify_card(
    hf_type: int = 0,
    lf_type: int = 0,
    atqa: str = "",
    sak: str = "",
    ats: str = "",
    uid_hex: str = "",
    prng_type: int | None = None,
    blocks: list[bytes] | None = None,
) -> dict:
    """Fingerprint HF/LF chip family, copyability boundary, and practical diagnostics."""
    sak_norm = _norm_hex(sak)
    if len(sak_norm) == 1:
        sak_norm = "0" + sak_norm
    atqa_vars = _atqa_variants(atqa)
    ats_norm = _norm_hex(ats)
    uid_norm = _norm_hex(uid_hex)

    uid_size = len(uid_norm) // 2 if uid_norm else 0
    if not uid_size and blocks and len(blocks[0]) >= 4:
        uid_size = 4
    if not uid_size and atqa_vars & {"0044", "0344"}:
        uid_size = 7
    elif not uid_size and sak_norm in ("08", "09", "18", "88"):
        uid_size = 4
    elif not uid_size and lf_type in (100, 101):
        uid_size = 5

    prng = _PRNG_LABELS.get(prng_type) if prng_type is not None else None
    diagnostics: list[dict] = []

    chip_id = "unknown"
    family = "Unknown"
    label_zh = "未识别卡片"
    label_en = "Unknown Card"
    copyability = "emulation_uid_only"

    has_hf = hf_type != 0 or bool(sak_norm) or bool(atqa_vars) or bool(ats_norm)

    if has_hf:
        if hf_type in (1200, 1300) or (
            sak_norm in ("20", "24", "28") and (bool(atqa_vars & {"0344", "0304"}) or (bool(ats_norm) and not (atqa_vars & {"0004", "0044", "0002"})))
        ):
            chip_id = "desfire_cpu" if hf_type != 1300 else "iclass_seos"
            family = "DESFire / ISO14443-4" if hf_type != 1300 else "iCLASS / Seos"
            label_zh = "MIFARE DESFire / ISO14443-4 CPU 卡" if hf_type != 1300 else "HID iCLASS / Seos 加密卡"
            label_en = "MIFARE DESFire / ISO14443-4 CPU" if hf_type != 1300 else "HID iCLASS / Seos"
            copyability = "unsupported_crypto"
            diagnostics.append(_diag(
                "warn",
                "cpu_crypto_boundary",
                "AES/3DES 硬件加密边界",
                "Hardware Crypto Boundary",
                "DESFire / CPU 卡采用 AES 或 3DES 双向认证，无法通过嗅探或字典恢复数据，仅支持对纯 UID 校验读卡器做卡号模拟。",
                "DESFire / CPU cards use mutual AES/3DES authentication; data cannot be cracked or cloned. Only UID emulation works on UID-only readers.",
            ))
        elif sak_norm in ("10", "11") or (
            sak_norm == "20" and bool(atqa_vars & {"0004", "0044", "0002"})
        ):
            chip_id = "mf_plus"
            family = "MIFARE Plus"
            label_zh = "MIFARE Plus (SL1/SL3)"
            label_en = "MIFARE Plus"
            copyability = "emulation_uid_only" if sak_norm == "20" else "partial_uid_only"
            diagnostics.append(_diag(
                "warn",
                "mifare_plus_boundary",
                "MIFARE Plus 安全边界",
                "MIFARE Plus Security Boundary",
                "MIFARE Plus 在 SL3 模式下启用 AES-128 加密且无法像 Classic 一样离线破译，通常仅能模拟 UID（SL1 兼容模式除外）。",
                "MIFARE Plus SL3 enforces AES-128 and cannot be cracked offline like Classic; only UID emulation is supported outside SL1 mode.",
            ))
        elif hf_type in (1000, 1001, 1002, 1003) or sak_norm in ("08", "09", "18", "88"):
            if hf_type == 1000 or sak_norm == "09":
                chip_id, label_zh, label_en = "mf1_mini", "MIFARE Classic Mini (320B)", "MIFARE Classic Mini"
            elif hf_type == 1002:
                chip_id, label_zh, label_en = "mf1_2k", "MIFARE Classic 2K", "MIFARE Classic 2K"
            elif hf_type == 1003 or sak_norm == "18":
                chip_id, label_zh, label_en = "mf1_4k", "MIFARE Classic 4K", "MIFARE Classic 4K"
            else:
                chip_id, label_zh, label_en = "mf1_1k", "MIFARE Classic 1K / EV1", "MIFARE Classic 1K / EV1"
            family = "MIFARE Classic"
            copyability = "full"

            if prng == "static":
                diagnostics.append(_diag(
                    "info",
                    "prng_static",
                    "静态随机数芯片 (Static PRNG / 类 FM11RF08S)",
                    "Static PRNG (FM11RF08S-class)",
                    "检测到固定随机数发生器，可在至少已知一把扇区密钥后通过 StaticNested 求解器离线推算其余密钥，或启用侦测模式收集读卡器认证日志。",
                    "Static nonce PRNG detected; remaining keys can be recovered via StaticNested once one key is known, or via reader detection (mfkey32v2).",
                ))
            elif prng == "weak":
                diagnostics.append(_diag(
                    "ok",
                    "prng_weak",
                    "标准 LFSR 弱随机数 (支持 Nested / Darkside)",
                    "Weak LFSR PRNG (Nested / Darkside Ready)",
                    "支持常规字典、Nested 与 Darkside 离线恢复全卡扇区密钥。",
                    "Supports dictionary check, Nested, and Darkside full-card key recovery.",
                ))
            elif prng == "hard":
                copyability = "partial_uid_only"
                diagnostics.append(_diag(
                    "warn",
                    "prng_hard",
                    "强化随机数芯片 (Hardnested / EV1)",
                    "Hardened PRNG (Hardnested / EV1)",
                    "该卡随机数不可用常规 Nested 直接求解；请先尝试扩展公开字典，或开启“侦测收集”用原门禁读卡器刷卡获取 mfkey32v2 密钥。",
                    "Hardened PRNG cannot be solved by standard Nested; try the Extended dictionary or enable Detection Mode at the real reader (mfkey32v2).",
                ))
        elif 1100 <= hf_type <= 1108 or (
            sak_norm == "00" and (not atqa_vars or bool(atqa_vars & {"0044"}))
        ):
            ntag_names = {
                1100: ("ntag_213", "NTAG 213", "NTAG 213"),
                1101: ("ntag_215", "NTAG 215", "NTAG 215"),
                1102: ("ntag_216", "NTAG 216", "NTAG 216"),
                1103: ("ultralight", "MIFARE Ultralight", "MIFARE Ultralight"),
                1104: ("ultralight_c", "MIFARE Ultralight C", "MIFARE Ultralight C"),
                1105: ("ultralight_ev1_48", "MIFARE Ultralight EV1 (48B)", "MIFARE Ultralight EV1 (48B)"),
                1106: ("ultralight_ev1_128", "MIFARE Ultralight EV1 (128B)", "MIFARE Ultralight EV1 (128B)"),
                1107: ("ntag_210", "NTAG 210", "NTAG 210"),
                1108: ("ntag_212", "NTAG 212", "NTAG 212"),
            }
            chip_id, label_zh, label_en = ntag_names.get(
                hf_type, ("ultralight_ntag", "MIFARE Ultralight / NTAG", "MIFARE Ultralight / NTAG")
            )
            family = "NTAG / Ultralight"
            copyability = "full"
            diagnostics.append(_diag(
                "info",
                "ntag_ul_layout",
                "页式明文存储结构",
                "Page-Based Unencrypted Memory",
                "NTAG/Ultralight 不使用 Crypto1 扇区密钥；ChameleonUltra 可直接模拟 UID 与页面数据（若原卡启用了 32-bit PWD 写保护或原厂签名校验，部分读卡器仍会校验）。",
                "NTAG/Ultralight uses page-based memory without Crypto1 keys; UID & user pages can be emulated directly (hardware originality signatures may still be checked by strict readers).",
            ))
        else:
            chip_id = "hf_other"
            family = "ISO14443-A"
            label_zh = f"ISO14443-A 高频卡 (SAK={sak_norm or '--'})"
            label_en = f"ISO14443-A Card (SAK={sak_norm or '--'})"
            copyability = "emulation_uid_only"

    if lf_type:
        lf_labels = {
            100: ("em410x", "EM410X", "EM410X (125 kHz)", "EM410X (125 kHz)"),
            101: ("em410x_electra", "EM410X", "EM410X Electra (125 kHz)", "EM410X Electra (125 kHz)"),
            200: ("hid_prox", "HID Prox", "HID Prox (125 kHz)", "HID Prox (125 kHz)"),
            201: ("ioprox", "ioProx", "ioProx (125 kHz)", "ioProx (125 kHz)"),
            202: ("viking", "Viking", "Viking (125 kHz)", "Viking (125 kHz)"),
            203: ("pac", "PAC", "PAC (125 kHz)", "PAC (125 kHz)"),
            204: ("jablotron", "Jablotron", "Jablotron (125 kHz)", "Jablotron (125 kHz)"),
            205: ("idteck", "Idteck", "Idteck (125 kHz)", "Idteck (125 kHz)"),
            206: ("pyramid", "Pyramid", "Farpointe Pyramid (125 kHz)", "Farpointe Pyramid (125 kHz)"),
        }
        lf_cid, lf_fam, lf_zh, lf_en = lf_labels.get(
            lf_type, (f"lf_{lf_type}", "LF 125kHz", f"低频 ID 卡 ({lf_type})", f"LF Card ({lf_type})")
        )
        if not has_hf:
            chip_id = lf_cid
            family = lf_fam
            label_zh = lf_zh
            label_en = lf_en
            copyability = "full"
        else:
            chip_id = f"dual_{chip_id}_{lf_cid}"
            label_zh = f"{label_zh} + {lf_zh}"
            label_en = f"{label_en} + {lf_en}"
            diagnostics.append(_diag(
                "info",
                "dual_band",
                "双频复合卡位",
                "Dual-Band Slot",
                "当前卡位同时承载 13.56 MHz 高频与 125 kHz 低频模拟。",
                "This slot emulates both 13.56 MHz HF and 125 kHz LF credentials simultaneously.",
            ))
        diagnostics.append(_diag(
            "info",
            "lf_bitstream_ready",
            "已解析 125 kHz 低频位流",
            "125 kHz Bitstream Decoded",
            "已提取 8H10D / 6H8D / Wiegand-26 门禁编码供核对。",
            "Extracted 8H10D / 6H8D / Wiegand-26 access control encodings.",
        ))

    if blocks:
        total_sectors = 32 + (len(blocks) - 128) // 16 if len(blocks) > 128 else len(blocks) // 4
        corrupted_secs: list[int] = []
        locked_secs: list[int] = []
        for sec in range(total_sectors):
            t_idx = (sec * 4 + 3) if sec < 32 else (128 + (sec - 32) * 16 + 15)
            if t_idx >= len(blocks) or len(blocks[t_idx]) < 10:
                continue
            acc = decode_access_bits(blocks[t_idx][6:10])
            if acc["corrupted"]:
                corrupted_secs.append(sec)
            elif acc["trailer"]["permanently_locked"] and acc["trailer"]["condition"] in (3, 7):
                locked_secs.append(sec)

        if corrupted_secs:
            sec_list = ", ".join(str(s) for s in corrupted_secs)
            diagnostics.append(_diag(
                "warn",
                "corrupted_access_bits",
                "检测到损坏的扇区控制位",
                "Corrupted Sector Access Bits",
                f"扇区 {sec_list} 的控制位反码校验失败，切勿原样写回实体白卡，以免造成扇区永久锁死。",
                f"Sectors {sec_list} failed access-bit complement validation. Do not write these back to a physical card.",
            ))
        if locked_secs:
            sec_list = ", ".join(str(s) for s in locked_secs)
            diagnostics.append(_diag(
                "info",
                "locked_trailers",
                "部分扇区尾块已永久只读锁定",
                "Permanently Locked Trailers",
                f"扇区 {sec_list} 在原卡上设置了不可改写密钥/控制位的锁定权限（模拟不受影响）。",
                f"Sectors {sec_list} have immutable trailer permissions on the source card (emulation unaffected).",
            ))

        mad = decode_mad(blocks)
        if mad["present"]:
            diagnostics.append(_diag(
                "ok" if mad["crc_ok"] else "warn",
                "mad_directory",
                f"检测到 MAD v{mad['version']} 应用目录",
                f"MAD v{mad['version']} Directory Detected",
                f"CRC 校验{'通过' if mad['crc_ok'] else '异常'}，已解析 {len(mad['entries'])} 个扇区索引。",
                f"CRC {'valid' if mad['crc_ok'] else 'mismatch'}; parsed {len(mad['entries'])} sector entries.",
            ))
            ndef = decode_ndef(blocks, mad=mad)
        else:
            ndef = decode_ndef(blocks, mad=None)

        if ndef:
            diagnostics.append(_diag(
                "ok",
                "ndef_records",
                f"包含 {len(ndef)} 条 NDEF 记录",
                f"{len(ndef)} NDEF Record(s) Found",
                f"首条记录类型：{ndef[0]['kind']}（{ndef[0]['value'][:48]}）",
                f"First record ({ndef[0]['kind']}): {ndef[0]['value'][:48]}",
            ))

    copy_zh, copy_en = _COPYABILITY_TEXT[copyability]
    return {
        "chip_id": chip_id,
        "family": family,
        "label_zh": label_zh,
        "label_en": label_en,
        "uid_size": uid_size,
        "prng": prng,
        "copyability": copyability,
        "copyability_zh": copy_zh,
        "copyability_en": copy_en,
        "diagnostics": diagnostics,
    }


def analyze_slot_dump(
    slot: int,
    blocks: list[bytes],
    hf_type: int = 1001,
    lf_type: int = 0,
    lf_uid_hex: str = "",
    sak: str = "",
    atqa: str = "",
    demo_mode: bool = False,
) -> dict:
    """Run full non-secret anatomy analysis on a slot dump.

    NEVER reads or emits raw Key A / Key B trailer bytes anywhere in the output.
    """
    # Sanitize trailer keys up front so downstream parsers can never touch keys.
    sanitized_blocks: list[bytes] = []
    total_blocks = len(blocks or [])
    total_sectors = (
        32 + (total_blocks - 128) // 16 if total_blocks > 128 else total_blocks // 4
    )
    trailer_indices = {
        (sec * 4 + 3) if sec < 32 else (128 + (sec - 32) * 16 + 15)
        for sec in range(total_sectors)
    }
    for idx, blk in enumerate(blocks or []):
        raw_blk = bytes(blk)
        if idx in trailer_indices and len(raw_blk) == 16:
            sanitized_blocks.append(b"\x00" * 6 + raw_blk[6:10] + b"\x00" * 6)
        else:
            sanitized_blocks.append(raw_blk)

    uid_hex = ""
    if sanitized_blocks and len(sanitized_blocks[0]) >= 4:
        uid_hex = " ".join(f"{b:02X}" for b in sanitized_blocks[0][:4])

    is_mf1 = hf_type in (1000, 1001, 1002, 1003) and bool(sanitized_blocks)
    sector_access: list[dict] = []
    if is_mf1:
        for sec in range(total_sectors):
            t_idx = (sec * 4 + 3) if sec < 32 else (128 + (sec - 32) * 16 + 15)
            if t_idx < len(sanitized_blocks) and len(sanitized_blocks[t_idx]) >= 10:
                decoded = decode_access_bits(sanitized_blocks[t_idx][6:10])
                decoded["sector"] = sec
                sector_access.append(decoded)

    mad = decode_mad(sanitized_blocks) if is_mf1 else {
        "present": False, "version": None, "crc_ok": None, "multi_app": False, "entries": [],
    }
    ndef = decode_ndef(sanitized_blocks, mad=mad) if is_mf1 else []
    lf_info = decode_lf_bitstream(lf_type, lf_uid_hex) if lf_type else None

    chip = classify_card(
        hf_type=hf_type,
        lf_type=lf_type,
        atqa=atqa,
        sak=sak,
        uid_hex=uid_hex or lf_uid_hex,
        blocks=sanitized_blocks if is_mf1 else None,
    )
    diagnostics = list(chip["diagnostics"])
    if demo_mode:
        diagnostics.append(_diag(
            "info",
            "demo_slot",
            "演示模式示例数据",
            "Demo Mode Sample Data",
            "当前为离线演示卡位数据，连接 ChameleonUltra 后将显示真实硬件读数。",
            "Showing offline demo slot data; connect ChameleonUltra for live hardware telemetry.",
        ))

    return {
        "chip": chip,
        "diagnostics": diagnostics,
        "mad": mad,
        "ndef": ndef,
        "lf": lf_info,
        "sector_access": sector_access,
    }
