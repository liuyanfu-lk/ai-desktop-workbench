import { useMemo } from 'react'
import { buildBlocks, doneInfo, type Block } from '../lib/blocks'
import type { TaskState } from '../types'

const STATUS_LABEL: Record<TaskState['status'], string> = {
  running: '运行中',
  done: '已完成',
  cancelled: '已停止',
  error: '失败',
}

function ToolCard({ block }: { block: Extract<Block, { kind: 'tool' }> }) {
  const res = block.result
  return (
    <div className="tool-card">
      <div className="tool-head">
        <span className="tool-icon">⚙</span>
        <span className="tool-name">{block.name}</span>
        <span className="tool-status">
          {!res ? (
            <>
              <span className="spinner" />
              执行中
            </>
          ) : (
            <>
              <span className={`tick${res.status === 'error' ? ' err' : ''}`}>{res.status === 'success' ? '✓' : '✕'}</span>
              {res.durationMs} ms
            </>
          )}
        </span>
      </div>
      {Object.keys(block.args).length > 0 && <pre className="tool-args">{JSON.stringify(block.args, null, 2)}</pre>}
      {res && (
        <div className={`tool-result${res.status === 'error' ? ' err' : ''}`}>
          <span>{res.status === 'success' ? '✓' : '✕'}</span>
          <span>{res.summary}</span>
        </div>
      )}
    </div>
  )
}

export function TaskView({ task }: { task: TaskState }) {
  const blocks = useMemo(() => buildBlocks(task.events), [task.events])
  const done = doneInfo(task.events)
  const running = task.status === 'running'

  return (
    <div className="task-view">
      <div className="task-head">
        <span className="task-head-title">任务</span>
        <span className="task-head-meta">
          <span className={`status-pill ${task.status}`}>{STATUS_LABEL[task.status]}</span>
          {done && <span className="elapsed">{(done.elapsedMs / 1000).toFixed(1)} 秒</span>}
        </span>
      </div>

      <div className="user-row">
        <div className="user-bubble">{task.prompt}</div>
      </div>

      <div className="assistant">
        <div className="assistant-avatar">A</div>
        <div className="assistant-body">
          {blocks.map((b, i) => {
            if (b.kind === 'stage') {
              return (
                <div className="stage-line" key={`s-${i}`}>
                  <span className="stage-dot" />
                  {b.label}
                </div>
              )
            }
            if (b.kind === 'tool') return <ToolCard key={b.id} block={b} />
            if (b.kind === 'text') {
              return (
                <div className="assistant-text" key={`t-${i}`}>
                  {b.text}
                </div>
              )
            }
            return (
              <div className="error-card" key={`e-${i}`}>
                {b.message}
              </div>
            )
          })}
          {running && (
            <div className="thinking">
              <span className="spinner" />
              {blocks.length === 0 ? '正在思考…' : '执行中…'}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
