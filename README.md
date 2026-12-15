# Tarn · Norn Lab (`TarnFW`)

> Precision instrument console, **TarnFW** enhanced dual-band firmware (`v2.3.0-ux5.1` release baseline), zero-dependency Desktop Console (macOS / Windows / Linux), and pure-static **Web BLE / Web Serial + WebAssembly** pocket app (Chrome / Edge / iPhone **Bluefy**) for **ChameleonUltra** and **ChameleonLite** — part of the **Norn Lab** hardware & privacy ecosystem (`Tarn` · `ASKOS` · `Tyrfing` · `NIMO`).

**[简体中文 README](./README.zh-CN.md)** · **[TarnFW Architecture](./docs/TARNFW.en.md)** · **[User Manual (EN)](./docs/USER_MANUAL.en.md)** · **[用户使用手册 (ZH)](./docs/USER_MANUAL.zh-CN.md)** · **[Deployment & Packaging Guide](./docs/DEPLOYMENT.en.md)**

---

## Interface Gallery & System Architecture

![Desktop Console — Interactive 3D Hardware Twin, Telemetry & 8-Slot Dock](./docs/screenshots/en/01-desktop-console.png)

<p>
  <img src="./docs/screenshots/en/02-desktop-3d-guide.png" alt="Interactive 3D Button & Firmware Guide" width="32%" />
  <img src="./docs/screenshots/en/06-desktop-xray-anatomy.png" alt="Sector X-Ray & Access Bits Anatomy" width="32%" />
  <img src="./docs/screenshots/en/13-desktop-tarnfw-showcase.png" alt="TarnFW Firmware Architecture Modal" width="32%" />
</p>

<p>
  <img src="./docs/screenshots/en/09-mobile-wallet.png" alt="Mobile Pocket Wallet" width="24%" />
  <img src="./docs/screenshots/en/11-mobile-complete-sheet.png" alt="Mobile Key Recovery Sheet" width="24%" />
  <img src="./docs/screenshots/en/12-mobile-device-ble.png" alt="Mobile BLE & Polling Controls" width="24%" />
</p>

```mermaid
flowchart LR
    subgraph DESK["Desktop Standalone (Tarn.app / Tarn.exe / ELF)"]
      PY["Pure-Stdlib Bridge (server.py + Win32 serial_win.py)"]
      NAT["Native Multi-Core C Solvers (HardNested / RF08S / Nested)"]
    end

    subgraph WEB["Pure Static Web Edition (HTTPS + iPhone Bluefy / Chrome)"]
      UI["Zero-CDN Frontend + Three.js 3D + i18n"]
      WASM["Web Worker WASM (mf_solvers.wasm)"]
    end

    subgraph HW["ChameleonUltra (nRF52840 · TarnFW v2.3.0-ux5.1)"]
      FR["Decoupled CH_USB / CH_BLE Framing"]
      CMD["1052 Snapshot · 1053 Atomic Scan · 2023/2024 Brick-Guarded Burst"]
      POLL["polling.c Zero-Wear Band-Isolated Auto-Cycle (FDS 0x1002)"]
    end

    PY -->|"USB CDC Serial"| FR
    UI -->|"Web Serial / Web BLE (15-30ms MTU)"| FR
    FR --> CMD
    FR --> POLL
```

*(All UI screenshots are programmatically redacted for UID privacy; see the full 14-image walkthrough in [`USER_MANUAL.en.md`](./docs/USER_MANUAL.en.md).)*

---

## Why TarnFW (`v2.3.0-ux5.1`)?

Beyond stock `v2.3.0`, **TarnFW** ships seven firmware-level engineering upgrades (see full comparison & protocol reference in [**`docs/TARNFW.en.md`**](./docs/TARNFW.en.md)):

- **Dual-Channel USB + BLE Framing (`CH_USB` / `CH_BLE`)**: Independent frame state machines prevent packet corruption when USB & BLE run concurrently.
- **Apple / Bluefy Fast BLE**: `15–30 ms` intervals, dynamic ATT MTU length, and resilient param negotiation so iOS BLE stays fast and stable.
- **1-RTT & Atomic Primitives (`1052` / `1053` / `2023` / `2024`)**: Instant 8-slot snapshot, self-restoring HF→LF atomic scan, and single-auth sector burst read/write with an anti-brick trailer guard.
- **Zero-Wear Auto-Cycle Slot Polling (`1050` / `1051`)**: Band-isolated, RAM-only slot cycling (`300–5000 ms`) that locks on first auth match and stores config cleanly in `FDS 0x1002/0x1` (bootloader untouched, 1-command stock rollback preserved).

---

## Core Capabilities

| Layer | What Was Built | Platform Support |
|---|---|---|
| **Enhanced Firmware (`v2.3.0-ux5.1`)** | Dual-channel independent USB/BLE framing (eliminates BLE collision), iOS/macOS fast BLE intervals (`15–30 ms` + negotiated high MTU), atomic scan (`1053`), 1-RTT snapshot (`1052`), sector burst read/write (`2023`/`2024` with anti-brick trailer guard), auto-cycle slot polling (`1050`/`1051` in RAM, locks on HF auth match), and hold-A Smart Clone. | ChameleonUltra (nRF52840) · Stock rollback preserved |
| **Zero-Dependency Desktop Companion** | Pure Python stdlib HTTP bridge + ctypes Win32 serial (`serial_win.py`, zero `pyserial`), interactive 3D hardware view & button guide, auto-sense card dock, automated multi-stage MIFARE Classic recovery, sector X-Ray anatomy viewer, blank-card writer (`Gen1A` / `CUID` / `T5577`), and optional scrypt + TOTP MFA + Recovery-Key access lock. | macOS (`.app` / `.command`), Windows (`.exe` / `.bat`), Linux (ELF / `.sh` + `udev`) |
| **Pure Static Web & Mobile Edition** | Runs 100% client-side with zero backend uploads. Connects over **Web Bluetooth** (iOS **Bluefy** / Android Chrome / Desktop Chrome) or **Web Serial** (Desktop Chrome / Edge), running C-to-WASM solvers (`30 KB` `mf_solvers.wasm`) inside a Web Worker. | Cloudflare Pages · GitHub Pages · Any static HTTPS server |

---

## Honest Cryptographic Capability Matrix

| Card / Security Profile | Desktop Studio | Web / Bluefy BLE | Technical Notes & Workflow |
|---|---|---|---|
| **MIFARE Classic — Factory / Known Keys** | **Supported** | **Supported** | Built-in fast & extended dictionaries + memory-only custom `.dic`/`.txt` loading + burst sector dump. |
| **MIFARE Classic — Weak / Static PRNG (`0`, `1`)** | **Supported** | **Supported** | `Darkside`, `Nested`, and `StaticNested` run locally in native C or WebAssembly (`mf_solvers.wasm`). |
| **Fudan `FM11RF08S` Backdoor (`PRNG = 0`, 0 known keys)** | **Supported** | **Supported** | Uses firmware commands `2014` + `2015` with $O(N+M)$ `seednt16` bitmap intersection (IACR 2024/1275) when card retains a public backdoor key. |
| **MIFARE Classic EV1 `HardNested` (`PRNG = 2`)** | **Supported** (≥ 1 known key) | **Guided Detection** | Requires ~800 MB RAM + LZMA bitflip tables + multi-core native CPU (`studio/bin/hardnested`). Web/Bluefy safely detects `PRNG=2` and guides users to Desktop USB or Detection Mode. |
| **Full Encrypted M1 (0 known keys, Darkside blocked)** | **Via Reader Detection** | **Via Reader Detection** | Offline card-only cracking cannot break 48-bit Crypto1 without a known key or backdoor. Tap the active slot 2–3× at the target reader with **Detection Mode ON** → `mfkey32` solves the first key offline. |
| **CPU / MIFARE DESFire / HID iCLASS Seos** | **UID Emulation Only** | **UID Emulation Only** | Uses AES-128 / 3DES / SM4 modern cryptography (mathematically uncrackable offline). Only bypassable if the real door reader relies solely on UID without mutual crypto auth. |

---

## Quick Start

### 1. Desktop Standalone (Zero Dependencies)
- **macOS (Apple Silicon / Intel)**: Download `Tarn-*-macos-*.zip`, extract, and open `Tarn.app` — or run `./start-studio.sh` from source.
- **Windows 10/11 (x64)**: Download `Tarn-*-windows-x64.exe` and double-click — or run `packaging\Tarn.bat` with stock Python 3.10+.
- **Linux**: Install `packaging/99-chameleon-ultra.rules` (`sudo udevadm control --reload-rules`), then launch `./packaging/build-linux.sh` or `python3 packaging/launcher.py`.

### 2. Static Web & iPhone Bluefy (Zero Install)
Deploy `./studio/web/` to Cloudflare Pages (`npx wrangler pages deploy studio/web`) or GitHub Pages (`.github/workflows/deploy-github-pages.yml`):
- **Desktop Chrome / Edge**: Click **Connect Device** → choose **USB Serial** or **Bluetooth**.
- **iPhone / iPad**: Open the deployed HTTPS URL inside [**Bluefy**](https://apps.apple.com/app/bluefy-web-ble-browser/id1492822055) → wake ChameleonUltra with button A/B → pair via BLE (default PIN `123456`).

### 3. Flashing TarnFW (`v2.3.0-ux5.1` Baseline, Safe & Reversible)
Firmware packages under `dist/` (`ultra-dfu-app-ux-v5.zip`) only overwrite the nRF52840 application slot — **the bootloader is never touched**, so flashing back to stock (`backups/ultra-dfu-app-v2.3.0-stock.zip`) is always possible. To apply the source patch onto the clean upstream `firmware-repo` submodule, run `./tools/apply_firmware_patch.sh`:
```bash
# Enter DFU bootloader mode on the device, close Tarn first, then run:
python3 tools/dfu_flash.py /dev/cu.usbmodemXXXX dist/ultra-dfu-app-ux-v5.zip
```

---

## Repository Structure

```text
├── README.md / README.zh-CN.md      # Project overview (EN / ZH)
├── LICENSE                          # GNU GPLv3 (aligned with upstream ChameleonUltra)
├── SECURITY.md                      # Zero-telemetry privacy model & disclosure policy
├── docs/
│   ├── USER_MANUAL.en.md            # Illustrated Desktop & Mobile User Manual (EN)
│   ├── USER_MANUAL.zh-CN.md         # 图文并茂全端用户使用手册 (ZH)
│   ├── DEPLOYMENT.en.md             # Cross-platform build, Web deploy & CI/CD guide (EN)
│   ├── DEPLOYMENT.zh-CN.md          # 跨平台打包与全端部署手册 (ZH)
│   └── screenshots/                 # Redacted ZH & EN (screenshots/en/) Desktop/Mobile screenshots
├── studio/
│   ├── server.py                    # Local HTTP API + POSIX USB CDC companion bridge
│   ├── serial_win.py                # Pure-stdlib Win32 ctypes serial & registry discovery
│   ├── card_intel.py                # Dictionaries, MAD/NDEF parser, access-bit decoder
│   ├── auth.py                      # Local password + TOTP MFA + Recovery-Key engine
│   ├── web/                         # Complete Static Web + WASM + Three.js 3D UI
│   ├── tools/                       # Native solver build & C-to-WASM compilation scripts
│   └── tests/                       # Python unit tests (76) & Web/WASM tests
├── packaging/                       # Standalone .app / .exe / ELF / CI release builders
├── dist/                            # Firmware patches (v1–v5.1), DFU zips & SHA256SUMS.txt
├── backups/                         # Stock v2.3.0 rollback DFU image & recovery guide
├── tools/
│   ├── apply_firmware_patch.sh      # Idempotent patcher for clean firmware-repo submodule
│   ├── dfu_flash.py                 # Reliable macOS/cross-platform SLIP USB DFU flasher
│   ├── redact_screenshots.py        # Reproducible privacy blur tool for manual screenshots
│   └── release_audit.py             # Automated secret/UID/serial/cleanliness CI gate
└── firmware-repo/                   # Upstream ChameleonUltra submodule (apply TarnFW patch via tools/)
```

---

## Privacy & Release Verification

Before publishing or cutting a release tag, run the automated gate:
```bash
python3 tools/release_audit.py
node studio/tests/test_web_edition.mjs
python3 -m unittest discover -s studio/tests -v
```

## License & Legal Notice
Licensed under the **GNU General Public License v3.0** ([LICENSE](./LICENSE)). Built for authorized hardware research, personal access-card backup, and security auditing. Users are solely responsible for complying with applicable local laws.
