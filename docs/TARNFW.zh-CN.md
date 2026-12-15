# TarnFW 增强固件架构与设计白皮书（简体中文）

> **TarnFW**（当前验证发布基线：**`v2.3.0-ux5.1`**，源码补丁 [`dist/firmware-ux-v5.patch`](../dist/firmware-ux-v5.patch)）是 **Norn Lab** 基于官方 [`RfidResearchGroup/ChameleonUltra`](https://github.com/RfidResearchGroup/ChameleonUltra) `v2.3.0` 深度重构的开源固件。它面向**真机多端并发、iPhone Bluefy 高速蓝牙、零磨损智能轮槽、离线单机克隆与防变砖批量写卡**场景而设计，并**严格保持与官方原版设置的二进制兼容与一键无损回滚能力**。

[English Architecture Whitepaper](./TARNFW.en.md) · [用户操作手册](./USER_MANUAL.zh-CN.md) · [部署与刷机手册](./DEPLOYMENT.zh-CN.md)

---

## 1. 对比官方原版 `v2.3.0`：核心差异一览

| 维度 | 官方原版 `v2.3.0` | **TarnFW (`v2.3.0-ux5.1` 基线)** | 实战收益 |
|---|---|---|---|
| **USB + BLE 并行收发** | 共用同一全局帧解析缓冲 | **USB / BLE 双通道彻底解耦**（`DATA_FRAME_CH_USB` / `DATA_FRAME_CH_BLE`） | 插着 USB 调试或同时连手机 BLE 时不再串包、错帧或断流 |
| **Apple / iPhone Bluefy BLE** | 连接间隔 `20–75 ms`，参数协商被拒直接断连 | **`15–30 ms` 高速连接间隔**（Apple Accessory 下限）、`1s` 首轮协商、拒参不断连、动态高 MTU 分片 | iPhone Bluefy / macOS 蓝牙读卡、解密与切槽吞吐大幅提升且不掉线 |
| **状态同步与双频扫卡** | 需几十次往返轮询（查电量、逐槽属性、切模式、扫卡） | **`1052` 1-RTT 全局快照** + **`1053` 原子双频扫卡** | 启动刷新秒级完成，扫卡结束固件侧自动恢复模拟态，绝不遗留读卡器阻塞模式 |
| **扇区读 / 写效率与安全** | 按块逐条认证与传输 | **`2023` / `2024` 单次认证整扇区突发读写** + 控制块校验守卫 | 大幅压低 BLE 往返；前置块写入失败时自动熔断跳过控制块（Trailer），严防锁死废卡 |
| **贴读卡器自动轮槽** | 仅支持手工按 A/B 盲切（社区方案常磨损 Flash） | **`polling.c/h`（`1050` / `1051`）**：同频隔离、纯 RAM 轮换、认证命中即锁槽、USB 态暂停 | 站闸机前不用按按键即可自动试槽开门，零 Flash 擦写磨损 |
| **离线单机操作** | 短按切槽为主 | **长按 A**：HF→LF 智能去重克隆（复用全槽密钥）<br>**长按 B**：1–8 颗 LED 彩色电量计 | 不带电脑手机也能现场抓卡补槽、查看精确电量 |
| **设置兼容性与刷机回滚** | `FDS 0x1001/0x1` | 轮槽配置独立存放于 **`FDS 0x1002/0x1`**，Bootloader 零改动 | 回滚官方原版 App/固件时原厂设置零错乱，随时刷回 `v2.3.0` |

---

## 2. 七项核心自研固件设计详解

### 2.1 USB / BLE 双通道独立帧状态机（`dataframe.c/h`）
- **原版痛点**：原版固件使用单一静态帧缓冲区处理上位机数据，当桌面 USB 与手机 BLE 同时发送心跳或指令时，字节流交错会导致 CRC 校验失败或指令错乱。
- **TarnFW 设计**：
  - 将收包通道显式拆分为 `DATA_FRAME_CH_USB` 与 `DATA_FRAME_CH_BLE`，各自拥有独立状态机与缓冲区（`data_frame_receive_ch()`）；
  - 任一通道断开时仅复位本通道解析器（`data_frame_reset_ch()`），回包路由精准回到触发指令的当前通道（`data_frame_get_active_channel()`）。

### 2.2 Apple / Bluefy 友好高速蓝牙栈（`ble_main.c/h`）
- 连接间隔由 `20–75 ms` 收紧至 **`15–30 ms`**（符合 Apple 配件低延迟规范，并满足 `MAX >= MIN + 15 ms`），首次连接参数更新延迟从 `5s` 缩短至 **`1s`**；
- 当外设/手机拒绝参数更新（`BLE_CONN_PARAMS_EVT_FAILED`）时，仅记警告日志而**不再调用 `sd_ble_gap_disconnect` 强踢断连**；
- 新增 `ble_get_nus_max_data_len()` 动态读取当前协商后的 Nordic UART 最大负载长度，使网页端 BLE 分片传输跑满单连接最大吞吐。

### 2.3 低 RTT 原子指令与防变砖扇区突发读写（`app_cmd.c` / `data_cmd.h`）
- **`1052`（`DATA_CMD_GET_STUDIO_SNAPSHOT`）**：单次请求打包返回激活槽号、8 个槽位的启用状态/名称/UID/ATQA/SAK/卡片类型、设备模式、电池电压/百分比与侦测日志计数，把控制台初始化几十次串口往返压成 **1-RTT**。
- **`1053`（`DATA_CMD_ATOMIC_CARD_SCAN`）**：在固件内部完成「切入 Reader 态 → HF ISO14443-A 探卡 → 未命中转 LF EM410x/HID 探卡 → **无论成功与否强制恢复 Emulator 态**」的原子序列，彻底消除异常断连把设备卡死在读卡器模式的问题。
- **`2023` / `2024`（`DATA_CMD_MF1_READ_SECTOR_BLOCKS` / `WRITE_SECTOR_BLOCKS`）**：单次硬件认证后连续读写整个扇区数据块，显著降低高频/BLE 读写延迟；写入包含 **Trailer（控制块）防砖守卫**：若同批前序数据块写入出现失败，强制中止写入该扇区控制块，避免错误写入访问位或密钥把用户手头的普通测试卡锁死。

### 2.4 读卡器场自动轮槽引擎（`rfid/polling.c/h` · 命令 `1050` / `1051`）
面向多门禁卡日常无感刷卡场景重写，解决了社区早期方案的 3 个工程隐患：
1. **同频段严格隔离**：在会话起点判断外部读卡器频段——收到 14A 帧只轮换启用了 HF 的槽位，检测到 LF 读卡器活跃（`lf_tag_em_is_reader_active()`，只读仿真态标志，**绝不碰撞未初始化的 `LPCOMP` 比较器避免硬重启**）只轮换 LF 槽位。
2. **纯 RAM 零闪存磨损切换**：轮换期间调用 `tag_emulation_change_slot(..., nosave)` 只在 RAM 切槽，不反复擦写 FDS Flash；轮换默认间隔 **`1000 ms`**（可在 **`300–5000 ms`** 之间配置），离开读卡器 2 秒后自动恢复原默认槽位。
3. **IRQ 安全认证锁定 + 防冲突保护**：在 HF 仿真成功完成认证（MF1 三步认证成功 / NTAG `PWD_AUTH` 通过 / Ultralight-C 校验通过）后置位 `volatile` 闩锁，主循环立即锁定该槽位停止轮换（开闸即停）；同时 **USB 连接期间自动暂停轮槽**，避免与桌面控制台抢占当前卡槽；配置独立保存在 **`FDS 0x1002/0x1`**，不修改原厂设置结构体 **`0x1001/0x1`**。

### 2.5 长按 A 智能去重克隆 & 2.6 长按 B 电量灯效（`app_main.c`）
- **长按 A（`>=1s`）智能克隆**：完全离线执行 HF → LF 扫描，自动读取并解码扇区控制位（`mf1_decode_access`）与暴露可读的 Key B（`mf1_trailer_exposes_key_b`），在全部 8 个卡槽中复用已收集字典密钥尝试补全数据，自动去重合并或填入空槽；全程以单颗跑马灯（青灯扫描）与明确终态色灯反馈结果，任一按键可即时中止。
- **长按 B（`>=1s`）实体电量计**：即时触发 `ble_battery_sample_now()` 采样 ADC 电量，按比例点亮 1–8 颗 LED 持续 5 秒（青 `>75%` · 绿 `>50%` · 黄 `>25%` · 红 `<=25%`）。
- **USB 拔线延迟安全落盘**：`g_usb_unplug_save_pending` 在拔掉数据线后平稳完成待保存槽位落盘，防止热拔插瞬间打断 Flash 写入。

### 2.7 安全与可逆设计（App 区隔离 & 一键回滚）
- 所有固件包仅刷写 nRF52840 应用区，**永不修改 Bootloader**；
- 使用 [`tools/dfu_flash.py`](../tools/dfu_flash.py) 可在 10 秒内随时无损回滚到 [`backups/ultra-dfu-app-v2.3.0-stock.zip`](../backups/ultra-dfu-app-v2.3.0-stock.zip) 官方原版固件；
- 源码仓库以洁净上游 `v2.3.0` 作为 submodule，运行 [`tools/apply_firmware_patch.sh`](../tools/apply_firmware_patch.sh) 即可幂等重现全部定制固件源码（补丁文件经过 `diff -rq` 逐字节校验零差异）。

---

## 3. 新增协议指令与版本演进速查

### 新增协议命令表（[`data_cmd.h`](../dist/firmware-ux-v5.patch)）

| 命令号 | 宏定义 | 方向 / 用途 |
|---|---|---|
| `1050` | `DATA_CMD_GET_POLLING_CONFIG` | 读取自动轮槽开关状态与间隔（`[enable u8][interval_ms u16 BE]`） |
| `1051` | `DATA_CMD_SET_POLLING_CONFIG` | 设置并持久化自动轮槽配置到独立 `FDS 0x1002/0x1` |
| `1052` | `DATA_CMD_GET_STUDIO_SNAPSHOT` | 1-RTT 获取全部 8 槽摘要 + 电量 + 模式 + 侦测日志计数 |
| `1053` | `DATA_CMD_ATOMIC_CARD_SCAN` | 原子扫卡（HF→LF），结束后保证固件回归 Emulator 模式 |
| `2023` | `DATA_CMD_MF1_READ_SECTOR_BLOCKS` | 单次认证连续突发读取同扇区多个块 |
| `2024` | `DATA_CMD_MF1_WRITE_SECTOR_BLOCKS` | 单次认证连续突发写入同扇区多个块（含前序失败熔断控制块保护） |

### 演进路线（`dist/` 产物与补丁一一对应）
- `v1 / v2`（[`firmware-ux-v1.patch`](../dist/firmware-ux-v1.patch) / [`v2`](../dist/firmware-ux-v2.patch)）：底层串口稳定性修复与基础响应优化
- `v3`（[`firmware-ux-v3.patch`](../dist/firmware-ux-v3.patch)）：长按 A 智能去重克隆 + 长按 B 电量计 + 两轮静态与安全审计修复
- `v4.2`（[`firmware-ux-v4.patch`](../dist/firmware-ux-v4.patch)）：`polling.c/h` 自动轮槽引擎（同频隔离 / RAM 切换 / IRQ 认证闩锁 / 4 字节对齐独立 `FDS 0x1002` 记录）
- **`v5.1`（当前 TarnFW 发布基线）**：[`firmware-ux-v5.patch`](../dist/firmware-ux-v5.patch)（USB/BLE 双通道解耦 + `15–30ms` Apple 友好 BLE + `1052`/`1053`/`2023`/`2024` 高速与安全原语）
