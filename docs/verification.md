# Windows x64 安装与复验

[返回首页](../README.md)　[演示](demo.md)　[架构](architecture.md)

## 安装包

安装附件为 TraceDesk-0.6.0-x64.msi，158,695,424 字节。当前版本未签名，不含模型、密钥和自动更新。请在可信来源取得文件并检查哈希。与安装包同时提供的清单用于比对一致性，不能替代身份认证。

```powershell
Get-FileHash .\TraceDesk-0.6.0-x64.msi -Algorithm SHA256
```

验收版本 SHA-256 为 `022f2ceb9df8f04d9b7ca40234adeb659ed94b034109325f6c64e6757383fad2`。

免安装附件 TraceDesk-0.6.0-x64-portable.zip 的 SHA-256 为 `49cb5f62b97b7aa6b4e336049e493000d85942c27f9f5e6370fc8b9412f1d2a2`。请完整解压，双击“启动声迹.cmd”。启动器按清单将运行文件复制到当前用户的本地应用数据缓存并校验。免安装版和安装版共享正常使用时的用户目录。

关闭其他声迹实例后，在 Windows x64 上安装。默认程序目录为 %LOCALAPPDATA%\TraceDesk Workbench，从开始菜单打开 TraceDesk Workbench。当前用户数据保存在 %APPDATA%\TraceDesk-vNext。卸载前可以退出应用并备份整个数据目录。卸载通过 Windows 的已安装应用完成，历史数据与用户导出文件单独保留。

## 如何检查安装结果

1. 使用合成样例复盘，确认显示中断 12 秒。在左下角打开运行诊断，检查版本、SQLite 和磁盘。
2. 将 [日志](../samples/events.jsonl) 复制到中文目录再拖入，导出到新的 Markdown 文件，读回并检查原始行号。
3. 正常退出后重开，确认两条记录可查询。若安装文件确实缺失，可关闭应用后从安装包目录执行 `msiexec /fa TraceDesk-0.6.0-x64.msi` 修复默认安装。
4. 本机首次验收使用临时中文路径，静默安装、修复、卸载的返回码均为 0。移走的合成手册经修复后哈希一致。卸载后程序与快捷方式移除，独立测试库和报告保留。没有在新虚拟机、不同 Windows 版本或企业受管终端上验证。

## 从源码复验

使用 Node 24、pnpm 11.28.5，先运行首页构建命令。各脚本使用独立临时用户目录，测试输出位于 evidence。运行真实模型测试前确认本机 Ollama 和 qwen3.5:4b 可用。不要在导入私人资料的窗口中执行测试。

| 命令 | 验证对象 |
|---|---|
| pnpm test | 8 项文件、任务、断流与恢复测试及 13 项 Agent 协议、工具与会话测试 |
| pnpm run test:desktop | 文件拖放、查阅、导出防覆盖、重载、停止与后台恢复，测试提供系统文件选择路径 |
| pnpm run test:health | 仅终止测试实例的后台与渲染进程，测试重试上限、手动恢复、诊断 JSON 字段及同名保护 |
| pnpm run test:agent-desktop | 真实本机模型连续三轮追问、停止与切换复盘 |
| pnpm run test:windows | 真实本机模型生成期间刷新、双向定位、收回证据窗口 |
| pnpm run test:live / pnpm run test:scope | 可选的四轮工具调用和多设备指代测试 |
| pnpm run test:performance | 旧、新渲染包交替回放，详见 [测量方法](performance.md) |
| pnpm run test:demo | 在测试窗口录制离线流程，回放验证 WebM，仅捕获应用内容 |
| pnpm run dist:msi | 编译并调用 Windows x64 的 CPython 3.12 自带 msilib 打包，先归档已有同名文件 |
| pnpm run test:packaged | 在已安装默认目录验证文件、导入、导出和重启。自定义目录可用 node scripts/packaged.cjs "程序目录" |

安装版测试要求 release 目录里有对应构建的 JSON 文件清单。脚本仅为临时测试实例打开本机调试端口，并用 Windows 控件操作该实例的原生保存窗口。请勿把调试启动参数用于日常运行。

## 本次源码候选验收

在独立 Windows 目录按锁文件离线安装依赖，跳过安装脚本，使用已缓存的 Electron 45.8.2 x64 运行时。完成 TypeScript 检查、Vite 生产构建、21 个自动化测试、离线桌面流程、故障注入、三轮桌面追问、四轮模型工具调用、双窗口刷新与性能复测。远端 CI、联网首次安装和跨版本升级未验证。

打包脚本从 node_modules/electron/dist 读取清单指定的运行时文件，并将 electron.exe 作为 TraceDesk.exe 打包。安装内容包含编译后的客户端、后台及固定的合成样例。候选源码重新构建的 95 个文件名和哈希与此前安装实测的清单相同。MSI 元数据含不同的包标识，不保证两次生成的 MSI 文件哈希相同。本文档中的安装验收与校验值对应已实测的那份安装包。

诊断报告只记录版本、架构、运行时间、状态码、检查状态与空间等字段。SQLite 快速检查不修复数据。发生持续故障时保留数据目录，先检查权限与空间。分享前仍应人工审阅报告。
