# 批量抠图 & 场景换图工作台（Cutout & Pattern Studio）

一款轻量、纯本地运行的 AI 电商作图辅助工作台，聚焦两个高频工作流：**批量抠图** 与 **场景换图**。

> 使用前请先阅读 [免责声明与合规使用说明（DISCLAIMER.md）](./DISCLAIMER.md)。本项目不内置任何账号或 API 密钥，所有数据均保留在你的本机。

---

## 核心功能

### 1. 批量抠图（`/pod/cutout`）
- **开箱零配置可用**：默认启用 **「免配置直出模式」**，无需购买或填写任何 API Key，扫码登录豆包后即可直接拖入商品图片开始抠图。
- **可选 VLM 精细反推**：在「设置」页可随时切换为 **外部 VLM API 看图反推**（支持任意 OpenAI 兼容视觉模型、自动拉取 `/models` 列表、配置推理强度与一键测试连接），搭配品类词库获得更细致的还原效果。
- **本地拖图 / 可选订单拉图**：默认专注纯本地拖图/多选上传；有淘金出海账号的用户可在「设置」页一键开启订单拉取（按 SKC 去重、token 过期自动续期）。
- **精细化逐张控制**：内置常用品类词模板（地垫 / 盖毯 / 收纳箱），支持单张手填提示词、额外角度参考图、逐张出图比例、工厂加宽 2cm（镜像 / 纯色）、智能补直角与产物质量自检。
- **半自动可控执行**：关闭所有无人值守后台定时任务，支持暂停 / 继续、单张重抠插队、全屏原图 vs 产物对比，以及一键「发去换图」。

### 2. 场景换图（`/pod/pattern`）
- **场景底图预设库**：支持上传/粘贴场景底图并存为预设，支持星标、场景标签、排序、重命名与 `Ctrl+点击` 多选底图。
- **批量换图**：一张或多张场景底图 × N 张印花/商品图案，自动注入图案主色校验，支持结果全屏对比与一键导出到桌面。
- **豆包登录态提醒**：页头实时显示豆包窗口状态，一键打开登录窗口。

### 3. 系统设置（`/settings`）
- **浏览器与账号管理**：自动探测本机 Chrome / Chromium / Edge（也支持手动指定路径）；默认配置 1 个豆包账号，支持可视化增删多账号加速；可选开关「启用淘金出海订单拉取」（默认关闭，纯本地用户零干扰）。
- **提示词反推模式（免配置直出 / VLM API）**：默认 **免配置直出**（无需 API Key）；可随时切换为 **外部 VLM API 反推**，填写 OpenAI 兼容地址 / 模型（支持一键拉取列表）/ Key / 推理强度并测试连接。
- **工作目录与并发**：可视化配置收件目录、产物目录、提示词留档目录与反推并发数。

---

## 环境要求

- **Node.js** `>= 22.0.0`（使用了内置 `WebSocket` 与 `fetch`）
- 本机已安装 **Google Chrome / Microsoft Edge / Chromium**（用于开启独立登录态的专用浏览器窗口）

---

## 快速开始（零配置上手）

### 方式一：下载 Windows 绿色免安装版（推荐，无需安装 Node.js）
1. 前往 [**Releases 页面**](https://github.com/wanghanhaocoding/cutout-pattern-studio/releases/latest) 下载 `cutout-pattern-studio-windows-x64.zip` 并解压；
2. 双击目录里的 **`启动.cmd`**（已内置便携版 Node.js 运行时，自动拉起本地服务并打开浏览器 `http://127.0.0.1:8787`）；
3. 退出时双击 **`停止.cmd`**。

> 如 Windows 首次运行弹出 SmartScreen 提示，点击「更多信息 → 仍要运行」即可。

### 方式二：源码运行（需 Node.js >= 22）
- **Windows 一键启动**：直接双击根目录 **`启动.cmd`**（首次运行会自动执行 `npm install`，随后拉起前后端并打开 `http://localhost:5173`）。
- **命令行启动**：
```bash
# 1. 安装依赖
npm install

# 2. 启动前后端
npm run dev:all
```

打开工作台后只需 **1 步** 即可开始使用：
1. 点击页面顶部的 **「打开豆包扫码登录」** 完成登录（登录态仅保存在你本机）；
2. 直接拖入商品图即可 **批量抠图**，或切到 **「场景换图」** 上传场景底图 + 图案开始换图（无需配置任何 API Key）。

> 如需更精细的品类反推效果、双账号并行加速或淘金出海订单拉取，随时进入顶栏 **「设置」** 页开启即可。

### 自动构建发布包（维护者）
仓库内置了 `.github/workflows/release.yml`：推送 `v*` 标签（如 `git tag v0.1.0 && git push --tags`），或在 GitHub 仓库的 **Actions → Release Windows Portable → Run workflow** 手动触发，即会自动打包最新 Windows 绿色免安装版并发布到 Releases。

---

## 可选环境变量

日常使用直接在界面 **「设置」** 页填写即可，也可以通过环境变量覆盖：

| 变量名 | 说明 | 默认值 |
|---|---|---|
| `PORT` / `HOST` | 后端端口与监听地址 | `8787` / `127.0.0.1` |
| `CHROME_PATH` | 自定义 Chrome/Chromium/Edge 可执行文件路径 | 自动探测常见系统路径 |
| `DOUBAO_PROFILE` | 豆包窗口 1 独立用户目录 | `~/.temu-manager/userData/doubao` |
| `TAOJIN_PROFILE` | 淘金出海专用窗口用户目录 | `~/.temu-manager/userData/taojin` |
| `CUTOUT_ASK_CHANNEL` | 提示词模式：`direct`（免配置直出）/ `vlm`（外部 VLM 反推） | 未配 Key 时默认 `direct` |
| `CUTOUT_ASK_BASE_URL` | 外部 VLM API 地址（OpenAI 兼容） | 空 |
| `CUTOUT_ASK_MODEL` | 外部 VLM 模型名 | 空 |
| `CUTOUT_ASK_API_KEY` | 外部 VLM API Key | 空 |
| `CUTOUT_ASK_REASONING_EFFORT` | 推理强度：`none` / `minimal` / `low` / `medium` / `high` / `xhigh` | `medium` |

---

## 目录结构

```text
├── server/                 # Node.js 后端（零外部框架，仅监听 127.0.0.1）
│   ├── api-server.mjs      # HTTP 路由与静态图片流服务
│   ├── cutout-*.mjs        # 批量抠图、反推、比例、加宽、补角、自检、拉单
│   ├── pattern-swap.mjs    # 场景换图与底图预设管理
│   ├── doubao-web.mjs      # 豆包网页版 CDP 驱动（多账号）
│   ├── taojin-*.mjs        # 淘金出海页面 CDP 客户端（自动续期）
│   └── task-runner.mjs     # 轻量 SQLite 任务引擎
├── src/                    # Vue 3 + Ant Design Vue + Vite 前端
│   └── views/
│       ├── pod/cutout.vue  # 批量抠图页
│       ├── pod/pattern.vue # 场景换图页
│       └── settings/       # 独立系统设置页
├── scripts/                # 启动/停止器与单元测试脚本
├── DISCLAIMER.md           # 免责声明与合规使用说明
└── LICENSE                 # MIT License
```

---

## 自检命令

```bash
npm run build            # 前端生产构建校验
npm run verify:settings  # 抠图配置读写与回归测试
npm run verify:square    # 补直角与白边识别测试
npm run verify:swap      # 场景换图主色提取与底色校验测试
```

---

## 开源协议与免责声明

- 协议：[MIT License](./LICENSE)
- 声明：[免责声明与合规使用说明](./DISCLAIMER.md)
