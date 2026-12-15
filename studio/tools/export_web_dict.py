#!/usr/bin/env python3
"""Export sanitized public MIFARE dictionaries from card_intel.py for static web deployment."""

import json
import pathlib
import sys

STUDIO_DIR = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(STUDIO_DIR))

from card_intel import EXTENDED_PUBLIC_KEYS, FAST_PUBLIC_KEYS  # noqa: E402


def main():
    out_path = STUDIO_DIR / "web" / "dictionaries.json"
    payload = {
        "fast": list(FAST_PUBLIC_KEYS),
        "extended": list(EXTENDED_PUBLIC_KEYS),
    }
    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Exported {len(FAST_PUBLIC_KEYS)} fast + {len(EXTENDED_PUBLIC_KEYS)} extended public keys -> {out_path}")


if __name__ == "__main__":
    main()
