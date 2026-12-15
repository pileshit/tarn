# Tarn (Norn Lab) · Cross-Platform Deployment, Packaging & Firmware Guide (English)

> Complete guide for building and deploying **zero-dependency desktop binaries** (macOS / Windows / Linux), the **pure Static Web Edition** (Cloudflare Pages / GitHub Pages / Nginx + iPhone **Bluefy**), **GitHub Actions CI/CD releases**, and **Chameleon Ultra DFU firmware flashing / rollback**.

[简体中文部署手册](./DEPLOYMENT.zh-CN.md) · [User Manual](./USER_MANUAL.en.md) · [Web Deploy Guide](./web-deploy-guide.md)

---

## 1. Distribution Matrix

| Target / Scenario | Artifact | Runtime Dependencies | Capabilities |
|---|---|---|---|
| **macOS Desktop (Apple Silicon / Intel)** | `Tarn-<ver>-macos-<arch>.zip` (`Tarn.app` + `Tarn.command`) | **Zero runtime deps** (statically linked `liblzma.a` + `studio/bin/*`) | Full native multi-core HardNested / FM11RF08S, USB CDC, DFU flashing |
| **Windows Desktop (x64)** | `Tarn.exe` or `Tarn.bat` | `.exe`: **Zero deps**; `.bat`: Python 3.10+ only (no `pip`, Win32 `serial_win.py`) | Full native solver pipeline, COM auto-probe, local auth lock |
| **Linux Desktop (x86_64)** | `Tarn-<ver>-linux-<arch>` + `tarn.sh` + `99-chameleon-ultra.rules` | ELF: **Zero deps**; `.sh`: system `python3` only | Full native pipeline + non-root USB udev rules |
| **Mobile / Browser-Only Edition** | `Tarn-<ver>-static-web.zip` (or host `studio/web/`) | **Static HTTPS hosting** + Web Serial / Web Bluetooth + WASM | iPhone **Bluefy** / Android Chrome BLE, Desktop Web Serial |
| **Portable Cross-Platform Source** | `Tarn-<ver>-portable-source.zip` | Python 3.10+ only (zero `pip` packages) | Pure-stdlib launcher across macOS / Windows / Linux |

---

## 2. Building Native Solvers First

Before packaging desktop builds from source, compile the native C solvers in `studio/bin/`. On macOS, the build script links Homebrew's static `${XZ_PREFIX}/lib/liblzma.a` so the bundled `hardnested` binary runs on clean Macs without Homebrew installed:

```bash
chmod +x studio/tools/build_solvers.sh
bash studio/tools/build_solvers.sh

# Verify macOS dynamic library linkage (should depend only on /usr/lib/libSystem.B.dylib)
otool -L studio/bin/hardnested
```

This outputs 6 binaries in `studio/bin/`: `nested`, `staticnested`, `darkside`, `mfkey32v2`, `rf08s`, and `hardnested`.

---

## 3. macOS Standalone Build & Execution

### 3.1 Build `.app` Bundle & Zip Archive

```bash
chmod +x packaging/build-macos.sh
./packaging/build-macos.sh --mode onedir --arch native --version 2.5.0 --output-dir dist-release/macos
```

Key flags:
- `--mode onedir | onefile` (`onedir` is recommended for standard macOS `.app` bundle & fast startup)
- `--arch arm64 | x86_64 | native`
- Optional `CODESIGN_IDENTITY` / `NOTARY_PROFILE` environment variables for Apple code signing & notarization.

### 3.2 End-User Launch & Gatekeeper

- **App Bundle**: Drag `Tarn.app` to `/Applications` and launch it. For unsigned local/open-source builds blocked by Gatekeeper, clear quarantine once:
  ```bash
  xattr -dr com.apple.quarantine /Applications/Tarn.app
  ```
- **Zero-Dep Script Launcher**: With Python 3.10+ present, double-click `Tarn.command` or run `./start-studio.sh`.

---

## 4. Windows Standalone Build & Execution

Windows support uses `studio/serial_win.py` (pure Python `ctypes` calls against `kernel32.dll` and `setupapi.dll`)—**no `pyserial` installation required**.

### 4.1 Build Standalone `Tarn.exe` (PowerShell)

```powershell
powershell -ExecutionPolicy Bypass -File packaging\build-windows.ps1 -Version 1.0.0 -OutputDir dist-release\windows
```

Outputs `dist-release\windows\Tarn.exe` bundling `studio/web/` and any compiled binaries in `studio/bin/`.

### 4.2 Zero-Build Portable Launch

On any Windows machine with Python 3.10+ installed, double-click **`Tarn.bat`** to start the console and open your default browser.

---

## 5. Linux Standalone Build & Non-Root udev Setup

### 5.1 Install udev Rules (Required for Non-Root Access)

Chameleon Ultra USB CDC (`6868:8686`) and Nordic DFU (`1915:521f`) require permissions for non-root users:

```bash
sudo cp packaging/99-chameleon-ultra.rules /etc/udev/rules.d/
sudo udevadm control --reload-rules
sudo udevadm trigger
sudo usermod -aG plugdev,dialout "$USER"
```

*(Replug the device or log out and back in for group changes to apply.)*

### 5.2 Build Single-File Linux ELF Binary

```bash
chmod +x packaging/build-linux.sh
./packaging/build-linux.sh --version 2.5.0 --output-dir dist-release/linux
```

Artifacts in `dist-release/linux/`:
- `Tarn-1.0.0-linux-x86_64` (+ `.sha256`)
- `tarn.sh` (pure-stdlib Python launcher)
- `99-chameleon-ultra.rules`

---

## 6. Unified Release Packager & Checksums

Run `packaging/package-release.sh` on macOS to build the `.app` zip, `static-web.zip`, and `portable-source.zip`, run `--help` and `--reset-auth` smoke tests on the packaged binary, remove temporary `.build-venv-macos`, and emit `dist-release/SHA256SUMS.txt`:

```bash
chmod +x packaging/package-release.sh
./packaging/package-release.sh 2.5.0

# Verify output checksums
cd dist-release && shasum -a 256 -c SHA256SUMS.txt
```

---

## 7. Pure Static Web Edition & WASM Deployment

Web Bluetooth and Web Serial require **HTTPS** (except `http://127.0.0.1` / `localhost`). Deploy `studio/web/` directly without any backend service.

### 7.1 Rebuild Browser WASM Solvers (Optional)

```bash
# Requires an active Emscripten SDK environment (emsdk_env.sh)
bash studio/tools/build_wasm.sh
```

### 7.2 Hosting Options

- **GitHub Pages (Automated CI)**: Enable GitHub Actions under `Settings -> Pages`; [`.github/workflows/deploy-github-pages.yml`](../.github/workflows/deploy-github-pages.yml) deploys `studio/web/` automatically.
- **Cloudflare Pages**: Upload `Tarn-<ver>-static-web.zip` directly or configure build output directory as `studio/web` with an empty build command. Never commit `.wrangler/` cache files.
- **Nginx / Caddy / Static CDN**: Extract `Tarn-<ver>-static-web.zip` to your HTTPS document root. All cryptography and protocol framing run 100% client-side.

### 7.3 iPhone / iPad Checklist

1. Install **Bluefy – Web BLE Browser** from the App Store (Apple Safari does not expose Web Bluetooth).
2. Open your hosted **HTTPS** URL inside Bluefy and grant Bluetooth permission.
3. Click **Connect BLE** and select `ChameleonUltra`.

---

## 8. GitHub Actions Multi-Platform Release Pipeline

Pushing any `v*` tag (e.g., `git tag v2.5.0 && git push origin v2.5.0`) or triggering `workflow_dispatch` runs [`.github/workflows/release.yml`](../.github/workflows/release.yml):

1. **`verify`**: Runs `tools/release_audit.py --skip-screenshots`, `node studio/tests/test_web_edition.mjs`, and `python3 -m unittest discover -s studio/tests -v`.
2. **`build-macos`** (`arm64` + `x86_64`): Installs `xz`, builds static `studio/bin/*`, and packages `Tarn-<ver>-macos-<arch>.zip`.
3. **`build-windows`**: Runs `packaging/build-windows.ps1` and packages `Tarn-<ver>-windows-x64.zip`.
4. **`build-linux`**: Installs `liblzma-dev`, runs `packaging/build-linux.sh`, and bundles `Tarn-<ver>-linux-<arch>.tar.gz`.
5. **`publish-release`**: Publishes desktop archives, `static-web.zip`, firmware ZIPs, and `SHA256SUMS.txt` on GitHub Releases.

---

## 9. Firmware DFU Flashing & Stock Rollback

### 9.1 Verify Firmware Checksums & Apply Source Patch

```bash
shasum -a 256 -c dist/SHA256SUMS.txt

# Optional: apply the ux5 custom patch cleanly onto the upstream firmware-repo submodule:
./tools/apply_firmware_patch.sh
```

### 9.2 Flash Custom Firmware or Restore Stock `v2.3.0`

> ⚠️ **Important**: **Stop any running Tarn backend before running DFU**, otherwise serial polling frames will collide with the Nordic bootloader's SLIP parser.

```bash
# Example ports: macOS /dev/cu.usbmodemXXXX · Linux /dev/ttyACM0 · Windows COM3

# Flash latest ux5 custom firmware
python3 tools/dfu_flash.py /dev/cu.usbmodemXXXX dist/ultra-dfu-app-ux-v5.zip

# Roll back cleanly to official stock v2.3.0 firmware
python3 tools/dfu_flash.py /dev/cu.usbmodemXXXX backups/ultra-dfu-app-v2.3.0-stock.zip
```

---

## 10. Launcher CLI Options & Pre-Release Verification

Common options supported by `packaging/launcher.py` and compiled desktop binaries:

| Flag / Env Var | Purpose |
|---|---|
| `--port 8765` / `CHAMELEON_STUDIO_PORT` | Override local HTTP bind port (default `8765`) |
| `--no-browser` | Start the HTTP/USB server without opening a browser window |
| `--data-dir <path>` | Override local user data directory (where `.studio-auth.json` is stored) |
| `--reset-auth` | Reset forgotten local access lock credentials (never touches hardware card slots) |

Run the full pre-release audit and test suites before publishing changes:

```bash
python3 tools/release_audit.py
node studio/tests/test_web_edition.mjs
python3 -m unittest discover -s studio/tests -v
```
