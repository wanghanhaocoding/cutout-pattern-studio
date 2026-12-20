# 批量抠图 & 场景换图工作台（Cutout & Pattern Studio）

一款轻量、纯本地运行的 AI 电商作图辅助工作台，聚焦两个高频工作流：**批量抠图** 与 **场景换图**。

> 使用前请先阅读 [免责声明与合规使用说明（DISCLAIMER.md）](./DISCLAIMER.md)。本项目不内置任何账号或 API 密钥，所有数据均保留在你的本机。

---

## 核心功能

### 1. 批量抠图（`/pod/cutout`）
- **本地拖图 / 订单拉图**：支持直接拖拽或多选本地图片上传到收件目录，也支持从淘金出海手动拉取指定状态的订单图片（按 SKC 自动去重；token 过期或遇 HTTP 401 时自动刷新页面续期）。
- **双通道提示词反推**：支持 **本机 Codex CLI** 与 **外部 OpenAI 兼容 VLM API**（可配置 Base URL / Model / API Key / `reasoning_effort`，内置「测试连接」）。
- **精细化逐张控制**：支持品类反推词库、单张手填提示词、额外角度参考图、逐张出图比例、工厂加宽 2cm（镜像 / 纯色）、补直角与产物质量自检。
- **半自动可控执行**：关闭所有无人值守后台定时任务，完全由人工触发拉取与开始抠图；支持暂停 / 继续、单张重抠插队、全屏原图 vs 产物对比。
- **一键联动场景换图**：抠好的成品支持在操作列一键「发去换图」，直接作为图案导入场景换图页。

### 2. 场景换图（`/pod/pattern`）
- **场景底图预设库**：支持上传/粘贴场景底图并存为预设，支持星标、场景标签、排序、重命名与 `Ctrl+点击` 多选底图。
- **批量换图**：一张或多张场景底图 × N 张印花/商品图案，自动注入图案主色校验，支持结果全屏对比与一键导出到桌面。
- **豆包登录态提醒**：页头实时显示豆包窗口状态，一键打开登录窗口。

### 3. 系统设置（`/settings`）
- **浏览器与账号管理**：自动探测本机 Chrome / Chromium / Edge（也支持手动指定路径）；可视化增删豆包账号、查看各账号状态并单独打开登录窗口；可选开关「启用淘金出海订单拉取」（关闭后主界面自动隐藏订单拉取控件，纯本地用户零干扰）。
- **提示词反推通道**：一键切换 `Codex CLI` / `外部 VLM API`，内置「测试连接」按钮。
- **工作目录与并发**：可视化配置收件目录、产物目录、提示词留档目录与反推并发数。

---

## 环境要求

- **Node.js** `>= 22.0.0`（使用了内置 `WebSocket` 与 `fetch`）
- 本机已安装 **Chromium / Google Chrome / Microsoft Edge**（用于开启独立 profile 的专用浏览器窗口）

---

## 快速开始

```bash
# 1. 安装依赖
npm install

# 2. 启动前后端（开发模式）
npm run dev:all
```

启动后访问 `http://localhost:5173`，首次使用 3 步上手：
1. 进入顶栏 **「设置」** 页，确认浏览器已自动检测到（或手动填写 Chrome / Edge 路径），点击豆包账号旁的 **「打开登录」** 扫码登录；
2. 若本机未装 Codex CLI，在「设置」页将反推通道切换为 **「外部 VLM API」**，填好 OpenAI 兼容地址/模型/Key 后点 **「测试连接」**；
3. 切回 **「批量抠图」**（拖入本地图片或拉取订单图）或 **「场景换图」** 即可开始使用。

### Windows 快捷启停
- 双击根目录 `启动.cmd`：自动探测端口、拉起前后端并在默认浏览器打开工作台
- 双击根目录 `停止.cmd`：安全核对进程身份后一键关闭前后端窗口

---

## 可选环境变量

日常使用直接在界面「⚙ 配置」抽屉里填写即可，也可以通过环境变量覆盖：

| 变量名 | 说明 | 默认值 |
|---|---|---|
| `PORT` / `HOST` | 后端端口与监听地址 | `8787` / `127.0.0.1` |
| `CHROME_PATH` | 自定义 Chrome/Chromium/Edge 可执行文件路径 | 自动探测常见系统路径 |
| `DOUBAO_PROFILE` / `DOUBAO_PROFILE_2` | 豆包窗口 1 / 2 独立用户目录 | `~/.temu-manager/userData/doubao(2)` |
| `TAOJIN_PROFILE` | 淘金出海专用窗口用户目录 | `~/.temu-manager/userData/taojin` |
| `CUTOUT_ASK_CHANNEL` | 反推通道：`codex` 或 `vlm` | `codex` |
| `CUTOUT_ASK_BASE_URL` | 外部 VLM API 地址（OpenAI 兼容） | 空 |
| `CUTOUT_ASK_MODEL` | 外部 VLM 模型名 | 空 |
| `CUTOUT_ASK_API_KEY` | 外部 VLM API Key | 空 |
| `CUTOUT_ASK_REASONING_EFFORT` | 推理强度：`low` / `medium` / `high` | `medium` |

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
