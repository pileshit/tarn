#!/usr/bin/env python3
"""Unit tests for Chameleon Studio card intelligence & anatomy engine."""

from __future__ import annotations

import json
import pathlib
import re
import sys
import unittest

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from studio import card_intel


def _encode_access_bytes(data_conds: tuple[int, int, int], trailer_cond: int, gpb: int = 0x69) -> bytes:
    """Encode (c3<<2)|(c2<<1)|c1 conditions for blocks 0..2 and trailer into 4 NXP trailer bytes."""
    conds = list(data_conds) + [trailer_cond]
    c1 = sum(((c >> 0) & 1) << i for i, c in enumerate(conds))
    c2 = sum(((c >> 1) & 1) << i for i, c in enumerate(conds))
    c3 = sum(((c >> 2) & 1) << i for i, c in enumerate(conds))
    b6 = (((~c2) & 0xF) << 4) | ((~c1) & 0xF)
    b7 = (c1 << 4) | ((~c3) & 0xF)
    b8 = (c3 << 4) | c2
    return bytes([b6, b7, b8, gpb])


def _make_blank_mf1_blocks(sectors: int = 16) -> list[bytes]:
    blocks: list[bytes] = []
    for sec in range(sectors):
        cnt = 4 if sec < 32 else 16
        for off in range(cnt):
            if sec == 0 and off == 0:
                blocks.append(bytes.fromhex("11223344220804000000000000000000"))
            elif off == cnt - 1:
                blocks.append(b"\xFF" * 6 + bytes.fromhex("FF078069") + b"\xFF" * 6)
            else:
                blocks.append(b"\x00" * 16)
    return blocks


class TestDictionaries(unittest.TestCase):
    def test_fast_and_extended_counts_and_format(self):
        fast = card_intel.FAST_PUBLIC_KEYS
        ext = card_intel.EXTENDED_PUBLIC_KEYS

        self.assertGreaterEqual(len(fast), 30)
        self.assertLessEqual(len(fast), 40)
        self.assertGreaterEqual(len(ext), 200)
        self.assertLessEqual(len(ext), 260)

        self.assertEqual(ext[: len(fast)], fast)
        self.assertIn("FFFFFFFFFFFF", fast)
        self.assertIn("000000000000", fast)
        self.assertIn("FFFFFFFFFFFF", ext)
        self.assertIn("000000000000", ext)

        self.assertEqual(len(set(fast)), len(fast))
        self.assertEqual(len(set(ext)), len(ext))
        for k in ext:
            self.assertRegex(k, r"^[0-9A-F]{12}$")

        meta = card_intel.get_dictionary_meta()
        self.assertEqual(meta["fast_count"], len(fast))
        self.assertEqual(meta["extended_count"], len(ext))
        self.assertEqual(meta["max_custom_keys"], 2000)

    def test_parse_dic_text_comments_dedup_and_truncation(self):
        sample = "\n".join([
            "# header comment",
            "// slash comment",
            "; semicolon comment",
            "  ffffffffffff  # trailing comment",
            "A0:A1:A2:A3:A4:A5",
            "00-00-00-00-00-00 // blank key retained",
            "FFFFFFFFFFFF",  # duplicate
            "badkey123",
            "123456",  # too short
            "11 22 33 44 55 66 ; spaced key",
        ])
        res = card_intel.parse_dic_text(sample)
        self.assertEqual(
            res["keys"],
            ["FFFFFFFFFFFF", "A0A1A2A3A4A5", "000000000000", "112233445566"],
        )
        self.assertEqual(res["valid_count"], 4)
        self.assertEqual(res["ignored_lines"], 2)
        self.assertFalse(res["truncated"])

        # Max keys cap
        many = "\n".join(f"{i:012X}" for i in range(15))
        capped = card_intel.parse_dic_text(many, max_keys=10)
        self.assertEqual(capped["valid_count"], 10)
        self.assertEqual(len(capped["keys"]), 10)
        self.assertTrue(capped["truncated"])


class TestAccessBits(unittest.TestCase):
    def test_known_access_vectors(self):
        # FF 07 80 69 -> data 000 (cond 0 transport), trailer 001 (cond 4 transport)
        d0 = card_intel.decode_access_bits(bytes.fromhex("FF078069"))
        self.assertTrue(d0["valid"])
        self.assertFalse(d0["corrupted"])
        self.assertEqual(d0["raw_hex"], "FF0780")
        self.assertEqual(d0["gpb_hex"], "69")
        for b in d0["blocks"]:
            self.assertEqual(b["condition"], 0)
            self.assertEqual(b["bits"], "000")
            self.assertTrue(b["is_transport"])
            self.assertEqual(b["read"], "A|B")
            self.assertEqual(b["write"], "A|B")
        self.assertEqual(d0["trailer"]["condition"], 4)
        self.assertEqual(d0["trailer"]["bits"], "001")
        self.assertTrue(d0["trailer"]["key_b_readable"])
        self.assertFalse(d0["trailer"]["permanently_locked"])

        # 7F 07 88 69 -> data 000, trailer 011 (cond 6, Key B hidden)
        d1 = card_intel.decode_access_bits(bytes.fromhex("7F078869"))
        self.assertTrue(d1["valid"])
        for b in d1["blocks"]:
            self.assertEqual(b["condition"], 0)
            self.assertEqual(b["bits"], "000")
        self.assertEqual(d1["trailer"]["condition"], 6)
        self.assertEqual(d1["trailer"]["bits"], "011")
        self.assertFalse(d1["trailer"]["key_b_readable"])
        self.assertEqual(d1["trailer"]["key_b_write"], "B")

        # 78 77 88 69 -> data 100 (cond 1: read A|B, write B), trailer 011 (cond 6: access A|B)
        d2 = card_intel.decode_access_bits(bytes.fromhex("78778869"))
        self.assertTrue(d2["valid"])
        for b in d2["blocks"]:
            self.assertEqual(b["condition"], 1)
            self.assertEqual(b["bits"], "100")
            self.assertEqual(b["read"], "A|B")
            self.assertEqual(b["write"], "B")
            self.assertEqual(b["inc"], "never")
            self.assertEqual(b["dec"], "never")
        self.assertEqual(d2["trailer"]["condition"], 6)
        self.assertEqual(d2["trailer"]["access_read"], "A|B")
        self.assertEqual(d2["trailer"]["access_write"], "B")

    def test_all_8_data_and_8_trailer_conditions(self):
        expected_data = {
            0: ("000", "A|B", "A|B", "A|B", "A|B"),
            1: ("100", "A|B", "B", "never", "never"),
            2: ("010", "A|B", "never", "never", "never"),
            3: ("110", "A|B", "B", "B", "A|B"),
            4: ("001", "A|B", "never", "never", "A|B"),
            5: ("101", "B", "never", "never", "never"),
            6: ("011", "B", "B", "never", "never"),
            7: ("111", "never", "never", "never", "never"),
        }
        expected_trailer = {
            0: ("000", "A", "A", "never", True, True),
            1: ("100", "B", "A|B", "never", False, True),
            2: ("010", "never", "A", "never", True, True),
            3: ("110", "never", "A|B", "never", False, True),
            4: ("001", "A", "A", "A", True, False),
            5: ("101", "never", "A|B", "B", False, False),
            6: ("011", "B", "A|B", "B", False, False),
            7: ("111", "never", "A|B", "never", False, True),
        }
        for cond in range(8):
            raw = _encode_access_bytes((cond, cond, cond), cond)
            dec = card_intel.decode_access_bits(raw)
            self.assertTrue(dec["valid"])
            bits, rd, wr, inc, dec_op = expected_data[cond]
            for blk in dec["blocks"]:
                self.assertEqual(blk["condition"], cond)
                self.assertEqual(blk["bits"], bits)
                self.assertEqual((blk["read"], blk["write"], blk["inc"], blk["dec"]), (rd, wr, inc, dec_op))
            tbits, kaw, accr, accw, kbr, plock = expected_trailer[cond]
            tr = dec["trailer"]
            self.assertEqual(tr["condition"], cond)
            self.assertEqual(tr["bits"], tbits)
            self.assertEqual(
                (tr["key_a_write"], tr["access_read"], tr["access_write"], tr["key_b_readable"], tr["permanently_locked"]),
                (kaw, accr, accw, kbr, plock),
            )

    def test_corrupted_complement_detection(self):
        valid = bytearray.fromhex("FF078069")
        for byte_idx in range(3):
            bad = bytearray(valid)
            bad[byte_idx] ^= 0x01
            dec = card_intel.decode_access_bits(bytes(bad))
            self.assertFalse(dec["valid"])
            self.assertTrue(dec["corrupted"])
            self.assertTrue(dec["trailer"]["permanently_locked"])
            self.assertTrue(all(b["is_locked"] for b in dec["blocks"]))

        with self.assertRaises(ValueError):
            card_intel.decode_access_bits(b"\xFF\x07")


class TestMadAndNdef(unittest.TestCase):
    def test_decode_mad_v1_and_v2(self):
        blocks = _make_blank_mf1_blocks(16)
        # MAD1: Info=0x01, sector 1=0x03E1 (NDEF), sector 2=0x0001 (Defect), sector 3=0x1234 (App)
        mad1_body = bytearray(31)
        mad1_body[0] = 0x01
        mad1_body[1:3] = bytes.fromhex("03E1")
        mad1_body[3:5] = bytes.fromhex("0001")
        mad1_body[5:7] = bytes.fromhex("1234")
        crc = card_intel._crc8_mad(bytes(mad1_body))
        mad1 = bytes([crc]) + bytes(mad1_body)
        blocks[1] = mad1[:16]
        blocks[2] = mad1[16:32]
        blocks[3] = b"\xA0\xA1\xA2\xA3\xA4\xA5" + bytes.fromhex("787788C1") + b"\xFF" * 6

        mad = card_intel.decode_mad(blocks)
        self.assertTrue(mad["present"])
        self.assertEqual(mad["version"], 1)
        self.assertTrue(mad["crc_ok"])
        self.assertTrue(mad["multi_app"])
        self.assertEqual(len(mad["entries"]), 15)
        self.assertEqual(mad["entries"][0]["aid"], "0x03E1")
        self.assertEqual(mad["entries"][1]["aid"], "0x0001")
        self.assertEqual(mad["entries"][2]["aid"], "0x1234")
        self.assertEqual(mad["entries"][3]["aid"], "0x0000")

        # Corrupt CRC
        blocks[1] = bytes([crc ^ 0xFF]) + blocks[1][1:]
        bad_mad = card_intel.decode_mad(blocks)
        self.assertTrue(bad_mad["present"])
        self.assertFalse(bad_mad["crc_ok"])

        # MAD v2 on 4K card (40 sectors = 256 blocks)
        blocks4k = _make_blank_mf1_blocks(40)
        blocks4k[1] = mad1[:16]
        blocks4k[2] = mad1[16:32]
        blocks4k[3] = b"\xA0\xA1\xA2\xA3\xA4\xA5" + bytes.fromhex("78778882") + b"\xFF" * 6
        mad2_body = bytearray(47)
        mad2_body[0] = 0x01
        mad2_body[1:3] = bytes.fromhex("03E1")  # sector 17
        crc2 = card_intel._crc8_mad(bytes(mad2_body))
        mad2 = bytes([crc2]) + bytes(mad2_body)
        blocks4k[64] = mad2[:16]
        blocks4k[65] = mad2[16:32]
        blocks4k[66] = mad2[32:48]
        mad_v2 = card_intel.decode_mad(blocks4k)
        self.assertTrue(mad_v2["present"])
        self.assertEqual(mad_v2["version"], 2)
        self.assertTrue(mad_v2["crc_ok"])
        self.assertEqual(len(mad_v2["entries"]), 38)
        self.assertEqual(mad_v2["entries"][15]["sector"], 17)
        self.assertEqual(mad_v2["entries"][15]["aid"], "0x03E1")

    def test_decode_ndef_uri_and_text_records(self):
        blocks = _make_blank_mf1_blocks(16)
        # MAD pointing sector 1 & 2 to NDEF (0x03E1)
        mad1_body = bytearray(31)
        mad1_body[1:3] = bytes.fromhex("03E1")
        mad1_body[3:5] = bytes.fromhex("03E1")
        crc = card_intel._crc8_mad(bytes(mad1_body))
        mad1 = bytes([crc]) + bytes(mad1_body)
        blocks[1], blocks[2] = mad1[:16], mad1[16:32]
        blocks[3] = b"\xFF" * 6 + bytes.fromhex("78778881") + b"\xFF" * 6

        # Build 2 NDEF records:
        # 1) MB=1, ME=0, SR=1, TNF=1 ("U"): 0x04 ("https://") + "example.org/docs"
        r1_payload = bytes([0x04]) + b"example.org/docs"
        r1 = bytes([0x91, 0x01, len(r1_payload)]) + b"U" + r1_payload
        # 2) MB=0, ME=1, SR=1, TNF=1 ("T"): status=0x02 ("en"), "Hello"
        r2_payload = bytes([0x02]) + b"en" + b"Hello"
        r2 = bytes([0x51, 0x01, len(r2_payload)]) + b"T" + r2_payload

        ndef_msg = r1 + r2
        tlv = bytes([0x00, 0x03, len(ndef_msg)]) + ndef_msg + bytes([0xFE])
        padded = tlv + b"\x00" * (48 - len(tlv))
        blocks[4] = padded[0:16]
        blocks[5] = padded[16:32]
        blocks[6] = padded[32:48]

        mad = card_intel.decode_mad(blocks)
        recs = card_intel.decode_ndef(blocks, mad=mad)
        self.assertEqual(len(recs), 2)
        self.assertEqual(recs[0]["kind"], "uri")
        self.assertEqual(recs[0]["value"], "https://example.org/docs")
        self.assertEqual(recs[1]["kind"], "text")
        self.assertEqual(recs[1]["lang"], "en")
        self.assertEqual(recs[1]["value"], "Hello")

        # Raw NDEF without MAD + MIME record + UTF-16 Text record + 0xFF 2-byte length
        raw_blocks = _make_blank_mf1_blocks(16)
        mime_type = b"text/plain"
        mime_payload = b"Studio-OK"
        r_mime = bytes([0x92, len(mime_type), len(mime_payload)]) + mime_type + mime_payload
        utf16_body = "Hi".encode("utf-16")
        r_u16 = bytes([0x51, 0x01, 1 + 2 + len(utf16_body)]) + b"T" + bytes([0x82]) + b"en" + utf16_body
        msg = r_mime + r_u16
        ext_tlv = bytes([0x03, 0xFF]) + len(msg).to_bytes(2, "big") + msg + bytes([0xFE])
        pad_ext = ext_tlv + b"\x00" * (48 - len(ext_tlv))
        raw_blocks[4], raw_blocks[5], raw_blocks[6] = pad_ext[0:16], pad_ext[16:32], pad_ext[32:48]
        recs2 = card_intel.decode_ndef(raw_blocks, mad=None)
        self.assertEqual(len(recs2), 2)
        self.assertEqual(recs2[0]["kind"], "mime")
        self.assertEqual(recs2[0]["value"], "Studio-OK")
        self.assertEqual(recs2[1]["kind"], "text")
        self.assertEqual(recs2[1]["value"], "Hi")


class TestLfBitstream(unittest.TestCase):
    def test_em410x_decoding(self):
        res = card_intel.decode_lf_bitstream(100, "01 02 03 04 05")
        self.assertEqual(res["protocol"], "EM410X")
        self.assertEqual(res["customer_id"], 1)
        self.assertEqual(res["dec_32"], 0x02030405)
        self.assertEqual(res["dec_40"], 0x0102030405)
        self.assertEqual(res["fmt_8h10d"], "0033752069")
        self.assertEqual(res["wiegand26"]["fc"], 0x03)
        self.assertEqual(res["wiegand26"]["cn"], 0x0405)

    def test_hid_prox_decoding(self):
        # H10301 26-bit: FC=100 (0x64), CN=12345 (0x3039) -> 26-bit frame 0x02C86073
        res = card_intel.decode_lf_bitstream(200, "02 C8 60 73")
        self.assertEqual(res["protocol"], "HID Prox")
        self.assertEqual(res["facility_code"], 100)
        self.assertEqual(res["card_number"], 12345)
        self.assertTrue(res["wiegand26"]["parity_ok"])

        # ChameleonUltra 13-byte unpacked HID Prox struct:
        # format=1, fc=42, cn=54321, il=0, oem=0
        packed13 = bytes([1]) + (42).to_bytes(4, "big") + (54321).to_bytes(5, "big") + bytes([0, 0, 0])
        res13 = card_intel.decode_lf_bitstream(200, packed13.hex())
        self.assertEqual(res13["facility_code"], 42)
        self.assertEqual(res13["card_number"], 54321)


class TestClassifyAndAnalyze(unittest.TestCase):
    def test_classify_families_and_diagnostics(self):
        mf1 = card_intel.classify_card(hf_type=1001, sak="08", atqa="0004", uid_hex="11 22 33 44", prng_type=0)
        self.assertEqual(mf1["chip_id"], "mf1_1k")
        self.assertEqual(mf1["prng"], "static")
        self.assertEqual(mf1["copyability"], "full")
        self.assertTrue(any(d["code"] == "prng_static" for d in mf1["diagnostics"]))

        mf1_hard = card_intel.classify_card(hf_type=1001, sak="08", atqa="0004", prng_type=2)
        self.assertEqual(mf1_hard["copyability"], "partial_uid_only")
        self.assertTrue(any(d["code"] == "prng_hard" for d in mf1_hard["diagnostics"]))

        plus = card_intel.classify_card(sak="20", atqa="0004")
        self.assertEqual(plus["chip_id"], "mf_plus")
        self.assertEqual(plus["copyability"], "emulation_uid_only")

        desfire = card_intel.classify_card(sak="20", atqa="0344")
        self.assertEqual(desfire["chip_id"], "desfire_cpu")
        self.assertEqual(desfire["copyability"], "unsupported_crypto")

        ntag = card_intel.classify_card(sak="00", atqa="0044", uid_hex="04 A1 B2 C3 D4 E5 F6")
        self.assertEqual(ntag["family"], "NTAG / Ultralight")
        self.assertEqual(ntag["uid_size"], 7)
        self.assertEqual(ntag["copyability"], "full")

        dual = card_intel.classify_card(hf_type=1001, lf_type=100, uid_hex="11223344")
        self.assertTrue(dual["chip_id"].startswith("dual_"))
        self.assertTrue(any(d["code"] == "dual_band" for d in dual["diagnostics"]))

    def test_analyze_slot_dump_never_leaks_trailer_keys(self):
        blocks = _make_blank_mf1_blocks(16)
        secret_ka = "123456789ABC"
        secret_kb = "FEDCBA987654"
        for sec in range(16):
            blocks[sec * 4 + 3] = (
                bytes.fromhex(secret_ka)
                + bytes.fromhex("78778869")
                + bytes.fromhex(secret_kb)
            )

        res = card_intel.analyze_slot_dump(
            slot=0,
            blocks=blocks,
            hf_type=1001,
            lf_type=100,
            lf_uid_hex="01 02 03 04 05",
            sak="08",
            atqa="0004",
            demo_mode=False,
        )
        serialized = json.dumps(res, ensure_ascii=False).upper()
        self.assertNotIn(secret_ka, serialized)
        self.assertNotIn(secret_kb, serialized)
        self.assertEqual(len(res["sector_access"]), 16)
        self.assertEqual(res["lf"]["customer_id"], 1)
        self.assertIn("chip", res)
        self.assertIn("diagnostics", res)
        self.assertIn("mad", res)
        self.assertIn("ndef", res)

    def test_analyze_slot_dump_lf_only(self):
        res = card_intel.analyze_slot_dump(
            slot=2,
            blocks=[],
            hf_type=0,
            lf_type=100,
            lf_uid_hex="00 1A 2B 3C 4D",
        )
        self.assertEqual(res["chip"]["chip_id"], "em410x")
        self.assertEqual(res["sector_access"], [])
        self.assertEqual(res["lf"]["customer_id"], 0)
        self.assertEqual(res["lf"]["wiegand26"]["fc"], 0x2B)


if __name__ == "__main__":
    unittest.main()
