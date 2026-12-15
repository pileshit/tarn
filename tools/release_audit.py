#!/usr/bin/env python3
"""
Open-source release hygiene & privacy leakage audit for Tarn (Norn Lab).

Checks the repository tree for:
- Real device serials, USB modem IDs, and personal/physical card UIDs or names
- Absolute host filesystem paths or local usernames
- Unrelated internal brand domains or deployment preview URLs
- Secrets, private keys, or API tokens
- Dirty local artifacts (.wrangler, .DS_Store, snapshots, .studio-auth.json, legacy nrfutil)
- Non-portable Homebrew dylib dependencies in studio/bin/* on macOS
- Integrity of firmware dist/SHA256SUMS.txt
"""

from __future__ import annotations

import argparse
import hashlib
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent

SKIP_DIRS = {"firmware-repo", ".git", "__pycache__", "node_modules", "dist-release"}
BINARY_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".zip", ".wasm", ".dylib", ".so", ".dll", ".exe", ".pyc", ".o", ".a", ".pdf"}

FORBIDDEN_PATHS = (
    ".wrangler",
    ".DS_Store",
    "studio/.DS_Store",
    "studio/.studio-auth.json",
    "tools/nrfutil",
)

FORBIDDEN_GLOBS = (
    "backups/slots-snapshot-*.json",
    "build-*",
    ".build-venv-*",
)

CONTENT_RULES = [
    ("device_serial", re.compile(r"CBD72ED" + r"24B171|usbmodem[0-9A-Za-z]{6,}", re.I)),
    ("personal_card", re.compile(r"A3\s*64\s*81\s*DF|02\s*07\s*20\s*AE|274127" + r"3055|芳馨" + r"园", re.I)),
    ("host_path", re.compile(r"/Users/[A-Za-z0-9_.-]+|C:\\\\Users\\\\|隐私" + r"生态")),
    ("unrelated_brand", re.compile(r"\bdt\.gl\b|\bgl\.dt\b|3cc\.pages\.dev", re.I)),
    ("secret_or_token", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----|CF_API_TOKEN\s*=|Bearer\s+[A-Za-z0-9._-]{20,}")),
]


def audit(check_screenshots: bool = True) -> list[str]:
    issues: list[str] = []

    for rel in FORBIDDEN_PATHS:
        if (ROOT / rel).exists():
            issues.append(f"[forbidden-path] {rel} still exists in repo")

    for pat in FORBIDDEN_GLOBS:
        for hit in ROOT.glob(pat):
            issues.append(f"[forbidden-glob] {hit.relative_to(ROOT)} still exists in repo")

    for path in sorted(ROOT.rglob("*")):
        rel = path.relative_to(ROOT)
        if any(part in SKIP_DIRS or part.startswith(".build-venv-") or part.startswith("build-") for part in rel.parts):
            continue
        if rel.as_posix() in {"tools/release_audit.py", "docs/future-casioak-watch-concept.md"}:
            continue
        if path.is_dir() and path.name == "__pycache__":
            issues.append(f"[dirty-cache] {rel}")
            continue
        if not path.is_file():
            continue
        if path.name in {".DS_Store", "Thumbs.db", "temp_nonces.txt"}:
            issues.append(f"[dirty-file] {rel}")
            continue
        if path.suffix.lower() in BINARY_EXTS or path.parent.name == "bin":
            continue
        txt = path.read_text(encoding="utf-8", errors="ignore")
        for rule_name, rx in CONTENT_RULES:
            matches = list(rx.finditer(txt))
            if matches:
                sample = matches[0].group(0)
                issues.append(f"[{rule_name}] {rel}: matched {sample!r} ({len(matches)}x)")

    # Verify studio/card-styles.json has no personal residual needs_data_read state if present
    styles_path = ROOT / "studio" / "card-styles.json"
    if styles_path.exists():
        txt = styles_path.read_text(encoding="utf-8", errors="ignore")
        if "needs_data_read" in txt:
            issues.append("[dirty-state] studio/card-styles.json contains residual needs_data_read flags")

    known_path = ROOT / "studio" / "known-cards.json"
    if known_path.exists() and known_path.read_text(encoding="utf-8").strip() not in {"{}", ""}:
        issues.append("[dirty-state] studio/known-cards.json is not empty {}")

    # On macOS, verify studio/bin/* does not link to non-system Homebrew dylibs
    if sys.platform == "darwin":
        bin_dir = ROOT / "studio" / "bin"
        if bin_dir.exists():
            for exe in sorted(bin_dir.iterdir()):
                if not exe.is_file():
                    continue
                out = subprocess.check_output(["otool", "-L", str(exe)], text=True)
                for line in out.splitlines()[1:]:
                    dep = line.strip().split(" ", 1)[0]
                    if dep.startswith("/opt/homebrew/") or dep.startswith("/usr/local/"):
                        issues.append(f"[non-portable-dylib] {exe.relative_to(ROOT)} depends on {dep}")

    # Verify firmware dist checksums
    sums_file = ROOT / "dist" / "SHA256SUMS.txt"
    if sums_file.exists():
        for line in sums_file.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            m = re.match(r"^([0-9a-fA-F]{64})\s+(.+)$", line)
            if not m:
                issues.append(f"[dist-bad-line] {line}")
                continue
            digest, fname = m.group(1).lower(), m.group(2).strip()
            fpath = ROOT / fname
            if not fpath.exists():
                issues.append(f"[dist-missing] {fname}")
                continue
            actual = hashlib.sha256(fpath.read_bytes()).hexdigest()
            if actual != digest:
                issues.append(f"[dist-sha-mismatch] {fname}")

    if check_screenshots:
        shots_dir = ROOT / "docs" / "screenshots"
        if not shots_dir.exists() or len(list(shots_dir.glob("*.png"))) < 10:
            issues.append("[screenshots] Expected >= 10 redacted journey screenshots under docs/screenshots/")

    return issues


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify open-source release hygiene & privacy")
    parser.add_argument("--skip-screenshots", action="store_true", help="Skip docs/screenshots check")
    args = parser.parse_args()

    issues = audit(check_screenshots=not args.skip_screenshots)
    if issues:
        print("RELEASE AUDIT FAILED:", file=sys.stderr)
        for item in issues:
            print(f"  - {item}", file=sys.stderr)
        return 1
    print("RELEASE AUDIT PASSED (0 privacy leaks, 0 dirty files, checksums & binary portability OK)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
