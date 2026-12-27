#!/usr/bin/env python3
"""Unit and HTTP integration tests for Chameleon Studio server card-intel integration."""

from __future__ import annotations

import http.client
import http.server
import json
import pathlib
import struct
import sys
import tempfile
import threading
import time
import unittest
from unittest import mock

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from studio import auth as auth_mod
from studio import card_intel
from studio import server as server_mod


def _make_check_keys_resp(found_map: dict[int, bytes]) -> bytes:
    """Build a 490-byte firmware response for CMD_MF1_CHECK_KEYS_OF_SECTORS."""
    mask = bytearray(10)
    keys_buf = bytearray(80 * 6)
    for k_i, key in found_map.items():
        mask[k_i // 8] |= 1 << (7 - k_i % 8)
        keys_buf[k_i * 6 : (k_i + 1) * 6] = key
    return bytes(mask) + bytes(keys_buf)


class TestBuildDict(unittest.TestCase):
    def setUp(self):
        self.bridge = server_mod.ChameleonSerial()

    def test_fast_and_extended_tiers_retain_blank_keys(self):
        with mock.patch.object(
            self.bridge,
            "_send",
            return_value=(server_mod.CMD_GET_SLOT_INFO, server_mod.STATUS_SUCCESS, b"\x00" * 32),
        ):
            fast_keys = self.bridge._build_dict(
                None, 0, 16, [], True, {}, dict_tier="fast"
            )
            ext_keys = self.bridge._build_dict(
                None, 0, 16, [], True, {}, dict_tier="extended"
            )

        self.assertEqual(len(fast_keys), len(card_intel.FAST_PUBLIC_KEYS))
        self.assertIn(bytes.fromhex("FFFFFFFFFFFF"), fast_keys)
        self.assertIn(bytes.fromhex("000000000000"), fast_keys)

        self.assertEqual(len(ext_keys), len(card_intel.EXTENDED_PUBLIC_KEYS))
        self.assertIn(bytes.fromhex("FFFFFFFFFFFF"), ext_keys)
        self.assertIn(bytes.fromhex("000000000000"), ext_keys)

    def test_user_and_custom_retain_blank_keys_while_harvest_filters_them(self):
        # Slot 1 has MF1 1K with trailer keys: Key A = 000000000000 (blank/unrecovered),
        # Key B = FFFFFFFFFFFF (blank), and another sector Key A = AABBCCDDEEFF (real).
        slot_info = bytearray(32)
        struct.pack_into(">HH", slot_info, 1 * 4, 1001, 0)
        blank_trailer = b"\x00" * 6 + bytes.fromhex("FF078069") + b"\xFF" * 6
        real_trailer = bytes.fromhex("AABBCCDDEEFF") + bytes.fromhex("FF078069") + b"\xFF" * 6

        def fake_send(_fd, cmd, data=b"", timeout=1.0):
            if cmd == server_mod.CMD_GET_SLOT_INFO:
                return (cmd, server_mod.STATUS_SUCCESS, bytes(slot_info))
            if cmd == server_mod.CMD_MF1_READ_EMU_BLOCK_DATA:
                blk = data[0]
                if blk == 3:
                    return (cmd, server_mod.STATUS_SUCCESS, real_trailer)
                return (cmd, server_mod.STATUS_SUCCESS, blank_trailer)
            return (cmd, server_mod.STATUS_SUCCESS, b"")

        # 1) dict_tier="none" with NO user/custom keys: harvested blanks must be filtered out,
        #    only real harvested key AABBCCDDEEFF remains.
        with mock.patch.object(self.bridge, "_send", side_effect=fake_send):
            harvest_only = self.bridge._build_dict(
                None, 0, 16, [], False, {0: blank_trailer}, dict_tier="none"
            )
        self.assertEqual(harvest_only, [bytes.fromhex("AABBCCDDEEFF")])

        # 2) user_keys & custom_dic_keys MUST retain FFFFFFFFFFFF and 000000000000.
        with mock.patch.object(self.bridge, "_send", side_effect=fake_send):
            with_user_and_custom = self.bridge._build_dict(
                None,
                0,
                16,
                [bytes.fromhex("000000000000")],
                False,
                {},
                dict_tier="none",
                custom_dic_keys=["FFFFFFFFFFFF", "112233445566", "FFFFFFFFFFFF"],
            )
        self.assertEqual(
            with_user_and_custom,
            [
                bytes.fromhex("000000000000"),
                bytes.fromhex("FFFFFFFFFFFF"),
                bytes.fromhex("112233445566"),
                bytes.fromhex("AABBCCDDEEFF"),
            ],
        )

    def test_2000_key_cap_and_deduplication(self):
        custom = [f"{i:012X}" for i in range(1, 2100)]
        with mock.patch.object(
            self.bridge,
            "_send",
            return_value=(server_mod.CMD_GET_SLOT_INFO, server_mod.STATUS_SUCCESS, b"\x00" * 32),
        ):
            out = self.bridge._build_dict(
                None,
                0,
                16,
                [bytes.fromhex("000000000001")],
                True,
                {},
                dict_tier="fast",
                custom_dic_keys=custom,
            )
        self.assertEqual(len(out), 2000)
        self.assertEqual(len(set(out)), 2000)

    def test_invalid_dict_tier_raises(self):
        with self.assertRaises(ValueError):
            self.bridge._build_dict(None, 0, 16, [], True, {}, dict_tier="invalid_tier")


class TestCheckKeysMultiBatch(unittest.TestCase):
    def setUp(self):
        self.bridge = server_mod.ChameleonSerial()

    def test_80_key_chunking_skip_mask_progression_and_progress(self):
        # 175 unique keys -> max 3 batches (80, 80, 15) for 4 sectors (slots 0..7).
        keys = [bytes.fromhex(f"{i + 1:012X}") for i in range(175)]
        sent_masks: list[bytes] = []
        sent_key_counts: list[int] = []
        progress_calls: list[tuple[str, str]] = []

        k0 = bytes.fromhex("100000000001")
        k2 = bytes.fromhex("100000000002")
        k5 = bytes.fromhex("100000000003")
        k7 = bytes.fromhex("100000000004")

        def fake_send(_fd, cmd, payload=b"", timeout=1.0):
            self.assertEqual(cmd, server_mod.CMD_MF1_CHECK_KEYS_OF_SECTORS)
            mask = payload[:10]
            batch_bytes = payload[10:]
            self.assertEqual(len(batch_bytes) % 6, 0)
            sent_masks.append(mask)
            sent_key_counts.append(len(batch_bytes) // 6)
            batch_num = len(sent_masks)
            if batch_num == 1:
                return (cmd, server_mod.STATUS_HF_TAG_OK, _make_check_keys_resp({0: k0, 2: k2, 5: k5}))
            if batch_num == 2:
                return (cmd, server_mod.STATUS_HF_TAG_OK, _make_check_keys_resp({7: k7}))
            return (cmd, server_mod.STATUS_HF_TAG_OK, _make_check_keys_resp({}))

        def fake_progress(zh, en=None, lang="zh-CN"):
            progress_calls.append((zh, en or ""))

        with mock.patch.object(self.bridge, "_send", side_effect=fake_send):
            with mock.patch.object(self.bridge, "_progress", side_effect=fake_progress):
                found = self.bridge._check_keys_of_sectors(None, 4, keys, lang="en")

        self.assertEqual(sent_key_counts, [80, 80, 15])
        self.assertEqual(len(progress_calls), 3)
        self.assertEqual(found, {0: k0, 2: k2, 5: k5, 7: k7})

        # Batch 1 mask: slots 0..7 open -> byte 0 == 0x00, bytes 1..9 == 0xFF
        self.assertEqual(sent_masks[0][0], 0x00)
        self.assertEqual(sent_masks[0][1:], b"\xFF" * 9)
        # Batch 2 mask: slots 0, 2, 5 marked skip -> bits 7, 5, 2 in byte 0 => 0b10100100 == 0xA4
        self.assertEqual(sent_masks[1][0], 0xA4)
        # Batch 3 mask: slot 7 also marked skip -> 0xA4 | 0x01 == 0xA5
        self.assertEqual(sent_masks[2][0], 0xA5)

    def test_early_stop_when_all_sector_keys_found(self):
        keys = [bytes.fromhex(f"{i + 1:012X}") for i in range(200)]
        sent_counts: list[int] = []
        solved_all = {p: bytes.fromhex(f"AA00000000{p:02X}") for p in range(4)}  # 2 sectors * 2

        def fake_send(_fd, cmd, payload=b"", timeout=1.0):
            sent_counts.append((len(payload) - 10) // 6)
            if len(sent_counts) == 1:
                return (cmd, server_mod.STATUS_HF_TAG_OK, _make_check_keys_resp({0: solved_all[0], 1: solved_all[1]}))
            return (cmd, server_mod.STATUS_HF_TAG_OK, _make_check_keys_resp({2: solved_all[2], 3: solved_all[3]}))

        with mock.patch.object(self.bridge, "_send", side_effect=fake_send):
            found = self.bridge._check_keys_of_sectors(None, 2, keys)

        # Should stop after batch 2 (160 keys checked) and skip batch 3 (40 keys).
        self.assertEqual(sent_counts, [80, 80])
        self.assertEqual(found, solved_all)


class TestDumpAnatomyAndLeakage(unittest.TestCase):
    def setUp(self):
        self.bridge = server_mod.ChameleonSerial()

    def test_mf1_dual_band_dump_enriches_anatomy_and_masks_all_keys(self):
        secret_ka = "CAFE11223344"
        secret_kb = "DEAD55667788"
        slot_info = bytearray(32)
        struct.pack_into(">HH", slot_info, 0, 1001, 100)  # Slot 0: MF1 1K + EM410X

        blocks = []
        for sec in range(16):
            for off in range(4):
                if sec == 0 and off == 0:
                    blocks.append(bytes.fromhex("11223344220804000000000000000000"))
                elif off == 3:
                    acc = "FF078069" if sec == 0 else "7F078800"
                    blocks.append(bytes.fromhex(secret_ka + acc + secret_kb))
                else:
                    blocks.append(b"\x00" * 16)

        def fake_exec(fn):
            class FakeFd:
                pass
            with mock.patch.object(self.bridge, "_send") as m_send:
                def send_side_effect(_fd, cmd, data=b"", timeout=1.0):
                    if cmd == server_mod.CMD_GET_ACTIVE_SLOT:
                        return (cmd, server_mod.STATUS_SUCCESS, b"\x00")
                    if cmd == server_mod.CMD_GET_SLOT_INFO:
                        return (cmd, server_mod.STATUS_SUCCESS, bytes(slot_info))
                    if cmd == server_mod.CMD_EM410X_GET_EMU_ID:
                        return (cmd, server_mod.STATUS_SUCCESS, bytes.fromhex("00640102030405"))
                    if cmd == server_mod.CMD_HF14A_GET_ANTI_COLL_DATA:
                        return (cmd, server_mod.STATUS_SUCCESS, bytes.fromhex("0411223344000408"))
                    if cmd == server_mod.CMD_MF1_READ_EMU_BLOCK_DATA:
                        start, cnt = data[0], data[1]
                        return (cmd, server_mod.STATUS_SUCCESS, b"".join(blocks[start : start + cnt]))
                    return (cmd, server_mod.STATUS_SUCCESS, b"")
                m_send.side_effect = send_side_effect
                return ("/dev/cu.usbmodemTEST", fn(FakeFd()))

        with mock.patch.object(self.bridge, "run_session", side_effect=fake_exec):
            dump = self.bridge.read_slot_dump(0, lang="en")

        self.assertTrue(dump["supported"])
        self.assertEqual(dump["kind"], "mf1")
        self.assertFalse(dump["demo_mode"])
        self.assertEqual(dump["uid_hex"], "11 22 33 44")
        self.assertIn("uid_dec_be", dump)
        self.assertIn("uid_dec_le", dump)
        self.assertIn("entropy", dump)
        self.assertIn("printable_ratio", dump)

        # Trailer access decoded & keys masked
        t0 = dump["sectors"][0]["blocks"][3]
        self.assertTrue(t0["is_trailer"])
        self.assertIsNone(t0["hex"])
        self.assertEqual(t0["access"], "FF078069")
        self.assertTrue(t0["access_decoded"]["valid"])
        self.assertTrue(t0["access_decoded"]["trailer"]["key_b_readable"])

        t1 = dump["sectors"][1]["blocks"][3]
        self.assertEqual(t1["access"], "7F078800")
        self.assertFalse(t1["access_decoded"]["trailer"]["key_b_readable"])

        # Anatomy present with dual-band chip + LF decode
        anatomy = dump["anatomy"]
        self.assertEqual(anatomy["chip"]["chip_id"], "dual_mf1_1k_em410x")
        self.assertEqual(anatomy["lf"]["uid_hex"], "01 02 03 04 05")
        self.assertEqual(len(anatomy["sector_access"]), 16)

        # Zero raw key leakage anywhere in serialized JSON
        serialized = json.dumps(dump).upper()
        self.assertNotIn(secret_ka, serialized)
        self.assertNotIn(secret_kb, serialized)

    def test_lf_only_em410x_and_hidprox_dumps(self):
        # 1) EM410X (lf_type=100)
        slot_info = bytearray(32)
        struct.pack_into(">HH", slot_info, 2 * 4, 0, 100)

        def fake_exec_em(fn):
            with mock.patch.object(self.bridge, "_send") as m_send:
                def send_side_effect(_fd, cmd, data=b"", timeout=1.0):
                    if cmd == server_mod.CMD_GET_ACTIVE_SLOT:
                        return (cmd, server_mod.STATUS_SUCCESS, b"\x00")
                    if cmd == server_mod.CMD_GET_SLOT_INFO:
                        return (cmd, server_mod.STATUS_SUCCESS, bytes(slot_info))
                    if cmd == server_mod.CMD_EM410X_GET_EMU_ID:
                        return (cmd, server_mod.STATUS_SUCCESS, bytes.fromhex("0064001A2B3C4D"))
                    return (cmd, server_mod.STATUS_SUCCESS, b"")
                m_send.side_effect = send_side_effect
                return ("/dev/cu.usbmodemTEST", fn(object()))

        with mock.patch.object(self.bridge, "run_session", side_effect=fake_exec_em):
            dump_em = self.bridge.read_slot_dump(2, lang="en")

        self.assertTrue(dump_em["supported"])
        self.assertEqual(dump_em["kind"], "lf")
        self.assertFalse(dump_em["demo_mode"])
        self.assertEqual(dump_em["slot"], 2)
        self.assertEqual(dump_em["anatomy"]["chip"]["chip_id"], "em410x")
        self.assertEqual(dump_em["anatomy"]["lf"]["uid_hex"], "00 1A 2B 3C 4D")
        self.assertEqual(dump_em["anatomy"]["lf"]["wiegand26"]["fc"], 0x2B)

        # 2) HID Prox (lf_type=200)
        struct.pack_into(">HH", slot_info, 2 * 4, 0, 200)
        hid_13b = bytes([1]) + (42).to_bytes(4, "big") + (12345).to_bytes(5, "big") + b"\x00\x00\x00"

        def fake_exec_hid(fn):
            with mock.patch.object(self.bridge, "_send") as m_send:
                def send_side_effect(_fd, cmd, data=b"", timeout=1.0):
                    if cmd == server_mod.CMD_GET_ACTIVE_SLOT:
                        return (cmd, server_mod.STATUS_SUCCESS, b"\x00")
                    if cmd == server_mod.CMD_GET_SLOT_INFO:
                        return (cmd, server_mod.STATUS_SUCCESS, bytes(slot_info))
                    if cmd == server_mod.CMD_HIDPROX_GET_EMU_ID:
                        return (cmd, server_mod.STATUS_SUCCESS, hid_13b)
                    return (cmd, server_mod.STATUS_SUCCESS, b"")
                m_send.side_effect = send_side_effect
                return ("/dev/cu.usbmodemTEST", fn(object()))

        with mock.patch.object(self.bridge, "run_session", side_effect=fake_exec_hid):
            dump_hid = self.bridge.read_slot_dump(2, lang="en")

        self.assertTrue(dump_hid["supported"])
        self.assertEqual(dump_hid["kind"], "lf")
        self.assertEqual(dump_hid["anatomy"]["chip"]["chip_id"], "hid_prox")
        self.assertEqual(dump_hid["anatomy"]["lf"]["facility_code"], 42)
        self.assertEqual(dump_hid["anatomy"]["lf"]["card_number"], 12345)

    def test_non_mifare_hf_slot_includes_chip_and_diagnostics(self):
        slot_info = bytearray(32)
        struct.pack_into(">HH", slot_info, 1 * 4, 1200, 0)  # ISO14443-4 / DESFire

        def fake_exec(fn):
            with mock.patch.object(self.bridge, "_send") as m_send:
                def send_side_effect(_fd, cmd, data=b"", timeout=1.0):
                    if cmd == server_mod.CMD_GET_ACTIVE_SLOT:
                        return (cmd, server_mod.STATUS_SUCCESS, b"\x00")
                    if cmd == server_mod.CMD_GET_SLOT_INFO:
                        return (cmd, server_mod.STATUS_SUCCESS, bytes(slot_info))
                    if cmd == server_mod.CMD_HF14A_GET_ANTI_COLL_DATA:
                        return (cmd, server_mod.STATUS_SUCCESS, bytes.fromhex("0704A1B2C3D4E5F6034420"))
                    return (cmd, server_mod.STATUS_SUCCESS, b"")
                m_send.side_effect = send_side_effect
                return ("/dev/cu.usbmodemTEST", fn(object()))

        with mock.patch.object(self.bridge, "run_session", side_effect=fake_exec):
            dump = self.bridge.read_slot_dump(1, lang="en")

        self.assertFalse(dump["supported"])
        self.assertIn("reason", dump)
        self.assertIn("anatomy", dump)
        self.assertEqual(dump["anatomy"]["chip"]["copyability"], "unsupported_crypto")
        self.assertTrue(dump["anatomy"]["diagnostics"])


class TestScanEnrichment(unittest.TestCase):
    def setUp(self):
        self.bridge = server_mod.ChameleonSerial()

    def test_scan_once_hf_and_lf_include_chip_and_diagnostics(self):
        def fake_hf_send(_fd, cmd, data=b"", timeout=1.0):
            if cmd == server_mod.CMD_GET_DEVICE_MODE:
                return (cmd, server_mod.STATUS_SUCCESS, b"\x00")
            if cmd == server_mod.CMD_HF14A_SCAN:
                return (cmd, server_mod.STATUS_HF_TAG_OK, bytes.fromhex("0704112233445566034420"))
            return (cmd, server_mod.STATUS_SUCCESS, b"")

        with mock.patch.object(self.bridge, "_send", side_effect=fake_hf_send):
            res_hf = self.bridge._scan_once(None, include_lf=True, lang="en")

        for k in ("found", "freq", "card_type", "uid_hex", "uid_dec", "atqa", "sak", "chip", "diagnostics"):
            self.assertIn(k, res_hf)
        self.assertTrue(res_hf["found"])
        self.assertEqual(res_hf["chip"]["chip_id"], "desfire_cpu")

        def fake_lf_send(_fd, cmd, data=b"", timeout=1.0):
            if cmd == server_mod.CMD_GET_DEVICE_MODE:
                return (cmd, server_mod.STATUS_SUCCESS, b"\x00")
            if cmd == server_mod.CMD_HF14A_SCAN:
                return (cmd, 0x01, b"")
            if cmd == server_mod.CMD_EM410X_SCAN:
                return (cmd, server_mod.STATUS_LF_TAG_OK, bytes.fromhex("0102030405"))
            return (cmd, server_mod.STATUS_SUCCESS, b"")

        with mock.patch.object(self.bridge, "_send", side_effect=fake_lf_send):
            res_lf = self.bridge._scan_once(None, include_lf=True, lang="en")

        self.assertTrue(res_lf["found"])
        self.assertEqual(res_lf["chip"]["chip_id"], "em410x")
        self.assertTrue(res_lf["diagnostics"])

    def test_quick_scan_demo_mode_includes_chip_and_diagnostics(self):
        with mock.patch.object(self.bridge, "run_session", return_value=(None, None)):
            res = self.bridge.quick_scan(lang="en")
        self.assertTrue(res["demo_mode"])
        self.assertTrue(res["found"])
        self.assertEqual(res["chip"]["chip_id"], "mf1_1k")
        self.assertIsInstance(res["diagnostics"], list)


class TestHttpEndpoints(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.auth_mgr = auth_mod.AuthManager(
            store_path=pathlib.Path(self.tmpdir.name) / "auth.json"
        )
        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), server_mod.StudioHandler)
        self.server.auth_manager = self.auth_mgr  # type: ignore[attr-defined]
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.tmpdir.cleanup()

    def _req(self, method: str, path: str, body: dict | None = None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        headers = {}
        payload = None
        if body is not None:
            payload = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        conn.request(method, path, body=payload, headers=headers)
        resp = conn.getresponse()
        raw = resp.read().decode("utf-8")
        conn.close()
        return resp.status, json.loads(raw)

    def test_get_dictionaries(self):
        status, data = self._req("GET", "/api/dictionaries")
        self.assertEqual(status, 200)
        self.assertEqual(data, card_intel.get_dictionary_meta())

    def test_get_dictionaries_requires_auth_when_enabled(self):
        init = self.auth_mgr.setup_init(None)
        self.auth_mgr.setup_confirm(
            None,
            setup_token=init["setup_token"],
            username="admin",
            password="CorrectHorse99!",
            recovery_confirm=init["recovery_key"][-4:],
        )
        status, data = self._req("GET", "/api/dictionaries")
        self.assertEqual(status, 401)
        self.assertEqual(data["code"], "AUTH_REQUIRED")

    def test_complete_keys_validation_and_forwarding(self):
        # Invalid dict_tier -> 400
        st1, err1 = self._req("POST", "/api/slot/0/complete-keys", {"dict_tier": "mega"})
        self.assertEqual(st1, 400)
        self.assertIn("error", err1)

        # Non-string custom_dic_text -> 400
        st2, err2 = self._req("POST", "/api/slot/0/complete-keys", {"custom_dic_text": 12345})
        self.assertEqual(st2, 400)
        self.assertIn("error", err2)

        # Non-list known_keys -> 400
        st3, err3 = self._req("POST", "/api/slot/0/complete-keys", {"known_keys": "FFFFFFFFFFFF"})
        self.assertEqual(st3, 400)
        self.assertIn("error", err3)

        # Valid extended tier + custom_dic_text -> forwards cleanly without disk write
        with mock.patch.object(
            server_mod.BRIDGE,
            "complete_slot_keys",
            return_value={"ok": True, "demo_mode": False, "slot": 0},
        ) as m_complete:
            st4, ok4 = self._req(
                "POST",
                "/api/slot/0/complete-keys",
                {
                    "mode": "card",
                    "dict_tier": "extended",
                    "custom_dic_text": "# comment\nFFFFFFFFFFFF\nA1B2C3D4E5F6\n",
                },
            )
            self.assertEqual(st4, 200)
            self.assertTrue(ok4["ok"])
            m_complete.assert_called_once()
            _, kwargs = m_complete.call_args
            self.assertEqual(kwargs["dict_tier"], "extended")
            self.assertIn("A1B2C3D4E5F6", kwargs["custom_dic_text"])

            # Backwards-compat: use_factory_keys=False with no dict_tier
            st5, _ = self._req(
                "POST",
                "/api/slot/1/complete-keys",
                {"mode": "logs", "use_factory_keys": False},
            )
            self.assertEqual(st5, 200)
            args5, kwargs5 = m_complete.call_args
            self.assertEqual(args5[3], False)
            self.assertIsNone(kwargs5["dict_tier"])

    def test_http_slot_dump_demo_routes(self):
        with mock.patch.object(server_mod.BRIDGE, "run_session", return_value=(None, None)):
            st0, d0 = self._req("GET", "/api/slot/0/dump")
            self.assertEqual(st0, 200)
            self.assertTrue(d0["supported"])
            self.assertEqual(d0["kind"], "mf1")
            self.assertIn("anatomy", d0)
            self.assertIn("access_decoded", d0["sectors"][0]["blocks"][3])

            st1, d1 = self._req("GET", "/api/slot/1/dump")
            self.assertEqual(st1, 200)
            self.assertFalse(d1["supported"])
            self.assertIn("anatomy", d1)

            st2, d2 = self._req("GET", "/api/slot/2/dump")
            self.assertEqual(st2, 200)
            self.assertTrue(d2["supported"])
            self.assertEqual(d2["kind"], "lf")
            self.assertIn("lf", d2["anatomy"])

    def test_http_status_includes_detection_count_and_auto_recover_routes(self):
        with mock.patch.object(server_mod.BRIDGE, "run_session_nowait", return_value=(None, None)):
            st_s, status_body = self._req("GET", "/api/status")
            self.assertEqual(st_s, 200)
            self.assertIn("detection_log_count", status_body)
            self.assertEqual(status_body["detection_log_count"], 0)

        st_r, rec_status = self._req("GET", "/api/auto-recover/status")
        self.assertEqual(st_r, 200)
        self.assertIn("running", rec_status)
        self.assertIn("status", rec_status)

        with mock.patch.object(
            server_mod.BRIDGE,
            "start_auto_recover_logs",
            return_value={"started": True, "busy": False, "state": {"running": True, "run_id": 1}},
        ) as m_start:
            st_p, post_body = self._req("POST", "/api/auto-recover-logs", {"force": True})
            self.assertEqual(st_p, 200)
            self.assertTrue(post_body["started"])
            m_start.assert_called_once()
            self.assertEqual(m_start.call_args.kwargs["force"], True)


def _make_mfkey32_record(
    uid4: bytes, block: int, is_key_b: bool, nt_int: int, nr_plain: int, key_bytes: bytes
) -> dict:
    uid_int = int.from_bytes(uid4, "big")
    s = server_mod._Crypto1(key_bytes)
    ks1 = s.u32(uid_int ^ nt_int)
    nr_enc = nr_plain ^ ks1
    s.u32(nr_enc, True)
    ks2 = s.u32(0)
    ar_enc = server_mod._prng_next(nt_int, 64) ^ ks2
    return {
        "block": block,
        "is_key_b": is_key_b,
        "uid": uid4,
        "nt": nt_int.to_bytes(4, "big"),
        "nr": nr_enc.to_bytes(4, "big"),
        "ar": ar_enc.to_bytes(4, "big"),
    }


class TestAutoRecoverDetectionLogs(unittest.TestCase):
    def setUp(self):
        self._styles_tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._styles_tmp.cleanup)
        self._styles_patch = mock.patch.object(
            server_mod, "STYLES_PATH", pathlib.Path(self._styles_tmp.name) / "card-styles.json"
        )
        self._styles_patch.start()
        self.addCleanup(self._styles_patch.stop)
        self.bridge = server_mod.ChameleonSerial()
        with server_mod.AUTO_RECOVER_GUARD:
            server_mod.AUTO_RECOVER_STATE.update(
                running=False,
                status="idle",
                records_total=0,
                phase_zh="",
                phase_en="",
                message_zh="",
                message_en="",
                updated_slots=[],
                started_at=0.0,
                finished_at=0.0,
                last_sig="",
            )

    def test_solve_mfkey32_records_dedup_known_and_real_solver(self):
        uid4 = bytes.fromhex("A1B2C3D4")
        key_a = bytes.fromhex("A0A1A2A3A4A5")  # in FAST_PUBLIC_KEYS
        key_custom = bytes.fromhex("123456789ABC")  # requires real mfkey32v2 solver
        r_known = _make_mfkey32_record(uid4, 0, False, 0x11223344, 0x01020304, key_a)
        r_dup = dict(r_known)
        r_c1 = _make_mfkey32_record(uid4, 4, False, 0x55667788, 0x11112222, key_custom)
        r_c2 = _make_mfkey32_record(uid4, 4, False, 0x99AABBCC, 0x33334444, key_custom)
        # Sector 2 shares key_custom on Key B -> must propagate without needing 2nd sample
        r_prop = _make_mfkey32_record(uid4, 8, True, 0x13572468, 0x55556666, key_custom)

        recovered = server_mod.solve_mfkey32_records(
            [r_known, r_dup, r_c1, r_c2, r_prop],
            [key_a],
            max_pairs=120,
            lang="en",
        )
        self.assertEqual(recovered[0], key_a)
        self.assertEqual(recovered[2], key_custom)
        self.assertEqual(recovered[5], key_custom)

    def test_7byte_uid_matches_last4_bytes_in_complete_from_logs(self):
        uid7 = bytes.fromhex("04112233445566")
        uid4 = uid7[-4:]
        key_custom = bytes.fromhex("CAFEBABE1234")
        rec1 = _make_mfkey32_record(uid4, 0, False, 0x22334455, 0x01020304, key_custom)
        rec2 = _make_mfkey32_record(uid4, 0, False, 0x66778899, 0x05060708, key_custom)
        raw_logs = b"".join(
            struct.pack("!BB4s4s4s4s", r["block"], 1 if r["is_key_b"] else 0, r["uid"], r["nt"], r["nr"], r["ar"])
            for r in (rec1, rec2)
        )

        def fake_send(_fd, cmd, data=b"", timeout=1.0):
            if cmd == server_mod.CMD_MF1_GET_DETECTION_COUNT:
                return (cmd, server_mod.STATUS_SUCCESS, struct.pack("!I", 2))
            if cmd == server_mod.CMD_MF1_GET_DETECTION_LOG:
                idx = struct.unpack("!I", data)[0]
                return (cmd, server_mod.STATUS_SUCCESS, raw_logs if idx == 0 else b"")
            if cmd == server_mod.CMD_GET_SLOT_TAG_NICK:
                return (cmd, server_mod.STATUS_SUCCESS, b"Door?")
            if cmd == server_mod.CMD_MF1_GET_DETECTION_ENABLE:
                return (cmd, server_mod.STATUS_SUCCESS, b"\x01")
            return (cmd, server_mod.STATUS_SUCCESS, b"")

        with mock.patch.object(self.bridge, "_send", side_effect=fake_send):
            res = self.bridge._complete_from_logs(None, 0, uid7, 5, {}, [], lang="en")
        self.assertTrue(res["ok"])
        self.assertEqual(res["records"], 2)
        self.assertEqual(res["keys_found"], 1)

    def test_auto_recover_multi_slot_and_noop_preserves_logs(self):
        uid0 = bytes.fromhex("AABBCCDD")
        uid1 = bytes.fromhex("11223344")
        key_a = bytes.fromhex("FFFFFFFFFFFF")
        key_custom = bytes.fromhex("90ABCDEF1234")
        r0 = _make_mfkey32_record(uid0, 0, False, 0x10203040, 0x01020304, key_a)
        r1a = _make_mfkey32_record(uid1, 4, False, 0x50607080, 0x11112222, key_custom)
        r1b = _make_mfkey32_record(uid1, 4, False, 0x90A0B0C0, 0x33334444, key_custom)
        # Replace Slot 0 record with a non-default key so Slot 0 actually has changed_keys
        key_0 = bytes.fromhex("A0A1A2A3A4A5")
        r0 = _make_mfkey32_record(uid0, 0, False, 0x10203040, 0x01020304, key_0)

        raw_logs = b"".join(
            struct.pack("!BB4s4s4s4s", r["block"], 1 if r["is_key_b"] else 0, r["uid"], r["nt"], r["nr"], r["ar"])
            for r in (r0, r1a, r1b)
        )
        slot_info = bytearray(32)
        struct.pack_into(">HH", slot_info, 0, 1000, 0)  # Mini 5 sectors
        struct.pack_into(">HH", slot_info, 4, 1000, 0)  # Mini 5 sectors
        enabled = bytearray(16)
        enabled[0] = 1
        enabled[2] = 1
        default_trailer = b"\xFF" * 6 + bytes.fromhex("FF078069") + b"\xFF" * 6
        active_slot = [0]
        patched = []
        det_sets = []

        def fake_send(_fd, cmd, data=b"", timeout=1.0):
            if cmd == server_mod.CMD_GET_ACTIVE_SLOT:
                return (cmd, server_mod.STATUS_SUCCESS, bytes([active_slot[0]]))
            if cmd == server_mod.CMD_SET_SLOT_ACTIVATED:
                active_slot[0] = data[0]
                return (cmd, server_mod.STATUS_SUCCESS, b"")
            if cmd == server_mod.CMD_GET_DEVICE_MODE:
                return (cmd, server_mod.STATUS_SUCCESS, b"\x00")
            if cmd == server_mod.CMD_MF1_GET_DETECTION_COUNT:
                return (cmd, server_mod.STATUS_SUCCESS, struct.pack("!I", 3))
            if cmd == server_mod.CMD_MF1_GET_DETECTION_LOG:
                idx = struct.unpack("!I", data)[0]
                return (cmd, server_mod.STATUS_SUCCESS, raw_logs if idx == 0 else b"")
            if cmd == server_mod.CMD_GET_SLOT_INFO:
                return (cmd, server_mod.STATUS_SUCCESS, bytes(slot_info))
            if cmd == server_mod.CMD_GET_ENABLED_SLOTS:
                return (cmd, server_mod.STATUS_SUCCESS, bytes(enabled))
            if cmd == server_mod.CMD_HF14A_GET_ANTI_COLL_DATA:
                uid = uid0 if active_slot[0] == 0 else uid1
                return (cmd, server_mod.STATUS_SUCCESS, bytes([4]) + uid)
            if cmd == server_mod.CMD_MF1_READ_EMU_BLOCK_DATA:
                return (cmd, server_mod.STATUS_SUCCESS, default_trailer)
            if cmd == server_mod.CMD_GET_SLOT_TAG_NICK:
                return (cmd, server_mod.STATUS_SUCCESS, b"Gate?")
            if cmd == server_mod.CMD_MF1_GET_DETECTION_ENABLE:
                return (cmd, server_mod.STATUS_SUCCESS, b"\x01")
            if cmd == server_mod.CMD_MF1_WRITE_EMU_BLOCK_DATA:
                patched.append((active_slot[0], data[0], data[1:7], data[11:17]))
                return (cmd, server_mod.STATUS_SUCCESS, b"")
            if cmd == server_mod.CMD_MF1_SET_DETECTION_ENABLE:
                det_sets.append((active_slot[0], data[0]))
                return (cmd, server_mod.STATUS_SUCCESS, b"")
            return (cmd, server_mod.STATUS_SUCCESS, b"")

        def fake_run_session(fn):
            return ("/dev/cu.fake", fn(None))

        with (
            mock.patch.object(self.bridge, "run_session", side_effect=fake_run_session),
            mock.patch.object(self.bridge, "_send", side_effect=fake_send),
        ):
            res = self.bridge.auto_recover_detection_logs(lang="en")

        self.assertEqual(res["status"], "recovered")
        self.assertEqual(len(res["updated_slots"]), 2)
        self.assertEqual({u["slot"] for u in res["updated_slots"]}, {0, 1})
        self.assertTrue(any(p[0] == 0 and p[2] == key_0 for p in patched))
        self.assertTrue(any(p[0] == 1 and p[2] == key_custom for p in patched))
        # Incomplete slots must NOT call SET_DETECTION_ENABLE (which clears firmware logs)
        self.assertEqual(det_sets, [])

        # Watermark dedup skips identical logs unless force=True
        with server_mod.AUTO_RECOVER_GUARD:
            server_mod.AUTO_RECOVER_STATE["last_sig"] = res["sig"]
        with (
            mock.patch.object(self.bridge, "run_session", side_effect=fake_run_session),
            mock.patch.object(self.bridge, "_send", side_effect=fake_send),
        ):
            skipped = self.bridge.auto_recover_detection_logs(lang="en", force=False)
            forced = self.bridge.auto_recover_detection_logs(lang="en", force=True)
        self.assertEqual(skipped["status"], "noop")
        self.assertTrue(skipped.get("skipped"))
        self.assertEqual(forced["status"], "recovered")

    def test_auto_recover_single_unknown_nonce_is_quiet_noop(self):
        uid0 = bytes.fromhex("AABBCCDD")
        single = _make_mfkey32_record(uid0, 0, False, 0x10203040, 0x01020304, bytes.fromhex("998877665544"))
        raw_logs = struct.pack(
            "!BB4s4s4s4s", single["block"], 0, single["uid"], single["nt"], single["nr"], single["ar"]
        )
        slot_info = bytearray(32)
        struct.pack_into(">HH", slot_info, 0, 1000, 0)
        enabled = bytearray(16)
        enabled[0] = 1
        default_trailer = b"\xFF" * 6 + bytes.fromhex("FF078069") + b"\xFF" * 6
        writes = []

        def fake_send(_fd, cmd, data=b"", timeout=1.0):
            if cmd == server_mod.CMD_GET_ACTIVE_SLOT:
                return (cmd, server_mod.STATUS_SUCCESS, b"\x00")
            if cmd == server_mod.CMD_GET_DEVICE_MODE:
                return (cmd, server_mod.STATUS_SUCCESS, b"\x00")
            if cmd == server_mod.CMD_MF1_GET_DETECTION_COUNT:
                return (cmd, server_mod.STATUS_SUCCESS, struct.pack("!I", 1))
            if cmd == server_mod.CMD_MF1_GET_DETECTION_LOG:
                idx = struct.unpack("!I", data)[0]
                return (cmd, server_mod.STATUS_SUCCESS, raw_logs if idx == 0 else b"")
            if cmd == server_mod.CMD_GET_SLOT_INFO:
                return (cmd, server_mod.STATUS_SUCCESS, bytes(slot_info))
            if cmd == server_mod.CMD_GET_ENABLED_SLOTS:
                return (cmd, server_mod.STATUS_SUCCESS, bytes(enabled))
            if cmd == server_mod.CMD_HF14A_GET_ANTI_COLL_DATA:
                return (cmd, server_mod.STATUS_SUCCESS, bytes([4]) + uid0)
            if cmd == server_mod.CMD_MF1_READ_EMU_BLOCK_DATA:
                return (cmd, server_mod.STATUS_SUCCESS, default_trailer)
            if cmd == server_mod.CMD_GET_SLOT_TAG_NICK:
                return (cmd, server_mod.STATUS_SUCCESS, b"Door?")
            if cmd == server_mod.CMD_MF1_GET_DETECTION_ENABLE:
                return (cmd, server_mod.STATUS_SUCCESS, b"\x01")
            if cmd in (server_mod.CMD_MF1_WRITE_EMU_BLOCK_DATA, server_mod.CMD_MF1_SET_DETECTION_ENABLE):
                writes.append(cmd)
                return (cmd, server_mod.STATUS_SUCCESS, b"")
            return (cmd, server_mod.STATUS_SUCCESS, b"")

        with (
            mock.patch.object(self.bridge, "run_session", side_effect=lambda fn: ("/dev/cu.fake", fn(None))),
            mock.patch.object(self.bridge, "_send", side_effect=fake_send),
        ):
            res = self.bridge.auto_recover_detection_logs(lang="en")

        self.assertEqual(res["status"], "noop")
        self.assertEqual(res["updated_slots"], [])
        self.assertEqual(writes, [])


class TestModeAndDeferDecrypt(unittest.TestCase):
    def setUp(self):
        self.bridge = server_mod.ChameleonSerial()

    def test_get_status_reads_detection_count_even_in_reader_mode(self):
        def fake_send(_fd, cmd, data=b"", timeout=1.0):
            if cmd == server_mod.CMD_GET_APP_VERSION:
                return (cmd, server_mod.STATUS_SUCCESS, bytes([2, 3]))
            if cmd == server_mod.CMD_GET_GIT_VERSION:
                return (cmd, server_mod.STATUS_SUCCESS, b"v2.3.0-ux4.2")
            if cmd == server_mod.CMD_GET_DEVICE_MODEL:
                return (cmd, server_mod.STATUS_SUCCESS, b"\x00")
            if cmd == server_mod.CMD_GET_ACTIVE_SLOT:
                return (cmd, server_mod.STATUS_SUCCESS, b"\x01")
            if cmd == server_mod.CMD_GET_BATTERY_INFO:
                return (cmd, server_mod.STATUS_SUCCESS, struct.pack(">HB", 4200, 100))
            if cmd == server_mod.CMD_GET_DEVICE_MODE:
                return (cmd, server_mod.STATUS_SUCCESS, b"\x01")  # READER
            if cmd == server_mod.CMD_GET_SLOT_INFO:
                return (cmd, server_mod.STATUS_SUCCESS, b"\x00" * 32)
            if cmd == server_mod.CMD_GET_ENABLED_SLOTS:
                return (cmd, server_mod.STATUS_SUCCESS, b"\x00" * 16)
            if cmd == server_mod.CMD_MF1_GET_DETECTION_COUNT:
                return (cmd, server_mod.STATUS_SUCCESS, struct.pack("!I", 7))
            return (cmd, server_mod.STATUS_SUCCESS, b"")

        with (
            mock.patch.object(self.bridge, "run_session_nowait", side_effect=lambda fn: ("/dev/cu.fake", fn(None))),
            mock.patch.object(self.bridge, "_send", side_effect=fake_send),
        ):
            st = self.bridge.get_status(lang="en")

        self.assertEqual(st["device_mode"], "READER")
        self.assertEqual(st["detection_log_count"], 7)

    def test_scan_once_always_restores_emulator_mode(self):
        mode_writes = []

        def fake_send(_fd, cmd, data=b"", timeout=1.0):
            if cmd == server_mod.CMD_GET_DEVICE_MODE:
                return (cmd, server_mod.STATUS_SUCCESS, b"\x01")  # started in READER
            if cmd == server_mod.CMD_CHANGE_MODE:
                mode_writes.append(data[0])
                return (cmd, server_mod.STATUS_SUCCESS, b"")
            if cmd == server_mod.CMD_HF14A_SCAN:
                return (cmd, 0x01, b"")
            return (cmd, server_mod.STATUS_SUCCESS, b"")

        with mock.patch.object(self.bridge, "_send", side_effect=fake_send):
            res = self.bridge._scan_once(None, include_lf=False, lang="en")

        self.assertFalse(res["found"])
        self.assertEqual(mode_writes[-1], 0)

    def test_import_scanned_card_defer_decrypt_skips_legacy_read_and_enables_detection(self):
        cmds = []

        def fake_send(_fd, cmd, data=b"", timeout=1.0):
            cmds.append((cmd, data))
            return (cmd, server_mod.STATUS_SUCCESS, b"")

        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = pathlib.Path(tmp)
            with (
                mock.patch.object(server_mod, "STYLES_PATH", tmp_path / "styles.json"),
                mock.patch.object(server_mod, "KNOWN_CARDS_PATH", tmp_path / "known.json"),
                mock.patch.object(self.bridge, "run_session", side_effect=lambda fn: ("/dev/cu.fake", fn(None))),
                mock.patch.object(self.bridge, "_send", side_effect=fake_send),
            ):
                res = self.bridge.import_scanned_card(
                    2,
                    "HF (13.56 MHz)",
                    "11 22 33 44",
                    "0004",
                    "08",
                    "North Gate",
                    "home",
                    "graphite",
                    sector_keys=["FFFFFFFFFFFF"],
                    use_factory_keys=True,
                    defer_decrypt=True,
                    lang="zh-CN",
                )

        self.assertTrue(res["ok"])
        self.assertTrue(res["detection_enabled"])
        self.assertTrue(res["needs_decrypt"])
        self.assertFalse(any(c == server_mod.CMD_MF1_READ_ONE_BLOCK for c, _ in cmds))
        self.assertIn((server_mod.CMD_CHANGE_MODE, bytes([0])), cmds)
        self.assertIn((server_mod.CMD_MF1_SET_DETECTION_ENABLE, bytes([1])), cmds)
        nick_writes = [d for c, d in cmds if c == server_mod.CMD_SET_SLOT_TAG_NICK]
        self.assertEqual(len(nick_writes), 1)
        self.assertTrue(nick_writes[0][2:].decode("utf-8").endswith("?"))


class TestNoCardHttpError(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.auth_mgr = auth_mod.AuthManager(
            store_path=pathlib.Path(self.tmpdir.name) / "auth.json"
        )
        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), server_mod.StudioHandler)
        self.server.auth_manager = self.auth_mgr  # type: ignore[attr-defined]
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.tmpdir.cleanup()

    def test_complete_keys_no_card_returns_no_card_code_and_import_forwards_defer(self):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        with mock.patch.object(
            server_mod.BRIDGE,
            "complete_slot_keys",
            side_effect=server_mod.NoCardError("No physical card detected"),
        ):
            conn.request(
                "POST",
                "/api/slot/0/complete-keys",
                body=json.dumps({"mode": "card"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
            )
            resp = conn.getresponse()
            body = json.loads(resp.read().decode("utf-8"))
        self.assertEqual(resp.status, 400)
        self.assertEqual(body["code"], "NO_CARD")

        with mock.patch.object(
            server_mod.BRIDGE,
            "import_scanned_card",
            return_value={"ok": True, "slot": 2, "needs_decrypt": True, "detection_enabled": True},
        ) as m_imp:
            conn.request(
                "POST",
                "/api/slots/import-scan",
                body=json.dumps({
                    "slot": 2,
                    "freq": "HF (13.56 MHz)",
                    "uid_hex": "11 22 33 44",
                    "defer_decrypt": True,
                }).encode("utf-8"),
                headers={"Content-Type": "application/json"},
            )
            resp2 = conn.getresponse()
            body2 = json.loads(resp2.read().decode("utf-8"))
        conn.close()
        self.assertEqual(resp2.status, 200)
        self.assertTrue(body2["needs_decrypt"])
        self.assertEqual(m_imp.call_args.kwargs["defer_decrypt"], True)


class TestPhysicalCardWriting(unittest.TestCase):
    def setUp(self):
        self.bridge = server_mod.ChameleonSerial()

    def test_build_safe_mf1_block0_4byte_bcc_and_7byte_no_bcc(self):
        uid4 = bytes.fromhex("11223344")
        bad_b0 = uid4 + bytes.fromhex("000804000000000000000000")
        b0, repaired = server_mod.build_safe_mf1_block0(uid4, b"\x04\x00", 0x08, bad_b0)
        self.assertTrue(repaired)
        self.assertEqual(b0[0:4], uid4)
        self.assertEqual(b0[4], 0x11 ^ 0x22 ^ 0x33 ^ 0x44)
        self.assertEqual(b0[5], 0x08)
        self.assertEqual(b0[6:8], b"\x04\x00")

        uid7 = bytes.fromhex("04112233445566")
        b0_7, _ = server_mod.build_safe_mf1_block0(uid7, b"\x44\x00", 0x08, None)
        self.assertEqual(len(b0_7), 16)
        self.assertEqual(b0_7[0:7], uid7)
        self.assertEqual(b0_7[7], 0x08)
        self.assertEqual(b0_7[8:10], b"\x44\x00")

    def test_sanitize_mf1_trailer_preserves_valid_and_repairs_corrupted(self):
        valid_tr = bytes.fromhex("A0A1A2A3A4A5FF078069B0B1B2B3B4B5")
        out_ok, rep_ok = server_mod.sanitize_mf1_trailer_for_write(valid_tr)
        self.assertFalse(rep_ok)
        self.assertEqual(out_ok, valid_tr)

        bad_tr = bytes.fromhex("A0A1A2A3A4A500000069B0B1B2B3B4B5")
        out_fix, rep_fix = server_mod.sanitize_mf1_trailer_for_write(bad_tr)
        self.assertTrue(rep_fix)
        self.assertEqual(out_fix[0:6], bad_tr[0:6])
        self.assertEqual(out_fix[6:10], bytes.fromhex("FF078069"))
        self.assertEqual(out_fix[10:16], bad_tr[10:16])

    def test_probe_writable_card_gen1a_cuid_lf_and_nocard(self):
        slot_info = bytearray(32)
        struct.pack_into(">HH", slot_info, 0, 1001, 100)  # dual-band MF1 1K + EM410X
        uid_slot = bytes.fromhex("11223344")

        def make_hf_send(answer_gen1a: bool, scan_ok: bool = True):
            def _send(_fd, cmd, data=b"", timeout=1.0):
                if cmd == server_mod.CMD_GET_ACTIVE_SLOT:
                    return (cmd, server_mod.STATUS_SUCCESS, b"\x00")
                if cmd == server_mod.CMD_GET_SLOT_INFO:
                    return (cmd, server_mod.STATUS_SUCCESS, bytes(slot_info))
                if cmd == server_mod.CMD_HF14A_GET_ANTI_COLL_DATA:
                    return (cmd, server_mod.STATUS_SUCCESS, bytes([4]) + uid_slot + b"\x04\x00\x08")
                if cmd == server_mod.CMD_HF14A_SCAN:
                    if not scan_ok:
                        return (cmd, 0x01, b"")
                    return (cmd, server_mod.STATUS_HF_TAG_OK, bytes([4]) + bytes.fromhex("11223344") + b"\x04\x00\x08")
                if cmd == server_mod.CMD_HF14A_RAW:
                    return (cmd, server_mod.STATUS_HF_TAG_OK if answer_gen1a else 0x01, b"\x0a" if answer_gen1a else b"")
                return (cmd, server_mod.STATUS_SUCCESS, b"")
            return _send

        with (
            mock.patch.object(self.bridge, "run_session", side_effect=lambda fn: ("/dev/cu.fake", fn(None))),
            mock.patch.object(self.bridge, "_send", side_effect=make_hf_send(True, True)),
        ):
            r_g1a = self.bridge.probe_writable_card(0, band="hf", lang="en")
        self.assertEqual(r_g1a["target_kind"], "gen1a")
        self.assertTrue(r_g1a["compatible"])

        with (
            mock.patch.object(self.bridge, "run_session", side_effect=lambda fn: ("/dev/cu.fake", fn(None))),
            mock.patch.object(self.bridge, "_send", side_effect=make_hf_send(False, True)),
        ):
            r_cuid = self.bridge.probe_writable_card(0, band="hf", lang="en")
        self.assertEqual(r_cuid["target_kind"], "cuid_or_s50")
        self.assertTrue(r_cuid["compatible"])

        with (
            mock.patch.object(self.bridge, "run_session", side_effect=lambda fn: ("/dev/cu.fake", fn(None))),
            mock.patch.object(self.bridge, "_send", side_effect=make_hf_send(False, False)),
        ):
            with self.assertRaises(server_mod.NoCardError):
                self.bridge.probe_writable_card(0, band="hf", lang="en")

        def lf_send(_fd, cmd, data=b"", timeout=1.0):
            if cmd == server_mod.CMD_GET_ACTIVE_SLOT:
                return (cmd, server_mod.STATUS_SUCCESS, b"\x00")
            if cmd == server_mod.CMD_GET_SLOT_INFO:
                return (cmd, server_mod.STATUS_SUCCESS, bytes(slot_info))
            if cmd == server_mod.CMD_EM410X_SCAN:
                return (cmd, 0x01, b"")  # silent blank T5577
            return (cmd, server_mod.STATUS_SUCCESS, b"")

        with (
            mock.patch.object(self.bridge, "run_session", side_effect=lambda fn: ("/dev/cu.fake", fn(None))),
            mock.patch.object(self.bridge, "_send", side_effect=lf_send),
        ):
            r_lf = self.bridge.probe_writable_card(0, band="lf", lang="en")
        self.assertEqual(r_lf["target_kind"], "t5577")
        self.assertTrue(r_lf["compatible"])

    def test_write_slot_to_card_gen1a_cuid_nonmagic_and_t5577(self):
        slot_info = bytearray(32)
        struct.pack_into(">HH", slot_info, 0, 1000, 100)  # MF1 Mini (5 sectors / 20 blocks) + EM410X
        uid_slot = bytes.fromhex("11223344")
        tr = b"\xFF" * 6 + bytes.fromhex("FF078069") + b"\xFF" * 6
        emu_blocks = b"".join(tr if i % 4 == 3 else bytes([i]) * 16 for i in range(20))

        # 1) Gen1A full write + UID read-back verify
        scan_calls = [0]
        raw_writes = []

        def fake_gen1a_send(_fd, cmd, data=b"", timeout=1.0):
            if cmd == server_mod.CMD_GET_ACTIVE_SLOT:
                return (cmd, server_mod.STATUS_SUCCESS, b"\x00")
            if cmd == server_mod.CMD_GET_SLOT_INFO:
                return (cmd, server_mod.STATUS_SUCCESS, bytes(slot_info))
            if cmd == server_mod.CMD_HF14A_GET_ANTI_COLL_DATA:
                return (cmd, server_mod.STATUS_SUCCESS, bytes([4]) + uid_slot + b"\x04\x00\x08")
            if cmd == server_mod.CMD_MF1_READ_EMU_BLOCK_DATA:
                return (cmd, server_mod.STATUS_SUCCESS, emu_blocks)
            if cmd == server_mod.CMD_HF14A_SCAN:
                scan_calls[0] += 1
                if scan_calls[0] == 1:
                    return (cmd, server_mod.STATUS_HF_TAG_OK, bytes([4]) + bytes.fromhex("01020304") + b"\x04\x00\x08")
                return (cmd, server_mod.STATUS_HF_TAG_OK, bytes([4]) + uid_slot + b"\x04\x00\x08")
            if cmd == server_mod.CMD_HF14A_RAW:
                raw_writes.append(data[5:])
                return (cmd, server_mod.STATUS_HF_TAG_OK, b"\x0a")
            return (cmd, server_mod.STATUS_SUCCESS, b"")

        with (
            mock.patch.object(self.bridge, "run_session", side_effect=lambda fn: ("/dev/cu.fake", fn(None))),
            mock.patch.object(self.bridge, "_send", side_effect=fake_gen1a_send),
        ):
            r_g1a = self.bridge.write_slot_to_card(0, band="hf", target_mode="auto", lang="en")
        self.assertTrue(r_g1a["ok"])
        self.assertEqual(r_g1a["write_method"], "gen1a")
        self.assertEqual(r_g1a["blocks_written"], 20)
        self.assertTrue(r_g1a["verified"])

        # 2) CUID write: Block 0 first, data before trailer; and non-magic Block 0 rejection
        cuid_writes = []

        def make_cuid_send(block0_ok: bool):
            def _send(_fd, cmd, data=b"", timeout=1.0):
                if cmd == server_mod.CMD_GET_ACTIVE_SLOT:
                    return (cmd, server_mod.STATUS_SUCCESS, b"\x00")
                if cmd == server_mod.CMD_GET_SLOT_INFO:
                    return (cmd, server_mod.STATUS_SUCCESS, bytes(slot_info))
                if cmd == server_mod.CMD_HF14A_GET_ANTI_COLL_DATA:
                    return (cmd, server_mod.STATUS_SUCCESS, bytes([4]) + uid_slot + b"\x04\x00\x08")
                if cmd == server_mod.CMD_MF1_READ_EMU_BLOCK_DATA:
                    return (cmd, server_mod.STATUS_SUCCESS, emu_blocks)
                if cmd == server_mod.CMD_HF14A_SCAN:
                    return (cmd, server_mod.STATUS_HF_TAG_OK, bytes([4]) + uid_slot + b"\x04\x00\x08")
                if cmd == server_mod.CMD_HF14A_RAW:
                    return (cmd, 0x01, b"")  # not Gen1A
                if cmd == server_mod.CMD_MF1_CHECK_KEYS_OF_SECTORS:
                    mask = bytearray(10)
                    buf = bytearray(80 * 6)
                    for p in range(10):
                        mask[p // 8] |= 1 << (7 - p % 8)
                        buf[p * 6 : (p + 1) * 6] = b"\xFF" * 6
                    return (cmd, server_mod.STATUS_HF_TAG_OK, bytes(mask) + bytes(buf))
                if cmd == server_mod.CMD_MF1_WRITE_ONE_BLOCK:
                    blk = data[1]
                    if blk == 0 and not block0_ok:
                        return (cmd, 0x01, b"")
                    cuid_writes.append(blk)
                    return (cmd, server_mod.STATUS_HF_TAG_OK, b"")
                return (cmd, server_mod.STATUS_SUCCESS, b"")
            return _send

        with (
            mock.patch.object(self.bridge, "run_session", side_effect=lambda fn: ("/dev/cu.fake", fn(None))),
            mock.patch.object(self.bridge, "_send", side_effect=make_cuid_send(True)),
        ):
            r_cuid = self.bridge.write_slot_to_card(0, band="hf", target_mode="auto", lang="en")
        self.assertEqual(r_cuid["write_method"], "cuid")
        self.assertEqual(r_cuid["blocks_written"], 20)
        self.assertEqual(cuid_writes[0], 0)
        self.assertEqual(cuid_writes[1:4], [1, 2, 3])  # Sector 0 data blocks before trailer 3
        self.assertEqual(cuid_writes[4:8], [4, 5, 6, 7])  # Sector 1 data blocks before trailer 7

        with (
            mock.patch.object(self.bridge, "run_session", side_effect=lambda fn: ("/dev/cu.fake", fn(None))),
            mock.patch.object(self.bridge, "_send", side_effect=make_cuid_send(False)),
        ):
            with self.assertRaises(ValueError):
                self.bridge.write_slot_to_card(0, band="hf", target_mode="cuid", allow_non_magic=False, lang="en")

        # 3) LF EM410X T5577 write + readback verify
        lf_id = bytes.fromhex("0102030405")
        t55xx_payloads = []

        def fake_lf_send(_fd, cmd, data=b"", timeout=1.0):
            if cmd == server_mod.CMD_GET_ACTIVE_SLOT:
                return (cmd, server_mod.STATUS_SUCCESS, b"\x00")
            if cmd == server_mod.CMD_GET_SLOT_INFO:
                return (cmd, server_mod.STATUS_SUCCESS, bytes(slot_info))
            if cmd == server_mod.CMD_EM410X_GET_EMU_ID:
                return (cmd, server_mod.STATUS_SUCCESS, b"\x00\x64" + lf_id)
            if cmd == server_mod.CMD_EM410X_WRITE_TO_T55XX:
                t55xx_payloads.append(data)
                return (cmd, server_mod.STATUS_LF_TAG_OK, b"")
            if cmd == server_mod.CMD_EM410X_SCAN:
                return (cmd, server_mod.STATUS_LF_TAG_OK, lf_id)
            return (cmd, server_mod.STATUS_SUCCESS, b"")

        with (
            mock.patch.object(self.bridge, "run_session", side_effect=lambda fn: ("/dev/cu.fake", fn(None))),
            mock.patch.object(self.bridge, "_send", side_effect=fake_lf_send),
        ):
            r_lf = self.bridge.write_slot_to_card(0, band="lf", lang="en")
        self.assertEqual(r_lf["write_method"], "t5577")
        self.assertTrue(r_lf["verified"])
        self.assertTrue(t55xx_payloads[0].startswith(lf_id + server_mod.T55XX_NEW_KEY))

    def test_http_probe_writable_and_write_card_routes(self):
        tmpdir = tempfile.TemporaryDirectory()
        auth_mgr = auth_mod.AuthManager(store_path=pathlib.Path(tmpdir.name) / "auth.json")
        srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), server_mod.StudioHandler)
        srv.auth_manager = auth_mgr  # type: ignore[attr-defined]
        port = srv.server_address[1]
        th = threading.Thread(target=srv.serve_forever, daemon=True)
        th.start()
        try:
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
            with mock.patch.object(
                server_mod.BRIDGE,
                "probe_writable_card",
                return_value={"ok": True, "band": "hf", "target_kind": "gen1a", "compatible": True},
            ):
                conn.request(
                    "POST",
                    "/api/slot/2/probe-writable",
                    body=json.dumps({"band": "hf"}).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                )
                resp = conn.getresponse()
                body = json.loads(resp.read().decode("utf-8"))
            self.assertEqual(resp.status, 200)
            self.assertEqual(body["target_kind"], "gen1a")

            with mock.patch.object(
                server_mod.BRIDGE,
                "write_slot_to_card",
                side_effect=server_mod.NoCardError("No blank card"),
            ):
                conn.request(
                    "POST",
                    "/api/slot/2/write-card",
                    body=json.dumps({"band": "hf"}).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                )
                resp2 = conn.getresponse()
                body2 = json.loads(resp2.read().decode("utf-8"))
            conn.close()
            self.assertEqual(resp2.status, 400)
            self.assertEqual(body2["code"], "NO_CARD")
        finally:
            srv.shutdown()
            srv.server_close()
            tmpdir.cleanup()

    def test_needs_data_read_persistence_and_format_dump_heuristic(self):
        tmpdir = tempfile.TemporaryDirectory()
        temp_styles = pathlib.Path(tmpdir.name) / "styles.json"
        try:
            with mock.patch.object(server_mod, "STYLES_PATH", temp_styles):
                server_mod.set_slot_needs_data_read(3, True)
                loaded = server_mod.load_styles()
                self.assertTrue(loaded["3"]["needs_data_read"])

                # Updating icon/theme preserves existing needs_data_read via handler or helper
                loaded["3"]["icon"] = "home"
                server_mod.save_styles(loaded)
                self.assertTrue(server_mod.load_styles()["3"]["needs_data_read"])

                # Custom non-default key in sector 1 with zeroed payload blocks -> needs_data_read=True, zero key leakage
                custom_key_hex = "AABBCCDDEEFF"
                blocks_custom = [b"\x00" * 16 for _ in range(64)]
                blocks_custom[0] = bytes.fromhex("11223344440804000000000000000000")
                factory_trailer = b"\xff" * 6 + bytes.fromhex("FF078069") + b"\xff" * 6
                for s in range(16):
                    blocks_custom[s * 4 + 3] = factory_trailer
                blocks_custom[1 * 4 + 3] = bytes.fromhex(custom_key_hex) + bytes.fromhex("FF078069") + bytes.fromhex(custom_key_hex)

                dump_custom = server_mod.ChameleonSerial._format_dump(2, blocks_custom, demo_mode=False)
                self.assertEqual(dump_custom["custom_key_empty_sectors"], 1)
                self.assertTrue(dump_custom["needs_data_read"])
                self.assertIsNone(dump_custom["sectors"][1]["blocks"][3]["hex"])
                self.assertNotIn(custom_key_hex, json.dumps(dump_custom).upper())

                # Factory FFFFFFFFFFFF blank card -> custom_key_empty_sectors=0 & needs_data_read=False
                blocks_factory = [b"\x00" * 16 for _ in range(64)]
                blocks_factory[0] = bytes.fromhex("11223344440804000000000000000000")
                for s in range(16):
                    blocks_factory[s * 4 + 3] = factory_trailer
                dump_factory = server_mod.ChameleonSerial._format_dump(2, blocks_factory, demo_mode=False)
                self.assertEqual(dump_factory["custom_key_empty_sectors"], 0)
                self.assertFalse(dump_factory["needs_data_read"])

                # Empty slots in get_slots() must always clamp needs_data_read to False
                server_mod.set_slot_needs_data_read(1, True)
                server_mod.set_slot_needs_data_read(2, True)
                slot_info = bytearray(32)
                struct.pack_into(">HH", slot_info, 2 * 4, 1001, 0)
                en = bytearray(16)
                en[2 * 2] = 1

                def fake_query(fn):
                    with mock.patch.object(self.bridge, "_send") as m_send:
                        def send_side_effect(_fd, cmd, data=b"", timeout=1.0):
                            if cmd == server_mod.CMD_GET_ACTIVE_SLOT:
                                return (cmd, server_mod.STATUS_SUCCESS, b"\x02")
                            if cmd == server_mod.CMD_GET_SLOT_INFO:
                                return (cmd, server_mod.STATUS_SUCCESS, bytes(slot_info))
                            if cmd == server_mod.CMD_GET_ENABLED_SLOTS:
                                return (cmd, server_mod.STATUS_SUCCESS, bytes(en))
                            return (cmd, server_mod.STATUS_SUCCESS, b"")
                        m_send.side_effect = send_side_effect
                        return ("/dev/cu.usbmodemTEST", fn(object()))

                with mock.patch.object(self.bridge, "run_session_nowait", side_effect=fake_query):
                    slots_res = self.bridge.get_slots()
                self.assertFalse(slots_res["slots"][1]["needs_data_read"])
                self.assertTrue(slots_res["slots"][2]["needs_data_read"])
        finally:
            tmpdir.cleanup()

    def test_reconstruct_rf08s_nt_matches_c_prng(self):
        expected = {
            0x0001: 0x00016841,
            0x0120: 0x01200145,
            0x1234: 0x1234341E,
            0xABCD: 0xABCD1949,
            0xFFFF: 0xFFFF00D8,
        }
        for hi, full in expected.items():
            self.assertEqual(server_mod.reconstruct_rf08s_nt(hi), full)

    def test_rf08s_binary_filter_and_onekey(self):
        rf08s_bin = server_mod.BIN_DIR / "rf08s"
        self.assertTrue(rf08s_bin.exists(), "studio/bin/rf08s must be compiled")
        b_cands = server_mod.run_mf_solver(
            "rf08s",
            ["filter", "11223344", "1234341e", "48c54fd7", "1", "56788b92", "2652d0e8", "0", "b"],
            timeout=30.0,
        )
        self.assertIn("B0B1B2B3F30A", b_cands)
        a_cands = server_mod.run_mf_solver(
            "rf08s",
            ["onekey", "11223344", "56788b92", "B0B1B2B3F30A", "1234341e", "48c54fd7", "1"],
            timeout=30.0,
        )
        self.assertIn("A0A1A2A3A4A5", a_cands)

    def test_rf08s_attack_fast_fail_and_full_recovery(self):
        # 1. Fast-fail on non-RF08S card: 3 probes fail, CMD 2015 never sent.
        caps = {server_mod.CMD_MF1_ENC_NESTED_ACQUIRE, server_mod.CMD_MF1_CHECK_KEYS_ON_BLOCK}
        found_empty = {}
        seen_cmds = []

        def non_rf08s_send(_fd, cmd, data=b"", timeout=1.0):
            seen_cmds.append(cmd)
            return (cmd, 0x03, b"")

        with mock.patch.object(self.bridge, "_send", side_effect=non_rf08s_send):
            ok = self.bridge._rf08s_attack(object(), 16, found_empty, caps)
        self.assertFalse(ok)
        self.assertEqual(seen_cmds.count(server_mod.CMD_MF1_ENC_NESTED_ACQUIRE), 3)
        self.assertNotIn(server_mod.CMD_MF1_CHECK_KEYS_ON_BLOCK, seen_cmds)

        # 2. Full recovery on RF08S card: asserts starting_sector == 0 and recovers both keys.
        target_a = bytes.fromhex("A0A1A2A3A4A5")
        target_b = bytes.fromhex("B0B1B2B3F30A")
        sec0_entry = (
            struct.pack("!HBI", 0x1234, 0x01, 0x48C54FD7)
            + struct.pack("!HBI", 0x5678, 0x00, 0x2652D0E8)
        )
        acq_starts = []

        def rf08s_send(_fd, cmd, data=b"", timeout=1.0):
            if cmd == server_mod.CMD_MF1_ENC_NESTED_ACQUIRE:
                sec_cnt, start_sec = data[6], data[7]
                acq_starts.append(start_sec)
                if data[:6] != bytes.fromhex("A396EFA4E24F"):
                    return (cmd, 0x03, b"")
                payload = struct.pack("!I", 0x11223344) + sec0_entry * sec_cnt
                return (cmd, server_mod.STATUS_HF_TAG_OK, payload)
            if cmd == server_mod.CMD_MF1_CHECK_KEYS_ON_BLOCK:
                blk, kt, cnt = data[0], data[1], data[2]
                batch = [data[3 + i * 6 : 9 + i * 6] for i in range(cnt)]
                want = target_a if kt == server_mod.PICC_AUTHENT1A else target_b
                if blk == 3 and want in batch:
                    return (cmd, server_mod.STATUS_HF_TAG_OK, b"\x01" + want)
                return (cmd, server_mod.STATUS_HF_TAG_OK, b"\x00" + b"\x00" * 6)
            if cmd == server_mod.CMD_MF1_CHECK_KEYS_OF_SECTORS:
                return (cmd, server_mod.STATUS_HF_TAG_OK, b"\x00" * 10 + b"\x00" * (80 * 6))
            return (cmd, server_mod.STATUS_SUCCESS, b"")

        found_full = {}
        with mock.patch.object(self.bridge, "_send", side_effect=rf08s_send):
            ok2 = self.bridge._rf08s_attack(object(), 1, found_full, caps)
        self.assertTrue(ok2)
        self.assertEqual(acq_starts, [0])
        self.assertEqual(found_full.get(0), target_a)
        self.assertEqual(found_full.get(1), target_b)

    def test_hardnested_acquire_msb_and_solve_cwd_isolation(self):
        # Build synthetic 256-MSB payload with all even MSBs + valid sum = 0.
        chunks = []
        buf = bytearray()
        for msb in range(0, 256, 2):
            nt1 = (msb << 24) | 0x010203
            nt2 = ((msb + 1) << 24) | 0x040506
            par1 = 0x08 if (bin(msb).count("1") & 1) else 0x00
            par2 = 0x08 if (bin(msb + 1).count("1") & 1) else 0x00
            buf.extend(struct.pack("!IIB", nt1, nt2, (par1 << 4) | par2))
            if len(buf) >= 180:
                chunks.append(bytes(buf))
                buf.clear()
        if buf:
            chunks.append(bytes(buf))

        chunk_iter = iter(chunks)
        seen_cwd = []

        def hn_send(_fd, cmd, data=b"", timeout=1.0):
            if cmd == server_mod.CMD_MF1_HARDNESTED_ACQUIRE:
                return (cmd, server_mod.STATUS_HF_TAG_OK, next(chunk_iter))
            if cmd == server_mod.CMD_MF1_AUTH_ONE_KEY_BLOCK:
                return (cmd, server_mod.STATUS_HF_TAG_OK if data[2:8] == bytes.fromhex("CAFEBABE1234") else 0x03, b"")
            return (cmd, server_mod.STATUS_SUCCESS, b"")

        class FakeProc:
            returncode = 0
            # Include decoy 12-hex strings to ensure strict "Key found: " matching.
            stdout = "Details -> UID: 11223344 aabbccddeeff\nKey found: cafebabe1234\n"

        def fake_run(cmd, cwd=None, **_kwargs):
            seen_cwd.append(cwd)
            self.assertNotEqual(cwd, str(server_mod.ROOT_DIR))
            self.assertTrue(pathlib.Path(cmd[1]).exists())
            return FakeProc()

        with mock.patch.object(self.bridge, "_send", side_effect=hn_send), \
             mock.patch.object(server_mod.subprocess, "run", side_effect=fake_run):
            key = self.bridge._solve_hardnested(
                object(),
                bytes.fromhex("04AABBCCDDEEFF")[:4],
                0,
                server_mod.PICC_AUTHENT1A,
                bytes.fromhex("FFFFFFFFFFFF"),
                7,
                server_mod.PICC_AUTHENT1B,
            )
        self.assertEqual(key, "CAFEBABE1234")
        self.assertEqual(len(seen_cwd), 1)
        self.assertFalse(pathlib.Path(seen_cwd[0]).exists())

    def test_start_auto_recover_logs_no_deadlock(self):
        gate = threading.Event()
        entered = threading.Event()

        def fake_recover(lang="zh-CN", force=False):
            entered.set()
            gate.wait(timeout=2.0)
            return {"ok": True, "status": "noop", "records_total": 0, "updated_slots": [], "sig": ""}

        with server_mod.AUTO_RECOVER_GUARD:
            server_mod.AUTO_RECOVER_STATE.update(running=False, status="idle", updated_slots=[], last_sig="")

        t0 = time.monotonic()
        with mock.patch.object(self.bridge, "auto_recover_detection_logs", side_effect=fake_recover):
            first = self.bridge.start_auto_recover_logs(lang="en", force=True)
            self.assertTrue(first["started"])
            self.assertFalse(first["busy"])
            self.assertTrue(first["state"]["running"])
            self.assertTrue(entered.wait(timeout=1.0))

            second = self.bridge.start_auto_recover_logs(lang="en", force=True)
            self.assertFalse(second["started"])
            self.assertTrue(second["busy"])
            self.assertTrue(second["state"]["running"])

            gate.set()
            deadline = time.monotonic() + 2.0
            while time.monotonic() < deadline:
                snap = server_mod._auto_recover_snapshot("en")
                if not snap["running"]:
                    break
                time.sleep(0.02)
            self.assertFalse(server_mod._auto_recover_snapshot("en")["running"])
        self.assertLess(time.monotonic() - t0, 2.0)

    def test_import_scanned_card_default_atqa_wire_order(self):
        captured = {}

        def fake_run_session(fn):
            with mock.patch.object(self.bridge, "_send") as m_send:
                def send_side_effect(_fd, cmd, data=b"", timeout=1.0):
                    if cmd == server_mod.CMD_HF14A_SET_ANTI_COLL_DATA:
                        captured["anti_coll"] = bytes(data)
                    return (cmd, server_mod.STATUS_SUCCESS, b"")
                m_send.side_effect = send_side_effect
                return ("/dev/cu.usbmodemTEST", fn(object()))

        with mock.patch.object(self.bridge, "run_session", side_effect=fake_run_session), \
             mock.patch.object(server_mod, "save_styles"), \
             mock.patch.object(server_mod, "save_known_cards"):
            res = self.bridge.import_scanned_card(
                slot=3,
                freq="HF",
                uid_hex="CAFE1337",
                atqa="",
                sak="08",
                nick="ATQA-Test",
                icon="card",
                theme="graphite",
                defer_decrypt=True,
                lang="en",
            )
        self.assertTrue(res["ok"])
        self.assertEqual(
            captured["anti_coll"],
            bytes([4]) + bytes.fromhex("CAFE1337") + bytes.fromhex("0400") + bytes([0x08, 0x00]),
        )

    def test_static_zero_dist_exits_after_first_probe(self):
        ident_samples = [(0x01200145, 0xD9870184), (0x01200145, 0xD9870184)]
        with mock.patch.object(self.bridge, "_static_samples", return_value=(0x5F7B946C, ident_samples)), \
             mock.patch.object(server_mod, "run_mf_solver") as m_solver:
            with self.assertRaises(server_mod._StaticZeroDistError):
                self.bridge._solve_nested(
                    object(), 3, server_mod.PICC_AUTHENT1A,
                    bytes.fromhex("FFFFFFFFFFFF"), 7, server_mod.PICC_AUTHENT1A, 0, lang="en",
                )
        m_solver.assert_not_called()


if __name__ == "__main__":
    unittest.main()
