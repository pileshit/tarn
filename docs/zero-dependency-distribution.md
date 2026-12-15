# Chameleon Studio 零依赖跨平台分发架构指南

面向开源发布与普通桌面用户，Chameleon Studio 坚持**运行期零第三方依赖（0 `pip`、0 `pyserial`、0 驱动折腾）**。本文对比两条实用分发路线，并给出构建、接入与系统签名避坑说明。

---

## 1. 两条分发路线架构对比

| 维度 | 路线 1：纯静态网页 / PWA（终极 0 安装） | 路线 2：单文件免安装可执行包（`.exe` / `.app`） |
| :--- | :--- | :--- |
| **用户上手成本** | 打开网址即可用（0 下载、0 安装） | 下载单个文件双击即用（**无需装 Python 或任何依赖**） |
| **桌面 USB 直连** | Chrome / Edge 走 **Web Serial API** | 原生 USB CDC（macOS `termios` / Windows `ctypes` `kernel32`） |
| **移动端连接** | Android Chrome / iOS Bluefy 走 **Web Bluetooth** | 需局域网访问或配合路线 1 |
| **MIFARE 本地求解器** | 默认不支持（除非编译 WASM 且受单线程/COOP 限制） | 完整支持原生 C 求解器（`nested` / `staticnested` / `darkside` / `mfkey32v2`） |
| **数据与认证持久化** | 仅存浏览器 `IndexedDB` / `localStorage` | 本地文件持久化（`card-styles.json` / `backups/` / `.studio-auth.json`） |
| **浏览器兼容性** | 桌面仅 Chromium 系（Safari / Firefox 不支持 Web Serial） | **所有浏览器通用**（Chrome / Safari / Edge / Firefox 均访问 `127.0.0.1:8765`） |
| **系统安全弹窗** | 无（标准 HTTPS 网页权限弹窗） | 未签名包会触发 macOS Gatekeeper / Windows SmartScreen 提示 |
| **推荐定位** | 轻度日常换卡、移动端临时管理、在线体验入口 | 完整功能主力客户端（读卡/克隆/密钥求解/本地加密锁/备份） |

> **开源发布最佳实践**：**双轨并行**。用路线 1 托管在 GitHub Pages / Cloudflare Pages 作为官网“一键体验 + 手机蓝牙管理”入口；用路线 2 通过 GitHub Releases 自动分发 `ChameleonStudio.app` 与 `ChameleonStudio.exe`，承接完整桌面工作流。

---

## 2. 路线 1：终极 0 安装 · 纯静态网页 / PWA

将前端静态资源托管在 **GitHub Pages** 或 **Cloudflare Pages**（天然 HTTPS，满足浏览器安全上下文要求，且可作为 PWA 离线缓存）：

- **Windows & macOS 桌面端**：通过 Chrome / Edge 的 **Web Serial API**（`navigator.serial.requestPort({ filters: [{ usbVendorId: 0x6868, usbProductId: 0x8686 }, { usbVendorId: 0x1915, usbProductId: 0x521F }] })`）直接与 ChameleonUltra 115200 8N1 USB CDC 通信，走与 `server.py` 相同的 `0x11 0xEF` 二进制帧协议。
- **Android & iOS 移动端**：通过 **Web Bluetooth API**（Android Chrome 原生支持；iOS 需使用支持 WebBLE 的浏览器如 **Bluefy**）直连 ChameleonUltra BLE GATT Nordic UART Service，无需数据线即可切换卡槽、改昵称与读卡。

### 必须诚实告知用户的局限

1. **无本地原生 Solver**：MIFARE Classic 密钥恢复（`nested` / `staticnested` / `darkside` / `mfkey32v2`）需要较高算力；纯静态版无法调用本机 C 可执行文件，除非将求解器编译为 **WebAssembly（WASM）**（若要多线程还必须配置 `Cross-Origin-Opener-Policy` / `Cross-Origin-Embedder-Policy` 响应头，且性能仍弱于原生二进制）。
2. **本地数据与认证仅存于浏览器**：卡片样式、已知密钥字典、本地访问锁状态等均存在当前浏览器的 `IndexedDB` / `localStorage` 中，清除站点数据或更换浏览器即丢失，不具备多设备共享或本地文件级备份能力。
3. **浏览器生态限制**：macOS Safari、桌面 Firefox 均未实现 Web Serial API；iOS 系统级 Safari 不支持 Web Bluetooth。

---

## 3. 路线 2：本地全功能 · 单文件免安装可执行包（`.exe` / `.app`）

路线 2 将本地 HTTP 伴侣服务与静态界面打包为独立可执行文件，**目标用户的 Windows / macOS 电脑无需安装 Python、无需 `pip install`、无需 `pyserial`**。

### 3.1 Windows 零依赖串口层：`studio/serial_win.py`

为彻底消除 Windows 下安装 `pyserial` 的依赖链，[`studio/serial_win.py`](../studio/serial_win.py) 完全基于 Python 标准库实现：

- **串口收发**：使用 `ctypes` 直接绑定 Win32 `kernel32.dll`：
  `CreateFileW`（自动规范化为 `\\.\COMx` 以兼容 `COM10+`）、`GetCommState`、`SetCommState`（115200 8N1 + Binary + DTR/RTS 拉高，适配 nRF52840 USB CDC）、`SetCommTimeouts`、`PurgeComm`、`ReadFile`、`WriteFile`、`CloseHandle`。
- **自动端口发现**：使用标准库 `winreg` 扫描 `HKLM\SYSTEM\CurrentControlSet\Enum\USB`，优先匹配 ChameleonUltra 应用模式 `VID_6868&PID_8686`，其次匹配 Nordic nRF52840 DFU/CDC `VID_1915&PID_521F`，并与 `HKLM\HARDWARE\DEVICEMAP\SERIALCOMM` 交叉过滤，剔除已拔出的历史幽灵端口（同时支持环境变量 `CHAMELEON_PORT=COMx` 手动覆盖）。
- **协议校验**：内置与 `studio/server.py` 一致的 `0x11 0xEF` 帧封装及 Header/Payload 双重 LRC 校验，可在 macOS/Linux 上通过 mock 测试套件（`python3 -m unittest studio/tests/test_serial_win.py`）离线验证。

### 3.2 `studio/server.py` 精确接入点（3 行条件导入）

目前打包入口 [`packaging/launcher.py`](../packaging/launcher.py) 会在 Windows 启动时自动调用 `serial_win.install_into_server_module(server)` 完成无侵入热替换，因此**不改 `server.py` 也能直接打包运行**。

若后续希望直接用 `python studio/server.py` 在 Windows 源码态运行，只需在 `studio/server.py` 顶部做 **3 行条件接入**：

1. **保护 POSIX 专属导入**（原 `studio/server.py` 第 19 行 `import termios`）：
   ```python
   import sys
   termios = None if sys.platform == "win32" else __import__("termios")
   ```
2. **在 `ChameleonSerial` 定义之后（原 `BRIDGE = ChameleonSerial()` 之前，第 1735 行前）增加 3 行条件接入**：
   ```python
   if sys.platform == "win32":
       import serial_win
       serial_win.install_into_server_module(sys.modules[__name__])
   ```

这 3 行代码会自动把 Windows 下的 `find_usb_port`、`ChameleonSerial._open_port`、`_read_exact`、`_send`、`run_session` 与 `run_session_nowait` 切换为纯标准库 `kernel32` + `winreg` 实现，无需改动其余 1,800+ 行协议与 HTTP 路由逻辑。

### 3.3 持久化用户数据目录（防止 `--onefile` 退出丢数据）

PyInstaller 打包后的程序运行在只读/临时解压目录（`sys._MEIPASS`），[`packaging/launcher.py`](../packaging/launcher.py) 会自动将读写分离：

- **只读内置资源**：`studio/web/`、可选 `studio/bin/` 求解器从 `sys._MEIPASS/studio/` 读取。
- **可写持久化数据**（`card-styles.json`、`known-cards.json`、`.studio-auth.json`、`backups/`）：
  - **macOS**：`~/Library/Application Support/ChameleonStudio/`
  - **Windows**：`%LOCALAPPDATA%\ChameleonStudio\`
  - **命令行覆盖**：支持 `--data-dir <path>`、`--port <port>`、`--no-browser` 与 `--reset-auth`（一键清除本地密码/MFA 锁而不动任何卡片数据）。

### 3.4 本地构建与 GitHub Actions 自动发版

- **macOS 本地构建**（输出 `ChameleonStudio.app` + `.zip` + `.sha256` + 纯标准库零构建兜底脚本 `Chameleon Studio.command`）：
  ```bash
  ./packaging/build-macos.sh --mode onedir --arch arm64 --version 2.1.0
  # 仅生成纯标准库双击启动脚本（无需 PyInstaller）：
  ./packaging/build-macos.sh --skip-pyinstaller
  ```
- **Windows 本地构建**（输出单文件免安装 `ChameleonStudio.exe` + `.sha256`，双击自动打开 `http://127.0.0.1:8765`，支持 `ChameleonStudio.exe --reset-auth`）：
  ```powershell
  .\packaging\build-windows.ps1 -Version 2.1.0
  ```
- **CI 自动发布**：将 [`packaging/github-release-workflow.yml`](../packaging/github-release-workflow.yml) 复制到仓库 `.github/workflows/release.yml`，推送 `git tag v2.1.0 && git push origin v2.1.0` 即可在 `macos-14` (arm64)、`macos-13` (x64)、`windows-latest` (x64) 并行跑单测、打包并自动挂载到 GitHub Release。

---

## 4. macOS Gatekeeper / 公证 与 Windows SmartScreen 签名避坑指南

独立开源二进制文件最容易卡在操作系统的首次运行拦截，建议按发布阶段采取对应策略：

### 4.1 macOS：Gatekeeper 与公证（Notarization）

- **问题现象**：从浏览器下载的未签名 `.zip` / `.app` 会被打上 `com.apple.quarantine` 扩展属性，macOS Sequoia / Sonoma 双击会直接拦截，提示“无法验证开发者”或“文件已损坏”。
- **开源免费阶段避坑（无 $99 Apple Developer 账号）**：
  1. 在 Release 说明中附带 `SHA256SUMS.txt`，引导用户在核验哈希后执行一次去隔离命令：
     ```bash
     xattr -cr /Applications/ChameleonStudio.app
     ```
  2. 同时提供仓库内纯标准库零构建脚本 `Chameleon Studio.command`，适合本机已有 Python 3 的开发者直接双击运行。
- **正式发布阶段（已购 Apple Developer 账号）**：
  1. 在构建环境配置 `CODESIGN_IDENTITY`（`Developer ID Application: ...`）与 `NOTARY_PROFILE`（通过 `xcrun notarytool store-credentials` 预存 App Store Connect API Key）。
  2. `packaging/build-macos.sh` 已内置全自动流程：`codesign --deep --options runtime --timestamp` → `ditto` 打包 → `xcrun notarytool submit --wait` → `xcrun stapler staple`。
  3. 优先使用 `--mode onedir` 生成 `.app` 而非 `--onefile`：启动秒开、不每次解压临时目录，且公证与 Hardened Runtime 兼容性远高于单文件自解压壳。

### 4.2 Windows：SmartScreen 与杀毒软件误报

- **问题现象**：未经过 Authenticode 签名的 `ChameleonStudio.exe` 首次双击会触发 Microsoft Defender SmartScreen 蓝屏拦截（“Windows 已保护你的电脑”）；此外，PyInstaller `--onefile` 启动器若启用 UPX 压缩，极易被第三方杀软启发式误报。
- **工程避坑要点**：
  1. **严禁开启 UPX**：`packaging/build-windows.ps1` 默认不调用 UPX，可显著降低 Windows Defender 误报率。
  2. **保留控制台窗口（默认行为）**：默认使用 `--console` 构建，一来用户双击后能直接看到运行状态并在关闭窗口时优雅退出本地服务（不会留下看不见的孤儿后台进程），二来运行 `ChameleonStudio.exe --reset-auth` 时能在 PowerShell/CMD 清晰看到回显结果。
  3. **开源阶段用户指引**：在 Release 页面清晰写明 `SHA256SUMS.txt` 校验方法，并提示首次运行点击 **“更多信息 → 仍要运行”**；如遇 Defender 误报，可通过 Microsoft Security Intelligence 门户提交软件开发者误报申诉。
  4. **正式签名升级路径**：接入 **Azure Trusted Signing**（支持个人/小型组织按月订阅，无需购买昂贵硬件 USB Token）或传统 OV/EV Authenticode 代码签名证书，在 CI 中注入 `SIGNTOOL_PFX` / `SIGNTOOL_PASSWORD`（`build-windows.ps1` 已预留 `signtool.exe` + DigiCert RFC3161 时间戳签名钩子）。
