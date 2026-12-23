# TraceDesk 声迹

**在 Windows 上复盘一次会议字幕中断，从时间线追到日志原文。**

[运行演示](docs/demo.md)　 [架构与时序](docs/architecture.md)　 [性能测试](docs/performance.md)　 [Windows 安装与验收](docs/verification.md)

字幕停了 12 秒，录音也停了吗？声迹把设备日志、转写和操作手册放在同一工作台。内置样例中，字幕从 10:03:12 中断到 10:03:24，期间有一次录音写入。它能证明该时刻有写入，无法证明整段音频没有丢失。点 **F1 · L5** 就能复核原文。

![声迹的事件时间线与原始设备日志](docs/media/timeline.png)

## 先试一次

**Windows x64**　核对 [SHA-256](docs/verification.md) 后，可安装 MSI，或完整解压 portable.zip 并双击“启动声迹.cmd”。也可从源码运行。本项目为个人作品，使用合成示例。离线复盘无需模型、账号或 API Key。

1. 点击“试用会议室样例”并开始分析。比较字幕断开区间和录音写入点。
2. 点击“拆出证据窗口”，在主窗口选择引用。证据窗跟随定位，Ctrl+F 搜索，Ctrl+G 跳行。
3. 导入 [缺少恢复事件的日志](samples/unknown.jsonl) 重新分析。此时恢复时间应该显示为未知。切回上一条历史，原快照仍在。
4. 预览并另存 [Markdown 报告示例](docs/example.md)。已有文件不会被覆盖。

[观看约 19 秒的实际窗口录屏](docs/media/TraceDesk-demo.webm) · [查看图文演示](docs/demo.md)

## 再问一个有上下文的问题

可选的本机模式连接 Ollama 的 `qwen3.5:4b`。在“Agent 追问”中先问“ROOM-07 的字幕中断了多久？”，再问“只看刚才恢复以后，还有几次写入？”。

模型选择工具，程序按设备与场次计算，调用结果按 ID 回传。展开工具记录可检查参数、计算结果和行号。模型未能提供有效依据时，程序会提示重新提问。

![本机模型第三轮追问与展开的工具记录](docs/media/agent.png)

## 桌面架构

![双窗口、主进程和独立后台进程的职责](docs/media/architecture.svg)

- **刷新后继续查看同一任务**　主进程管理窗口与订阅，后台持有分析和会话。SSE 断开后按游标补发，窗口刷新不重复提交问题。
- **控制进度渲染开销**　按批更新，进度区最多显示最近 40 条，完整事件写入 SQLite。历史优化对照中，同机回放 10,000 条合成事件，三组 React 提交次数中位数从 197 降到 71。[查看原始结果和 v0.6 复测](docs/performance.md)。
- **出现异常时能定位**　左下角“运行诊断”检查后台服务、SQLite 与可用空间。连续失败时限制自动重启次数，保留人工恢复入口。

## 从源码运行

在 Windows x64 上使用 Node.js 24 和 pnpm 11.28.5。首次安装依赖需要 npm 包和 Electron 运行时，或等价的本地缓存。不要在设置了 ELECTRON_RUN_AS_NODE 的终端启动桌面程序。

```powershell
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm run build
pnpm test
pnpm start
```

若依赖安装时跳过了 Electron 二进制下载，先在允许下载的环境完成 Electron 安装。运行测试前先构建。详见 [命令、环境与限制](docs/verification.md)。

## 数据与边界

导入 UTF-8 的 JSONL、TXT 或 MD。每次最多 10 份，单份不超过 2 MiB，总计不超过 8 MiB。[样例目录](samples) 展示输入格式。版本 0.6.0 面向 Windows x64，未签名，不含自动更新。现有验证覆盖本机合成样例，未接入真实会议终端。

历史快照与问答在当前用户目录明文保存。只导入获准处理的资料。启用追问后，问题、部分历史和工具结果会送到本机模型服务。卸载不清除用户资料。

[MIT License](LICENSE) · [第三方许可](THIRD_PARTY_NOTICES.md)
