import { useEffect, useState } from 'react'
import { Composer } from './components/Composer'
import { Sidebar } from './components/Sidebar'
import { TaskView } from './components/TaskView'
import { useAgent } from './lib/useAgent'
import type { AppInfo } from './types'

const SUGGESTIONS = [
  {
    icon: '✦',
    title: '整理本周拜访',
    desc: '找出高意向客户与下一步动作',
    prompt: '帮我整理本周销售拜访记录，找出高意向客户，并给出下一步建议',
  },
  {
    icon: '▤',
    title: '核对报价与订单',
    desc: '列出需要跟进的事项',
    prompt: '核对本月报价单与订单进度，列出需要跟进的事项',
  },
  {
    icon: '◇',
    title: '总结一份文档',
    desc: '提取要点、风险与结论',
    prompt: '总结这份招标文件的要点与风险',
  },
]

function Welcome({ onPick }: { onPick: (text: string) => void }) {
  return (
    <div className="welcome">
      <div className="welcome-kicker">LOCAL AGENT · SSE STREAMING</div>
      <h1>让 Agent 替你完成桌面任务</h1>
      <p>输入一个任务，工作台会实时展示阶段、工具调用与流式结果。</p>
      <div className="suggestions">
        {SUGGESTIONS.map((s) => (
          <button key={s.title} className="suggestion" onClick={() => onPick(s.prompt)}>
            <span className="suggestion-icon">{s.icon}</span>
            <span className="suggestion-title">{s.title}</span>
            <span className="suggestion-desc">{s.desc}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

export default function App() {
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [bootError, setBootError] = useState<string | null>(null)

  useEffect(() => {
    const wb = window.workbench
    if (wb) {
      wb.getInfo()
        .then((v) => setInfo(v))
        .catch((e: unknown) => setBootError(e instanceof Error ? e.message : String(e)))
      return
    }
    // 浏览器预览（非 Electron）时，回退到本地 mock-server 地址
    const base = (import.meta.env.VITE_AGENT_BASE_URL as string | undefined) || 'http://127.0.0.1:8787'
    setInfo({
      agentBaseUrl: base,
      platform: 'web',
      appVersion: '0.1.0',
      versions: { electron: '-', node: '-', chrome: '-' },
    })
  }, [])

  const agent = useAgent(info?.agentBaseUrl ?? null)
  const active = agent.activeTask

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-brand">
          <div className="topbar-title">AI 桌面工作台</div>
          <div className="topbar-sub">Electron · React · TypeScript · SSE</div>
        </div>
        <div className="topbar-meta">
          <span className={`conn-dot${info ? ' on' : ''}`} />
          {info ? (
            <span>
              本地 Agent · <span className="mono">{info.agentBaseUrl.replace(/^https?:\/\//, '')}</span>
            </span>
          ) : (
            <span>连接中…</span>
          )}
        </div>
      </header>

      <div className="layout">
        <Sidebar
          tasks={agent.tasks}
          activeId={agent.activeId}
          info={info}
          onSelect={agent.select}
          onNew={agent.newTask}
        />

        <main className="main">
          <div className="content">
            {bootError ? (
              <div className="error-card">启动信息失败：{bootError}</div>
            ) : active ? (
              <TaskView task={active} />
            ) : (
              <Welcome onPick={(t) => void agent.send(t)} />
            )}
          </div>

          <Composer
            onSend={(t) => void agent.send(t)}
            onCancel={() => {
              if (active) void agent.cancel(active.id)
            }}
            running={active?.status === 'running'}
          />
        </main>
      </div>
    </div>
  )
}
