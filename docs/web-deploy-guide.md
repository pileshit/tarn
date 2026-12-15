# Chameleon Studio 纯静态网页版部署与真机蓝牙联调指南

`studio/web/` 已完整内置 **Web Bluetooth (BLE)**、**Web Serial (USB)** 与 **WebAssembly (C-to-WASM) 本地密码求解器**，可直接作为零后端纯静态站点部署到 **Cloudflare Pages** 或 **GitHub Pages**。所有蓝牙通信与扇区破解/反推计算 100% 在用户浏览器本地完成，任何密钥与卡槽数据都不会上传到服务器。

---

## 一、快速部署方式（二选一，约 1 分钟上线）

### 方案 A：部署到 Cloudflare Pages（国内访问最快，推荐）
1. 本地验证已包含项目根目录配置 `wrangler.toml` 与缓存头 `studio/web/_headers`。
2. **命令行一键部署**：
   ```bash
   npx wrangler pages deploy studio/web --project-name chameleon-studio
   ```
   部署完成后会直接得到 `https://chameleon-studio.pages.dev`（自动带 HTTPS）。
3. **或绑定 GitHub 仓库自动部署**：
   - 登录 Cloudflare Dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**；
   - **Build command** 留空；
   - **Build output directory** 填 `studio/web`。

### 方案 B：部署到 GitHub Pages（全自动零运维）
1. 将仓库中的 `packaging/deploy-github-pages.yml` 复制到 `.github/workflows/deploy-github-pages.yml`。
2. 在 GitHub 仓库 **Settings → Pages** 中将 **Source** 改为 **GitHub Actions**。
3. 每次推送到 `main` 分支，GitHub Actions 会自动将 `studio/web` 发布到 `https://<你的用户名>.github.io/<仓库名>/`（所有静态资源均采用 `./` 相对路径，天然兼容二级目录）。

---

## 二、真机联调矩阵与操作步骤

| 终端 / 浏览器 | 连接协议 | 适用场景与注意事项 |
|---|---|---|
| **iPhone / iPad · Bluefy 浏览器** | **Web Bluetooth (BLE)** | iOS Safari 不支持网页蓝牙；从 App Store 安装免费版 **Bluefy**，打开你的 HTTPS 地址即可无线连接 |
| **Android · Chrome / Edge** | **Web Bluetooth (BLE)** | 直接用系统 Chrome 打开 HTTPS 地址，顶部点「点击连接设备」→「通过蓝牙连接」 |
| **macOS / Windows · Chrome / Edge** | **Web Serial (USB)** 或 **Web BLE** | USB 有线连接吞吐量远高于蓝牙，全卡 16 扇区读取与 `Nested` 求解速度更快 |

### iPhone + Bluefy 首次蓝牙配对步骤
1. 打开部署好的 HTTPS 网址（或先在电脑端本地 Studio 用局域网预览，但真蓝牙**必须走 HTTPS**）。
2. 在 Bluefy 中允许使用蓝牙权限。
3. 轻按一下 **Chameleon Ultra** 机身上的 A 或 B 键唤醒设备（避免休眠状态广播停止）。
4. 点击页面顶部 **`点击连接设备`**（或底部「设备」标签内的 **`蓝牙连接设备`**）→ 选择 **`ChameleonUltra`**。
5. 如果系统弹出蓝牙配对码提示，输入固件默认 PIN 码 **`123456`**（如果此前在官方 App 修改过 BLE 密钥，请使用你修改后的 PIN）。
6. 顶部状态显示 **`蓝牙已连接 · 100%`**，卡片列表实时同步出你的真机 8 个卡槽即表示联调成功。

---

## 三、本地开发与离线模拟验证说明
- **运行本地带 Python 硬件桥的桌面服务**（`http://127.0.0.1:8765/`）：自动走本地串口 + 原生求解器。
- **调试纯静态网页模式**：使用任意静态服务器托管 `studio/web/` 后，在网址后附加 **`?mode=web`**（例如 `http://127.0.0.1:8770/?mode=web`）即可零报错验证完整前端与 WASM 流程。
- **重新编译 WASM 求解器**（如后续修改了 C 源码）：运行 `bash studio/tools/build_wasm.sh`（自动调用本地 `emcc` 或 Docker `emscripten/emsdk:latest`）。
