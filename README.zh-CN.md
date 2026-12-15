# Tarn · Norn Lab（`TarnFW`）

> **Norn Lab** 开源硬件与隐匿工具系列首发作品（同系产品：`Tarn` · `ASKOS 风袋` · `Tyrfing` · `NIMO`）。为 **ChameleonUltra / ChameleonLite** 打造的精密仪器级双端控制台：包含深度定制固件 **TarnFW**（当前验证基线 `v2.3.0-ux5.1`）、零依赖跨平台桌面单机版（macOS / Windows / Linux）与纯静态 **Web BLE / Web Serial + WebAssembly** 移动网页版（支持 Chrome / Edge 与 iPhone **Bluefy** 浏览器）。

**[English README](./README.md)** · **[TarnFW 固件设计白皮书](./docs/TARNFW.zh-CN.md)** · **[用户使用手册 (图文版)](./docs/USER_MANUAL.zh-CN.md)** · **[User Manual (EN)](./docs/USER_MANUAL.en.md)** · **[跨平台打包与部署手册](./docs/DEPLOYMENT.zh-CN.md)**

---

## 界面总览与系统架构

![桌面端主控制台 — 3D 硬件孪生、遥测与 8 卡槽控制台](./docs/screenshots/01-desktop-console.png)

<p>
  <img src="./docs/screenshots/02-desktop-3d-guide.png" alt="交互式 3D 硬件按键指南" width="32%" />
  <img src="./docs/screenshots/06-desktop-xray-anatomy.png" alt="扇区体检与 X-Ray 权限解剖" width="32%" />
  <img src="./docs/screenshots/13-desktop-tarnfw-showcase.png" alt="TarnFW 自研固件架构视图" width="32%" />
</p>

<p>
  <img src="./docs/screenshots/09-mobile-wallet.png" alt="移动端卡包视图" width="24%" />
  <img src="./docs/screenshots/11-mobile-complete-sheet.png" alt="移动端密钥求解抽屉" width="24%" />
  <img src="./docs/screenshots/12-mobile-device-ble.png" alt="移动端蓝牙与轮槽设置" width="24%" />
</p>

```mermaid
flowchart LR
    subgraph DESK["桌面端单机版 (Tarn.app / Tarn.exe / ELF)"]
      PY["Python 零依赖桥 (server.py + Win32 serial_win.py)"]
      NAT["原生多核 C 求解器 (HardNested / RF08S / Nested)"]
    end

    subgraph WEB["纯静态网页版 (HTTPS + iPhone Bluefy / Chrome)"]
      UI["Zero-CDN 前端 + Three.js 3D + i18n"]
      WASM["Web Worker WASM (mf_solvers.wasm)"]
    end

    subgraph HW["ChameleonUltra (nRF52840 · TarnFW v2.3.0-ux5.1)"]
      FR["CH_USB / CH_BLE 双通道帧状态机"]
      CMD["1052 快照 · 1053 原子扫卡 · 2023/2024 防砖突发读写"]
      POLL["polling.c 零磨损同频自动轮槽 (FDS 0x1002)"]
    end

    PY -->|"USB CDC 串口"| FR
    UI -->|"Web Serial / Web BLE (15-30ms MTU)"| FR
    FR --> CMD
    FR --> POLL
```

*(全部截图均经程序化高斯模糊脱敏；完整 14 张流程图解见 [`USER_MANUAL.zh-CN.md`](./docs/USER_MANUAL.zh-CN.md)。)*

---

## 为什么做 TarnFW 定制固件（对比官方原版 `v2.3.0`）

相比官方原版 `v2.3.0`，**TarnFW**（当前验证基线 `v2.3.0-ux5.1`）在底层协议与实战可靠性上做了 7 项核心重构（完整对比、指令表与演进详见 [**`docs/TARNFW.zh-CN.md`**](./docs/TARNFW.zh-CN.md)）：

- **USB / BLE 双通道独立解耦（`CH_USB` / `CH_BLE`）**：彻底根治桌面 USB 与手机蓝牙同时在线时的串包、错帧和断流。
- **Apple / iPhone Bluefy 极速 BLE 调优**：`15–30 ms` 连接间隔、动态高 MTU 协商与拒参不断连策略，移动网页端吞吐翻倍且极稳。
- **低 RTT 原子原语与防砖扇区突发（`1052` / `1053` / `2023` / `2024`）**：1-RTT 全槽快照、自动复原模拟态的原子扫卡、单次认证整扇区读写（含前序失败熔断控制块保护）。
- **零磨损读卡器场自动轮槽（`1050` / `1051`）**：同频段隔离、仅 RAM 切槽（零 Flash 损耗）、认证命中瞬锁；独立 `FDS 0x1002/0x1` 存储，保留原厂配置兼容与随时无损回滚 `v2.3.0` 能力。

---

## 核心特性

| 层级 | 核心增强能力 | 支持平台 |
|---|---|---|
| **定制固件 (`v2.3.0-ux5.1`)** | USB/BLE 双通道独立收发解耦（彻底根治串包/断流）、Apple 友好高速蓝牙间隔（`15–30 ms` + 高 MTU 协商）、原子扫卡（`1053`）、1-RTT 全局快照（`1052`）、同扇区突发读写（`2023`/`2024`，含防锁控制块守卫）、读卡器场自动轮槽（`1050`/`1051`，RAM 零磨损切换，认证命中即锁槽）、长按 A 智能去重克隆。 | ChameleonUltra (nRF52840) · 保留官方原版一键回滚能力 |
| **零依赖桌面端** | 纯 Python 标准库硬件桥（Windows 通过 `ctypes` 原生调用 Win32 串口与注册表，免 `pyserial`）、高还原交互式 3D 硬件与按键指南、自动感应录卡、多引擎分层破译流水线、扇区解剖台、实体空白卡写入（`Gen1A` / `CUID` / `T5577`）、本地访问锁（密码 + TOTP MFA + 离线恢复码）。 | macOS（`.app` / `.command`）、Windows（`.exe` / `.bat`）、Linux（ELF / `.sh` + `udev`） |
| **纯静态网页 & 手机端** | 100% 客户端本地运行，密钥零上传。通过 **Web Bluetooth**（iPhone **Bluefy** / Android Chrome / 桌面 Chrome）或 **Web Serial**（桌面 USB）直连硬件，C-to-WASM 求解器（`30 KB` `mf_solvers.wasm`）在后台 Worker 离线算密。 | Cloudflare Pages · GitHub Pages · 任意静态 HTTPS |

---

## 密码学能力与诚实边界

| 卡片 / 加密类型 | 桌面端 Studio | Web / Bluefy 蓝牙 | 原理与实战说明 |
|---|---|---|---|
| **MIFARE Classic · 出厂/常见字典卡** | **支持** | **支持** | 内置极速（33 把）/ 扩展（242 把）字典 + 仅内存加载本地 `.dic`/`.txt` + 扇区批量秒读。 |
| **MIFARE Classic · 弱/静态随机数 (`PRNG=0, 1`)** | **支持** | **支持** | 本地原生 C 或 WASM 直接跑通 `Darkside`、`Nested` 与 `StaticNested`。 |
| **国产 `FM11RF08S` 后门卡 (`0 已知密钥`)** | **支持** | **支持** | 基于固件指令 `2014` + `2015` 与 $O(N+M)$ 64 KB `seednt16` 位图交集（IACR 2024/1275），含快速失败探测，对普通卡 ~45 ms 跳过。 |
| **M1 EV1 `HardNested` (`PRNG=2`)** | **支持**（需 ≥ 1 把已知密钥） | **识别并引导** | 需解压约 800 MB bitflip 查表并多核原生运算（`studio/bin/hardnested`）。手机浏览器强跑会内存溢出闪退，因此 Web 端精准提示换桌面端或走侦测模式。 |
| **全加密且禁用 Darkside 的 M1 卡（0 已知密钥）** | **需结合门禁侦测** | **需结合门禁侦测** | 纯贴卡无法暴力枚举 48 位 Crypto1；开启**侦测模式**拿设备去真门禁刷 2–3 次，回连用 **`mfkey32`** 毫秒级反推出首把密钥破局。 |
| **CPU 卡 / DESFire / HID Seos** | **仅限仅认 UID 场景** | **仅限仅认 UID 场景** | 采用 **AES-128 / 3DES / SM4** 现代加密，数学上不可离线破解；仅当门禁只核对卡号 UID 时可完整模拟。 |

---

## 快速开始

### 1. 桌面单机版（免装环境，开箱即用）
- **macOS (Apple Silicon / Intel)**：下载 `Tarn-*-macos-*.zip` 解压双击 `Tarn.app`；源码运行可直接执行 `./start-studio.sh`。
- **Windows 10/11 (x64)**：下载 `Tarn-*-windows-x64.exe` 双击即用；或安装标准 Python 后双击 `packaging\Tarn.bat`。
- **Linux**：安装 `packaging/99-chameleon-ultra.rules`（`sudo udevadm control --reload-rules`），使用独立二进制或 `python3 packaging/launcher.py`。

### 2. 网页版 & iPhone Bluefy 无线版
将 `./studio/web/` 部署到任意 HTTPS 静态托管（如 Cloudflare Pages 或 GitHub Pages）：
- **桌面 Chrome / Edge**：点击顶部 **连接设备** → 支持 **USB 串口** 或 **蓝牙 BLE**；
- **iPhone / iPad**：使用 App Store 中的 [**Bluefy**](https://apps.apple.com/app/bluefy-web-ble-browser/id1492822055) 打开部署地址 → 按一下变色龙 A/B 键唤醒 → 选择蓝牙连接（默认 PIN `123456`）。

### 3. 刷入 TarnFW 定制固件（`v2.3.0-ux5.1` 基线，安全可回滚）
DFU 固件包只覆盖应用区、**绝不触碰 Bootloader**；`backups/ultra-dfu-app-v2.3.0-stock.zip` 为官方原版回滚包，随时可刷回；若需从洁净上游 `firmware-repo` 子模块自行编译，先运行 `./tools/apply_firmware_patch.sh`：
```bash
# 先停掉 Tarn 桌面服务避免串口争用，让设备进入 DFU 模式后执行：
python3 tools/dfu_flash.py /dev/cu.usbmodemXXXX dist/ultra-dfu-app-ux-v5.zip
```

---

## 目录结构与开源合规检查

```text
├── README.md / README.zh-CN.md      # 中英文开源首页文档
├── LICENSE                          # GNU GPLv3 开源协议
├── SECURITY.md                      # 零遥测隐私架构与安全披露说明
├── docs/
│   ├── USER_MANUAL.zh-CN.md         # 中文图文全端用户使用手册（12 步真实截图）
│   ├── USER_MANUAL.en.md            # English User Manual with redacted screenshots
│   ├── DEPLOYMENT.zh-CN.md          # 跨平台打包与全端部署完整手册
│   ├── DEPLOYMENT.en.md             # Cross-Platform Packaging & Deployment Guide
│   └── screenshots/                 # 经程序化高斯模糊脱敏的桌面与移动端界面截图
├── studio/                          # 本地硬件桥、Win32 串口、密码求解器与纯静态前端
├── packaging/                       # macOS / Windows / Linux 单机打包与 CI 发布脚本
├── dist/                            # 定制固件 v1–v5.1 补丁、DFU 刷机包与 SHA256 校验清单
├── backups/                         # 官方 v2.3.0 回滚包（个人槽位快照已严格隔离出库）
└── tools/                           # 一键打补丁脚本、DFU 刷机客户端、截图脱敏脚本与开源发布隐私门禁
```

发布前可随时运行隐私与完整性门禁（保证 0 真实设备 ID / 个人卡号 / 本机路径 / 密钥残留）：
```bash
python3 tools/release_audit.py
node studio/tests/test_web_edition.mjs
python3 -m unittest discover -s studio/tests -v
```

## 开源协议与合规声明
本项目基于 **GNU General Public License v3.0**（见 [LICENSE](./LICENSE)）开源，仅限个人合法门禁卡片备份及经明确授权的硬件安全研究使用，使用者需严格遵守所在地区法律法规。
