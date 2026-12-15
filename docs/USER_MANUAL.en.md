# Tarn · Norn Lab User Manual (English)

> This manual walks through every step of using **Tarn** (by **Norn Lab**) with **Chameleon Ultra / Lite** (running **TarnFW** `v2.3.0-ux5.1` enhanced firmware or stock firmware) across Desktop (`USB`) and Mobile (`Web Bluetooth` / iPhone **Bluefy**).

[简体中文用户手册](./USER_MANUAL.zh-CN.md) · [Deployment & Packaging Guide](./DEPLOYMENT.en.md) · [Web Deploy Guide](./web-deploy-guide.md)

---

## Table of Contents

1. [Hardware & Desktop Console Overview](#1-hardware--desktop-console-overview)
2. [Interactive 3D Hardware & Button Guide](#2-interactive-3d-hardware--button-guide)
3. [Auto-Sense & One-Tap Card Scanning (HF / LF)](#3-auto-sense--one-tap-card-scanning-hf--lf)
4. [MIFARE Classic Key Recovery Pipeline](#4-mifare-classic-key-recovery-pipeline)
5. [Offline Detection Mode & Auto `mfkey32` Completion](#5-offline-detection-mode--auto-mfkey32-completion)
6. [Card Checkup & Sector X-Ray Anatomy](#6-card-checkup--sector-x-ray-anatomy)
7. [Writing Blank Cards (Gen1A / CUID / UFUID / T5577)](#7-writing-blank-cards-gen1a--cuid--ufuid--t5577)
8. [Offline Auto-Cycle Polling, Language & Security Settings](#8-offline-auto-cycle-polling-language--security-settings)
9. [Mobile Pocket UI & iPhone Bluefy BLE Workflow](#9-mobile-pocket-ui--iphone-bluefy-ble-workflow)
10. [Local Access Lock, TOTP MFA & Recovery Key](#10-local-access-lock-totp-mfa--recovery-key)

---

## 1. Hardware & Desktop Console Overview

Connect your Chameleon Ultra via USB-C and launch Studio to open the desktop console (designed for `1366×768` and above):

![Desktop Main Console](./screenshots/en/01-desktop-console.png)

The workspace is divided into four areas:

- **Top Bar**: Language switcher (`中 / EN`), connection badge (`USB Ready` / `Web Serial` / `BLE`), and **Settings**.
- **Left 3D Hardware Viewport**: Mirrors the active slot LED (LEDs `1`–`8`) and color in real time. With **Auto-Sense** enabled (top-right pill), placing a physical card on the back RF coil while idle triggers an instant recognition banner indicating whether the card is already saved in a slot or brand new.
- **Telemetry Strip**: Live channel (`CH 01..08`), battery percentage, and link latency.
- **Right Slot Stage & Bottom 8-Slot Dock**: Visualizes the active virtual card, live emulation state, and **Write Blank Card** entry, while the bottom dock manages all 8 hardware slots plus the **+ Add Card** action.

---

## 2. Interactive 3D Hardware & Button Guide

Click **Button Guide** or **Flip Back** under the 3D device to orbit the PCB and inspect interactive hotspots (`Btn A`, `Btn B`, `LEDs`, `RF Coil`, `USB-C`):

![Interactive 3D Button Guide](./screenshots/en/02-desktop-3d-guide.png)

Switch firmware presets (`v4 Custom` / `Stock` / `Lite`) or click **Simulate A / B** to verify physical button mappings:

| Button | Short Press (`<1s`) | Long Press (`>=1s`) |
|---|---|---|
| **Back Left Button A** | Cycle to next enabled slot (`+1`) | **Smart Clone** (custom firmware): scans HF → LF, deduplicates across all 8 slots, reuses known sector keys, and writes to an empty slot or completes a partial slot (Cyan scan → Green ok / Blue duplicate / Yellow partial / Red fail) |
| **Back Right Button B** | Cycle to previous enabled slot (`-1`) | **Battery Gauge**: lights 1–8 LEDs proportionally for 5 seconds (Cyan `>75%` · Green `>50%` · Yellow `>25%` · Red `<=25%`) |

> 💡 Keeping a physical card strapped to the back of your device at all times is safe: without a long-press A command, standby mode and slot polling will never overwrite your existing slots.

---

## 3. Auto-Sense & One-Tap Card Scanning (HF / LF)

Click **+ Add Card** to open the scan wizard and place your physical tag against the rear `RF` antenna:

![Desktop Scan Empty State](./screenshots/en/03-desktop-scan-empty.png)

- **HF (13.56 MHz)**: Detects ISO14443-A cards (MIFARE Classic 1K / 4K / EV1, Ultralight / NTAG), reporting UID, ATQA, SAK, and randomized-UID hints.
- **LF (125 kHz)**: Detects EM410x and HID Prox credentials.
- **Duplicate Protection**: When an already-stored UID is detected, the banner highlights the existing slot and offers quick jump or duplicate save options.

---

## 4. MIFARE Classic Key Recovery Pipeline

If an encrypted MIFARE Classic card still has unrecovered sectors after the initial dictionary pass, open **Recover Keys** to inspect and run the staged recovery pipeline:

![Desktop Key Completion Pipeline](./screenshots/en/04-desktop-complete-card.png)

Supported recovery stages across Desktop and Static Web:

| Recovery Stage | When It Applies | Desktop (Native C Solvers) | Static Web / Bluefy (WASM) |
|---|---|---|---|
| **Dictionary + PRNG Probe** | Default / leaked sector keys | ✅ Supported | ✅ Supported |
| **Darkside** | Legacy weak-PRNG card with zero known keys | ✅ Supported | ✅ Supported (slower over BLE MTU) |
| **FM11RF08S Backdoor** | `FM11RF08S` / newer static-backdoor chips (no known keys + Darkside disabled) | ✅ Native multi-threaded C | ⚠️ WASM supported; desktop USB recommended for speed |
| **Nested / StaticNested** | At least 1 sector Key A or Key B known | ✅ Supported | ✅ Supported |
| **HardNested** | Hardened PRNG (EV1), at least 1 known key | ✅ Multi-core static `liblzma.a` binary | ✅ WASM solver (slower than native multi-core) |
| **Detection Logs (`mfkey32`)** | Fully locked non-Darkside card with zero known keys | ✅ Instant local solve | ✅ Browser WASM solve |

> ⚠️ **Screen Wake Lock**: During long `HardNested` or `FM11RF08S` runs, Studio automatically requests the browser `Screen Wake Lock` API so the phone/laptop does not sleep mid-USB/BLE transaction. If blocked by OS policy, keep the screen awake until completion.

---

## 5. Offline Detection Mode & Auto `mfkey32` Completion

For high-security cards that resist Darkside and offer no known keys, switch the slot to **UID-only + Detection Mode**:

![Desktop Detection Logs mfkey32](./screenshots/en/05-desktop-complete-logs.png)

Workflow:

1. Store the target UID / ATQA / SAK in a slot with **Detection Mode** enabled.
2. Unplug USB and tap the Chameleon against the **real access reader 3–4 times** to collect reader authentication nonces (`nt`, `nr`, `ar`).
3. Reconnect via USB or mobile Bluefy:
   - With **Auto-Complete Detection Keys** enabled in Settings, Studio automatically runs `mfkey32` in RAM once sufficient logs exist and writes recovered keys back into the slot.
   - Or open the **Detection Logs (`mfkey32`)** tab anytime to inspect collected nonces and trigger recovery manually.

---

## 6. Card Checkup & Sector X-Ray Anatomy

Open **Inspect Card / Sector Data** on any HF slot to explore **Overview / ASCII / Decimal / Hex / Anatomy**:

![Desktop Card Checkup & Sector X-Ray](./screenshots/en/06-desktop-xray-anatomy.png)

- **Clonability Verdict**: Top banner classifies whether the card is a UID-only badge (1:1 writable to `CUID`/`UID`) or contains encrypted sectors awaiting recovery.
- **Access Bits Decoder**: Translates Block `0`–`2` and Trailer Block `3` access bits (`C1C2C3`) into readable permissions (including exposed-readable `Key B` warnings). Secret keys are masked by default.
- **Local JSON Field Templates**: Import custom field maps stored strictly in browser `localStorage`—zero server sync.

---

## 7. Writing Blank Cards (Gen1A / CUID / UFUID / T5577)

Once a slot is complete, click **Write Blank Card** to clone onto a physical keyfob, sticker, or card:

![Desktop Write Blank Card](./screenshots/en/07-desktop-write-card.png)

Studio analyzes the source card and recommends compatible blank media:

- **HF (13.56 MHz)**:
  - **CUID (Gen2)**: Most versatile rewritable card; Block `0` is written via standard MIFARE authentication (best for phone stickers and modern anti-firewall readers).
  - **UID (Gen1A)**: Backdoor writable; useful for legacy tools, though detectable by strict readers.
  - **UFUID / FUID**: Lockable / write-once anti-detection blanks.
- **LF (125 kHz)**:
  - **T5577 / EM4305**: Writes EM410x or HID Prox payloads onto T5577 fobs or HF+LF combo stickers.

---

## 8. Offline Auto-Cycle Polling, Language & Security Settings

Click **Settings** in the top bar to open **Device & Security** (`General` / `Security` / `Hardware`):

![Desktop Settings & Auto-Cycle Polling](./screenshots/en/08-desktop-settings-polling.png)

Key controls:

- **Interface Language**: Choose `Follow Browser`, `中文`, or `English`; labels, banners, and diagnostic messages switch immediately.
- **Auto-Cycle Slot Polling (firmware `v4+`)**:
  - When operating on battery near a reader, cycles across enabled slots **within the active RF band only** (HF or LF) at the configured interval (`300ms`–`5s`).
  - Performs switching **in RAM only** (`zero flash wear`) while cycling, **locks immediately** on the first successful authentication (`MF1` / `NTAG PWD_AUTH`), restores the original slot `2s` after leaving the field, and auto-pauses while connected over USB.
- **Auto-Complete Detection Keys**: Automatically solves accumulated `mfkey32` nonces on reconnect.
- **Hardware & DFU Tab (Desktop)**: Inspects serial details and supports firmware upgrade or clean rollback to stock `v2.3.0`.

---

## 9. Mobile Pocket UI & iPhone Bluefy BLE Workflow

The pure Static Web Edition automatically adapts to mobile viewports (`390×844`) with bottom navigation tabs and slide-up sheets—no native app install required:

| Browser / Platform | Transport | Support |
|---|---|---|
| **iPhone / iPad — Bluefy** | Web Bluetooth (`BLE UART`) | ✅ Recommended for iOS (install Bluefy from App Store and open your HTTPS Studio URL) |
| **Android — Chrome / Edge** | Web Bluetooth (`BLE UART`) | ✅ Supported out of the box |
| **macOS / Windows / Linux — Chrome / Edge** | Web Serial (`USB`) + Web Bluetooth (`BLE`) | ✅ Prefer Web Serial for fastest throughput |
| **iPhone Safari** | — | ❌ Apple Safari lacks Web Bluetooth; use **Bluefy** instead |

Mobile user journey across the three tabs (**Wallet / Scan / Device**):

<p>
  <img src="./screenshots/en/09-mobile-wallet.png" alt="Mobile Wallet View" width="24%" />
  <img src="./screenshots/en/10-mobile-scan.png" alt="Mobile Scan View" width="24%" />
  <img src="./screenshots/en/11-mobile-complete-sheet.png" alt="Mobile Key Completion Sheet" width="24%" />
  <img src="./screenshots/en/12-mobile-device-ble.png" alt="Mobile Device & BLE Settings" width="24%" />
</p>

1. **Wallet (`1`)**: Swipe across all 8 hardware slots, tap **Emulate** or **Write Card**, and monitor live battery/link status in the header pill.
2. **Scan (`2`)**: Trigger one-tap HF or LF reads directly over BLE.
3. **Recovery Bottom Sheet (`3`)**: Track Dictionary, Nested, HardNested, FM11RF08S, Darkside, and Detection Log progress on mobile.
4. **Device (`4`)**: Configure Auto-Cycle Polling, Auto-Complete Detection Keys, Language, and Local Access Lock.

---

## 10. Local Access Lock, TOTP MFA & Recovery Key

Protect sensitive card dumps from casual browser or laptop access under **Settings → Security** (Desktop) or **Device → Local Access Lock** (Mobile):

- **100% Local Salted Storage**: Credentials, TOTP secrets, and recovery hashes are stored strictly in salted form on your device (local browser storage or the desktop data directory)—**never transmitted to any remote server**.
- **Optional TOTP MFA**: Bind any RFC 6238 authenticator app (1Password, Bitwarden, Apple Passwords, Google Authenticator) and toggle MFA on or off at any time.
- **One-Time Recovery Key**: Enabling Access Lock generates a single-display plaintext **Recovery Key**. Save it offline immediately. If you forget your password or lose your authenticator:
  - **Web & Desktop**: Use the Recovery Key on the lock screen to verify ownership and reset your password / MFA.
  - **Desktop Standalone Fallback**: Launch the desktop binary or `launcher.py` with `--reset-auth` to clear local lock credentials while leaving hardware slots untouched.

> ℹ️ **Authorized Use Only**: This software and custom firmware are intended strictly for personal card backup, hardware interoperability, and authorized RFID security research.
