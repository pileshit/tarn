# Tarn (Norn Lab) · 跨平台部署、打包与固件刷写手册（简体中文）

> 本手册覆盖 **macOS / Windows / Linux 零依赖单机分发版**、**纯静态 Web 版（Cloudflare Pages / GitHub Pages / Nginx）**、**GitHub Actions 自动化发布流水线**，以及 **Chameleon Ultra DFU 固件刷写与原厂回滚** 的完整工程实践。

[English Deployment Guide](./DEPLOYMENT.en.md) · [用户操作手册](./USER_MANUAL.zh-CN.md) · [Web 部署补充说明](./web-deploy-guide.md)

---

## 1. 分发形态矩阵

| 目标用户 / 场景 | 分发产物 | 运行时依赖 | 支持功能 |
|---|---|---|---|
| **macOS 桌面端（Apple Silicon / Intel）** | `Tarn-<ver>-macos-<arch>.zip`（内含 `Tarn.app` + `Tarn.command`） | **0 依赖**（已静态链接 `liblzma.a` 与 `studio/bin/*`） | 完整原生多核 HardNested / FM11RF08S、USB CDC、DFU 刷机 |
| **Windows 桌面端（x64）** | `Tarn.exe` 或 `Tarn.bat` | `.exe` **0 依赖**；`.bat` 仅需 Python 3.10+（零 `pip`，走 `serial_win.py` Win32 API） | 完整原生功能、自动扫描 COM 口、本地安全锁 |
| **Linux 桌面端（x86_64）** | `Tarn-<ver>-linux-<arch>` + `tarn.sh` + `99-chameleon-ultra.rules` | ELF **0 依赖**；`.sh` 仅需系统 `python3` | 完整原生功能、非 Root USB 访问规则 |
| **手机 / 纯网页免安装版** | `Tarn-<ver>-static-web.zip`（或托管 `studio/web/`） | **纯静态 HTTPS 托管**，浏览器内跑 Web Serial / Web Bluetooth + WASM | iPhone **Bluefy** / Android Chrome BLE、桌面 Web Serial |
| **跨平台便携源码包** | `Tarn-<ver>-portable-source.zip` | 目标机器仅需 Python 3.10+（无任何第三方 `pip` 包） | 源码直跑桌面服务（不含原生 C 二进制时走脚本/内置引擎） |

---

## 2. 全平台原生二进制编译前准备

若在本地源码构建桌面发布版，先编译 `studio/bin/` 原生求解器（macOS 下会自动静态链接 Homebrew `xz/lib/liblzma.a`，确保在其他 Mac 上无需安装 `brew install xz` 即可运行）：

```bash
chmod +x studio/tools/build_solvers.sh
bash studio/tools/build_solvers.sh

# 验证 macOS 产物的动态库依赖（应仅依赖 /usr/lib/libSystem.B.dylib）
otool -L studio/bin/hardnested
```

构建完成后会在 `studio/bin/` 生成 6 个工具：`nested`、`staticnested`、`darkside`、`mfkey32v2`、`rf08s`、`hardnested`。

---

## 3. macOS 单机版打包与运行

### 3.1 本地一键构建 `.app` 与 `.command`

```bash
chmod +x packaging/build-macos.sh
./packaging/build-macos.sh --mode onedir --arch native --version 2.5.0 --output-dir dist-release/macos
```

常用参数：
- `--mode onedir | onefile`：推荐使用 `onedir` 生成标准 macOS `.app` 应用束，冷启动最快；
- `--arch arm64 | x86_64 | native`：按目标 CPU 架构生成对应 zip；
- 环境变量 `CODESIGN_IDENTITY` / `NOTARY_PROFILE`：传入 Apple Developer 证书与公证配置后可自动完成签名和 notarization。

### 3.2 终端用户运行与 Gatekeeper 提示

- **方式 A（推荐）**：解压后将 `Tarn.app` 拖入「应用程序」双击即可；若未签名导致 macOS Gatekeeper 拦截，在终端执行一次：
  ```bash
  xattr -dr com.apple.quarantine /Applications/Tarn.app
  ```
- **方式 B（便携源码启动器）**：系统装有 Python 3.10+ 时，直接双击 `Tarn.command` 或运行 `./start-studio.sh`。

---

## 4. Windows 单机版打包与运行

Windows 通过 `studio/serial_win.py` 直接调用系统 `kernel32.dll` / `setupapi.dll`，**完全不依赖 `pyserial` 或 Visual C++ 额外插件**。

### 4.1 构建独立 `Tarn.exe`（PowerShell）

```powershell
powershell -ExecutionPolicy Bypass -File packaging\build-windows.ps1 -Version 1.0.0 -OutputDir dist-release\windows
```

脚本会自动准备构建虚拟环境（仅打包期安装 PyInstaller，运行时完全单文件独立），内置 `studio/web/` 与 `studio/bin/*.exe`（若同环境已编译 Mingw/MSVC 求解器），最终输出 `dist-release\windows\Tarn.exe`。

### 4.2 免打包直接运行

在任何安装有 Python 3.10+ 的 Windows 电脑上，双击仓库或便携包内的 **`Tarn.bat`** 即可启动控制台并自动拉起浏览器。

---

## 5. Linux 单机版打包与非 Root USB 权限

### 5.1 安装非 Root 串口访问规则（必做）

Chameleon Ultra USB CDC（VID `6868` / PID `8686`）与 Nordic DFU Bootloader（VID `1915` / PID `521f`）默认在 Linux 下属于 `root`/`dialout`。安装 `packaging/99-chameleon-ultra.rules` 后即可免 `sudo` 使用：

```bash
sudo cp packaging/99-chameleon-ultra.rules /etc/udev/rules.d/
sudo udevadm control --reload-rules
sudo udevadm trigger
sudo usermod -aG plugdev,dialout "$USER"
```

*(重新插拔 USB 设备或重新登录后生效。)*

### 5.2 构建单文件 ELF 二进制

```bash
chmod +x packaging/build-linux.sh
./packaging/build-linux.sh --version 2.5.0 --output-dir dist-release/linux
```

产物位于 `dist-release/linux/`：
- `Tarn-1.0.0-linux-x86_64`（独立单文件可执行程序 + `.sha256` 校验文件）
- `tarn.sh`（零 `pip` 依赖的纯标准库启动器）
- `99-chameleon-ultra.rules`

---

## 6. 一键本地打包总控脚本 & SHA256 清单

在 macOS 宿主环境执行总控脚本，可一次性产出 macOS `.app` zip、纯静态 Web 版 zip 与跨平台便携源码包，并自动运行 `--help` 与 `--reset-auth` 冒烟验证、清理临时虚拟环境、生成 `dist-release/SHA256SUMS.txt`：

```bash
chmod +x packaging/package-release.sh
./packaging/package-release.sh 2.5.0

# 校验发布产物完整性
cd dist-release && shasum -a 256 -c SHA256SUMS.txt
```

---

## 7. 纯静态 Web 版与 WASM 求解器部署

Web Bluetooth 和 Web Serial **强制要求 HTTPS**（本地 `http://127.0.0.1` 或 `http://localhost` 除外）。仓库提供开箱即用的 `studio/web/` 静态目录（含预编译 WASM 求解器）。

### 7.1 重新编译浏览器端 WASM 求解器（可选）

仅当你修改了 C 求解器或上游协议后需要重编：

```bash
# 需要已激活 Emscripten SDK (emsdk_env.sh)
bash studio/tools/build_wasm.sh
```

### 7.2 托管部署方案

- **方案 1：GitHub Pages（全自动）**
  仓库已内置 [`.github/workflows/deploy-github-pages.yml`](../.github/workflows/deploy-github-pages.yml)。在 GitHub 仓库 `Settings -> Pages` 中将 Source 设为 **GitHub Actions**，推送后自动将 `studio/web/` 发布到 HTTPS 地址。
- **方案 2：Cloudflare Pages / Wrangler（零服务器）**
  直接上传 `dist-release/Tarn-<ver>-static-web.zip`，或在构建配置中填写：
  - Build command：留空
  - Build output directory：`studio/web`
  - 若使用命令行推送，切勿将 `.wrangler/` 缓存目录提交进仓库。
- **方案 3：自有 Nginx / Caddy HTTPS 服务器**
  将 `Tarn-<ver>-static-web.zip` 解压到网站根目录即可，无需任何后端进程或数据库，也无需配置反向代理（客户端 100% 离线运行于用户浏览器）。

### 7.3 iPhone / iPad 连接检查清单

1. App Store 安装 **Bluefy – Web BLE Browser**（iOS Safari 不支持 Web Bluetooth API）。
2. 在 Bluefy 中打开已部署的 **HTTPS** 地址，授予「蓝牙」权限。
3. 点击「连接 BLE 设备」并在列表选择 `ChameleonUltra`。

---

## 8. GitHub Actions 多平台 CI/CD 自动发布

推送任意 `v*` 语义化版本标签（如 `git tag v2.5.0 && git push origin v2.5.0`），或手动触发 `workflow_dispatch`，[`.github/workflows/release.yml`](../.github/workflows/release.yml) 将按以下流水线自动执行：

1. **`verify`**：运行 `tools/release_audit.py --skip-screenshots`（隐私与脏文件门禁）、`node studio/tests/test_web_edition.mjs` 与 `python3 -m unittest discover -s studio/tests -v`。
2. **`build-macos`（`arm64` + `x86_64`）**：`brew install xz` → 编译静态 `studio/bin/*` → 生成 `Tarn-<ver>-macos-<arch>.zip`。
3. **`build-windows`**：运行 `packaging/build-windows.ps1` → 生成 `Tarn-<ver>-windows-x64.zip`。
4. **`build-linux`**：安装 `liblzma-dev` → 运行 `packaging/build-linux.sh` → 打包 `Tarn-<ver>-linux-<arch>.tar.gz`（含 Binary + 启动器 + `.rules`）。
5. **`publish-release`**：附加 `Tarn-<ver>-static-web.zip`、固件包及全量 `SHA256SUMS.txt` 并创建 GitHub Release。

---

## 9. 固件 DFU 刷写与官方原版回滚

### 9.1 校验固件完整性与从源码还原补丁

```bash
shasum -a 256 -c dist/SHA256SUMS.txt

# 如需从洁净上游 submodule 自行重新编译定制固件，一键幂等打入 ux5 源码补丁：
./tools/apply_firmware_patch.sh
```

### 9.2 刷入增强固件 / 回滚官方 `v2.3.0`

> ⚠️ **关键注意事项**：开始 DFU 刷机前**必须先退出正在运行的 Tarn 桌面服务**，否则串口轮询帧会与 Bootloader 的 SLIP DFU 握手抢占同一串口。

```bash
# 1. 停止 Studio 服务（若正在运行）
# 2. 查看实际串口设备（macOS 示例: /dev/cu.usbmodemXXXX，Linux 示例: /dev/ttyACM0，Windows 示例: COM3）

# 刷入最新 ux5 固件
python3 tools/dfu_flash.py /dev/cu.usbmodemXXXX dist/ultra-dfu-app-ux-v5.zip

# 或无损回滚至官方 v2.3.0 原版固件
python3 tools/dfu_flash.py /dev/cu.usbmodemXXXX backups/ultra-dfu-app-v2.3.0-stock.zip
```

刷入完成后重新打开 Studio，在顶部或设置页确认固件版本号回读正确即可。

---

## 10. 运行参数与常见问题排查

`packaging/launcher.py` 支持以下常用参数（单机 `.app`/`.exe`/ELF 与 Python 启动器通用）：

| 参数 / 环境变量 | 作用 |
|---|---|
| `--port 8765` / `CHAMELEON_STUDIO_PORT` | 指定本地 HTTP 监听端口（默认 `8765`） |
| `--no-browser` | 仅启动后台服务，不自动弹出浏览器 |
| `--data-dir <path>` | 指定自定义数据存储目录（认证配置与本地状态，默认自动存入系统用户应用目录） |
| `--reset-auth` | 忘记密码且遗失恢复密钥时，在桌面端清除本地访问锁凭证（**不删除硬件卡槽数据**） |

### 常见排查要点

1. **浏览器提示找不到串口或连接超时**：确认同一时间没有官方 Chameleon GUI、串口终端或另一个 Studio 进程占用设备。
2. **公开发布前自检**：开发者修改代码或截图后，务必运行以下命令确保零敏感信息残留与测试全绿：
   ```bash
   python3 tools/release_audit.py
   node studio/tests/test_web_edition.mjs
   python3 -m unittest discover -s studio/tests -v
   ```
