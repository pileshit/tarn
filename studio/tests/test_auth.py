#!/usr/bin/env python3
"""Comprehensive unit and HTTP integration tests for Chameleon Studio auth."""

from __future__ import annotations

import http.client
import http.cookies
import http.server
import json
import os
import pathlib
import stat
import subprocess
import sys
import tempfile
import threading
import unittest

# Ensure chameleon-ultra-custom root is importable regardless of cwd
REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from studio import auth as auth_mod

try:
    from studio import server as server_mod
except ImportError:
    server_mod = None


class FakeClock:
    def __init__(self, initial: float = 1_700_000_000.0):
        self.now = float(initial)

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += float(seconds)


class TestAuthPrimitives(unittest.TestCase):
    def test_password_hash_scrypt_and_pbkdf2_fallback(self):
        rec1 = auth_mod.hash_secret("CorrectHorseBatteryStaple!")
        rec2 = auth_mod.hash_secret("CorrectHorseBatteryStaple!")
        self.assertEqual(rec1["algo"], "scrypt")
        self.assertNotEqual(rec1["salt"], rec2["salt"])
        self.assertNotEqual(rec1["hash"], rec2["hash"])
        self.assertTrue(auth_mod.verify_secret("CorrectHorseBatteryStaple!", rec1))
        self.assertFalse(auth_mod.verify_secret("WrongPassword!", rec1))

        rec_pbkdf2 = auth_mod.hash_secret("FallbackSecret99", force_pbkdf2=True)
        self.assertEqual(rec_pbkdf2["algo"], "pbkdf2_sha256")
        self.assertEqual(rec_pbkdf2["iterations"], 600_000)
        self.assertTrue(auth_mod.verify_secret("FallbackSecret99", rec_pbkdf2))
        self.assertFalse(auth_mod.verify_secret("FallbackSecret98", rec_pbkdf2))

    def test_recovery_key_format_and_confirmation(self):
        alphabet = set(auth_mod.CROCKFORD_ALPHABET)
        forbidden = set("ILOU")
        seen = set()
        for _ in range(30):
            key = auth_mod.generate_recovery_key()
            groups = key.split("-")
            self.assertEqual(len(groups), 6)
            self.assertTrue(all(len(g) == 4 for g in groups))
            norm = auth_mod.normalize_recovery_key(key)
            self.assertEqual(len(norm), 24)
            self.assertTrue(set(norm).issubset(alphabet))
            self.assertFalse(set(norm) & forbidden)
            seen.add(norm)
        self.assertEqual(len(seen), 30)

        sample = auth_mod.generate_recovery_key()
        last4 = auth_mod.normalize_recovery_key(sample)[-4:]
        self.assertTrue(auth_mod.verify_recovery_confirmation(last4, sample))
        self.assertTrue(auth_mod.verify_recovery_confirmation(f" {last4.lower()} ", sample))
        self.assertTrue(auth_mod.verify_recovery_confirmation(sample, sample))
        self.assertTrue(auth_mod.verify_recovery_confirmation(sample.lower().replace("-", " "), sample))
        self.assertFalse(auth_mod.verify_recovery_confirmation("", sample))
        self.assertFalse(auth_mod.verify_recovery_confirmation("0000" if last4 != "0000" else "1111", sample))
        self.assertFalse(auth_mod.verify_recovery_confirmation(sample[:8], sample))

    def test_totp_rfc6238_vectors_and_window(self):
        # RFC 6238 Appendix B SHA-1 test secret: ASCII "12345678901234567890"
        secret_b32 = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
        vectors = [
            (59, "287082"),
            (1111111109, "081804"),
            (1111111111, "050471"),
            (1234567890, "005924"),
            (2000000000, "279037"),
        ]
        for ts, expected_6 in vectors:
            code = auth_mod.generate_totp_code(secret_b32, for_time=ts)
            self.assertEqual(code, expected_6)
            self.assertTrue(auth_mod.verify_totp_code(secret_b32, expected_6, for_time=ts))
            # ±1 step accepted
            self.assertTrue(auth_mod.verify_totp_code(secret_b32, expected_6, for_time=ts + 30))
            self.assertTrue(auth_mod.verify_totp_code(secret_b32, expected_6, for_time=ts - 30))
            # ±2 step rejected
            self.assertFalse(auth_mod.verify_totp_code(secret_b32, expected_6, for_time=ts + 60))
            self.assertFalse(auth_mod.verify_totp_code(secret_b32, expected_6, for_time=ts - 60))

        uri = auth_mod.build_otpauth_uri("alice", secret_b32)
        self.assertEqual(
            uri,
            f"otpauth://totp/Tarn%20%28Norn%20Lab%29:alice?secret={secret_b32}&issuer=Tarn%20%28Norn%20Lab%29&digits=6&period=30",
        )

    def test_session_idle_ttl(self):
        clock = FakeClock()
        with tempfile.TemporaryDirectory() as tmp:
            mgr = auth_mod.AuthManager(store_path=pathlib.Path(tmp) / ".studio-auth.json", clock=clock)
            init = mgr.setup_init(None)
            _, cookie = mgr.setup_confirm(
                None,
                setup_token=init["setup_token"],
                username="tester",
                password="strong-password-1",
                recovery_confirm=init["recovery_key"][-4:],
            )
            sid = cookie.split(";", 1)[0].split("=", 1)[1]
            self.assertTrue(mgr.validate_session(sid))
            clock.advance(6 * 3600)
            self.assertTrue(mgr.validate_session(sid))  # refreshes last_seen
            clock.advance(11 * 3600)
            self.assertTrue(mgr.validate_session(sid))  # still within 12h of last_seen
            clock.advance(12 * 3600 + 1)
            self.assertFalse(mgr.validate_session(sid))

    def test_reset_auth_store_preserves_other_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            auth_file = root / ".studio-auth.json"
            styles_file = root / "card-styles.json"
            known_file = root / "known-cards.json"
            auth_file.write_text('{"configured": true}', encoding="utf-8")
            styles_file.write_text('{"0": {"icon": "office"}}', encoding="utf-8")
            known_file.write_text('{"HF:11223344": {"slot": 0}}', encoding="utf-8")

            self.assertTrue(auth_mod.reset_auth_store(auth_file))
            self.assertFalse(auth_file.exists())
            self.assertFalse(auth_mod.reset_auth_store(auth_file))
            self.assertTrue(styles_file.exists())
            self.assertTrue(known_file.exists())


@unittest.skipIf(server_mod is None, "studio.server unavailable without POSIX termios or serial_win shim")
class TestAuthHTTPIntegration(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.auth_path = pathlib.Path(self.tmpdir.name) / ".studio-auth.json"
        self.clock = FakeClock()
        self.auth_mgr = auth_mod.AuthManager(store_path=self.auth_path, clock=self.clock)

        self.httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), server_mod.StudioHandler)
        self.httpd.auth_manager = self.auth_mgr  # isolated per test
        self.port = self.httpd.server_address[1]
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.thread.join(timeout=3)
        self.tmpdir.cleanup()

    def _req(
        self,
        method: str,
        path: str,
        payload: dict | None = None,
        cookie: str | None = None,
    ) -> tuple[int, dict, dict[str, str]]:
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            headers: dict[str, str] = {}
            body = None
            if payload is not None:
                body = json.dumps(payload).encode("utf-8")
                headers["Content-Type"] = "application/json"
                headers["Content-Length"] = str(len(body))
            if cookie:
                headers["Cookie"] = cookie
            conn.request(method, path, body=body, headers=headers)
            resp = conn.getresponse()
            raw = resp.read()
            resp_headers = {k.lower(): v for k, v in resp.getheaders()}
            if resp_headers.get("content-type", "").startswith("application/json"):
                data = json.loads(raw.decode("utf-8"))
            else:
                data = {"_raw": raw.decode("utf-8", errors="replace")}
            return resp.status, data, resp_headers
        finally:
            conn.close()

    @staticmethod
    def _extract_cookie_pair(headers: dict[str, str]) -> str:
        set_cookie = headers.get("set-cookie", "")
        if not set_cookie:
            return ""
        return set_cookie.split(";", 1)[0].strip()

    def _complete_setup(self, username: str = "reed", password: str = "MySecurePass!9") -> tuple[str, str]:
        st, init_data, _ = self._req("POST", "/api/auth/setup/init", {})
        self.assertEqual(st, 200)
        rec_key = init_data["recovery_key"]
        st, conf_data, headers = self._req(
            "POST",
            "/api/auth/setup/confirm",
            {
                "setup_token": init_data["setup_token"],
                "username": username,
                "password": password,
                "recovery_confirm": rec_key[-4:],
            },
        )
        self.assertEqual(st, 200)
        self.assertTrue(conf_data["ok"])
        cookie = self._extract_cookie_pair(headers)
        self.assertTrue(cookie.startswith("chameleon_sid="))
        return cookie, rec_key

    def test_fresh_install_defaults_and_setup_proof_of_backup(self):
        # Fresh status
        st, status, _ = self._req("GET", "/api/auth/status")
        self.assertEqual(st, 200)
        self.assertEqual(
            status,
            {
                "configured": False,
                "enabled": False,
                "authenticated": False,
                "username": "",
                "mfa_enabled": False,
                "has_recovery_key": False,
                "recovery_created_at": None,
                "cli_reset_hint": "python3 studio/server.py --reset-auth",
            },
        )

        # Unauthenticated /api/slots works when disabled
        st, _, _ = self._req("GET", "/api/slots")
        self.assertEqual(st, 200)

        # Setup init
        st, init_data, _ = self._req("POST", "/api/auth/setup/init", {})
        self.assertEqual(st, 200)
        tok = init_data["setup_token"]
        rec_key = init_data["recovery_key"]
        rec_norm = auth_mod.normalize_recovery_key(rec_key)
        last4 = rec_norm[-4:]

        # Reject invalid username
        st, err, _ = self._req(
            "POST",
            "/api/auth/setup/confirm",
            {"setup_token": tok, "username": "a", "password": "Password123!", "recovery_confirm": last4},
        )
        self.assertEqual(st, 400)
        self.assertEqual(err["code"], "INVALID_USERNAME")

        # Reject weak password
        st, err, _ = self._req(
            "POST",
            "/api/auth/setup/confirm",
            {"setup_token": tok, "username": "alice", "password": "short", "recovery_confirm": last4},
        )
        self.assertEqual(st, 400)
        self.assertEqual(err["code"], "WEAK_PASSWORD")

        # Reject wrong recovery proof-of-backup
        bad_last4 = "ZZZZ" if last4 != "ZZZZ" else "0000"
        st, err, _ = self._req(
            "POST",
            "/api/auth/setup/confirm",
            {"setup_token": tok, "username": "alice", "password": "Password123!", "recovery_confirm": bad_last4},
        )
        self.assertEqual(st, 400)
        self.assertEqual(err["code"], "RECOVERY_CONFIRM_MISMATCH")

        # Confirm with lowercase last 4
        st, ok, headers = self._req(
            "POST",
            "/api/auth/setup/confirm",
            {
                "setup_token": tok,
                "username": "alice",
                "password": "Password123!",
                "recovery_confirm": last4.lower(),
            },
        )
        self.assertEqual(st, 200)
        self.assertEqual(ok, {"ok": True, "username": "alice"})
        set_cookie = headers["set-cookie"]
        self.assertIn("HttpOnly", set_cookie)
        self.assertIn("SameSite=Strict", set_cookie)
        self.assertIn("Path=/", set_cookie)
        cookie = self._extract_cookie_pair(headers)

        # Verify file permissions 0600 (POSIX) and zero plaintext secrets on disk
        if os.name != "nt":
            mode = stat.S_IMODE(os.stat(self.auth_path).st_mode)
            self.assertEqual(mode, 0o600)
        raw_disk = self.auth_path.read_text(encoding="utf-8")
        self.assertNotIn("Password123!", raw_disk)
        self.assertNotIn(rec_key, raw_disk)
        self.assertNotIn(rec_norm, raw_disk)

        # Verify /api/auth/status NEVER exposes recovery key or last 4
        st, status2, _ = self._req("GET", "/api/auth/status", cookie=cookie)
        self.assertEqual(st, 200)
        self.assertTrue(status2["configured"])
        self.assertTrue(status2["enabled"])
        self.assertTrue(status2["authenticated"])
        self.assertEqual(status2["username"], "alice")
        self.assertTrue(status2["has_recovery_key"])
        self.assertIsNotNone(status2["recovery_created_at"])
        status_dump = json.dumps(status2)
        self.assertNotIn(rec_key, status_dump)
        self.assertNotIn(rec_norm, status_dump)
        self.assertNotIn(last4, status_dump)

        # Re-running setup/init without auth is now blocked (401)
        st, err, _ = self._req("POST", "/api/auth/setup/init", {})
        self.assertEqual(st, 401)
        self.assertEqual(err["code"], "AUTH_REQUIRED")

    def test_access_guard_blocks_all_protected_api_routes_when_locked(self):
        cookie, _ = self._complete_setup()

        # Unauthenticated protected GET/POST routes -> 401 AUTH_REQUIRED
        for method, path in [
            ("GET", "/api/slots"),
            ("GET", "/api/status"),
            ("GET", "/api/styles"),
            ("GET", "/api/complete-status"),
            ("POST", "/api/slots/active"),
            ("POST", "/api/auth/toggle"),
            ("POST", "/api/auth/password/change"),
            ("POST", "/api/auth/mfa/setup"),
            ("POST", "/api/auth/mfa/enable"),
            ("POST", "/api/auth/mfa/disable"),
            ("POST", "/api/auth/recovery/rotate/init"),
            ("POST", "/api/auth/recovery/rotate/confirm"),
            ("POST", "/api/auth/logout"),
        ]:
            st, body, _ = self._req(method, path, {} if method == "POST" else None)
            self.assertEqual(st, 401, f"{method} {path} expected 401, got {st}")
            self.assertEqual(body, {"error": "Authentication required", "code": "AUTH_REQUIRED"})

        # Static index.html still accessible when locked so lock screen renders
        st, _, _ = self._req("GET", "/")
        self.assertEqual(st, 200)

        # Authenticated access succeeds
        st, _, _ = self._req("GET", "/api/slots", cookie=cookie)
        self.assertEqual(st, 200)

        # Logout invalidates session
        st, res, headers = self._req("POST", "/api/auth/logout", {}, cookie=cookie)
        self.assertEqual(st, 200)
        self.assertTrue(res["ok"])
        self.assertIn("Max-Age=0", headers.get("set-cookie", ""))

        st, _, _ = self._req("GET", "/api/slots", cookie=cookie)
        self.assertEqual(st, 401)

    def test_toggle_and_password_change_rotates_session(self):
        cookie, _ = self._complete_setup("bob", "InitialPass#1")

        # Toggle OFF
        st, res, _ = self._req("POST", "/api/auth/toggle", {"enabled": False, "password": "wrong"}, cookie=cookie)
        self.assertEqual(st, 401)

        st, res, _ = self._req("POST", "/api/auth/toggle", {"enabled": False, "password": "InitialPass#1"}, cookie=cookie)
        self.assertEqual(st, 200)
        self.assertEqual(res, {"ok": True, "enabled": False})

        # Unauthenticated /api/slots now allowed
        st, _, _ = self._req("GET", "/api/slots")
        self.assertEqual(st, 200)

        # Toggle back ON without cookie (simulating server restart while unlocked) issues fresh cookie
        st, res, headers = self._req("POST", "/api/auth/toggle", {"enabled": True, "password": "InitialPass#1"})
        self.assertEqual(st, 200)
        self.assertEqual(res, {"ok": True, "enabled": True})
        new_cookie = self._extract_cookie_pair(headers)
        self.assertTrue(new_cookie.startswith("chameleon_sid="))

        # Password change rotates cookie
        st, err, _ = self._req(
            "POST",
            "/api/auth/password/change",
            {"current_password": "InitialPass#1", "new_password": "123"},
            cookie=new_cookie,
        )
        self.assertEqual(st, 400)
        self.assertEqual(err["code"], "WEAK_PASSWORD")

        st, res, headers = self._req(
            "POST",
            "/api/auth/password/change",
            {"current_password": "InitialPass#1", "new_password": "RotatedPass#2"},
            cookie=new_cookie,
        )
        self.assertEqual(st, 200)
        self.assertTrue(res["ok"])
        rotated_cookie = self._extract_cookie_pair(headers)
        self.assertNotEqual(rotated_cookie, new_cookie)

        # Old cookie invalidated, rotated cookie valid
        st, _, _ = self._req("GET", "/api/slots", cookie=new_cookie)
        self.assertEqual(st, 401)
        st, _, _ = self._req("GET", "/api/slots", cookie=rotated_cookie)
        self.assertEqual(st, 200)

        # Login checks updated password
        st, _, _ = self._req("POST", "/api/auth/login", {"username": "bob", "password": "InitialPass#1"})
        self.assertEqual(st, 401)
        st, res, _ = self._req("POST", "/api/auth/login", {"username": "bob", "password": "RotatedPass#2"})
        self.assertEqual(st, 200)
        self.assertTrue(res["ok"])

    def test_mfa_setup_verify_login_and_disable(self):
        cookie, rec_key = self._complete_setup("carol", "CarolPass!88")

        # 1. Setup MFA -> returns secret + otpauth_uri, NOT yet enabled
        st, setup, _ = self._req("POST", "/api/auth/mfa/setup", {}, cookie=cookie)
        self.assertEqual(st, 200)
        secret = setup["secret_base32"]
        self.assertEqual(setup["issuer"], "Tarn (Norn Lab)")
        self.assertEqual(setup["account"], "carol")
        self.assertEqual(
            setup["otpauth_uri"],
            f"otpauth://totp/Tarn%20%28Norn%20Lab%29:carol?secret={secret}&issuer=Tarn%20%28Norn%20Lab%29&digits=6&period=30",
        )

        st, status, _ = self._req("GET", "/api/auth/status", cookie=cookie)
        self.assertFalse(status["mfa_enabled"])

        # 2. Wrong TOTP code rejected before enabling
        st, err, _ = self._req("POST", "/api/auth/mfa/enable", {"totp_code": "000000"}, cookie=cookie)
        self.assertEqual(st, 401)
        self.assertEqual(err["code"], "INVALID_TOTP")
        st, status, _ = self._req("GET", "/api/auth/status", cookie=cookie)
        self.assertFalse(status["mfa_enabled"])

        # 3. Valid TOTP code enables MFA
        valid_code = auth_mod.generate_totp_code(secret, for_time=self.clock.now)
        st, res, _ = self._req("POST", "/api/auth/mfa/enable", {"totp_code": valid_code}, cookie=cookie)
        self.assertEqual(st, 200)
        self.assertEqual(res, {"ok": True, "mfa_enabled": True})

        # 4. Login with password only prompts for MFA without issuing cookie
        st, res, headers = self._req("POST", "/api/auth/login", {"username": "carol", "password": "CarolPass!88"})
        self.assertEqual(st, 200)
        self.assertEqual(res, {"ok": False, "mfa_required": True})
        self.assertNotIn("set-cookie", headers)

        # 5. Login with wrong TOTP -> 401 INVALID_TOTP
        st, err, _ = self._req(
            "POST",
            "/api/auth/login",
            {"username": "carol", "password": "CarolPass!88", "totp_code": "999999"},
        )
        self.assertEqual(st, 401)
        self.assertEqual(err["code"], "INVALID_TOTP")

        # 6. Login with valid TOTP (previous 30s window step) succeeds
        prev_step_code = auth_mod.generate_totp_code(secret, for_time=self.clock.now - 30)
        st, res, headers = self._req(
            "POST",
            "/api/auth/login",
            {"username": "carol", "password": "CarolPass!88", "totp_code": prev_step_code},
        )
        self.assertEqual(st, 200)
        self.assertEqual(res, {"ok": True, "username": "carol"})
        mfa_cookie = self._extract_cookie_pair(headers)
        self.assertTrue(mfa_cookie.startswith("chameleon_sid="))

        # 7. Disable MFA using password + recovery key
        st, err, _ = self._req(
            "POST",
            "/api/auth/mfa/disable",
            {"password": "CarolPass!88", "recovery_key": "AAAA-BBBB-CCCC-DDDD-EEEE-FFFF"},
            cookie=mfa_cookie,
        )
        self.assertEqual(st, 401)

        st, res, _ = self._req(
            "POST",
            "/api/auth/mfa/disable",
            {"password": "CarolPass!88", "recovery_key": rec_key},
            cookie=mfa_cookie,
        )
        self.assertEqual(st, 200)
        self.assertEqual(res, {"ok": True, "mfa_enabled": False})

        # Confirm mfa_secret cleared on disk
        disk_obj = json.loads(self.auth_path.read_text(encoding="utf-8"))
        self.assertFalse(disk_obj["mfa_enabled"])
        self.assertIsNone(disk_obj["mfa_secret"])

    def test_recovery_key_rotation_and_full_account_recovery(self):
        cookie, key1 = self._complete_setup("dave", "DavePass#11")

        # Rotate recovery key while authenticated
        st, rot_init, _ = self._req(
            "POST",
            "/api/auth/recovery/rotate/init",
            {"password": "DavePass#11"},
            cookie=cookie,
        )
        self.assertEqual(st, 200)
        key2 = rot_init["recovery_key"]
        self.assertNotEqual(key1, key2)

        # Reject bad confirmation
        st, err, _ = self._req(
            "POST",
            "/api/auth/recovery/rotate/confirm",
            {"rotate_token": rot_init["rotate_token"], "recovery_confirm": "0000" if key2[-4:] != "0000" else "1111"},
            cookie=cookie,
        )
        self.assertEqual(st, 400)
        self.assertEqual(err["code"], "RECOVERY_CONFIRM_MISMATCH")

        # Confirm with full new recovery key
        st, res, _ = self._req(
            "POST",
            "/api/auth/recovery/rotate/confirm",
            {"rotate_token": rot_init["rotate_token"], "recovery_confirm": key2},
            cookie=cookie,
        )
        self.assertEqual(st, 200)
        self.assertTrue(res["ok"])

        # Enable MFA before logout so we can test disable_mfa during recovery
        st, mfa_setup, _ = self._req("POST", "/api/auth/mfa/setup", {}, cookie=cookie)
        self.assertEqual(st, 200)
        code = auth_mod.generate_totp_code(mfa_setup["secret_base32"], for_time=self.clock.now)
        st, _, _ = self._req("POST", "/api/auth/mfa/enable", {"totp_code": code}, cookie=cookie)
        self.assertEqual(st, 200)
        self._req("POST", "/api/auth/logout", {}, cookie=cookie)

        # Old key1 rejected in unauthenticated recover/init
        st, err, _ = self._req("POST", "/api/auth/recover/init", {"username": "dave", "recovery_key": key1})
        self.assertEqual(st, 401)
        self.assertEqual(err["code"], "INVALID_RECOVERY_KEY")

        # Valid key2 (lowercase without hyphens) accepted
        st, rec_init, _ = self._req(
            "POST",
            "/api/auth/recover/init",
            {"username": "dave", "recovery_key": key2.lower().replace("-", " ")},
        )
        self.assertEqual(st, 200)
        self.assertTrue(rec_init["mfa_was_enabled"])
        key3 = rec_init["new_recovery_key"]
        self.assertNotEqual(key2, key3)

        # Reject missing proof-of-backup for new key3
        st, err, _ = self._req(
            "POST",
            "/api/auth/recover/complete",
            {
                "recover_token": rec_init["recover_token"],
                "new_password": "RecoveredPass#22",
                "new_recovery_confirm": "BAD!",
                "disable_mfa": True,
            },
        )
        self.assertEqual(st, 400)
        self.assertEqual(err["code"], "RECOVERY_CONFIRM_MISMATCH")

        # Complete recovery with last 4 of key3 & disable_mfa=True
        st, res, headers = self._req(
            "POST",
            "/api/auth/recover/complete",
            {
                "recover_token": rec_init["recover_token"],
                "new_password": "RecoveredPass#22",
                "new_recovery_confirm": key3[-4:],
                "disable_mfa": True,
            },
        )
        self.assertEqual(st, 200)
        self.assertEqual(res, {"ok": True, "username": "dave", "mfa_enabled": False})
        rec_cookie = self._extract_cookie_pair(headers)
        self.assertTrue(rec_cookie.startswith("chameleon_sid="))

        # Verify logged in immediately
        st, _, _ = self._req("GET", "/api/slots", cookie=rec_cookie)
        self.assertEqual(st, 200)

        # Verify old key2 can no longer be reused; key3 works
        st, _, _ = self._req("POST", "/api/auth/recover/init", {"username": "dave", "recovery_key": key2})
        self.assertEqual(st, 401)
        st, _, _ = self._req("POST", "/api/auth/recover/init", {"username": "dave", "recovery_key": key3})
        self.assertEqual(st, 200)

        # Verify new password works without MFA
        st, res, _ = self._req("POST", "/api/auth/login", {"username": "dave", "password": "RecoveredPass#22"})
        self.assertEqual(st, 200)
        self.assertEqual(res, {"ok": True, "username": "dave"})

    def test_rate_limiting_progressive_cooldown(self):
        self._complete_setup("eve", "EveSecret#99")

        # 5 failed logins -> 401 each, triggering 5s cooldown
        for _ in range(5):
            st, err, _ = self._req("POST", "/api/auth/login", {"username": "eve", "password": "wrong"})
            self.assertEqual(st, 401)
            self.assertEqual(err["code"], "INVALID_CREDENTIALS")

        # Immediate next attempt -> 429 retry_after=5
        st, err, _ = self._req("POST", "/api/auth/login", {"username": "eve", "password": "EveSecret#99"})
        self.assertEqual(st, 429)
        self.assertEqual(err["code"], "RATE_LIMITED")
        self.assertEqual(err["retry_after"], 5)

        # After 5.1s, 6th failure triggers 15s cooldown
        self.clock.advance(5.1)
        st, _, _ = self._req("POST", "/api/auth/login", {"username": "eve", "password": "wrong"})
        self.assertEqual(st, 401)
        st, err, _ = self._req("POST", "/api/auth/login", {"username": "eve", "password": "wrong"})
        self.assertEqual(st, 429)
        self.assertEqual(err["retry_after"], 15)

        # After 15.1s, 7th failure triggers 30s cooldown
        self.clock.advance(15.1)
        st, _, _ = self._req("POST", "/api/auth/login", {"username": "eve", "password": "wrong"})
        self.assertEqual(st, 401)
        st, err, _ = self._req("POST", "/api/auth/login", {"username": "eve", "password": "wrong"})
        self.assertEqual(st, 429)
        self.assertEqual(err["retry_after"], 30)

        # After 30.1s, valid login succeeds and resets failure counter
        self.clock.advance(30.1)
        st, res, _ = self._req("POST", "/api/auth/login", {"username": "eve", "password": "EveSecret#99"})
        self.assertEqual(st, 200)
        self.assertTrue(res["ok"])

        # A single subsequent failure should not trigger 429
        st, _, _ = self._req("POST", "/api/auth/login", {"username": "eve", "password": "wrong"})
        self.assertEqual(st, 401)

    def test_cli_reset_auth_flag_exits_zero(self):
        # Verify CLI --reset-auth exits 0 cleanly without creating or touching real auth store
        real_store = auth_mod.DEFAULT_AUTH_STORE_PATH
        existed_before = real_store.exists()
        proc = subprocess.run(
            [sys.executable, str(REPO_ROOT / "studio" / "server.py"), "--reset-auth"],
            capture_output=True,
            text=True,
            timeout=10,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("authentication", proc.stdout.lower())
        if not existed_before:
            self.assertFalse(real_store.exists())


if __name__ == "__main__":
    unittest.main()
