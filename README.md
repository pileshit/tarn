# Tarn · Norn Lab (`TarnFW`)

**Turning ChameleonUltra from a tinkerer's CLI dongle into a turnstile-ready, zero-install 3D desktop instrument and iPhone Bluefy pocket wallet — by refactoring the nRF52840 firmware, the host bridge, and the pocket UX as one coherent system.**

<p>
  <a href="https://pileshit.github.io/tarn/"><img src="https://img.shields.io/badge/Live_3D_Demo-Try_Now-FF5A1F?style=flat-square" alt="Live 3D Demo" /></a>
  <a href="./dist/ultra-dfu-app-ux-v5.zip"><img src="https://img.shields.io/badge/TarnFW-v2.3.0--ux5.1-111827?style=flat-square" alt="TarnFW v2.3.0-ux5.1" /></a>
  <a href="./studio/tests/"><img src="https://img.shields.io/badge/Tests-79_Python_%2B_Web%2FWASM-15803D?style=flat-square" alt="79 Python + Web/WASM Tests" /></a>
  <img src="https://img.shields.io/badge/pip_deps-0-1D4ED8?style=flat-square" alt="0 pip Dependencies" />
  <img src="https://img.shields.io/badge/WASM_Solver-30_KB-7C3AED?style=flat-square" alt="30 KB WASM" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-GPLv3-64748B?style=flat-square" alt="License GPLv3" /></a>
</p>

**[▶ Try the Live 3D Web Demo (No Hardware Needed)](https://pileshit.github.io/tarn/)** · **[Full MP4 Walkthroughs (v1.0.0 Release)](https://github.com/pileshit/tarn/releases/tag/v1.0.0)** · **[简体中文](./README.zh-CN.md)** · **[TarnFW Whitepaper](./docs/TARNFW.en.md)** · **[User Manual](./docs/USER_MANUAL.en.md)** · **[Deployment Guide](./docs/DEPLOYMENT.en.md)**

---

<p align="center">
  <img src="./docs/media/tarn-desktop-demo.gif" alt="Tarn Desktop 3D Console Demo — Interactive Hardware Twin, 3D Button Guide, TarnFW Architecture, and Settings" width="70%" />
  <img src="./docs/media/tarn-mobile-demo.gif" alt="Tarn Mobile Pocket Wallet Demo — iPhone Bluefy BLE, Slot LEDs, Scan Stage, and Auto-Cycle Polling" width="26%" />
</p>

<p align="center">
  <sub>Recorded straight from the pure-static Demo Mode build — zero backend, zero real UIDs. <a href="https://github.com/pileshit/tarn/releases/tag/v1.0.0">Watch crisp H.264 MP4s in v1.0.0 Releases</a> or <a href="https://pileshit.github.io/tarn/">spin the 3D device yourself</a>.</sub>
</p>

---

## Stock `v2.3.0` vs. Tarn + TarnFW `v5.1` (Measured on Real Hardware)

Benchmarked directly against a physical **ChameleonUltra (`nRF52840`)** and **Proxmark3 Easy 512KB (`Iceman v4.23346`)**:

| Dimension | Stock `v2.3.0` + Typical Host | **Tarn + TarnFW `v2.3.0-ux5.1`** |
|---|---|---|
| **Startup Sync** | `20+` sequential round-trips | **`1 RTT`** (`CMD 1052` packs 8 slots, battery, mode, and detection count) |
| **16-Sector Full Card Read (1024 B)** | Block-by-block polling | **`681 ms`** (`CMD 2023` single-auth burst) + **`64 ms`** slot write (`48/48` data blocks verified) |
| **Reader Nonce → Secret Key (`mfkey32`)** | Manual CLI export + solve | **`2.14 s`** async auto-recovery from `7` PM3 reader nonces (`0.001 s` non-blocking trigger) |
| **Physical Blank Write & Guard** | Block-by-block, trailer-brick risk | **`63/64` blocks verified** (`CMD 2024` + anti-brick trailer guard); non-magic Block 0 guard verified live |
| **iOS / Bluefy Web BLE** | `20–75 ms`, drops on param reject | **`15–30 ms`** + dynamic ATT MTU negotiation; keeps link alive on param rejection |
| **USB + BLE Concurrent Use** | Shared buffer → corrupt frames | Isolated `CH_USB` / `CH_BLE` state machines with origin-routed replies |
| **Daily Turnstile Carry** | Press A/B & guess slot | **RAM-only Auto-Cycle Polling** (verified live in battery mode under continuous `13.56 MHz` field) |
| **Desktop / Mobile Footprint** | Electron / `pip install pyserial` | **`0` pip packages** (pure stdlib + Win32 `ctypes`) · **`30 KB` WASM** in Web Worker |

---

## Why We Rebuilt It From the Silicon Up

Most companion tools slap a new skin on top of stock firmware and call it a day. When we actually carried a ChameleonUltra every day — and tried using it wirelessly from an iPhone — we ran into **failure modes that no amount of frontend polish can fix**.

### 1. Why Host Software Alone Couldn't Fix It
- **USB + BLE collisions**: Stock firmware parsed both transports into a single shared ring buffer. Keeping a desktop connected while peeking on a phone produced corrupt checksums and frozen sessions. **Fix:** isolated `DATA_FRAME_CH_USB` / `DATA_FRAME_CH_BLE` state machines (`dataframe.c/h`).
- **iOS Web BLE drops**: Stock's `on_conn_params_evt()` called `sd_ble_gap_disconnect()` whenever a phone rejected a parameter update, and `20–75 ms` intervals crippled throughput. **Fix:** `15–30 ms` Apple Accessory floor, `1 s` negotiation delay, graceful reject handling, and dynamic `ble_get_nus_max_data_len()` bursts.
- **Stranded reader mode & bricked blanks**: Dropping BLE between switching to reader mode and switching back left the badge deaf at real doors. Writing block 3 (trailer) after an earlier failed data block can permanently lock a test card. **Fix:** firmware-atomic `CMD 1053` scan (always restores Emulator mode) and `CMD 2024` sector burst with an `any_failed` trailer abort guard.
- **Flash-wearing community polling forks**: Several third-party polling forks wrote FDS on every slot rotation, crashed `LPCOMP` on pure-HF slots, and kept spinning after opening the door. **Fix:** `nosave` RAM-only band-isolated cycling (`polling.c/h`), `volatile` IRQ auth-match latch, auto-pause on USB, and isolated **`FDS 0x1002/0x1`** so stock **`0x1001/0x1`** stays untouched.

```mermaid
flowchart LR
    subgraph DESK["Desktop Standalone (Tarn.app / Tarn.exe / ELF)"]
      PY["Zero-Dep Stdlib Bridge (server.py + Win32 serial_win.py)"]
      NAT["Native Multi-Core C Solvers (HardNested / RF08S / Nested)"]
    end

    subgraph WEB["Pure Static Web Edition (GitHub Pages / Cloudflare / iPhone Bluefy)"]
      UI["Zero-CDN Frontend + Three.js 3D + Bilingual i18n"]
      WASM["Web Worker WASM (30 KB mf_solvers.wasm)"]
    end

    subgraph HW["ChameleonUltra (nRF52840 · TarnFW v2.3.0-ux5.1)"]
      FR["Decoupled CH_USB / CH_BLE Framing"]
      CMD["1052 Snapshot · 1053 Atomic Scan · 2023/2024 Brick-Guarded Burst"]
      POLL["polling.c Zero-Wear Band-Isolated Auto-Cycle (FDS 0x1002)"]
    end

    PY -->|"USB CDC Serial"| FR
    UI -->|"Web Serial / Web BLE (15–30 ms MTU)"| FR
    FR --> CMD
    FR --> POLL
```

*(Deep dive, C rationale, and protocol tables: [**`docs/TARNFW.en.md`**](./docs/TARNFW.en.md).)*

### 2. Everyday Convenience by Design
- **Walk up without pulling out your phone**: Battery-mode Auto-Cycle Polling rotates only same-band slots in RAM (`300–5000 ms`), locks immediately on HF auth match, and restores your default slot `2 s` after you walk away.
- **One-hand standalone field controls**: **Hold A (`≥1 s`)** runs Smart Clone with cross-slot key reuse and deduplication; **Hold B (`≥1 s`)** displays an immediate 8-LED color battery gauge.
- **Zero-guesswork desktop & pocket UX**: Interactive 3D hardware twin with flip-to-back antenna inspection and button callout guide, Auto-Sense card dock, visual Sector X-Ray & access-bit decoder, and one-tap **Detection Mode → `mfkey32`** auto-recovery on reconnect.
- **iPhone in your pocket, zero App Store install**: Open the static HTTPS URL in **Bluefy**, tap **Connect via BLE**, and run dumps, scans, slot management, and WASM key recovery 100% locally.

### 3. Zero-Dependency, Zero-Telemetry Craft
- **No Electron bloat, no `pip install`**: `server.py` runs purely on Python stdlib, with `serial_win.py` driving Win32 serial & registry discovery directly via `ctypes` (zero `pyserial`).
- **Offline cryptography only**: Your dumps and keys never touch a server. Custom `.dic`/`.txt` files stay in RAM; the browser edition runs `30 KB` C-to-WASM solvers inside a Web Worker.
- **Optional local lock**: Protect the desktop bridge with `scrypt` password hashing, RFC 6238 TOTP MFA, and one-time recovery keys — resettable via `--reset-auth` without losing card data.

### 4. Hardware-in-the-Loop Red-Teaming Before `v1.0.0`
Before tagging `v1.0.0`, we wired a **Proxmark3 Easy 512KB (`Iceman v4.23346`)** directly against our live ChameleonUltra and caught **3 real-silicon bugs** invisible to synthetic mocks:
1. **`AUTO_RECOVER_GUARD` Lock Deadlock**: `start_auto_recover_logs()` acquired a non-reentrant `threading.Lock` and called `_auto_recover_snapshot()`, deadlocking the local server on first trigger. Fixed with `RLock` + `_auto_recover_snapshot_unlocked()` and a regression test (`2f4bc23`).
2. **Reversed `ATQA` Wire-Order Default**: `import_scanned_card`, API defaults, and frontend fallbacks sent big-endian `"0004"` instead of ChameleonUltra's wire-order `"0400"`, causing PM3 to reject imported slots with `doesn't support standard iso14443-3 anticollision`. Unified to `"0400"` across Python, JS, and tests.
3. **Pure Static-Nonce (`dist=0`) Fast-Fail**: A real fixed-UID card yielding identical `(nt, nt_enc)` pairs caused `staticnested` to spin through 30 futile rounds (~15 s). Added `_StaticZeroDistError` early exit on the first probe so Tarn pivots immediately to Detection Mode + `mfkey32` (`~2 s`).

---

## Honest Cryptographic Capability Matrix

No hype, no magic claims — exact boundaries of what works offline and what does not:

| Card / Security Profile | Desktop Studio | Web / Bluefy BLE | Technical Reality & Workflow |
|---|---|---|---|
| **MIFARE Classic — Factory / Dictionary Keys** | **Supported** | **Supported** | Fast & extended built-in dicts + RAM-only custom `.dic`/`.txt` + `CMD 2023` burst read (`~0.68 s` for 1K). |
| **MIFARE Classic — Weak / Static PRNG (`dist > 0`)** | **Supported** | **Supported** | `Darkside`, `Nested`, and `StaticNested` run locally in native C or `30 KB` WASM. |
| **Pure Static-Nonce (`dist = 0`, identical `nt_enc`)** | **Fast-Fail → Detection** | **Fast-Fail → Detection** | Early-exits on probe 1; tap the real reader 2–3× with Detection Mode ON → `mfkey32` solves in `~2 s`. |
| **Fudan `FM11RF08S` Backdoor (0 known keys)** | **Supported** | **Supported** | `CMD 2014` + `2015` with $O(N+M)$ `seednt16` bitmap intersection (IACR 2024/1275); `~45 ms` fast-skip on non-RF08S cards. |
| **MIFARE Classic EV1 `HardNested` (`PRNG = 2`)** | **Supported** (≥ 1 key) | **Guided Detection** | Requires `~800 MB` RAM + LZMA bitflip tables + multi-core C (`studio/bin/hardnested`); Web guides cleanly to Desktop or Detection Mode. |
| **Full Encrypted M1 (0 keys, Darkside blocked)** | **Via Reader Detection** | **Via Reader Detection** | Offline card-only math cannot brute-force 48-bit Crypto1; capture reader auth nonces → `mfkey32`. |
| **CPU / MIFARE DESFire / HID iCLASS Seos** | **UID Emulation Only** | **UID Emulation Only** | AES-128 / 3DES / SM4 mutual auth is mathematically uncrackable offline. Works only if the reader checks UID alone. |

---

## Interface Gallery

<p>
  <img src="./docs/screenshots/en/02-desktop-3d-guide.png" alt="Interactive 3D Button & Firmware Guide" width="32%" />
  <img src="./docs/screenshots/en/06-desktop-xray-anatomy.png" alt="Sector X-Ray & Access Bits Anatomy" width="32%" />
  <img src="./docs/screenshots/en/13-desktop-tarnfw-showcase.png" alt="TarnFW Firmware Architecture Modal" width="32%" />
</p>

<p>
  <img src="./docs/screenshots/en/09-mobile-wallet.png" alt="Mobile Pocket Wallet" width="24%" />
  <img src="./docs/screenshots/en/11-mobile-complete-sheet.png" alt="Mobile Key Recovery Sheet" width="24%" />
  <img src="./docs/screenshots/en/12-mobile-device-ble.png" alt="Mobile BLE & Polling Controls" width="24%" />
  <img src="./docs/screenshots/en/14-mobile-tarnfw-showcase.png" alt="Mobile TarnFW Architecture View" width="24%" />
</p>

<sub>All screenshots are programmatically redacted for UID privacy. Full 14-image walkthrough: <a href="./docs/USER_MANUAL.en.md">USER_MANUAL.en.md</a>.</sub>

---

## Quick Start (30 Seconds)

### Option 1 — Try It in Your Browser Right Now (No Hardware Required)
Open **[https://pileshit.github.io/tarn/](https://pileshit.github.io/tarn/)** in Chrome, Edge, or iPhone **Bluefy**. It boots straight into interactive 3D Demo Mode, and switches live when you pair a ChameleonUltra over **Web Serial** or **Web Bluetooth**.

### Option 2 — Desktop Standalone (Zero Dependencies)
- **macOS (Apple Silicon / Intel)**: Download `Tarn-1.0.0-macos-arm64.zip` from [Releases](https://github.com/pileshit/tarn/releases/tag/v1.0.0), unzip, open `Tarn.app` — or run `./start-studio.sh`.
- **Windows 10/11 (x64)**: Run `packaging\Tarn.bat` with standard Python 3.10+ (or build standalone `.exe` via `packaging\build-windows.ps1`).
- **Linux**: Install `packaging/99-chameleon-ultra.rules` (`sudo udevadm control --reload-rules`), then run `./packaging/build-linux.sh` or `python3 packaging/launcher.py`.

### Option 3 — Flash TarnFW (`v2.3.0-ux5.1`, Reversible App-Only DFU)
`dist/ultra-dfu-app-ux-v5.zip` only replaces the nRF52840 application image — **the bootloader is never touched**, so [`backups/ultra-dfu-app-v2.3.0-stock.zip`](./backups/ultra-dfu-app-v2.3.0-stock.zip) always rolls back cleanly:
```bash
# Stop Tarn first so serial frames don't collide with DFU, put device in DFU mode, then:
python3 tools/dfu_flash.py /dev/cu.usbmodemXXXX dist/ultra-dfu-app-ux-v5.zip
```
To reproduce the patched firmware tree from the clean upstream `firmware-repo` submodule, run `./tools/apply_firmware_patch.sh`.

---

## Repository Structure

```text
├── README.md / README.zh-CN.md      # Bilingual project overview & benchmarks
├── LICENSE                          # GNU GPLv3 (aligned with upstream ChameleonUltra)
├── SECURITY.md                      # Zero-telemetry privacy model & disclosure policy
├── docs/
│   ├── TARNFW.en.md / .zh-CN.md     # Firmware refactoring whitepaper & protocol spec
│   ├── USER_MANUAL.en.md / .zh-CN.md# Illustrated Desktop & Mobile walkthroughs
│   ├── DEPLOYMENT.en.md / .zh-CN.md # Cross-platform build, Pages & CI/CD guide
│   ├── media/                       # Lightweight README demo GIFs (Desktop & Mobile)
│   └── screenshots/                 # 14 redacted ZH & EN screenshots
├── studio/
│   ├── server.py                    # Pure-stdlib HTTP API + POSIX USB CDC bridge
│   ├── serial_win.py                # Pure-stdlib Win32 ctypes serial & registry discovery
│   ├── card_intel.py                # Dictionaries, MAD/NDEF parser, access-bit decoder
│   ├── auth.py                      # Local scrypt + TOTP MFA + Recovery-Key engine
│   ├── web/                         # Pure-static Web + 30 KB WASM + Three.js 3D UI
│   ├── tools/                       # Native solver build & C-to-WASM compilation scripts
│   └── tests/                       # 79 Python unit/HTTP tests + Web/WASM parity tests
├── packaging/                       # .app / .exe / ELF / Pages / Release CI scripts
├── dist/                            # Firmware patches (v1–v5.1), DFU zips & SHA256SUMS.txt
├── backups/                         # Stock v2.3.0 rollback DFU image
└── tools/                           # apply_firmware_patch.sh, dfu_flash.py, release_audit.py
```

## Verification Gate

```bash
python3 tools/release_audit.py
node studio/tests/test_web_edition.mjs
python3 -m unittest discover -s studio/tests -v
```

Part of the **Norn Lab** open-source hardware series (`Tarn` · `ASKOS` · `Tyrfing` · `NIMO`).

## Hardware Design Tooling

Building your own PCB or AI-assisted hardware project? Consider running deterministic schematic, Gerber, BOM, and DFM sign-off checks before sending boards to fab with [FabLock](https://fablock.io).

## License & Legal Notice
Licensed under **GNU General Public License v3.0** ([LICENSE](./LICENSE)). Built for authorized hardware research, personal access-card backup, and defensive auditing. Users are solely responsible for complying with applicable local laws.
