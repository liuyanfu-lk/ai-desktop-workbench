# AI 桌面工作台（Electron + React + TypeScript）

> 仓库：https://github.com/liuyanfu-lk/ai-desktop-workbench ｜ MIT
> Windows 免安装版：https://github.com/liuyanfu-lk/ai-desktop-workbench/releases/latest
> 个人项目 / demo：一个 AI Agent 桌面客户端。
> 用 **Electron + React + TypeScript + Node.js** 搭壳，通过 **SSE** 订阅任务、阶段、工具调用与流式结果；
> 支持 **Mock / 真实模型（OpenAI 兼容）** 两种模式、**多会话持久化**、单元测试与 GitHub Actions CI。

---

## 一、为什么做这个

目标岗位（TCL 实业 AIoT BU · AI Box · 桌面全栈高级工程师）要求：

- Electron / React / TypeScript / Node.js
- HTTP / REST / SSE / WebSocket
- 模型接入 + Agent 编排
- AI Coding、AI 桌面产品

这个 demo 把「Agent 编排 + SSE 流式 + 全栈交付」从后端搬到桌面端，作为可运行的样例。

> ⚠️ 这是**个人项目**，不使用公司代码、客户数据；演示数据全部为 Mock。

---

## 截图

| 欢迎页 | 运行中（工具调用 + SSE） |
|---|---|
| ![欢迎页](screenshots/01-welcome.png) | ![运行中](screenshots/02-running.png) |

| 已完成（顶部） | 结果区（流式文本） |
|---|---|
| ![已完成](screenshots/05-done-top.png) | ![结果区](screenshots/04-done-bottom.png) |

![模型设置](screenshots/01b-settings.png)

> 由 `pnpm capture` 在隐藏 Electron 窗口里自动生成（含模型设置弹窗）。

---

## 二、功能

- 侧边栏：任务列表、状态（运行中 / 已完成 / 已停止 / 失败）、**历史会话恢复**
- 主区域：用户消息 → Agent 流式响应
- **阶段**（理解任务 / 分析意向 / 生成结果）
- **工具调用卡片**：工具名、参数 JSON、执行中动画、耗时、结果
- **流式文本**：逐字/逐词渲染
- 停止任务（调用后端 cancel）
- **模型设置**：Mock（本地演示）/ 真实模型（OpenAI 兼容 `/chat/completions` 流式）
- **多会话持久化**：任务与会话落盘到 Electron `userData`，重启后恢复
- **自动化**：Vitest 单元测试 + 冒烟测试 + GitHub Actions CI
- 安全基线：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`；
  只通过 `preload` 暴露最小 `getInfo()` 接口

---

## 三、技术栈

| 层 | 技术 |
|---|---|
| 桌面壳 | Electron |
| 渲染进程 | React 19 + TypeScript + Vite |
| 主进程 | Node.js（TypeScript 编译到 CommonJS） |
| 通信 | IPC（contextBridge）+ HTTP + SSE（EventSource） |
| 打包 | electron-builder（Windows NSIS） |

---

## 四、快速开始

```bash
pnpm install
pnpm dev        # 开发模式：Vite + Electron
pnpm build      # 构建：renderer(dist/) + electron(dist-electron/)
pnpm start      # 用构建产物启动 Electron
pnpm dist       # 打 Windows 安装包（release/）
```

要求：Node ≥ 22（建议 24），pnpm ≥ 9。

### 主进程做了什么

1. `startMockAgentServer()` 启动一个本地 HTTP 服务（随机端口，127.0.0.1）。
2. `ipcMain.handle('app:info')` 把 `agentBaseUrl`、Electron/Node 版本告诉渲染进程。
3. 创建 `BrowserWindow`，加载 `dist/index.html`（生产）或 `VITE_DEV_SERVER_URL`（开发）。

---

## 五、Mock Agent 接口（可替换）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 健康检查 |
| POST | `/api/tasks` | body `{ prompt }` → 返回 `{ taskId }` |
| GET | `/api/tasks/:id/events` | SSE 事件流 |
| POST | `/api/tasks/:id/cancel` | 停止任务 |
| GET | `/api/settings` | 读取模型设置（不返回 apiKey） |
| PUT | `/api/settings` | 保存 `{ mode, baseUrl, model, apiKey }` |
| GET | `/api/sessions` | 历史会话（多会话持久化） |

SSE 事件（JSON）：

```json
{"type":"task_started","taskId":"...","prompt":"..."}
{"type":"stage","label":"理解任务"}
{"type":"tool_call","id":"...","name":"crm.searchCustomers","args":{"scope":"本周拜访"}}
{"type":"tool_result","id":"...","status":"success","summary":"找到 6 家客户","durationMs":760}
{"type":"text_delta","delta":"本周销售拜访摘要"}
{"type":"done","elapsedMs":4200}
{"type":"cancelled"}
{"type":"error","message":"..."}
```

### 接真实 Agent

把 `agentBaseUrl` 换成真实后端（保持上面接口不变），或在 `src/App.tsx` 的浏览器回退分支里用
`VITE_AGENT_BASE_URL=http://your-host`。

真实接入建议：

- 后端流式协议可继续用 SSE（或换成 WebSocket，前端只需替换 `EventSource`）。
- 生产环境建议主进程做 HTTP 代理（避免渲染进程直接跨域），并加认证 token。
- 按 `tool_call` / `tool_result` 结构返回即可复用整个 UI。

### 真实模型（内置）

模型设置弹窗里选择「真实模型」，填：

- Base URL（默认 `https://api.deepseek.com/v1`，任意 OpenAI 兼容服务）
- 模型（默认 `deepseek-chat`）
- API Key（仅保存在本机 `userData/agent-settings.json`，`GET /api/settings` 不返回）

主进程代理请求 `/chat/completions`（`stream: true`），把上游 SSE 的
`choices[0].delta.content` 转成统一的 `text_delta` 事件；无 Key 时给出错误提示。

---

## 六、项目结构

```
ai-desktop-workbench/
├─ electron/
│  ├─ main.ts            # 主进程：窗口、IPC、启动 mock server
│  ├─ preload.ts         # contextBridge 最小 API
│  └─ mock-server.ts     # 本地 Mock Agent（HTTP + SSE）
├─ src/
│  ├─ main.tsx           # React 入口
│  ├─ App.tsx            # 布局、欢迎页、组合
│  ├─ styles.css         # 全部样式
│  ├─ types.ts           # AgentEvent / TaskState 等类型
│  ├─ global.d.ts        # window.workbench 类型
│  ├─ vite-env.d.ts
│  ├─ lib/
│  │  ├─ useAgent.ts     # 任务状态 + EventSource 订阅 + 历史载入
│  │  ├─ blocks.ts       # 事件 → 渲染块（tool_call + tool_result 合并）
│  │  └─ blocks.test.ts  # Vitest 单元测试
│  └─ components/
│     ├─ Sidebar.tsx
│     ├─ TaskView.tsx
│     ├─ Composer.tsx
│     └─ SettingsModal.tsx  # Mock / 真实模型设置
├─ scripts/
│  └─ smoke-test.mjs     # 冒烟测试（Mock / 真实代理 / 取消 / 持久化）
├─ .github/workflows/ci.yml  # GitHub Actions CI
├─ index.html
├─ vite.config.ts
├─ tsconfig.json
├─ tsconfig.electron.json
└─ package.json
```

---

## 七、设计要点（面试可讲）

1. **进程模型**：主进程负责本地 Agent 与 IPC；渲染进程只做 UI；通过 `preload` 的
   `contextBridge` 暴露最小接口，开启 `contextIsolation` 与 `sandbox`。
2. **SSE 状态机**：`POST /api/tasks` 拿 `taskId` → `EventSource` 订阅；收到
   `done/cancelled/error` 立即 `close()`，避免 EventSource 自动重连。
3. **事件 → 块**：`buildBlocks()` 把 `tool_call` 与 `tool_result`（按 id 关联）合并为工具卡片，
   `text_delta` 合并为连续文本块。
4. **可取消**：`POST /api/tasks/:id/cancel`；前端同步 `close()` + 状态置为 cancelled。
5. **错误兜底**：`fetch` 失败时生成一条本地 error 任务，不影响其它任务。
6. **打包**：Vite 输出 `dist/`，tsc 输出 `dist-electron/`，electron-builder 打 NSIS。
7. **真实模型接入**：设置保存在 `userData`；主进程用 `fetch` 代理 OpenAI 兼容
   `/chat/completions`（`stream: true`），解析上游 SSE 的 `delta.content` → 统一 `text_delta`；
   `GET /api/settings` 不返回 apiKey。
8. **持久化**：任务事件变更后 debounce 写入 `userData/sessions.json`；启动时载入，上次未完成的
   running 任务标记为 cancelled；`GET /api/sessions` 供前端恢复侧边栏。
9. **测试**：Vitest 单测（`buildBlocks` 合并 / 关联 / 打断）+ 冒烟测试（Mock / 真实模型代理 /
   取消 / 重启持久化）+ GitHub Actions。

---

## 八、后续可加（面试加分）

- WebSocket 双向流（替换 SSE）
- 代码签名 / 自动更新（electron-updater）
- 系统托盘、快捷键
- 真实模型的 Function Calling 工具调用
- 远程后端 / 多人协作

---

## 九、验证记录

| 检查 | 结果 |
|---|---|
| `pnpm test`（Vitest） | ✅ 4 passed |
| `node scripts/smoke-test.mjs` | ✅ 通过（Mock SSE / 真实模型代理 / 取消 / 持久化重启） |
| `pnpm build`（Vite + tsc） | ✅ 通过 |
| `pnpm capture`（Electron 隐藏窗口） | ✅ 通过，含设置弹窗，完整流程约 6 秒 |
| GitHub Actions CI | ✅ 通过（workflow: CI / test） |
| electron-builder `win-unpacked` | ✅ 已产出 `release/win-unpacked` |
| NSIS 安装包 | ⚠️ 本机环境运行安装器步骤失败；使用免安装 zip |

> 启动时如遇到 `ELECTRON_RUN_AS_NODE=1`，请先清除该环境变量再运行 `pnpm start`。

---

## 十、许可

MIT（个人演示项目）
