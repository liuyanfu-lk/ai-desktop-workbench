import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react'
import type { AgentEvent, TaskState, TaskStatus } from '../types'

interface State {
  tasks: TaskState[]
  activeId: string | null
}

type Action =
  | { type: 'add'; task: TaskState }
  | { type: 'event'; id: string; event: AgentEvent }
  | { type: 'status'; id: string; status: TaskStatus; error?: string }
  | { type: 'select'; id: string | null }
  | { type: 'load'; tasks: TaskState[] }

function statusForEvent(evt: AgentEvent): TaskStatus | null {
  if (evt.type === 'done') return 'done'
  if (evt.type === 'cancelled') return 'cancelled'
  if (evt.type === 'error') return 'error'
  return null
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'add':
      return { tasks: [action.task, ...state.tasks], activeId: action.task.id }
    case 'event':
      return {
        ...state,
        tasks: state.tasks.map((t) => {
          if (t.id !== action.id) return t
          const events = [...t.events, action.event]
          const st = statusForEvent(action.event)
          return {
            ...t,
            events,
            status: st ?? t.status,
            error: action.event.type === 'error' ? action.event.message : t.error,
          }
        }),
      }
    case 'status':
      return {
        ...state,
        tasks: state.tasks.map((t) =>
          t.id === action.id ? { ...t, status: action.status, error: action.error ?? t.error } : t,
        ),
      }
    case 'select':
      return { ...state, activeId: action.id }
    case 'load': {
      // 与当前内存任务合并：同一 id 以内存中的为准，避免覆盖刚发出的新任务
      const merged = new Map(state.tasks.map((t) => [t.id, t]))
      for (const t of action.tasks) {
        if (!merged.has(t.id)) merged.set(t.id, t)
      }
      const tasks = [...merged.values()].sort((a, b) => b.createdAt - a.createdAt)
      return { ...state, tasks }
    }
    default:
      return state
  }
}

export function useAgent(baseUrl: string | null) {
  const [state, dispatch] = useReducer(reducer, { tasks: [], activeId: null })
  const streams = useRef(new Map<string, EventSource>())
  const baseRef = useRef<string | null>(baseUrl)
  baseRef.current = baseUrl

  useEffect(() => {
    const map = streams.current
    return () => {
      for (const es of map.values()) es.close()
      map.clear()
    }
  }, [])

  // 启动时从本地 Agent 载入历史会话（多会话持久化）
  useEffect(() => {
    if (!baseUrl) return
    let cancelled = false
    fetch(`${baseUrl}/api/sessions`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { sessions?: TaskState[] } | null) => {
        if (cancelled || !data || !Array.isArray(data.sessions)) return
        dispatch({ type: 'load', tasks: data.sessions })
      })
      .catch(() => {
        /* 忽略：历史加载失败不影响新任务 */
      })
    return () => {
      cancelled = true
    }
  }, [baseUrl])

  const send = useCallback(async (raw: string) => {
    const prompt = raw.trim()
    const base = baseRef.current
    if (!prompt || !base) return

    try {
      const res = await fetch(`${base}/api/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt }),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = (await res.json()) as { taskId: string }

      const task: TaskState = {
        id: data.taskId,
        prompt,
        createdAt: Date.now(),
        status: 'running',
        events: [],
      }
      dispatch({ type: 'add', task })

      const es = new EventSource(`${base}/api/tasks/${data.taskId}/events`)
      streams.current.set(data.taskId, es)
      es.onmessage = (e) => {
        try {
          const evt = JSON.parse(e.data) as AgentEvent
          dispatch({ type: 'event', id: data.taskId, event: evt })
          if (statusForEvent(evt)) {
            es.close()
            streams.current.delete(data.taskId)
          }
        } catch {
          /* ignore malformed event */
        }
      }
      es.onerror = () => {
        /* EventSource 会自动重连，等待下一帧 */
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'unknown error'
      const id = `local-${Date.now()}`
      const task: TaskState = {
        id,
        prompt,
        createdAt: Date.now(),
        status: 'error',
        error: message,
        events: [{ type: 'error', message: `无法连接本地 Agent：${message}` }],
      }
      dispatch({ type: 'add', task })
    }
  }, [])

  const cancel = useCallback(async (id: string) => {
    const es = streams.current.get(id)
    if (es) {
      es.close()
      streams.current.delete(id)
    }
    const base = baseRef.current
    if (base && !id.startsWith('local-')) {
      try {
        await fetch(`${base}/api/tasks/${id}/cancel`, { method: 'POST' })
      } catch {
        /* ignore */
      }
    }
    dispatch({ type: 'status', id, status: 'cancelled' })
  }, [])

  const newTask = useCallback(() => dispatch({ type: 'select', id: null }), [])
  const select = useCallback((id: string) => dispatch({ type: 'select', id }), [])

  const activeTask = useMemo(
    () => state.tasks.find((t) => t.id === state.activeId) ?? null,
    [state.tasks, state.activeId],
  )

  return { tasks: state.tasks, activeId: state.activeId, activeTask, send, cancel, select, newTask }
}
