#!/usr/bin/env python3
"""
Copy and programmatically Gaussian-blur privacy-sensitive regions (real card UIDs,
decimal card numbers, device serials) into docs/screenshots/ (zh) or docs/screenshots/en/ (en).
"""

from __future__ import annotations

import argparse
import pathlib
import shutil
from PIL import Image, ImageFilter

ROOT = pathlib.Path(__file__).resolve().parent.parent
BASE_OUT_DIR = ROOT / "docs" / "screenshots"

# Filename suffix -> (output filename, list of normalized (x0, y0, x1, y1) blur boxes)
ZH_MANIFEST = {
    "01_desktop_console.png": (
        "01-desktop-console.png",
        [(0.486, 0.122, 0.592, 0.160)],
    ),
    "02_desktop_3d_guide.png": (
        "02-desktop-3d-guide.png",
        [(0.486, 0.122, 0.592, 0.160)],
    ),
    "03_desktop_scan_empty.png": (
        "03-desktop-scan-empty.png",
        [(0.486, 0.122, 0.592, 0.160)],
    ),
    "04_desktop_complete_card.png": ("04-desktop-complete-card.png", []),
    "05_desktop_complete_logs.png": ("05-desktop-complete-logs.png", []),
    "06_desktop_xray_anatomy.png": (
        "06-desktop-xray-anatomy.png",
        [
            (0.200, 0.136, 0.286, 0.178),
            (0.446, 0.408, 0.630, 0.448),
        ],
    ),
    "07_desktop_write_card.png": ("07-desktop-write-card.png", []),
    "08_desktop_settings_polling.png": ("08-desktop-settings-polling.png", []),
    "09_mobile_wallet.png": ("09-mobile-wallet.png", []),
    "10_mobile_scan.png": (
        "10-mobile-scan.png",
        [(0.075, 0.096, 0.365, 0.125)],
    ),
    "11_mobile_complete_sheet.png": ("11-mobile-complete-sheet.png", []),
    "12_mobile_device_ble.png": ("12-mobile-device-ble.png", []),
}

EN_MANIFEST = {
    "01_desktop_console.png": (
        "01-desktop-console.png",
        [(0.486, 0.122, 0.592, 0.160)],
    ),
    "02_desktop_3d_guide.png": (
        "02-desktop-3d-guide.png",
        [(0.486, 0.122, 0.592, 0.160)],
    ),
    "03_desktop_scan_empty.png": (
        "03-desktop-scan-empty.png",
        [(0.486, 0.122, 0.592, 0.160)],
    ),
    "04_desktop_complete_card.png": ("04-desktop-complete-card.png", []),
    "05_desktop_complete_logs.png": ("05-desktop-complete-logs.png", []),
    "06_desktop_xray_anatomy.png": (
        "06-desktop-xray-anatomy.png",
        [
            (0.198, 0.145, 0.305, 0.180),
            (0.452, 0.440, 0.650, 0.478),
        ],
    ),
    "07_desktop_write_card.png": ("07-desktop-write-card.png", []),
    "08_desktop_settings_polling.png": ("08-desktop-settings-polling.png", []),
    "09_mobile_wallet.png": ("09-mobile-wallet.png", []),
    "10_mobile_scan.png": (
        "10-mobile-scan.png",
        [(0.072, 0.096, 0.360, 0.125)],
    ),
    "11_mobile_complete_sheet.png": ("11-mobile-complete-sheet.png", []),
    "12_mobile_device_ble.png": (
        "12-mobile-device-ble.png",
        [(0.072, 0.096, 0.360, 0.125)],
    ),
    "13_desktop_tarnfw_showcase.png": ("13-desktop-tarnfw-showcase.png", []),
    "14_mobile_tarnfw_showcase.png": ("14-mobile-tarnfw-showcase.png", []),
}


def redact_image(src: pathlib.Path, dst: pathlib.Path, boxes: list[tuple[float, float, float, float]]) -> None:
    if not boxes:
        shutil.copyfile(src, dst)
        return
    with Image.open(src) as im:
        w, h = im.size
        out = im.copy()
        for x0f, y0f, x1f, y1f in boxes:
            box = (int(round(w * x0f)), int(round(h * y0f)), int(round(w * x1f)), int(round(h * y1f)))
            crop = out.crop(box).filter(ImageFilter.GaussianBlur(radius=9))
            out.paste(crop, box)
        out.save(dst, format="PNG", optimize=True)


def main() -> int:
    parser = argparse.ArgumentParser(description="Redact & export manual screenshots")
    parser.add_argument("--src-dir", required=True, help="Directory holding raw screenshots")
    parser.add_argument("--lang", choices=("zh", "en"), default="zh", help="Target locale screenshot set")
    args = parser.parse_args()

    src_dir = pathlib.Path(args.src_dir)
    manifest = EN_MANIFEST if args.lang == "en" else ZH_MANIFEST
    out_dir = BASE_OUT_DIR / "en" if args.lang == "en" else BASE_OUT_DIR
    rel_out = "docs/screenshots/en" if args.lang == "en" else "docs/screenshots"

    out_dir.mkdir(parents=True, exist_ok=True)
    for suffix, (dst_name, boxes) in manifest.items():
        matches = sorted(src_dir.glob(f"*{suffix}"))
        if not matches:
            raise FileNotFoundError(f"Missing raw screenshot matching *{suffix} in {src_dir}")
        src_path = matches[-1]
        redact_image(src_path, out_dir / dst_name, boxes)
        print(f"exported {rel_out}/{dst_name} <- {src_path.name} (blurred boxes: {len(boxes)})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
