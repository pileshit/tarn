# TarnFW 增强固件设计白皮书：为什么重构官方原版？

> **TarnFW**（当前验证发布基线：**`v2.3.0-ux5.1`**，累计源码补丁 [`dist/firmware-ux-v5.patch`](../dist/firmware-ux-v5.patch)）是 **Norn Lab** 基于官方 [`RfidResearchGroup/ChameleonUltra`](https://github.com/RfidResearchGroup/ChameleonUltra) `v2.3.0` 深度重构的开源固件。  
> **这份白皮书重点回答一个问题**：既然已经有官方固件和电脑端软件，**为什么还要动固件层、每一项设计分别为了解决哪类“只在固件里才能根治”的真实痛点？**

[English Architecture Whitepaper](./TARNFW.en.md) · [用户操作手册](./USER_MANUAL.zh-CN.md) · [部署与刷机手册](./DEPLOYMENT.zh-CN.md)

---

## 一、设计动机：官方原版 `v2.3.0` 为什么还不够用？

Chameleon Ultra 的硬件底座非常扎实（`nRF52840` + `8` 个独立 HF/LF 卡槽），但在真实高频日常使用与移动网页端（尤其是 **iPhone Bluefy Web Bluetooth**）上，单靠改上位机软件会直接撞上三堵**硬件/固件墙**：

1. **无线连接慢、易断、怕并发**：原版设计默认“桌面工具通过 USB 独占操作、手机偶尔连一次蓝牙”；一旦进入无需装 App 的 Web Bluetooth + 桌面并行时代，**20–75 ms 蓝牙慢间隔、并发帧交错错乱、以及 20+ 次串行状态查询**会让扫卡、读扇区和切槽显得卡顿甚至断联。
2. **多卡通勤要低头“猜槽”，不带电脑无法抓卡**：带着 8 张卡站在闸机前还要拿出来看灯、按 A/B 试槽；想临时录一张新卡或看精确电量，离开电脑/手机往往做不到——而社区部分“自动轮槽”修改版又因盲目落盘、跨频乱跳和碰撞比较器埋下**闪存磨损与硬重启隐患**。
3. **异常断联容易留坑，批量写卡误伤控制块**：如果在读卡器模式中途蓝牙断开，或扇区前几个数据块写失败却继续覆盖控制块（Trailer），轻量级问题会变成“门禁突然刷不开”或“空白卡被锁死”。

**TarnFW 的设计原则**：**所有必须在微秒/中断/射频状态机层面守住的安全性、低延迟与硬件保护，全部下沉到固件内解决；所有用户设置保持与官方 `v2.3.0` 兼容，Bootloader 零改动且随时可无损回滚。**

---

## 二、六大自研设计：每一处改动背后的真实问题与取舍

### 1. USB / BLE 双通道彻底解耦（`dataframe.c/h`）
- **真实痛点**：边用 USB 插在电脑上观察控制台状态、边拿手机打开 Bluefy 蓝牙测试时，设备频繁出现莫名其妙的超时、CRC 报错甚至卡死，需要重插数据线才能恢复。
- **为什么只改上位机解决不了？** 上位机（电脑和手机）各自独立发送指令，彼此看不到对方正在传输；而原版固件底层只维护了一套全局共用的帧接收缓冲区，USB 的半包和 BLE 的半包在内存里拼成了一锅粥。
- **TarnFW 底层解法**：
  - 将帧状态机显式拆为两条互不干扰的通道：`DATA_FRAME_CH_USB` 与 `DATA_FRAME_CH_BLE`（`data_frame_receive_ch()`）；
  - 任一物理链路断开时只复位自己的半包缓存（`data_frame_reset_ch()`），响应帧通过 `data_frame_get_active_channel()` 精准原路返回，互不串扰。

```mermaid
flowchart LR
    USB["桌面端 USB CDC"] -->|"data_frame_receive_ch(CH_USB)"| P_USB["USB 独立帧状态机"]
    BLE["手机 Bluefy BLE NUS"] -->|"data_frame_receive_ch(CH_BLE)"| P_BLE["BLE 独立帧状态机"]
    P_USB -->|"断开仅复位 USB 缓存"| CMD["app_cmd 统一指令分发"]
    P_BLE -->|"断开仅复位 BLE 缓存"| CMD
    CMD -->|"路由回 active_channel"| TX{"原路回包"}
    TX -->|CH_USB| USB_OUT["USB CDC TX"]
    TX -->|CH_BLE| BLE_OUT["BLE NUS TX"]
```

### 2. Apple / Bluefy 极速 BLE 栈（`ble_main.c/h`）
- **真实痛点**：在 iPhone **Bluefy** 或 macOS 上用浏览器通过 Web Bluetooth 连接变色龙时，刷新卡槽、全卡读取和解密交互比 USB 慢数倍，而且经常连上几秒后无故掉线。
- **为什么不能只靠网页侧加速？** 蓝牙连接节奏（Connection Interval）和 ATT MTU 协商由从机硬件（`nRF52840`）主动声明；原版 `20–75 ms` 间隔在 iOS 上会拉高往返延迟，更致命的是原版在 `BLE_CONN_PARAMS_EVT_FAILED` 时直接调用 `sd_ble_gap_disconnect` 主动踢断连接——一旦系统侧暂时拒绝参数更新就会直接掉线。
- **TarnFW 底层解法**：
  - 将连接间隔压紧至 **`15–30 ms`**（Apple Accessory 规范允许的最低延迟区间，且满足 `MAX >= MIN + 15 ms`），首次参数协商从 `5s` 提前至 **`1s`**；
  - 对端拒绝参数协商时改为温和记录日志并**保留连接不断线**；同时暴露 `ble_get_nus_max_data_len()` 动态读取实际协商的 NUS 最大载荷长度，让网页端分片跑满真实吞吐上限。

### 3. `1052` 1-RTT 快照、`1053` 原子扫卡与 `2023/2024` 防砖扇区突发（`app_cmd.c` / `data_cmd.h`）
这一组指令专门针对**“蓝牙长链路上每一轮往返都很贵，且链路可能随时被息屏/拿远打断”**：

| 问题场景 | 原版行为为什么出事故？ | TarnFW 原语与保护机制 |
|---|---|---|
| **打开控制台刷新状态慢** | 上位机需要连续发 20+ 条指令逐个询问电量、模式、激活槽位和 8 槽名称/UID/ATQA/SAK | **`1052`（`DATA_CMD_GET_STUDIO_SNAPSHOT`）**：固件在 **1 次往返（1-RTT）** 内打包返回全部 8 槽摘要、电量、模式与侦测日志计数，冷启动延迟降至毫秒级。 |
| **扫卡途中切走或断连后，变色龙在门禁上失灵** | 原版需上位机先发“切入 Reader 态”、再发扫卡、最后再发“切回 Emulator 态”；若第二步结束前蓝牙断开，硬件会一直卡在 Reader 模式发载波而不响应门禁读卡器 | **`1053`（`DATA_CMD_ATOMIC_CARD_SCAN`）**：把“切入 Reader → 依次扫 HF 14A / LF → **无论命中与否强制切回 Emulator**”收拢成固件内原子状态机，断联也不留坑。 |
| **M1 扇区读写慢，且写半截极易锁死测试白卡** | 逐块单独发送认证 + 读写请求在 BLE 下耗时极长；若前 3 个数据块写失败、但第 4 块（Trailer 控制块）把新密钥和严苛控制位写进去了，整张卡直接变砖 | **`2023` / `2024` 突发读写 + Trailer 防砖守卫**：单次认证连续读写整扇区；写入时用 `mf1_sector_trailer_blk()` 校验，一旦同批前序数据块写入失败（`any_failed`），**立即熔断跳过控制块写入**，再结合 `mf1_decode_access()` 验校访问位，护住测试白卡。 |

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

### 4. 读卡器场自动轮槽（`rfid/polling.c/h` · 命令 `1050` / `1051`）
- **真实痛点**：把多张小区/公司/车库卡放进变色龙，核心目的就是代替厚重一叠门禁卡——但站在闸机前还要拿在手里按 A/B 切换猜槽位，体验并不无感。
- **为什么不能直接照搬社区盲轮实现？** 我们审计了上游社区实现并直接修掉了 4 个真机致命缺陷：
  1. **命中后仍继续盲转** → 原版不知道读卡器何时认可了当前槽位。TarnFW 挂钩了 HF 仿真成功事件（MF1 三步认证成功 / NTAG `PWD_AUTH` 通过 / Ultralight-C 校验通过），经由 `volatile` 中断→主循环闩锁**在门开瞬间锁定中奖槽位**（离开读卡器 2 秒后再恢复原默认槽）；*（注：LF 125 kHz 物理层没有双向应答，无法得知读卡器是否认可，LF 会话诚实维持同频轮换直到离开读卡器。）*
  2. **站闸机前狂磨 Flash 寿命** → 社区版每次切槽都走持久化路径，站一分钟等于上百次 FDS 擦写。TarnFW 新增 **`nosave` 纯 RAM 切槽**，轮换期间 **0 次 Flash 写入**，默认间隔 `1000 ms`（支持 `300–5000 ms` 可调）。
  3. **跨频盲轮 + 触碰 `LPCOMP` 触发硬重启** → 在纯 HF 卡槽下盲目开启低频场比较器 `LPCOMP` 会因状态断言直接触发 `APP_ERROR_CHECK` 硬重启；跨频轮换还会把 HF 会话卡死在纯 LF 槽上。TarnFW 改为**会话起点严格锁死同频段轮换**（HF 只轮 HF 槽，LF 只轮 LF 槽），并通过 `lf_tag_em_is_reader_active()` 只读仿真状态标志，永不碰硬件 `LPCOMP`。
  4. **破坏官方配置兼容 + 与 USB 调试打架** → 插着电脑改槽位时自动轮槽会抢切当前槽。TarnFW **连接 USB 时自动暂停轮槽**，并将开关与间隔单独写入 **`FDS 0x1002/0x1`**（保持官方 **`0x1001/0x1`** 原封不动）。

```mermaid
flowchart TD
    CFG["FDS 0x1002 / 0x1 (与原厂 0x1001 完全隔离)"] --> POLL["polling_process 主循环"]
    POLL --> USB{"USB 已连接?"}
    USB -->|是| PAUSE["自动暂停 (防止与控制台抢槽)"]
    USB -->|否| FIELD{"检测外部读卡器场"}
    FIELD -->|"HF 14A 帧活动"| HF["仅轮换 HF 启用槽 (RAM nosave)"]
    FIELD -->|"LF 仿真活跃 (不碰 LPCOMP)"| LF["仅轮换 LF 启用槽 (RAM nosave)"]
    HF --> AUTH{"MF1 或 NTAG 认证命中?"}
    AUTH -->|是| LOCK["IRQ 置位 volatile 闩锁 -> 锁定该槽停转"]
    AUTH -->|否| HF
    LOCK --> LEAVE["离开读卡器 2s -> 恢复原默认槽位"]
    LF --> LEAVE
```

### 5. 脱机双键工效与热拔插防丢（`app_main.c`）
- **真实痛点**：外出遇到一张简单卡只想立刻录进空槽，或出门前想确认剩余电量，还要掏手机连蓝牙太过繁琐；拔掉 USB 数据线瞬间也可能打断未保存的槽位更改。
- **TarnFW 底层解法**：
  - **长按 A（`>=1s`）智能去重克隆**：完全脱离电脑/手机执行 HF → LF 扫描，自动读取并解码控制位（`mf1_trailer_exposes_key_b`）及全槽已有扇区密钥池（`smart_dict_add`），去重识别是否已录入、自动补全残缺槽或写入新空槽，用单灯跑马青灯表示进度、绿/蓝/黄/红明确给出结果，任意按键随时中止。
  - **长按 B（`>=1s`）实体电量计**：即时触发 `ble_battery_sample_now()` 采样 ADC 电压，按比例点亮 1–8 颗 LED 持续 5 秒（青 `>75%` · 绿 `>50%` · 黄 `>25%` · 红 `<=25%`）。
  - **USB 拔线延迟落盘（`g_usb_unplug_save_pending`）**：在 CDC 物理断开后安全触发一次保存，避免热拔插撕裂数据。

### 6. 不留后患的可逆与开源透明架构
- **为什么坚持只改应用区 + 提供官方源码级补丁？** 用户敢于刷机尝试的前提是“永远有后悔药，且能看清改了哪一行代码”。
- **实现边界**：所有 `dist/*.zip` DFU 升级包只覆盖 nRF52840 应用分区，**永不触碰 Nordic Bootloader**，10 秒内随时用 [`tools/dfu_flash.py`](../tools/dfu_flash.py) 刷回官方 [`backups/ultra-dfu-app-v2.3.0-stock.zip`](../backups/ultra-dfu-app-v2.3.0-stock.zip)；开源仓库保留洁净上游 `v2.3.0` 子模块，运行 [`./tools/apply_firmware_patch.sh`](../tools/apply_firmware_patch.sh) 即可逐字节无损还原全部定制修改。

---

## 三、Web / 桌面 / 移动端内置固件架构视图

在控制台任意端点击 **「TarnFW 特性」** 或 **「设置 → 查看自研设计」**，即可直接对照当前硬件运行版本（已识别 `v2.3.0-ux5.1` 时自动亮绿条），并查阅全套自研能力与原版对照表：

<p>
  <img src="./screenshots/13-desktop-tarnfw-showcase.png" alt="桌面端 TarnFW 固件架构展示弹窗" width="71%" />
  <img src="./screenshots/14-mobile-tarnfw-showcase.png" alt="移动端 TarnFW 固件架构展示弹窗" width="24%" />
</p>

---

## 四、对比官方原版 `v2.3.0` 速查矩阵

| 维度 | 官方原版 `v2.3.0` | **TarnFW (`v2.3.0-ux5.1` 基线)** | 根治的痛点 |
|---|---|---|---|
| **USB + BLE 并行** | 共用全局帧解析器 | `DATA_FRAME_CH_USB` / `DATA_FRAME_CH_BLE` 双状态机 | 插线调电脑同时连手机不再串包断流 |
| **Apple / Bluefy BLE** | `20–75 ms`，拒参直接 `disconnect` | `15–30 ms`、`1s` 协商、拒参保持在线、动态 MTU | 解决 iPhone Web BLE 慢与频繁掉线 |
| **初始化与扫卡** | 多轮查询 + 手动切模式 | `1052` 1-RTT 快照 + `1053` 原子扫卡自动复原 | 秒开刷新 + 断联绝不卡死在读卡器模式 |
| **扇区突发读写** | 逐块单独往返 | `2023/2024` 单次认证整扇区 + 前序失败熔断控制块 | BLE 读写提速且严防锁死空白卡 |
| **贴读卡器轮槽** | 无（或社区版盲转磨 Flash / 碰 `LPCOMP` 重启） | 同频隔离 + RAM `nosave` 零磨损 + HF 认证瞬锁 | 无感刷门禁、零磨损、不重启、USB 自动暂停 |
| **离线双键工效** | 短按切槽为主 | 长按 A 智能去重克隆 + 长按 B 8 灯彩色电量计 | 脱机现场抓卡与看电量 |
| **配置兼容与回滚** | `FDS 0x1001/0x1` | 轮槽隔离存于 `FDS 0x1002/0x1`，Bootloader 零改动 | 回滚官方 App 设置零冲突，一键刷回 `v2.3.0` |

---

## 五、工程附录：协议指令表与版本演进

| 命令号 | 符号定义 | 功能说明 |
|---|---|---|
| `1050` | `DATA_CMD_GET_POLLING_CONFIG` | 读取自动轮槽开关状态与间隔（`[enable u8][interval_ms u16 BE]`） |
| `1051` | `DATA_CMD_SET_POLLING_CONFIG` | 更新并立即写入独立 `FDS 0x1002/0x1` 记录 |
| `1052` | `DATA_CMD_GET_STUDIO_SNAPSHOT` | 1-RTT 获取全部 8 槽摘要、电量、设备模式与侦测日志计数 |
| `1053` | `DATA_CMD_ATOMIC_CARD_SCAN` | 原子执行 HF→LF 扫卡，结束无论成败强制回归 Emulator 模式 |
| `2023` | `DATA_CMD_MF1_READ_SECTOR_BLOCKS` | 单次硬件认证连续突发读取同扇区多个数据块 |
| `2024` | `DATA_CMD_MF1_WRITE_SECTOR_BLOCKS` | 单次硬件认证突发写入整扇区（前序失败自动中止控制块写入） |

- **演进记录**：`v1 / v2`（串口基础稳定修复） → `v3`（长按 A 去重克隆 + 长按 B 电量灯效） → `v4.2`（`polling.c/h` 自动轮槽与 `FDS 0x1002` 隔离） → **`v5.1` TarnFW 基线**（USB/BLE 双通道解耦 + `15–30 ms` Apple 友好 BLE + `1052`/`1053`/`2023`/`2024`）。
