# Tarn · Norn Lab（`TarnFW`）

**把 ChameleonUltra 从“极客命令行调试板”，重构为开箱即用、能真正带去刷闸机的「3D 桌面精密控制台 + iPhone Bluefy 蓝牙口袋卡包」——从 nRF52840 固件、宿主协议桥到移动端交互，一体化全栈重写。**

<p>
  <a href="https://pileshit.github.io/tarn/"><img src="https://img.shields.io/badge/在线_3D_Demo-免硬件体验-FF5A1F?style=flat-square" alt="在线 3D Demo" /></a>
  <a href="./dist/ultra-dfu-app-ux-v5.zip"><img src="https://img.shields.io/badge/TarnFW-v2.3.0--ux5.1-111827?style=flat-square" alt="TarnFW v2.3.0-ux5.1" /></a>
  <a href="./studio/tests/"><img src="https://img.shields.io/badge/测试-79_Python_%2B_Web%2FWASM-15803D?style=flat-square" alt="79 项单测与 Web/WASM 校验" /></a>
  <img src="https://img.shields.io/badge/pip_依赖-0-1D4ED8?style=flat-square" alt="零 pip 依赖" />
  <img src="https://img.shields.io/badge/WASM_求解器-30_KB-7C3AED?style=flat-square" alt="30 KB WASM" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-GPLv3-64748B?style=flat-square" alt="GPLv3" /></a>
</p>

**[▶ 立刻打开在线 3D 交互 Demo（免硬件）](https://pileshit.github.io/tarn/)** · **[完整高清 MP4 演示视频（v1.0.0 Release）](https://github.com/pileshit/tarn/releases/tag/v1.0.0)** · **[English README](./README.md)** · **[TarnFW 设计白皮书](./docs/TARNFW.zh-CN.md)** · **[图文使用手册](./docs/USER_MANUAL.zh-CN.md)** · **[跨平台部署指南](./docs/DEPLOYMENT.zh-CN.md)**

---

<p align="center">
  <img src="./docs/media/tarn-desktop-demo.gif" alt="Tarn 桌面端 3D 控制台实录演示" width="70%" />
  <img src="./docs/media/tarn-mobile-demo.gif" alt="Tarn 移动端蓝牙口袋卡包实录演示" width="26%" />
</p>

<p align="center">
  <sub>直接从纯静态 Demo 模式录屏（零后端、零真实卡号）。前往 <a href="https://github.com/pileshit/tarn/releases/tag/v1.0.0">v1.0.0 Release 下载高清 H.264 MP4</a>，或直接 <a href="https://pileshit.github.io/tarn/">点开在线版亲手转动 3D 变色龙</a>。</sub>
</p>

---

## 原版 `v2.3.0` vs. Tarn + TarnFW `v5.1`（真机实测数据）

以下数据全部来自 **ChameleonUltra（`nRF52840`）↔ Proxmark3 Easy 512KB（`Iceman v4.23346`）** 物理实测：

| 维度 | 官方原版 `v2.3.0` + 常规上位机 | **Tarn + TarnFW `v2.3.0-ux5.1`** |
|---|---|---|
| **启动全槽同步** | `20+` 次串行往返 | **`1 RTT`**（`CMD 1052` 一次拉回 8 槽、电量、模式、侦测数） |
| **16 扇区全卡读取（1024 B）** | 逐块轮询通信 | **`681 ms`**（`CMD 2023` 单次认证突发读）+ **`64 ms`** 写槽（`48/48` 数据块零误差） |
| **侦测抓包 → 离线算钥 (`mfkey32`)** | 手动导出 + 跑命令行 | **`2.14 s`** 后台自动从 `7` 条读卡器 Nonce 恢复密钥（`0.001 s` 异步返回） |
| **实体空白卡回写与防砖护栏** | 逐块写入，失败易锁死尾块 | **`63/64` 块实写回验通过**（`CMD 2024` + 尾块熔断守卫）；普通卡第 0 块保护实测拦截 |
| **iOS / Bluefy 网页蓝牙** | `20–75 ms`，拒参即断连 | **`15–30 ms`** + 动态高 MTU 协商，拒参不断连 |
| **USB 与蓝牙同时在线** | 共用单缓冲区，串包/卡死 | `CH_USB` / `CH_BLE` 双状态机隔离，回包严格原路返回 |
| **日常过闸机体验** | 手按 A/B 键盲猜卡槽 | **纯电池零磨损自动轮槽**（连续 `13.56 MHz` 场实测多槽自动切换 + 认证命中瞬锁） |
| **软件体积与依赖** | Electron / `pip install pyserial` | **桌面端 `0` pip 依赖**（纯标准库 + Win32 `ctypes`）· **网页端 `30 KB` WASM** |

---

## 为什么我们坚持从芯片底层开始重构？

大多数周边工具只是给原版固件换个皮肤。但当你真正把 ChameleonUltra 挂在钥匙扣上天天刷闸机、想直接掏出 iPhone 蓝牙操作时，会撞上一堆**光靠改前端永远无解的底层硬伤**：

### 1. 光改上位机解决不了的 4 个根因
- **USB / BLE 串包死锁**：原版把两条通道塞进同一个环形缓冲区，插着电脑连手机必出校验错和卡死。**解法**：拆出独立的 `DATA_FRAME_CH_USB` 与 `DATA_FRAME_CH_BLE` 状态机（`dataframe.c/h`）。
- **iOS 网页蓝牙慢且易掉线**：原版 `on_conn_params_evt()` 遇到手机拒绝参数更新就直接调用 `sd_ble_gap_disconnect()`，`20–75 ms` 连接间隔让读写像挤牙膏。**解法**：下探到苹果允许下限 **`15–30 ms`**、首轮协商缩短至 **`1 s`**、拒参不断连、动态吃满协商 MTU（`ble_get_nus_max_data_len()`）。
- **断流变“聋子”与写废空白卡**：扫卡途中 BLE 断开，设备会卡死在读卡器模式刷不开任何门；前面数据块失败还继续写第 3 块（尾块）会永久锁死测试卡。**解法**：固件内原子扫卡 `CMD 1053`（无论是否断连强制切回模拟态）+ 突发写 `CMD 2024`（`any_failed` 立刻熔断跳过尾块）。
- **社区轮槽分支伤 Flash 且易崩溃**：不少第三方轮槽代码每切一次槽就写一次 FDS Flash，纯高频卡还会误开 `LPCOMP` 触发重启。**解法**：`polling.c/h` 纯 RAM `nosave` 零磨损切槽、同频段隔离、中断 `volatile` 标志锁住命中槽、插 USB 自动暂停，并将配置隔离在 **`FDS 0x1002/0x1`**，与官方 `0x1001/0x1` 零冲突。

```mermaid
flowchart LR
    subgraph DESK["桌面端单机版 (Tarn.app / Tarn.exe / ELF)"]
      PY["零依赖标准库桥 (server.py + Win32 serial_win.py)"]
      NAT["原生多核 C 求解器 (HardNested / RF08S / Nested)"]
    end

    subgraph WEB["纯静态网页版 (GitHub Pages / Cloudflare / iPhone Bluefy)"]
      UI["Zero-CDN 前端 + Three.js 3D + 双语 i18n"]
      WASM["Web Worker WASM (30 KB mf_solvers.wasm)"]
    end

    subgraph HW["ChameleonUltra (nRF52840 · TarnFW v2.3.0-ux5.1)"]
      FR["CH_USB / CH_BLE 双通道帧状态机"]
      CMD["1052 快照 · 1053 原子扫卡 · 2023/2024 防砖突发读写"]
      POLL["polling.c 零磨损同频自动轮槽 (FDS 0x1002)"]
    end

    PY -->|"USB CDC 串口"| FR
    UI -->|"Web Serial / Web BLE (15–30 ms MTU)"| FR
    FR --> CMD
    FR --> POLL
```

*(完整协议表、设计权衡与 C 层改动详见 [**`docs/TARNFW.zh-CN.md`**](./docs/TARNFW.zh-CN.md)。)*

### 2. 把日常便利性做到“无感”
- **过闸机不用掏手机**：电池模式自动轮槽只轮换当前频段卡槽（`300–5000 ms` 可调），认证命中瞬间锁槽，离场 `2 秒` 后静默复原。
- **脱离电脑手机也能干活**：**长按 A 键（`≥1 s`）** 离线智能去重克隆（复用已有槽位密钥）；**长按 B 键（`≥1 s`）** 8 颗 LED 彩色电量计即按即看。
- **新手也能秒懂的操作引导**：高还原 3D 硬件孪生（可翻转查看正反双天线 + 引线式按键交互指南）、自动感应贴卡槽位、扇区 X-Ray 权限解剖器，重连设备自动后台跑 `mfkey32` 补全密钥。
- **iPhone 免装 App 无线用**：用 **Bluefy** 打开纯静态 HTTPS 地址，蓝牙秒连，所有计算全在手机本地 `30 KB` WASM Worker 完成。

### 3. 零依赖、零遥测的工程克制
- **告别 Electron 巨无霸与环境报错**：`server.py` 纯 Python 标准库运行，Windows 端用 `serial_win.py` 通过 `ctypes` 原生调 Win32 串口与注册表，免装 `pyserial`。
- **数据绝不出本机**：无云端、无统计脚本、自定义字典 `.dic`/`.txt` 仅驻留内存；可选本地访问锁（`scrypt` 密码 + TOTP MFA + 一次性恢复码，支持 `--reset-auth` 无损重置）。

### 4. 发布前真刀真枪的硬件在环排雷
在正式打 `v1.0.0` 前，我们拿救砖刷好 **`Iceman v4.23346` 的 Proxmark3 Easy 512KB** 和真实物理卡片对变色龙做了全链路压测，当场抓出并修掉了 **3 个单测 Mock 永远发现不了的真 Bug**：
1. **`AUTO_RECOVER_GUARD` 必现死锁**：`start_auto_recover_logs()` 持有非可重入 `threading.Lock` 时调用了 `_auto_recover_snapshot()`，第一次自动解侦测日志就把本地服务永久卡死。已改为 `RLock` + 无锁快照函数并补回归单测（`2f4bc23`）。
2. **`ATQA` 字节序反了**：导入卡槽默认写了大端 `0004`，但 ChameleonUltra 底层要求线序 `0400`，导致 PM3 报 `doesn't support standard iso14443-3 anticollision`。已全端统一为 `0400` 并补单测。
3. **纯静态 `dist=0` 卡早停优化**：实测遇到 `nt_enc` 恒定不变的普通静态白卡时，原逻辑会空跑 30 轮 `staticnested` 浪费 ~15 秒。已加入 `_StaticZeroDistError` 首轮探测即止，直接引导走 `~2 秒` 搞定的侦测模式 + `mfkey32`。

---

## 密码学能力与诚实边界

不吹牛、不画饼，写清楚每一种卡的真实边界：

| 卡片 / 加密类型 | 桌面端 Studio | Web / Bluefy 蓝牙 | 真实边界与实战路径 |
|---|---|---|---|
| **MIFARE Classic · 出厂/常见字典卡** | **支持** | **支持** | 内置极速 / 扩展字典 + 仅内存加载本地 `.dic`/`.txt` + `CMD 2023` 突发读（1K 约 `0.68 s`）。 |
| **MIFARE Classic · 弱/静态随机数 (`dist > 0`)** | **支持** | **支持** | 本地原生 C 或 `30 KB` WASM 直接跑通 `Darkside`、`Nested`、`StaticNested`。 |
| **纯静态随机数 (`dist = 0`, 恒定 `nt_enc`)** | **首轮早停 → 侦测** | **首轮早停 → 侦测** | 探测一次立刻跳过无效空跑；切侦测模式去门禁刷 2–3 次，`mfkey32` 约 `2 s` 破局。 |
| **国产 `FM11RF08S` 后门卡（0 已知密钥）** | **支持** | **支持** | `CMD 2014` + `2015` 配合 $O(N+M)$ `seednt16` 位图交集（IACR 2024/1275），普通卡约 `45 ms` 跳过。 |
| **M1 EV1 `HardNested` (`PRNG = 2`)** | **支持**（≥ 1 已知密钥） | **识别并引导** | 需约 `800 MB` 内存与多核原生 C（`studio/bin/hardnested`）；网页端引导回桌面端或侦测模式。 |
| **全加密且禁用 Darkside 的 M1（0 密钥）** | **需结合门禁侦测** | **需结合门禁侦测** | 纯贴卡无法暴力枚举 48 位 Crypto1；抓读卡器 Nonce 后离线 `mfkey32` 反解首把密钥。 |
| **CPU 卡 / DESFire / HID Seos** | **仅限仅认 UID 场景** | **仅限仅认 UID 场景** | **AES-128 / 3DES / SM4** 现代加密数学上不可离线破解；仅当门禁只核对 UID 时可用。 |

---

## 界面实录与图解

<p>
  <img src="./docs/screenshots/02-desktop-3d-guide.png" alt="交互式 3D 硬件按键指南" width="32%" />
  <img src="./docs/screenshots/06-desktop-xray-anatomy.png" alt="扇区体检与 X-Ray 权限解剖" width="32%" />
  <img src="./docs/screenshots/13-desktop-tarnfw-showcase.png" alt="TarnFW 自研固件架构视图" width="32%" />
</p>

<p>
  <img src="./docs/screenshots/09-mobile-wallet.png" alt="移动端卡包视图" width="24%" />
  <img src="./docs/screenshots/11-mobile-complete-sheet.png" alt="移动端密钥求解抽屉" width="24%" />
  <img src="./docs/screenshots/12-mobile-device-ble.png" alt="移动端蓝牙与轮槽设置" width="24%" />
  <img src="./docs/screenshots/14-mobile-tarnfw-showcase.png" alt="移动端 TarnFW 架构视图" width="24%" />
</p>

<sub>全部截图均经程序化高斯模糊脱敏。完整 14 图流程见 <a href="./docs/USER_MANUAL.zh-CN.md">USER_MANUAL.zh-CN.md</a>。</sub>

---

## 30 秒快速上手

### 1. 免硬件直接玩在线 3D Demo
直接打开 **[https://pileshit.github.io/tarn/](https://pileshit.github.io/tarn/)**（Chrome / Edge / iPhone **Bluefy**），默认进入纯前端 3D 演示模式；点 **连接设备** 即可通过 **USB 串口** 或 **蓝牙 BLE** 直连真机。

### 2. 桌面单机版（零依赖，开箱即用）
- **macOS (Apple Silicon / Intel)**：在 [Releases](https://github.com/pileshit/tarn/releases/tag/v1.0.0) 下载 `Tarn-1.0.0-macos-arm64.zip` 解压双击 `Tarn.app`；源码运行可直接 `./start-studio.sh`。
- **Windows 10/11 (x64)**：装好标准 Python 3.10+ 双击 `packaging\Tarn.bat`（或运行 `packaging\build-windows.ps1` 打独立 `.exe`）。
- **Linux**：安装 `packaging/99-chameleon-ultra.rules`（`sudo udevadm control --reload-rules`），执行 `./packaging/build-linux.sh` 或 `python3 packaging/launcher.py`。

### 3. 刷入 TarnFW 定制固件（`v2.3.0-ux5.1`，随时可无损回滚）
`dist/ultra-dfu-app-ux-v5.zip` 仅覆盖应用区、**绝不触碰 Bootloader**，[`backups/ultra-dfu-app-v2.3.0-stock.zip`](./backups/ultra-dfu-app-v2.3.0-stock.zip) 可随时刷回官方原版：
```bash
# 先停掉 Tarn 桌面服务防止串口抢占，设备进入 DFU 模式后执行：
python3 tools/dfu_flash.py /dev/cu.usbmodemXXXX dist/ultra-dfu-app-ux-v5.zip
```
若需从洁净上游 `firmware-repo` 子模块自行复现构建，直接执行 `./tools/apply_firmware_patch.sh`。

---

## 发布前隐私与完整性门禁

```bash
python3 tools/release_audit.py
node studio/tests/test_web_edition.mjs
python3 -m unittest discover -s studio/tests -v
```

**Norn Lab** 开源硬件系列首发作品（同系：`Tarn` · `ASKOS 风袋` · `Tyrfing` · `NIMO`）。

## 硬件设计相关工具

如果你正在用 AI 辅助设计自己的 PCB 或开源硬件，发板打样前可以用 [FabLock](https://fablock.io) 对原理图、Gerber、BOM 与 DFM 规则做确定性把关。

## 开源协议与合规声明
本项目基于 **GNU General Public License v3.0**（见 [LICENSE](./LICENSE)）开源，仅限个人合法门禁卡片备份与经授权的硬件安全研究使用，使用者需严格遵守所在地区法律法规。
