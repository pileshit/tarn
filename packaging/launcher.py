#!/usr/bin/env python3
"""
Cross-platform zero-dependency launcher for Tarn (Norn Lab).

Used as the PyInstaller entry point for standalone macOS (.app) and Windows (.exe)
distributions, and also runnable directly from the repository with Python 3 stdlib.

Responsibilities:
- Resolves read-only bundled assets (`studio/web`, optional `studio/bin`) in both
  frozen PyInstaller (`sys._MEIPASS`) and source-tree layouts.
- Stores persistent user state (`card-styles.json`, `known-cards.json`,
  `.studio-auth.json`, `backups/`) in a writable per-user application data folder
  when running as a frozen binary so data survives restarts/upgrades.
- On Windows, wires `studio/serial_win.py` (pure-stdlib ctypes kernel32 + winreg)
  into `studio/server.py` with zero `pyserial` dependency.
- Supports `--reset-auth` to clear local access credentials while leaving all card
  data and backups untouched.
- Auto-opens the default browser to `http://127.0.0.1:<port>` once the HTTP server
  is ready (unless `--no-browser` is passed).
"""

from __future__ import annotations

import argparse
import http.server
import os
import pathlib
import socket
import sys
import threading
import time
import types
import webbrowser


def _is_frozen() -> bool:
    return bool(getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"))


def _bundle_root() -> pathlib.Path:
    if _is_frozen():
        return pathlib.Path(sys._MEIPASS)  # type: ignore[attr-defined]
    return pathlib.Path(__file__).resolve().parent.parent


def _default_data_dir() -> pathlib.Path:
    if not _is_frozen():
        return _bundle_root() / "studio"
    if sys.platform == "win32":
        base = os.environ.get("LOCALAPPDATA")
        if base:
            return pathlib.Path(base) / "Tarn"
        return pathlib.Path.home() / "AppData" / "Local" / "Tarn"
    if sys.platform == "darwin":
        return pathlib.Path.home() / "Library" / "Application Support" / "Tarn"
    xdg = os.environ.get("XDG_DATA_HOME")
    if xdg:
        return pathlib.Path(xdg) / "tarn"
    return pathlib.Path.home() / ".local" / "share" / "tarn"


def _ensure_studio_on_path() -> pathlib.Path:
    root = _bundle_root()
    studio_dir = root / "studio"
    for p in (str(studio_dir), str(root)):
        if p not in sys.path:
            sys.path.insert(0, p)
    return studio_dir


def _install_win32_termios_stub_if_needed() -> None:
    """Allow unpatched POSIX `import termios` in studio/server.py on Windows.

    Immediately after importing `server`, we replace its transport layer with
    `serial_win.install_into_server_module(server)` so termios is never called.
    """
    if sys.platform == "win32" and "termios" not in sys.modules:
        stub = types.ModuleType("termios")
        sys.modules["termios"] = stub


def _configure_auth_store_path(auth_mod, server_mod, auth_store_path: pathlib.Path) -> None:
    if auth_mod is not None:
        auth_mod.DEFAULT_AUTH_STORE_PATH = auth_store_path
    for attr in ("AUTH", "AUTH_MANAGER", "auth_manager"):
        mgr = getattr(server_mod, attr, None)
        if mgr is not None and hasattr(mgr, "store_path"):
            mgr.store_path = auth_store_path


def _reset_local_auth(auth_mod, auth_store_path: pathlib.Path) -> int:
    removed = False
    if auth_mod is not None and hasattr(auth_mod, "reset_auth_store"):
        removed = bool(auth_mod.reset_auth_store(auth_store_path))
    elif auth_store_path.exists():
        auth_store_path.unlink()
        removed = True

    if removed:
        print(f"[Tarn] Local auth reset: removed {auth_store_path}", flush=True)
    else:
        print(f"[Tarn] Local auth already disabled ({auth_store_path} not present).", flush=True)
    print("[Tarn] Hardware card slots, styles, and backups were not modified.", flush=True)
    return 0


def _port_is_open(host: str, port: int, timeout: float = 0.25) -> bool:
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


def _open_browser_when_ready(host: str, port: int, url: str) -> None:
    deadline = time.monotonic() + 10.0
    while time.monotonic() < deadline:
        if _port_is_open(host, port, timeout=0.2):
            break
        time.sleep(0.1)
    try:
        webbrowser.open(url, new=2)
    except Exception:
        pass


def main(argv: list[str] | None = None) -> int:
    default_port = int(os.environ.get("TARN_PORT") or os.environ.get("CHAMELEON_STUDIO_PORT") or "8765")
    parser = argparse.ArgumentParser(description="Tarn (Norn Lab) standalone launcher")
    parser.add_argument("--host", default="127.0.0.1", help="Bind address (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=default_port, help=f"HTTP port (default: {default_port})")
    parser.add_argument("--no-browser", action="store_true", help="Do not auto-open the web browser")
    parser.add_argument("--reset-auth", action="store_true", help="Reset local password/MFA lock without touching card data")
    parser.add_argument("--data-dir", default="", help="Override persistent user data directory")
    args = parser.parse_args(argv)

    studio_bundle_dir = _ensure_studio_on_path()
    data_dir = pathlib.Path(args.data_dir).expanduser().resolve() if args.data_dir else _default_data_dir()
    data_dir.mkdir(parents=True, exist_ok=True)
    auth_store_path = data_dir / ".studio-auth.json"

    try:
        import auth as auth_mod  # type: ignore[import-not-found]
    except ImportError:
        auth_mod = None

    if args.reset_auth:
        return _reset_local_auth(auth_mod, auth_store_path)

    _install_win32_termios_stub_if_needed()

    import server as server_mod  # type: ignore[import-not-found]

    if sys.platform == "win32":
        import serial_win  # type: ignore[import-not-found]
        serial_win.install_into_server_module(server_mod)

    # Point read-only static web assets & optional solvers to bundle path
    server_mod.WEB_DIR = studio_bundle_dir / "web"
    server_mod.BIN_DIR = studio_bundle_dir / "bin"

    # Point persistent user files to writable data directory (when frozen or --data-dir set)
    if _is_frozen() or args.data_dir:
        backups_dir = data_dir / "backups"
        backups_dir.mkdir(parents=True, exist_ok=True)
        server_mod.STYLES_PATH = data_dir / "card-styles.json"
        server_mod.KNOWN_CARDS_PATH = data_dir / "known-cards.json"
        server_mod.BACKUPS_DIR = backups_dir
        server_mod.DIST_DIR = data_dir / "dist"
        _configure_auth_store_path(auth_mod, server_mod, auth_store_path)

    url = f"http://{args.host}:{args.port}"

    # If another Tarn instance is already listening on this port, open browser and exit cleanly.
    if _port_is_open(args.host, args.port, timeout=0.2):
        print(f"Tarn (Norn Lab) is already running at {url}", flush=True)
        if not args.no_browser:
            webbrowser.open(url, new=2)
        return 0

    httpd = http.server.ThreadingHTTPServer((args.host, args.port), server_mod.StudioHandler)
    print(f"Tarn (Norn Lab) listening on {url}", flush=True)
    print(f"Data directory: {data_dir}", flush=True)
    print("Press Ctrl+C (or close this window) to stop.", flush=True)

    if not args.no_browser:
        threading.Thread(
            target=_open_browser_when_ready,
            args=(args.host, args.port, url),
            daemon=True,
        ).start()

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down Tarn...", flush=True)
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
