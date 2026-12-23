export type AgentEvent =
  | { type: 'task_started'; taskId: string; prompt: string }
  | { type: 'stage'; label: string }
  | { type: 'tool_call'; id: string; name: string; args: Record<string, unknown> }
  | { type: 'tool_result'; id: string; status: 'success' | 'error'; summary: string; durationMs: number }
  | { type: 'text_delta'; delta: string }
  | { type: 'done'; elapsedMs: number }
  | { type: 'cancelled' }
  | { type: 'error'; message: string }

export type TaskStatus = 'running' | 'done' | 'cancelled' | 'error'

export interface TaskState {
  id: string
  prompt: string
  createdAt: number
  status: TaskStatus
  events: AgentEvent[]
  error?: string
}

export interface AppInfo {
  agentBaseUrl: string
  platform: string
  appVersion: string
  versions: {
    electron: string
    node: string
    chrome: string
  }
}

export interface AgentSettingsPublic {
  mode: 'mock' | 'real'
  baseUrl: string
  model: string
  hasApiKey: boolean
}
