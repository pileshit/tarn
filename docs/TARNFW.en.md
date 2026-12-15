# TarnFW Architecture & Engineering Whitepaper (English)

> **TarnFW** (current verified release baseline: **`v2.3.0-ux5.1`**, cumulative source patch [`dist/firmware-ux-v5.patch`](../dist/firmware-ux-v5.patch)) is **Norn Lab**'s custom nRF52840 firmware built atop official [`RfidResearchGroup/ChameleonUltra`](https://github.com/RfidResearchGroup/ChameleonUltra) `v2.3.0`. It targets **concurrent USB + BLE reliability, high-speed iPhone Bluefy BLE, zero-flash-wear slot auto-cycling, standalone offline Smart Clone, and anti-brick sector burst operations**, while keeping settings compatibility and stock rollback intact.

[简体中文白皮书](./TARNFW.zh-CN.md) · [User Manual (EN)](./USER_MANUAL.en.md) · [Deployment & Flashing Guide](./DEPLOYMENT.en.md)

---

## 1. Stock `v2.3.0` vs. `TarnFW` Comparison

| Capability | Stock `v2.3.0` | **TarnFW (`v2.3.0-ux5.1` Baseline)** | Practical Benefit |
|---|---|---|---|
| **USB + BLE Framing** | Shared single global frame buffer | **Decoupled USB / BLE channels** (`DATA_FRAME_CH_USB` / `DATA_FRAME_CH_BLE`) | Eliminates cross-channel packet corruption when USB & BLE overlap |
| **Apple / iPhone Bluefy BLE** | `20–75 ms` conn interval; disconnects on param failure | **`15–30 ms` fast intervals** (Apple minimum), `1s` update delay, resilient on failure, dynamic high-MTU length | Faster BLE dumps & recoveries in Bluefy/macOS with rock-solid stability |
| **Status Sync & Scan RTT** | Multi-round serial polling across slots & states | **`1052` 1-RTT Snapshot** + **`1053` Atomic Scan** | Instant UI sync and guaranteed firmware-side return to Emulator mode |
| **Sector Read/Write** | Single-block round-trips | **`2023` / `2024` Single-Auth Sector Burst** + Trailer Guard | Dramatic speedup over BLE; skips trailer write if any prior block failed |
| **Field Auto-Cycle Polling** | Manual A/B only (naive forks wear Flash) | **`polling.c/h` (`1050` / `1051`)**: Band-isolated, RAM-only (`nosave`), IRQ auth-lock, USB auto-pause | Hands-free gate entry cycling with zero Flash wear |
| **Standalone Button Ops** | Basic slot switching | **Hold-A**: Offline HF→LF Smart Clone (key reuse & dedup)<br>**Hold-B**: 1–8 LED color battery gauge | Field-ready cloning & battery check without phone or PC |
| **Settings & Rollback** | `FDS 0x1001/0x1` | Isolated **`FDS 0x1002/0x1`** record; App-only DFU | Stock `0x1001` struct stays byte-compatible; 1-command rollback to `v2.3.0` |

---

## 2. Seven Original Firmware Designs

### 2.1 Dual-Channel Independent USB/BLE Framing (`dataframe.c/h`)
- Replaces the single shared frame parser with explicit per-transport state machines (`DATA_FRAME_CH_USB` and `DATA_FRAME_CH_BLE`) via `data_frame_receive_ch()`.
- Disconnecting one link resets only that channel (`data_frame_reset_ch()`), and responses return strictly to `data_frame_get_active_channel()`.

### 2.2 Apple / Bluefy-Friendly High-Speed BLE (`ble_main.c/h`)
- Tightens BLE connection intervals from `20–75 ms` to **`15–30 ms`** (Apple Accessory floor) and cuts `FIRST_CONN_PARAMS_UPDATE_DELAY` from `5s` to **`1s`**.
- On `BLE_CONN_PARAMS_EVT_FAILED`, logs a warning and keeps the session alive instead of calling `sd_ble_gap_disconnect()`.
- Exposes `ble_get_nus_max_data_len()` so clients negotiate full ATT MTU throughput dynamically.

### 2.3 Low-RTT Atomic Primitives & Anti-Brick Burst Ops (`app_cmd.c` / `data_cmd.h`)
- **`1052` (`DATA_CMD_GET_STUDIO_SNAPSHOT`)**: Returns active slot, all 8 slot descriptors (UID/ATQA/SAK/type/enabled/names), device mode, battery mV/%, and detection log count in **1 round-trip**.
- **`1053` (`DATA_CMD_ATOMIC_CARD_SCAN`)**: Executes HF→LF probing inside the firmware and deterministically restores `EMULATOR` mode on exit—never stranding the hardware in reader mode on disconnects.
- **`2023` / `2024` (`DATA_CMD_MF1_READ_SECTOR_BLOCKS` / `WRITE_SECTOR_BLOCKS`)**: Single authentication per sector burst read/write, guarded on write by `mf1_sector_trailer_blk()`: if any earlier data block fails, the trailer block is **aborted automatically** (`if (blk == trailer_blk && any_failed) break`) to prevent bricking writable cards with partial trailer updates.

### 2.4 Field-Triggered Slot Auto-Cycling (`rfid/polling.c/h` · `1050` / `1051`)
1. **Strict Same-Band Isolation**: HF reader frames cycle only HF-enabled slots; active LF emulation (`lf_tag_em_is_reader_active()`, reading internal state rather than touching uninitialized `LPCOMP`) cycles only LF-enabled slots.
2. **Zero-Flash-Wear RAM Cycling**: Switches via `nosave` in RAM at **`1000 ms`** default (`300–5000 ms` range), restoring the original slot `2s` after leaving the field.
3. **Auth-Match Latch & USB Pause**: Locks onto the winning slot immediately after successful `MF1` / `NTAG PWD_AUTH` / `ULC` authentication via `volatile` IRQ→main-loop signaling; automatically pauses while USB is plugged in; stores config in an isolated FDS record (**`0x1002/0x1`**) so stock **`0x1001`** settings remain untouched.

### 2.5 Standalone Hold-A Smart Clone & 2.6 Hold-B Battery Gauge (`app_main.c`)
- **Hold A (`>=1s`)**: Offline HF→LF scan, 8-slot UID deduplication, cross-slot key reuse (`smart_dict_add`, decoding access bits via `mf1_decode_access` & exposed Key B via `mf1_trailer_exposes_key_b`), auto-filling empty or partial slots with color LED progress feedback and any-button cancel (`smart_clone_cancelled()`).
- **Hold B (`>=1s`)**: Triggers immediate ADC sample (`ble_battery_sample_now()`) and lights 1–8 LEDs proportionally for 5 seconds (`Cyan >75%` · `Green >50%` · `Yellow >25%` · `Red <=25%`).
- **Deferred Unplug Save (`g_usb_unplug_save_pending`)**: Safely persists dirty slot state after USB unplug without racing CDC shutdown.

### 2.7 Reproducible Source Patching & Safe Rollback
- DFU updates modify **only the application region**—the Nordic bootloader is untouched, guaranteeing 1-command rollback to [`backups/ultra-dfu-app-v2.3.0-stock.zip`](../backups/ultra-dfu-app-v2.3.0-stock.zip).
- The public repository keeps upstream `v2.3.0` cleanly in `firmware-repo/`; run [`./tools/apply_firmware_patch.sh`](../tools/apply_firmware_patch.sh) to apply `dist/firmware-ux-v5.patch` (verified byte-for-byte identical via `diff -rq`).

---

## 3. Custom Protocol Commands & Release Lineage

| Command ID | Symbol | Purpose |
|---|---|---|
| `1050` | `DATA_CMD_GET_POLLING_CONFIG` | Read auto-cycle enabled flag & interval (`[enable u8][interval_ms u16 BE]`) |
| `1051` | `DATA_CMD_SET_POLLING_CONFIG` | Save auto-cycle settings immediately to `FDS 0x1002/0x1` |
| `1052` | `DATA_CMD_GET_STUDIO_SNAPSHOT` | 1-RTT full 8-slot summary + battery + mode + detection log count |
| `1053` | `DATA_CMD_ATOMIC_CARD_SCAN` | Atomic HF→LF scan with guaranteed firmware restoration to Emulator mode |
| `2023` | `DATA_CMD_MF1_READ_SECTOR_BLOCKS` | Single-auth multi-block burst read within a sector |
| `2024` | `DATA_CMD_MF1_WRITE_SECTOR_BLOCKS` | Single-auth multi-block burst write with trailer brick-guard |

- **Lineage**: `v1`/`v2` (transport fixes) → `v3` (Hold-A Smart Clone + Hold-B Battery Gauge) → `v4.2` (Auto-Cycle Polling + isolated `FDS 0x1002`) → **`v5.1` TarnFW baseline** (Dual-Channel USB/BLE + `15–30ms` Apple BLE + `1052`/`1053`/`2023`/`2024`).
