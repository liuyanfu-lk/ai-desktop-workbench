import type { AppInfo, TaskState } from '../types'

interface Props {
  tasks: TaskState[]
  activeId: string | null
  info: AppInfo | null
  onSelect: (id: string) => void
  onNew: () => void
  onOpenSettings: () => void
}

export function Sidebar({ tasks, activeId, info, onSelect, onNew, onOpenSettings }: Props) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark">A</div>
        <div>
          <div className="brand-name">AI 桌面工作台</div>
          <div className="brand-sub">AGENT WORKBENCH</div>
        </div>
      </div>

      <button className="new-task" onClick={onNew}>
        <span className="new-plus">＋</span>
        新建任务
      </button>

      <div className="side-label">任务</div>
      <div className="task-list">
        {tasks.length === 0 && <div className="empty-tasks">还没有任务</div>}
        {tasks.map((t) => (
          <button
            key={t.id}
            className={`task-item${t.id === activeId ? ' active' : ''}`}
            onClick={() => onSelect(t.id)}
            title={t.prompt}
          >
            <span className={`dot ${t.status}`} />
            <span className="task-title">{t.prompt}</span>
            <span className="task-time">
              {new Date(t.createdAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
            </span>
          </button>
        ))}
      </div>

      <div className="side-foot">
        <button className="settings-btn" onClick={onOpenSettings}>
          <span>⚙</span> 模型设置
        </button>
        <div className="foot-row">
          <span className={`dot ${info ? 'on' : ''}`} />
          {info ? '本地 Agent 已连接' : '连接中…'}
        </div>
        {info && (
          <div className="foot-small">
            Electron {info.versions.electron} · Node {info.versions.node}
          </div>
        )}
        {info && <div className="foot-small mono">{info.agentBaseUrl.replace(/^https?:\/\//, '')}</div>}
      </div>
    </aside>
  )
}
