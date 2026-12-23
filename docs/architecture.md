# 进程、数据与故障恢复

[返回首页](../README.md)　[复验指南](verification.md)　[性能报告](performance.md)

## 为什么把分析服务拆出主进程

用户一边浏览长日志，一边等待模型回答。分析与会话持久化需要在窗口刷新后继续，文件对话框和窗口管理也要保持响应。主进程保留系统权限，独立的 Node.js utilityProcess 持有任务、模型连接与 SQLite。代价是需要处理服务退出、订阅游标和跨进程状态同步。

```mermaid
flowchart TB
  UI["主窗口 · React / TypeScript<br/>时间线、问答、导出预览"]
  EV["证据窗口 · 只读<br/>搜索、跳行、收回"]
  M["Electron 主进程<br/>窗口归属、文件对话框、事件转发"]
  U["Node.js utilityProcess<br/>任务、对话、分析服务"]
  DB[("SQLite · WAL<br/>runs / frames / turns")]
  T["只读工具<br/>配对、检索、报告草稿"]
  L["本机 Ollama<br/>qwen3.5:4b"]
  OS["用户选择的本地文件"]
  UI <-->|"preload · 具名 IPC"| M
  EV <-->|"独立 preload · 定位与快照"| M
  M <-->|"回环 HTTP REST / SSE"| U
  M -->|"另存新报告"| Export["新的 Markdown 或 JSON 文件"]
  OS -->|"经授权的资料"| U
  U <--> DB
  U --> T
  U <-->|"可选 · 流式工具调用"| L
```

| 模块 | 负责的边界 | 读代码 |
|---|---|---|
| 主窗口 | 不持有服务凭据。上下文隔离、沙箱、禁用 Node 集成 | [App](../src/App.tsx) · [preload](../electron/preload.ts) |
| 主进程 | 校验发送窗口、顶层框架和本地页面。主进程保管每次启动生成的服务凭据 | [main](../electron/main.ts) · [relay](../electron/relay.ts) |
| 证据窗 | 只接收绑定复盘的快照、焦点和进度，不暴露保存、删除与模型接口 | [windows](../electron/windows.ts) · [pane](../electron/pane.ts) |
| 分析服务 | 仅监听随机本机端口。原始文件在导入时固定为快照，按任务分隔 | [service](../electron/service.ts) · [analysis](../electron/analysis.ts) |
| 模型与工具 | 连接固定本机地址，按工具定义检查名称与参数，引用来自当前授权结果 | [provider](../electron/provider.ts) · [agent](../electron/agent.ts) · [tools](../electron/tools.ts) |
| 诊断 | 快速检查数据库、检查可用空间，记录时间和固定状态码 | [health](../electron/health.ts) · [诊断页](../src/Diagnostics.tsx) |

## 一次追问如何得到答案

```mermaid
sequenceDiagram
  actor P as 用户
  participant R as 主窗口
  participant A as 后台会话
  participant L as 本机模型
  participant T as 日志与手册工具
  participant D as SQLite
  P->>R: 恢复后还有几次写入？
  R->>A: 经主进程提交问题、任务号和请求号
  A->>D: 保存本轮并读取同一复盘的成功历史
  A->>L: 上轮设备与中断序号、本轮问题、工具定义
  L-->>A: 流式返回工具调用及分片参数
  A->>A: 按索引组装，验证完整批次与调用 ID
  A->>T: 查询当前快照的设备事件
  T-->>A: 计算结果、原始行号
  A->>D: 保存工具参数、耗时和依据
  A->>L: 按调用 ID 回传结果
  L-->>A: 返回回答
  A->>D: 保存本轮终态
  R->>A: 查询当前轮状态
  A-->>R: 回答、工具记录和可点击引用
  P->>R: 点击引用，定位独立证据窗
```

模型决定查询什么，代码计算时间差。日志按设备和场次配对，缺失恢复事件时不估算时长。资料中的文字不能改变工具权限。模型输出仍可能出错，原文供人工核对。

| 工具 | 在当前快照中执行 |
|---|---|
| query_device_events | 查设备和中断序号，区分中断期间与恢复后的写入 |
| search_transcript | 按关键词及可选时间段查转写 |
| lookup_manual | 在手册中查找排查建议 |
| list_sources | 列出已导入资料版本和设备时间范围 |
| draft_report | 预览摘要，不能自行落盘 |

工具结果按调用 ID 回传，任务事件按序号恢复，两种标识不可互换。历史最多取最近六个成功问答，并受字符预算限制。单轮最多五次模型请求、六次工具调用、180 秒。拒绝未知工具及重复调用。缺失工具证据时重新提示一次，仍无证据则结束该轮。

## 失败时发生什么

- **订阅断流**　主进程用 Last-Event-ID 请求缺失事件，跳过重复序号，发现缺口重新连接。主窗口批量刷新进度。完整事件保存在 SQLite。
- **窗口刷新**　先读取快照，再恢复进度。Agent 由后台持有，模型响应采用流式读取，界面生成期间约每 260 毫秒查询一次会话。刷新不重新发送问题。
- **进程退出**　后台非预期退出后最多自动重启三次，未完成记录标记为中断，用户决定是否重新执行。主窗口渲染进程异常有独立重载上限。
- **取消与保存**　取消后查询服务端终态。停止本地请求不保证模型立即释放算力。导出由用户选择新文件，已存在的文件不会被覆盖。

## 使用边界

资料、工具记录与问答以明文保存在本机用户目录。只导入有权使用的内容。切换到 Agent 时会把必要的历史、问题和工具结果发给本机 Ollama，服务需由用户信任。默认不调用远端，不控制硬件，也不进行音频质量鉴定。