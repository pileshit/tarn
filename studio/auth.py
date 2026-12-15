#!/usr/bin/env python3
"""
Tarn (Norn Lab) — Local Access Control, Recovery Key & TOTP MFA module.
100% Python standard library (zero external dependencies).

Security guarantees:
- Credentials persisted in studio/.studio-auth.json with mode 0600.
- Plaintext passwords and plaintext recovery keys are NEVER stored on disk.
- Hashing uses hashlib.scrypt (n=16384, r=8, p=1, 16-byte random salt) with
  pbkdf2_hmac("sha256", ..., 600000) fallback if scrypt is unavailable.
- Recovery keys are 24-char Crockford Base32 (120 bits entropy) formatted as
  XXXX-XXXX-XXXX-XXXX-XXXX-XXXX.
- TOTP implements RFC 6238 (HMAC-SHA1, 6 digits, 30s period, ±1 step window).
- In-memory sessions with 12h idle TTL and HttpOnly; SameSite=Strict cookies.
- Per-IP progressive rate limiting on failed login / recovery attempts.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import math
import os
import pathlib
import re
import secrets
import struct
import threading
import time
import urllib.parse
from typing import Any, Callable

STUDIO_DIR = pathlib.Path(__file__).resolve().parent
DEFAULT_AUTH_STORE_PATH = STUDIO_DIR / ".studio-auth.json"

SESSION_COOKIE_NAME = "chameleon_sid"
SESSION_IDLE_TTL_SECONDS = 12 * 3600  # 12 hours
PENDING_TOKEN_TTL_SECONDS = 10 * 60   # 10 minutes
TOTP_ISSUER = "Tarn (Norn Lab)"
TOTP_DIGITS = 6
TOTP_PERIOD = 30
TOTP_WINDOW = 1
CLI_RESET_HINT = "python3 studio/server.py --reset-auth"

CROCKFORD_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
RECOVERY_KEY_LENGTH = 24  # 24 * 5 = 120 bits entropy

SCRYPT_N = 16384
SCRYPT_R = 8
SCRYPT_P = 1
SCRYPT_DKLEN = 32
PBKDF2_ITERATIONS = 600_000
SALT_BYTES = 16

RATE_LIMIT_THRESHOLD = 5
RATE_LIMIT_COOLDOWNS = (5, 15, 30)  # seconds after 5th, 6th, 7th+ failures

MIN_USERNAME_LEN = 2
MAX_USERNAME_LEN = 32
MIN_PASSWORD_LEN = 8
MAX_PASSWORD_LEN = 256


class AuthError(Exception):
    """Structured error carrying HTTP status, machine code, and optional extras."""

    def __init__(self, status: int, code: str, message: str, extra: dict[str, Any] | None = None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.extra = extra or {}

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {"error": self.message, "code": self.code}
        payload.update(self.extra)
        return payload


# ---------------------------------------------------------------------------
# Cryptographic primitives (stdlib-only)
# ---------------------------------------------------------------------------

def _iso_utc_now(ts: float | None = None) -> str:
    t = time.time() if ts is None else ts
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(t))


def hash_secret(secret: str, *, force_pbkdf2: bool = False) -> dict[str, Any]:
    """Hash a password or normalized recovery key with a random 16-byte salt."""
    raw = secret.encode("utf-8")
    salt = secrets.token_bytes(SALT_BYTES)
    if not force_pbkdf2 and hasattr(hashlib, "scrypt"):
        dk = hashlib.scrypt(
            raw,
            salt=salt,
            n=SCRYPT_N,
            r=SCRYPT_R,
            p=SCRYPT_P,
            dklen=SCRYPT_DKLEN,
        )
        return {
            "algo": "scrypt",
            "n": SCRYPT_N,
            "r": SCRYPT_R,
            "p": SCRYPT_P,
            "salt": salt.hex(),
            "hash": dk.hex(),
        }
    dk = hashlib.pbkdf2_hmac("sha256", raw, salt, PBKDF2_ITERATIONS, dklen=SCRYPT_DKLEN)
    return {
        "algo": "pbkdf2_sha256",
        "iterations": PBKDF2_ITERATIONS,
        "salt": salt.hex(),
        "hash": dk.hex(),
    }


def verify_secret(secret: str, stored: dict[str, Any] | None) -> bool:
    """Constant-time verification against a stored hash record."""
    if not isinstance(stored, dict):
        return False
    algo = stored.get("algo")
    salt_hex = stored.get("salt")
    expected_hex = stored.get("hash")
    if not isinstance(salt_hex, str) or not isinstance(expected_hex, str):
        return False
    try:
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(expected_hex)
    except ValueError:
        return False

    raw = secret.encode("utf-8")
    if algo == "scrypt":
        if not hasattr(hashlib, "scrypt"):
            return False
        n = int(stored.get("n", SCRYPT_N))
        r = int(stored.get("r", SCRYPT_R))
        p = int(stored.get("p", SCRYPT_P))
        actual = hashlib.scrypt(raw, salt=salt, n=n, r=r, p=p, dklen=len(expected))
        return hmac.compare_digest(actual, expected)
    if algo == "pbkdf2_sha256":
        iterations = int(stored.get("iterations", PBKDF2_ITERATIONS))
        actual = hashlib.pbkdf2_hmac("sha256", raw, salt, iterations, dklen=len(expected))
        return hmac.compare_digest(actual, expected)
    return False


def generate_recovery_key() -> str:
    """Generate a 24-char Crockford Base32 recovery key formatted in 6x4 groups."""
    raw = "".join(secrets.choice(CROCKFORD_ALPHABET) for _ in range(RECOVERY_KEY_LENGTH))
    return "-".join(raw[i : i + 4] for i in range(0, RECOVERY_KEY_LENGTH, 4))


def normalize_recovery_key(key: str) -> str:
    """Normalize recovery key input by removing hyphens/whitespace and uppercasing."""
    return re.sub(r"[-\s]+", "", str(key or "")).upper()


def verify_recovery_confirmation(confirm_input: str, expected_key: str) -> bool:
    """Verify proof-of-backup input matches normalized last 4 chars OR full recovery key."""
    norm_confirm = normalize_recovery_key(confirm_input)
    norm_expected = normalize_recovery_key(expected_key)
    if not norm_confirm or not norm_expected:
        return False
    if len(norm_confirm) == 4:
        return hmac.compare_digest(norm_confirm, norm_expected[-4:])
    if len(norm_confirm) == len(norm_expected):
        return hmac.compare_digest(norm_confirm, norm_expected)
    return False


def generate_totp_secret() -> str:
    """Generate a 20-byte random TOTP secret encoded as unpadded Base32."""
    raw = secrets.token_bytes(20)
    return base64.b32encode(raw).decode("ascii").rstrip("=")


def build_otpauth_uri(username: str, secret_b32: str, issuer: str = TOTP_ISSUER) -> str:
    """Build standard otpauth://totp/... URI for authenticator apps."""
    enc_issuer = urllib.parse.quote(issuer, safe="")
    enc_user = urllib.parse.quote(username, safe="")
    return (
        f"otpauth://totp/{enc_issuer}:{enc_user}"
        f"?secret={secret_b32}&issuer={enc_issuer}&digits={TOTP_DIGITS}&period={TOTP_PERIOD}"
    )


def generate_totp_code(
    secret_b32: str,
    for_time: float | None = None,
    step: int = TOTP_PERIOD,
    digits: int = TOTP_DIGITS,
) -> str:
    """Compute an RFC 6238 TOTP code (HMAC-SHA1)."""
    clean = re.sub(r"[\s-]+", "", str(secret_b32 or "")).upper()
    pad = (-len(clean)) % 8
    key = base64.b32decode(clean + ("=" * pad), casefold=True)
    ts = time.time() if for_time is None else for_time
    counter = int(ts) // step
    msg = struct.pack(">Q", counter)
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    binary = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return str(binary % (10 ** digits)).zfill(digits)


def verify_totp_code(
    secret_b32: str,
    code: str,
    for_time: float | None = None,
    step: int = TOTP_PERIOD,
    digits: int = TOTP_DIGITS,
    window: int = TOTP_WINDOW,
) -> bool:
    """Verify a 6-digit TOTP code allowing ±window time steps."""
    clean_code = re.sub(r"[\s-]+", "", str(code or ""))
    if not re.fullmatch(rf"\d{{{digits}}}", clean_code):
        return False
    ts = time.time() if for_time is None else for_time
    for offset in range(-window, window + 1):
        cand_ts = ts + offset * step
        if cand_ts < 0:
            continue
        expected = generate_totp_code(secret_b32, for_time=cand_ts, step=step, digits=digits)
        if hmac.compare_digest(expected, clean_code):
            return True
    return False


def format_session_cookie(token: str) -> str:
    return f"{SESSION_COOKIE_NAME}={token}; HttpOnly; SameSite=Strict; Path=/"


def format_clear_session_cookie() -> str:
    return f"{SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0"


def reset_auth_store(store_path: pathlib.Path | str = DEFAULT_AUTH_STORE_PATH) -> bool:
    """Safely delete the auth config file without touching any card data or backups.

    Returns True if a file was removed, False if it did not exist.
    """
    path = pathlib.Path(store_path)
    if path.exists():
        path.unlink()
        return True
    return False


# ---------------------------------------------------------------------------
# AuthManager
# ---------------------------------------------------------------------------

class AuthManager:
    """Thread-safe local authentication, session, MFA, and recovery manager."""

    def __init__(
        self,
        store_path: pathlib.Path | str = DEFAULT_AUTH_STORE_PATH,
        clock: Callable[[], float] | None = None,
    ):
        self.store_path = pathlib.Path(store_path)
        self._clock: Callable[[], float] = clock or time.time
        self._lock = threading.Lock()
        self._sessions: dict[str, dict[str, Any]] = {}
        self._pending_setup: dict[str, dict[str, Any]] = {}
        self._pending_rotate: dict[str, dict[str, Any]] = {}
        self._pending_recover: dict[str, dict[str, Any]] = {}
        self._pending_mfa: dict[str, Any] | None = None
        self._rate_limits: dict[str, dict[str, Any]] = {}

    def _now(self) -> float:
        return float(self._clock())

    # -- Persistence (atomic 0600 write) ------------------------------------

    def _load_store_unlocked(self) -> dict[str, Any]:
        if not self.store_path.exists():
            return {
                "version": 1,
                "configured": False,
                "enabled": False,
                "username": "",
                "password_hash": None,
                "recovery_hash": None,
                "recovery_created_at": None,
                "mfa_enabled": False,
                "mfa_secret": None,
            }
        try:
            data = json.loads(self.store_path.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return {
                    "version": int(data.get("version", 1)),
                    "configured": bool(data.get("configured", False)),
                    "enabled": bool(data.get("enabled", False)),
                    "username": str(data.get("username") or ""),
                    "password_hash": data.get("password_hash"),
                    "recovery_hash": data.get("recovery_hash"),
                    "recovery_created_at": data.get("recovery_created_at"),
                    "mfa_enabled": bool(data.get("mfa_enabled", False)),
                    "mfa_secret": data.get("mfa_secret"),
                }
        except Exception:
            pass
        return {
            "version": 1,
            "configured": False,
            "enabled": False,
            "username": "",
            "password_hash": None,
            "recovery_hash": None,
            "recovery_created_at": None,
            "mfa_enabled": False,
            "mfa_secret": None,
        }

    def _save_store_unlocked(self, data: dict[str, Any]) -> None:
        self.store_path.parent.mkdir(parents=True, exist_ok=True)
        payload = json.dumps(data, ensure_ascii=False, indent=2).encode("utf-8") + b"\n"
        tmp_path = self.store_path.parent / f".{self.store_path.name}.{secrets.token_hex(6)}.tmp"
        fd = os.open(str(tmp_path), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        try:
            if hasattr(os, "fchmod"):
                os.fchmod(fd, 0o600)
            os.write(fd, payload)
            os.fsync(fd)
        finally:
            os.close(fd)
        os.replace(str(tmp_path), str(self.store_path))
        if os.name != "nt":
            os.chmod(str(self.store_path), 0o600)

    # -- Cleanup & sessions -------------------------------------------------

    def _prune_expired_unlocked(self, now: float) -> None:
        for sid in list(self._sessions.keys()):
            if now - self._sessions[sid]["last_seen"] > SESSION_IDLE_TTL_SECONDS:
                del self._sessions[sid]
        for store in (self._pending_setup, self._pending_rotate, self._pending_recover):
            for tok in list(store.keys()):
                if now > store[tok]["expires_at"]:
                    del store[tok]
        if self._pending_mfa is not None and now > self._pending_mfa["expires_at"]:
            self._pending_mfa = None

    def _create_session_unlocked(self, username: str, now: float) -> str:
        token = secrets.token_urlsafe(32)
        self._sessions[token] = {
            "username": username,
            "created_at": now,
            "last_seen": now,
        }
        return token

    def _validate_session_unlocked(self, token: str | None, now: float) -> dict[str, Any] | None:
        if not token:
            return None
        sess = self._sessions.get(token)
        if not sess:
            return None
        if now - sess["last_seen"] > SESSION_IDLE_TTL_SECONDS:
            del self._sessions[token]
            return None
        sess["last_seen"] = now
        return sess

    def validate_session(self, token: str | None) -> bool:
        with self._lock:
            now = self._now()
            self._prune_expired_unlocked(now)
            return self._validate_session_unlocked(token, now) is not None

    # -- Rate limiting ------------------------------------------------------

    def _check_rate_limit_unlocked(self, ip: str, now: float) -> None:
        entry = self._rate_limits.get(ip)
        if not entry:
            return
        locked_until = float(entry.get("locked_until", 0.0))
        if now < locked_until:
            retry_after = max(1, int(math.ceil(locked_until - now)))
            raise AuthError(
                429,
                "RATE_LIMITED",
                f"Too many failed attempts. Try again in {retry_after}s.",
                {"retry_after": retry_after},
            )

    def _record_failure_unlocked(self, ip: str, now: float) -> None:
        entry = self._rate_limits.setdefault(ip, {"failures": 0, "locked_until": 0.0})
        entry["failures"] = int(entry["failures"]) + 1
        if entry["failures"] >= RATE_LIMIT_THRESHOLD:
            idx = min(entry["failures"] - RATE_LIMIT_THRESHOLD, len(RATE_LIMIT_COOLDOWNS) - 1)
            entry["locked_until"] = now + RATE_LIMIT_COOLDOWNS[idx]

    def _clear_rate_limit_unlocked(self, ip: str) -> None:
        self._rate_limits.pop(ip, None)

    # -- Validation helpers -------------------------------------------------

    @staticmethod
    def _validate_username(username: Any) -> str:
        if not isinstance(username, str):
            raise AuthError(400, "INVALID_USERNAME", "Username must be a string.")
        cleaned = username.strip()
        if not (MIN_USERNAME_LEN <= len(cleaned) <= MAX_USERNAME_LEN):
            raise AuthError(
                400,
                "INVALID_USERNAME",
                f"Username must be {MIN_USERNAME_LEN}–{MAX_USERNAME_LEN} characters.",
            )
        if any(ord(ch) < 32 for ch in cleaned):
            raise AuthError(400, "INVALID_USERNAME", "Username contains invalid characters.")
        return cleaned

    @staticmethod
    def _validate_password(password: Any, field_name: str = "Password") -> str:
        if not isinstance(password, str) or len(password) < MIN_PASSWORD_LEN:
            raise AuthError(
                400,
                "WEAK_PASSWORD",
                f"{field_name} must be at least {MIN_PASSWORD_LEN} characters.",
            )
        if len(password) > MAX_PASSWORD_LEN:
            raise AuthError(
                400,
                "WEAK_PASSWORD",
                f"{field_name} must be at most {MAX_PASSWORD_LEN} characters.",
            )
        return password

    @staticmethod
    def _verify_mfa_if_enabled(data: dict[str, Any], totp_code: Any, now: float) -> None:
        if not data.get("mfa_enabled"):
            return
        secret = data.get("mfa_secret")
        code = str(totp_code or "").strip()
        if not code:
            raise AuthError(401, "MFA_REQUIRED", "Authenticator code is required.", {"mfa_required": True})
        if not secret or not verify_totp_code(secret, code, for_time=now):
            raise AuthError(401, "INVALID_TOTP", "Invalid authenticator code.")

    # -- Access Guard -------------------------------------------------------

    def is_request_allowed(self, method: str, path: str, session_token: str | None) -> bool:
        """Check whether an HTTP request to /api/* is permitted under current lock state."""
        if not path.startswith("/api/"):
            return True
        if method == "GET" and path == "/api/auth/status":
            return True

        with self._lock:
            now = self._now()
            self._prune_expired_unlocked(now)
            data = self._load_store_unlocked()
            if not data["enabled"]:
                return True

            if method == "POST":
                if path in ("/api/auth/login", "/api/auth/recover/init", "/api/auth/recover/complete"):
                    return True
                if path in ("/api/auth/setup/init", "/api/auth/setup/confirm") and not data["configured"]:
                    return True

            return self._validate_session_unlocked(session_token, now) is not None

    # -- Endpoint implementations -------------------------------------------

    def get_status(self, session_token: str | None) -> dict[str, Any]:
        with self._lock:
            now = self._now()
            self._prune_expired_unlocked(now)
            data = self._load_store_unlocked()
            sess = self._validate_session_unlocked(session_token, now)
            authenticated = sess is not None and data["configured"]
            return {
                "configured": data["configured"],
                "enabled": data["enabled"],
                "authenticated": authenticated,
                "username": data["username"] if data["configured"] else "",
                "mfa_enabled": bool(data["mfa_enabled"]) if data["configured"] else False,
                "has_recovery_key": bool(data["recovery_hash"]) if data["configured"] else False,
                "recovery_created_at": data["recovery_created_at"] if data["configured"] else None,
                "cli_reset_hint": CLI_RESET_HINT,
            }

    def setup_init(self, session_token: str | None) -> dict[str, Any]:
        with self._lock:
            now = self._now()
            self._prune_expired_unlocked(now)
            data = self._load_store_unlocked()
            if data["configured"]:
                if self._validate_session_unlocked(session_token, now) is None:
                    raise AuthError(401, "AUTH_REQUIRED", "Authentication required.")
            setup_token = secrets.token_urlsafe(24)
            recovery_key = generate_recovery_key()
            self._pending_setup[setup_token] = {
                "recovery_key": recovery_key,
                "expires_at": now + PENDING_TOKEN_TTL_SECONDS,
            }
            return {
                "setup_token": setup_token,
                "recovery_key": recovery_key,
            }

    def setup_confirm(
        self,
        session_token: str | None,
        *,
        setup_token: Any,
        username: Any,
        password: Any,
        recovery_confirm: Any,
    ) -> tuple[dict[str, Any], str]:
        with self._lock:
            now = self._now()
            self._prune_expired_unlocked(now)
            data = self._load_store_unlocked()
            if data["configured"]:
                if self._validate_session_unlocked(session_token, now) is None:
                    raise AuthError(401, "AUTH_REQUIRED", "Authentication required.")

            tok = str(setup_token or "")
            pending = self._pending_setup.get(tok)
            if not pending or now > pending["expires_at"]:
                self._pending_setup.pop(tok, None)
                raise AuthError(400, "INVALID_TOKEN", "Setup session expired or invalid. Please start again.")

            clean_user = self._validate_username(username)
            clean_pass = self._validate_password(password)
            if not verify_recovery_confirmation(str(recovery_confirm or ""), pending["recovery_key"]):
                raise AuthError(
                    400,
                    "RECOVERY_CONFIRM_MISMATCH",
                    "Recovery key confirmation does not match.",
                )

            del self._pending_setup[tok]
            norm_recovery = normalize_recovery_key(pending["recovery_key"])
            new_store = {
                "version": 1,
                "configured": True,
                "enabled": True,
                "username": clean_user,
                "password_hash": hash_secret(clean_pass),
                "recovery_hash": hash_secret(norm_recovery),
                "recovery_created_at": _iso_utc_now(now),
                "mfa_enabled": False,
                "mfa_secret": None,
            }
            self._save_store_unlocked(new_store)
            self._sessions.clear()
            self._pending_mfa = None
            sid = self._create_session_unlocked(clean_user, now)
            return {"ok": True, "username": clean_user}, format_session_cookie(sid)

    def login(
        self,
        client_ip: str,
        *,
        username: Any,
        password: Any,
        totp_code: Any = None,
    ) -> tuple[dict[str, Any], str | None]:
        with self._lock:
            now = self._now()
            self._prune_expired_unlocked(now)
            self._check_rate_limit_unlocked(client_ip, now)

            data = self._load_store_unlocked()
            if not data["configured"] or not data["password_hash"]:
                raise AuthError(400, "NOT_CONFIGURED", "Authentication is not configured.")

            supplied_user = str(username or "").strip()
            supplied_pass = str(password or "")
            user_ok = hmac.compare_digest(supplied_user, data["username"])
            pass_ok = verify_secret(supplied_pass, data["password_hash"])
            if not (user_ok and pass_ok):
                self._record_failure_unlocked(client_ip, now)
                raise AuthError(401, "INVALID_CREDENTIALS", "Invalid username or password.")

            if data["mfa_enabled"]:
                code = str(totp_code or "").strip()
                if not code:
                    return {"ok": False, "mfa_required": True}, None
                if not data["mfa_secret"] or not verify_totp_code(data["mfa_secret"], code, for_time=now):
                    self._record_failure_unlocked(client_ip, now)
                    raise AuthError(401, "INVALID_TOTP", "Invalid authenticator code.")

            self._clear_rate_limit_unlocked(client_ip)
            sid = self._create_session_unlocked(data["username"], now)
            return {"ok": True, "username": data["username"]}, format_session_cookie(sid)

    def logout(self, session_token: str | None) -> tuple[dict[str, Any], str]:
        with self._lock:
            if session_token:
                self._sessions.pop(session_token, None)
            return {"ok": True}, format_clear_session_cookie()

    def toggle(
        self,
        session_token: str | None,
        *,
        enabled: Any,
        password: Any,
        totp_code: Any = None,
    ) -> tuple[dict[str, Any], str | None]:
        with self._lock:
            now = self._now()
            self._prune_expired_unlocked(now)
            data = self._load_store_unlocked()
            if not data["configured"]:
                raise AuthError(400, "NOT_CONFIGURED", "Authentication is not configured.")
            if data["enabled"] and self._validate_session_unlocked(session_token, now) is None:
                raise AuthError(401, "AUTH_REQUIRED", "Authentication required.")
            if not isinstance(enabled, bool):
                raise AuthError(400, "INVALID_PARAM", "enabled must be a boolean.")
            if not verify_secret(str(password or ""), data["password_hash"]):
                raise AuthError(401, "INVALID_CREDENTIALS", "Invalid password.")
            self._verify_mfa_if_enabled(data, totp_code, now)

            data["enabled"] = enabled
            self._save_store_unlocked(data)

            set_cookie: str | None = None
            if enabled and self._validate_session_unlocked(session_token, now) is None:
                sid = self._create_session_unlocked(data["username"], now)
                set_cookie = format_session_cookie(sid)
            return {"ok": True, "enabled": enabled}, set_cookie

    def change_password(
        self,
        session_token: str | None,
        *,
        current_password: Any,
        new_password: Any,
        totp_code: Any = None,
    ) -> tuple[dict[str, Any], str]:
        with self._lock:
            now = self._now()
            self._prune_expired_unlocked(now)
            data = self._load_store_unlocked()
            if not data["configured"]:
                raise AuthError(400, "NOT_CONFIGURED", "Authentication is not configured.")
            if data["enabled"] and self._validate_session_unlocked(session_token, now) is None:
                raise AuthError(401, "AUTH_REQUIRED", "Authentication required.")
            if not verify_secret(str(current_password or ""), data["password_hash"]):
                raise AuthError(401, "INVALID_CREDENTIALS", "Current password is incorrect.")
            self._verify_mfa_if_enabled(data, totp_code, now)
            clean_new = self._validate_password(new_password, field_name="New password")

            data["password_hash"] = hash_secret(clean_new)
            self._save_store_unlocked(data)
            self._sessions.clear()
            sid = self._create_session_unlocked(data["username"], now)
            return {"ok": True}, format_session_cookie(sid)

    def mfa_setup(self, session_token: str | None) -> dict[str, Any]:
        with self._lock:
            now = self._now()
            self._prune_expired_unlocked(now)
            data = self._load_store_unlocked()
            if not data["configured"]:
                raise AuthError(400, "NOT_CONFIGURED", "Authentication is not configured.")
            if data["enabled"] and self._validate_session_unlocked(session_token, now) is None:
                raise AuthError(401, "AUTH_REQUIRED", "Authentication required.")

            secret_b32 = generate_totp_secret()
            self._pending_mfa = {
                "secret_base32": secret_b32,
                "expires_at": now + PENDING_TOKEN_TTL_SECONDS,
            }
            return {
                "secret_base32": secret_b32,
                "otpauth_uri": build_otpauth_uri(data["username"], secret_b32, issuer=TOTP_ISSUER),
                "issuer": TOTP_ISSUER,
                "account": data["username"],
            }

    def mfa_enable(self, session_token: str | None, *, totp_code: Any) -> dict[str, Any]:
        with self._lock:
            now = self._now()
            self._prune_expired_unlocked(now)
            data = self._load_store_unlocked()
            if not data["configured"]:
                raise AuthError(400, "NOT_CONFIGURED", "Authentication is not configured.")
            if data["enabled"] and self._validate_session_unlocked(session_token, now) is None:
                raise AuthError(401, "AUTH_REQUIRED", "Authentication required.")

            pending = self._pending_mfa
            if not pending or now > pending["expires_at"]:
                self._pending_mfa = None
                raise AuthError(400, "MFA_SETUP_REQUIRED", "Start MFA setup first.")

            secret_b32 = pending["secret_base32"]
            if not verify_totp_code(secret_b32, str(totp_code or ""), for_time=now):
                raise AuthError(401, "INVALID_TOTP", "Invalid authenticator code.")

            data["mfa_secret"] = secret_b32
            data["mfa_enabled"] = True
            self._save_store_unlocked(data)
            self._pending_mfa = None
            return {"ok": True, "mfa_enabled": True}

    def mfa_disable(
        self,
        session_token: str | None,
        *,
        password: Any,
        totp_code: Any = None,
        recovery_key: Any = None,
    ) -> dict[str, Any]:
        with self._lock:
            now = self._now()
            self._prune_expired_unlocked(now)
            data = self._load_store_unlocked()
            if not data["configured"]:
                raise AuthError(400, "NOT_CONFIGURED", "Authentication is not configured.")
            if data["enabled"] and self._validate_session_unlocked(session_token, now) is None:
                raise AuthError(401, "AUTH_REQUIRED", "Authentication required.")
            if not verify_secret(str(password or ""), data["password_hash"]):
                raise AuthError(401, "INVALID_CREDENTIALS", "Invalid password.")

            totp_str = str(totp_code or "").strip()
            rec_str = str(recovery_key or "").strip()
            verified = False
            if totp_str and data.get("mfa_secret"):
                verified = verify_totp_code(data["mfa_secret"], totp_str, for_time=now)
            if not verified and rec_str and data.get("recovery_hash"):
                verified = verify_secret(normalize_recovery_key(rec_str), data["recovery_hash"])

            if not verified:
                if rec_str and not totp_str:
                    raise AuthError(401, "INVALID_RECOVERY_KEY", "Invalid recovery key.")
                raise AuthError(401, "INVALID_TOTP", "Valid authenticator code or recovery key is required.")

            data["mfa_secret"] = None
            data["mfa_enabled"] = False
            self._save_store_unlocked(data)
            self._pending_mfa = None
            return {"ok": True, "mfa_enabled": False}

    def recovery_rotate_init(
        self,
        session_token: str | None,
        *,
        password: Any,
        totp_code: Any = None,
    ) -> dict[str, Any]:
        with self._lock:
            now = self._now()
            self._prune_expired_unlocked(now)
            data = self._load_store_unlocked()
            if not data["configured"]:
                raise AuthError(400, "NOT_CONFIGURED", "Authentication is not configured.")
            if data["enabled"] and self._validate_session_unlocked(session_token, now) is None:
                raise AuthError(401, "AUTH_REQUIRED", "Authentication required.")
            if not verify_secret(str(password or ""), data["password_hash"]):
                raise AuthError(401, "INVALID_CREDENTIALS", "Invalid password.")
            self._verify_mfa_if_enabled(data, totp_code, now)

            rotate_token = secrets.token_urlsafe(24)
            recovery_key = generate_recovery_key()
            self._pending_rotate[rotate_token] = {
                "recovery_key": recovery_key,
                "expires_at": now + PENDING_TOKEN_TTL_SECONDS,
            }
            return {
                "rotate_token": rotate_token,
                "recovery_key": recovery_key,
            }

    def recovery_rotate_confirm(
        self,
        session_token: str | None,
        *,
        rotate_token: Any,
        recovery_confirm: Any,
    ) -> dict[str, Any]:
        with self._lock:
            now = self._now()
            self._prune_expired_unlocked(now)
            data = self._load_store_unlocked()
            if not data["configured"]:
                raise AuthError(400, "NOT_CONFIGURED", "Authentication is not configured.")
            if data["enabled"] and self._validate_session_unlocked(session_token, now) is None:
                raise AuthError(401, "AUTH_REQUIRED", "Authentication required.")

            tok = str(rotate_token or "")
            pending = self._pending_rotate.get(tok)
            if not pending or now > pending["expires_at"]:
                self._pending_rotate.pop(tok, None)
                raise AuthError(400, "INVALID_TOKEN", "Rotation session expired or invalid.")
            if not verify_recovery_confirmation(str(recovery_confirm or ""), pending["recovery_key"]):
                raise AuthError(
                    400,
                    "RECOVERY_CONFIRM_MISMATCH",
                    "Recovery key confirmation does not match.",
                )

            del self._pending_rotate[tok]
            data["recovery_hash"] = hash_secret(normalize_recovery_key(pending["recovery_key"]))
            data["recovery_created_at"] = _iso_utc_now(now)
            self._save_store_unlocked(data)
            return {"ok": True}

    def recover_init(
        self,
        client_ip: str,
        *,
        username: Any,
        recovery_key: Any,
    ) -> dict[str, Any]:
        with self._lock:
            now = self._now()
            self._prune_expired_unlocked(now)
            self._check_rate_limit_unlocked(client_ip, now)

            data = self._load_store_unlocked()
            if not data["configured"] or not data["recovery_hash"]:
                raise AuthError(400, "NOT_CONFIGURED", "Authentication is not configured.")

            supplied_user = str(username or "").strip()
            norm_key = normalize_recovery_key(str(recovery_key or ""))
            user_ok = hmac.compare_digest(supplied_user, data["username"])
            key_ok = bool(norm_key) and verify_secret(norm_key, data["recovery_hash"])
            if not (user_ok and key_ok):
                self._record_failure_unlocked(client_ip, now)
                raise AuthError(401, "INVALID_RECOVERY_KEY", "Invalid username or recovery key.")

            self._clear_rate_limit_unlocked(client_ip)
            recover_token = secrets.token_urlsafe(24)
            new_recovery_key = generate_recovery_key()
            self._pending_recover[recover_token] = {
                "new_recovery_key": new_recovery_key,
                "expires_at": now + PENDING_TOKEN_TTL_SECONDS,
            }
            return {
                "recover_token": recover_token,
                "new_recovery_key": new_recovery_key,
                "mfa_was_enabled": bool(data["mfa_enabled"]),
            }

    def recover_complete(
        self,
        client_ip: str,
        *,
        recover_token: Any,
        new_password: Any,
        new_recovery_confirm: Any,
        disable_mfa: Any = False,
    ) -> tuple[dict[str, Any], str]:
        with self._lock:
            now = self._now()
            self._prune_expired_unlocked(now)
            self._check_rate_limit_unlocked(client_ip, now)

            data = self._load_store_unlocked()
            if not data["configured"]:
                raise AuthError(400, "NOT_CONFIGURED", "Authentication is not configured.")

            tok = str(recover_token or "")
            pending = self._pending_recover.get(tok)
            if not pending or now > pending["expires_at"]:
                self._pending_recover.pop(tok, None)
                self._record_failure_unlocked(client_ip, now)
                raise AuthError(400, "INVALID_TOKEN", "Recovery session expired or invalid.")

            clean_new_pass = self._validate_password(new_password, field_name="New password")
            if not verify_recovery_confirmation(str(new_recovery_confirm or ""), pending["new_recovery_key"]):
                raise AuthError(
                    400,
                    "RECOVERY_CONFIRM_MISMATCH",
                    "New recovery key confirmation does not match.",
                )

            del self._pending_recover[tok]
            data["password_hash"] = hash_secret(clean_new_pass)
            data["recovery_hash"] = hash_secret(normalize_recovery_key(pending["new_recovery_key"]))
            data["recovery_created_at"] = _iso_utc_now(now)
            if bool(disable_mfa):
                data["mfa_enabled"] = False
                data["mfa_secret"] = None
            self._save_store_unlocked(data)

            self._sessions.clear()
            self._pending_mfa = None
            self._clear_rate_limit_unlocked(client_ip)
            sid = self._create_session_unlocked(data["username"], now)
            return {
                "ok": True,
                "username": data["username"],
                "mfa_enabled": bool(data["mfa_enabled"]),
            }, format_session_cookie(sid)
