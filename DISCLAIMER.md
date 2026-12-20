# 免责声明与合规使用说明（Disclaimer）

在使用、修改、分发或二次开发 **Cutout & Pattern Studio（批量抠图 & 场景换图工作台）** 之前，请仔细阅读并理解以下声明。继续使用本项目即视为您已充分阅读、理解并同意接受本声明的全部内容。

---

## 1. 项目定位与开源性质

本项目是一款基于 MIT 协议开源的**本地效率辅助工具**，旨在探索 AI 视觉理解（VLM）与图像生成在电商设计工作流中的自动化编排实践，仅供**技术学习、研究交流及个人合法日常作图提效**使用。

---

## 2. 与第三方平台无任何官方关联

本项目在本地工作流中可能涉及对以下第三方网页或 API 协议的交互（包括但不限于 **豆包 / 字节跳动、火山方舟、淘金出海、OpenAI 兼容接口服务商、Codex CLI** 等）：

- 上述所有名称、商标、服务标识及相关知识产权均归其各自所有者所有；
- 本项目与上述任何公司、平台或服务商**均不存在任何官方合作、授权、赞助、背书或隶属关系**；
- 涉及浏览器本地调试端口（CDP）或第三方网页的交互均依赖第三方页面当前结构，若第三方调整页面 DOM、接口路径或鉴权策略导致功能失效，属正常边界限制。

---

## 3. 合规使用与用户责任

1. **自带凭据（BYOK）**：本项目仓库不包含任何默认账号、Cookie、Token、API Key 或私有数据。使用者需自行配置合法获取的 API 密钥或在本机浏览器窗口中自行登录。
2. **遵守平台条款与法律法规**：使用者须严格遵守所使用第三方平台的服务条款（Terms of Service）、速率限制及所在司法管辖区的适用法律法规。
3. **禁止滥用**：严禁将本项目用于以下行为：
   - 绕过平台安全校验、验证码或风控机制；
   - 未经授权的大规模数据抓取、高频恶意请求或破坏第三方服务稳定性；
   - 生成、传播或商用侵犯他人著作权、商标权、肖像权或违反法律法规的图片内容。
4. **后果自负**：因使用者违反第三方平台协议或法律法规而导致的账号限制、封禁、服务中断、经济损失或法律纠纷，均由使用者自行承担全部责任，与项目作者及贡献者无关。

---

## 4. 图片版权与内容责任

- 使用者应确保上传或处理的商品原图、场景底图、印花图案及参考素材均具有合法来源与使用权；
- AI 生成结果的版权归属及商业使用许可受限于所调用模型服务商的协议及当地法律，请使用者在商用前自行核实。

---

## 5. 本地运行与数据安全说明

- 本项目为纯本地运行的桌面浏览器应用：后端服务默认仅绑定本机回环地址 `127.0.0.1`，并通过本机生成的随机令牌（`data/api-token.txt`）与 CORS 白名单保护接口；
- 所有配置、API 密钥（`data/ai-config.json`，`0o600` 权限）、任务记录与图片产物均**仅存储在使用者本机**，且 `data/`、`logs/` 默认已加入 `.gitignore`；
- 本项目**不包含任何遥测、埋点或向作者服务器回传数据的逻辑**；
- 浏览器窗口内的登录态由本地独立的 Chrome/Chromium/Edge 用户目录维护，不会上传至任何第三方（您主动调用的目标平台接口除外）。

---

## 6. 无担保声明（AS IS）

本项目依据 [MIT License](./LICENSE) **「按原样（AS IS）」** 提供，不附带任何明示或暗示的担保（包括但不限于适销性、特定用途适用性及不侵权担保）。在任何情况下，作者或版权持有人均不对因使用或无法使用本项目而产生的任何直接、间接、偶然、特殊或衍生损害承担责任。

---

## English Summary

This open-source project is provided strictly for educational, research, and personal productivity purposes under the [MIT License](./LICENSE). It is **not affiliated with, endorsed by, or sponsored by** any third-party service mentioned in the codebase. All API keys, browser sessions, and image assets remain strictly on your local machine (BYOK). Users are solely responsible for complying with applicable laws, intellectual property rights, and the Terms of Service of any third-party platforms they connect to. The software is provided **"AS IS"**, without warranty of any kind.
