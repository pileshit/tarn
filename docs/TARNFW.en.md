# TarnFW Engineering Whitepaper: Why We Refactored Stock `v2.3.0`

> **TarnFW** (current verified baseline: **`v2.3.0-ux5.1`**, cumulative source patch [`dist/firmware-ux-v5.patch`](../dist/firmware-ux-v5.patch)) is **Norn Lab**'s custom nRF52840 firmware built atop official [`RfidResearchGroup/ChameleonUltra`](https://github.com/RfidResearchGroup/ChameleonUltra) `v2.3.0`.  
> **This whitepaper answers one core question**: since official firmware and desktop apps already exist, **why modify the firmware layer—and what exact failure modes can only be solved cleanly inside the microcontroller?**

[简体中文设计白皮书](./TARNFW.zh-CN.md) · [User Manual (EN)](./USER_MANUAL.en.md) · [Deployment & Flashing Guide](./DEPLOYMENT.en.md)

---

## 1. Motivation: Where Official Stock `v2.3.0` Falls Short

Chameleon Ultra's hardware is solid (`nRF52840` + `8` dual-band slots), yet daily real-world usage and zero-install **Web Bluetooth (especially iPhone Bluefy)** hit three friction walls that host-side software alone cannot fix:

1. **Slow wireless throughput, unexpected drops, and USB/BLE collisions**: Stock firmware assumes one exclusive host session at a time. When desktop USB and mobile BLE overlap—or when mobile Web BLE incurs round-trip overhead—`20–75 ms` intervals, shared frame buffers, and 20+ sequential status queries create lag and disconnects.
2. **Multi-card commuting still requires button guessing, and field use requires a phone/PC**: Carrying 8 badges only helps if you do not have to press A/B in front of a turnstile. Meanwhile, naive community auto-polling forks wear down Flash on every cycle, crash `LPCOMP`, and jump blindly across HF/LF bands.
3. **Mid-scan disconnects strand reader mode, and partial sector writes risk bricking blanks**: Dropping BLE while in reader mode can leave the unit deaf to access readers; block-by-block writes that touch a sector trailer after a failed data block can permanently lock a test card.

**TarnFW's rule**: fix timing-critical, interrupt-safe, and link-resilience failures directly in firmware; isolate all custom FDS config from stock `0x1001`; leave the Nordic bootloader untouched so rolling back to stock `v2.3.0` is always 1 command away.

---

## 2. Six Design Decisions & Why Each One Matters

### 1. Decoupled Dual-Channel USB / BLE Framing (`dataframe.c/h`)
- **Real-world failure**: Keeping USB plugged in while pairing/inspecting over mobile BLE caused checksum errors, dropped frames, or frozen sessions requiring replugging.
- **Why host software cannot fix it**: PC and phone send frames independently with no mutual coordination, while stock firmware parsed both transports into a single shared ring buffer.
- **How TarnFW solves it**: Splits frame parsing into isolated `DATA_FRAME_CH_USB` and `DATA_FRAME_CH_BLE` state machines (`data_frame_receive_ch()`). Disconnecting one link resets only that channel (`data_frame_reset_ch()`), and replies route strictly back via `data_frame_get_active_channel()`.

```mermaid
flowchart LR
    USB["Desktop USB CDC"] -->|"data_frame_receive_ch(CH_USB)"| P_USB["USB Frame Parser"]
    BLE["Mobile Bluefy BLE NUS"] -->|"data_frame_receive_ch(CH_BLE)"| P_BLE["BLE Frame Parser"]
    P_USB -->|"Unplug resets USB buffer only"| CMD["app_cmd Dispatcher"]
    P_BLE -->|"Disconnect resets BLE buffer only"| CMD
    CMD -->|"Reply via active_channel"| TX{"Route Response"}
    TX -->|CH_USB| USB_OUT["USB CDC TX"]
    TX -->|CH_BLE| BLE_OUT["BLE NUS TX"]
```

### 2. Apple & Bluefy-Friendly Fast BLE (`ble_main.c/h`)
- **Real-world failure**: Over iOS Bluefy or macOS Web Bluetooth, dumps and key recoveries ran noticeably slower than USB and occasionally dropped right after connecting.
- **Why host tweaks cannot fix it**: Connection intervals and ATT MTU negotiation are governed by the peripheral (`nRF52840`). Stock's `20–75 ms` intervals add round-trip tax, `5s` update delay stalls initial bursts, and stock's `on_conn_params_evt()` calls `sd_ble_gap_disconnect()` whenever a phone rejects a parameter update.
- **How TarnFW solves it**: Tightens intervals to **`15–30 ms`** (Apple Accessory floor, keeping `MAX >= MIN + 15 ms`), cuts first-update delay to **`1s`**, keeps the connection alive on parameter rejection instead of disconnecting, and exposes `ble_get_nus_max_data_len()` so clients saturate the negotiated ATT MTU dynamically.

### 3. `1052` 1-RTT Snapshot, `1053` Atomic Scan & `2023/2024` Brick-Guarded Burst (`app_cmd.c` / `data_cmd.h`)
Designed specifically for high-latency wireless links that can sleep or move out of range mid-operation:

| Pain Point | Why Stock Host-Driven Flows Break | How TarnFW Primitives Solve It |
|---|---|---|
| **Slow multi-RTT startup sync** | Host issues 20+ sequential commands for battery, mode, active slot, and per-slot UID/ATQA/SAK/names | **`1052` (`DATA_CMD_GET_STUDIO_SNAPSHOT`)**: Packs all 8 slots, battery, mode, and detection count into **1 round-trip**. |
| **Stuck in Reader mode after a drop** | Host toggles Reader → scans → toggles Emulator; losing BLE before step 3 leaves the badge silent at doors | **`1053` (`DATA_CMD_ATOMIC_CARD_SCAN`)**: Runs Reader → HF 14A / LF scan → **mandatory Emulator restore** atomically inside firmware. |
| **Slow sector writes & trailer bricks** | Per-block round-trips bottleneck BLE; writing block 3 (trailer) after an earlier block failure can lock the card | **`2023` / `2024` Burst + Anti-Brick Guard**: Single auth per sector; write tracks `any_failed` and **aborts the `mf1_sector_trailer_blk()` write** if any earlier data block fails, alongside `mf1_decode_access()` checks. |

```mermaid
sequenceDiagram
    participant H as Host / Bluefy
    participant F as TarnFW nRF52840
    participant C as Card / Blank

    H->>F: CMD 1052 (1-RTT Snapshot)
    F-->>H: 8 Slots + Battery + Mode + Detection Count

    H->>F: CMD 1053 (Atomic Scan)
    F->>C: Reader mode -> Probe HF 14A then LF
    F-->>F: Force restore EMULATOR mode even if link drops
    F-->>H: Scan result

    H->>F: CMD 2024 (Burst Write Sector)
    F->>C: Single hardware auth -> Write Data Blocks 0..N-1
    alt Any prior data block failed
        F-->>F: Abort Trailer write (anti-brick guard)
    else All data blocks succeeded
        F->>C: Verify access bits & write Trailer block
    end
    F-->>H: Per-block status
```

### 4. Field-Triggered Slot Auto-Cycling (`rfid/polling.c/h` · `1050` / `1051`)
- **Real-world failure**: Pressing A/B while holding groceries defeats an 8-slot keychain—yet naive community polling forks suffer 4 hardware bugs we audited directly in C:
  1. **Still spins after opening the door** → TarnFW latches onto HF auth success (`MF1` / `NTAG PWD_AUTH` / `Ultralight-C`) via a `volatile` IRQ→main-loop flag and **locks the winning slot immediately** (restoring the original slot `2s` after leaving the field). *(Note: LF 125 kHz has no reader ACK physically observable by the tag, so LF sessions cycle honestly until the reader leaves.)*
  2. **Wears out Flash at turnstiles** → Naive forks write FDS on every rotation. TarnFW adds **`nosave` RAM-only switching** (`zero Flash wear`), defaulting to `1000 ms` (`300–5000 ms` configurable).
  3. **Cross-band locks & `LPCOMP` hard resets** → Enabling `LPCOMP` blindly on pure-HF slots triggers an `INVALID_STATE` assertion reboot. TarnFW locks cycling strictly to the reader's active band and reads `lf_tag_em_is_reader_active()` without touching `LPCOMP`.
  4. **Settings corruption & USB contention** → TarnFW auto-pauses polling while USB is connected and isolates config in **`FDS 0x1002/0x1`** so official **`0x1001/0x1`** stays 100% compatible with stock apps.

```mermaid
flowchart TD
    CFG["FDS 0x1002 / 0x1 (Isolated from stock 0x1001)"] --> POLL["polling_process Main Loop"]
    POLL --> USB{"USB Connected?"}
    USB -->|Yes| PAUSE["Auto-Pause (Zero Host Conflict)"]
    USB -->|No| FIELD{"Reader Field Active?"}
    FIELD -->|"HF 14A Frames"| HF["Cycle HF Slots Only (RAM nosave)"]
    FIELD -->|"LF Tag Em Active (No LPCOMP)"| LF["Cycle LF Slots Only (RAM nosave)"]
    HF --> AUTH{"MF1 / NTAG Auth Match?"}
    AUTH -->|Yes| LOCK["IRQ Volatile Latch -> Lock Slot Immediately"]
    AUTH -->|No| HF
    LOCK --> LEAVE["2s Off-Field -> Restore Original Slot"]
    LF --> LEAVE
```

### 5. Standalone Field Ergonomics & Safe Unplug Persist (`app_main.c`)
- **Real-world failure**: Copying a simple badge or checking exact battery percentage shouldn't require pulling out a phone, and hot-unplugging USB must not drop unsaved changes.
- **How TarnFW solves it**:
  - **Hold A (`>=1s`) Smart Clone**: Offline HF→LF scan, cross-slot key reuse (`smart_dict_add` + `mf1_trailer_exposes_key_b()`), deduplication, and empty/partial slot auto-fill with clear LED progress/status and any-button cancel (`smart_clone_cancelled()`).
  - **Hold B (`>=1s`) Battery Gauge**: Immediate ADC sample (`ble_battery_sample_now()`) across 1–8 color LEDs (`Cyan >75%`, `Green >50%`, `Yellow >25%`, `Red <=25%`).
  - **Deferred USB-Unplug Save (`g_usb_unplug_save_pending`)**: Safely persists pending slot state cleanly once USB unplug settles.

### 6. Risk-Free Reversibility & Transparent Patching
- **Why App-only DFU + byte-verified patch**: Custom firmware only earns trust when rollback is effortless and every delta is inspectable. All `dist/*.zip` DFUs leave the Nordic bootloader untouched (`1-command` rollback to [`backups/ultra-dfu-app-v2.3.0-stock.zip`](../backups/ultra-dfu-app-v2.3.0-stock.zip)), and [`./tools/apply_firmware_patch.sh`](../tools/apply_firmware_patch.sh) reproduces the exact patched tree atop upstream `v2.3.0`.

---

## 3. Built-In Web / Desktop / Mobile Architecture View

Click **TarnFW** under the 3D hardware view (or **Settings -> Hardware / Device -> Architecture**) to inspect live running firmware status alongside the side-by-side stock comparison:

<p>
  <img src="./screenshots/en/13-desktop-tarnfw-showcase.png" alt="Desktop TarnFW Architecture Modal" width="71%" />
  <img src="./screenshots/en/14-mobile-tarnfw-showcase.png" alt="Mobile TarnFW Architecture Modal" width="24%" />
</p>

---

## 4. Stock `v2.3.0` vs. `TarnFW` Reference Matrix

| Dimension | Stock `v2.3.0` | **TarnFW (`v2.3.0-ux5.1` Baseline)** | Root Problem Eliminated |
|---|---|---|---|
| **USB + BLE Overlap** | Shared global parser | Isolated `CH_USB` / `CH_BLE` parsers & routing | Cross-channel corruption when debugging over USB + BLE |
| **Apple / Bluefy BLE** | `20–75 ms`; drops on param failure | `15–30 ms`, `1s` update, keeps link on reject, dynamic MTU | Mobile Web BLE latency & fragile disconnects |
| **Sync & Card Scan** | 20+ RTT queries; two-step reader toggle | `1052` 1-RTT snapshot + `1053` atomic scan | Slow boot sync & stuck reader mode on drops |
| **Sector Burst Ops** | Per-block RTTs | `2023/2024` single-auth burst + trailer brick-guard | Slow BLE dumps & accidental blank-card bricking |
| **Field Auto-Cycle** | Manual A/B only (or Flash-wearing forks) | Same-band RAM `nosave` cycling + HF auth-match lock | Turnstile slot-guessing without Flash wear or `LPCOMP` crashes |
| **Standalone Ops** | Slot switch only | Hold-A Smart Clone + Hold-B 8-LED battery meter | Field cloning & battery checks without phone/PC |
| **FDS & Rollback** | `0x1001/0x1` | Isolated `0x1002/0x1`; bootloader untouched | Zero stock-app conflict; instant `v2.3.0` rollback |

---

## 5. Appendix: Protocol Commands & Lineage

| Command ID | Symbol | Role |
|---|---|---|
| `1050` | `DATA_CMD_GET_POLLING_CONFIG` | Read auto-cycle enable flag & interval (`[enable u8][interval_ms u16 BE]`) |
| `1051` | `DATA_CMD_SET_POLLING_CONFIG` | Persist auto-cycle config to isolated `FDS 0x1002/0x1` |
| `1052` | `DATA_CMD_GET_STUDIO_SNAPSHOT` | 1-RTT 8-slot summary + mode + battery + detection log count |
| `1053` | `DATA_CMD_ATOMIC_CARD_SCAN` | Atomic HF→LF scan with guaranteed firmware restoration to Emulator |
| `2023` | `DATA_CMD_MF1_READ_SECTOR_BLOCKS` | Single-auth burst read across sector blocks |
| `2024` | `DATA_CMD_MF1_WRITE_SECTOR_BLOCKS` | Single-auth burst write with earlier-block failure trailer guard |

- **Lineage**: `v1`/`v2` (transport stability) → `v3` (Hold-A Smart Clone + Hold-B Battery Gauge) → `v4.2` (`polling.c/h` + `FDS 0x1002`) → **`v5.1` TarnFW baseline** (Dual-Channel USB/BLE + `15–30 ms` Apple BLE + `1052`/`1053`/`2023`/`2024`).
