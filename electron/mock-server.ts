import http from 'node:http'
import { randomUUID } from 'node:crypto'

export type AgentEvent =
  | { type: 'task_started'; taskId: string; prompt: string }
  | { type: 'stage'; label: string }
  | { type: 'tool_call'; id: string; name: string; args: Record<string, unknown> }
  | { type: 'tool_result'; id: string; status: 'success' | 'error'; summary: string; durationMs: number }
  | { type: 'text_delta'; delta: string }
  | { type: 'done'; elapsedMs: number }
  | { type: 'cancelled' }
  | { type: 'error'; message: string }

interface Listener {
  (evt: AgentEvent): void
}

interface TaskState {
  id: string
  prompt: string
  events: AgentEvent[]
  listeners: Set<Listener>
  finished: boolean
  cancelled: boolean
  timers: Set<NodeJS.Timeout>
  startedAt: number
}

export interface MockAgentServer {
  url: string
  port: number
  close(): Promise<void>
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = ''
    req.on('data', (chunk) => {
      data += chunk
      if (data.length > 200_000) {
        reject(new Error('body too large'))
        req.destroy()
      }
    })
    req.on('end', () => resolve(data))
    req.on('error', reject)
  })
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...CORS,
  })
  res.end(body)
}

/**
 * 本地 Mock Agent：把一条 prompt 模拟成「阶段 / 工具调用 / 流式文本」的 SSE 事件流。
 * 真实接入时，只需把前端 AGENT_BASE_URL 指到真实后端（保持同样的接口）。
 */
export function startMockAgentServer(): Promise<MockAgentServer> {
  const tasks = new Map<string, TaskState>()

  function emit(task: TaskState, evt: AgentEvent): void {
    if (task.finished) return
    task.events.push(evt)
    for (const l of [...task.listeners]) l(evt)
    if (evt.type === 'done' || evt.type === 'cancelled' || evt.type === 'error') {
      task.finished = true
    }
  }

  async function runTool(
    task: TaskState,
    name: string,
    args: Record<string, unknown>,
    summary: string,
    durationMs: number,
  ): Promise<void> {
    if (task.cancelled) return
    const id = randomUUID()
    emit(task, { type: 'tool_call', id, name, args })
    const t0 = Date.now()
    await sleep(durationMs)
    if (task.cancelled) return
    emit(task, { type: 'tool_result', id, status: 'success', summary, durationMs: Date.now() - t0 })
    await sleep(120)
  }

  async function runFlow(task: TaskState, prompt: string): Promise<void> {
    const started = Date.now()
    const isVisit = /拜访|销售|客户|商机|记录/.test(prompt)

    await sleep(320)
    if (task.cancelled) return
    emit(task, { type: 'stage', label: '理解任务' })
    await sleep(360)

    if (isVisit) {
      await runTool(task, 'crm.searchCustomers', { scope: '本周拜访', owner: 'me' }, '找到 6 家客户，12 条拜访记录', 760)
      if (task.cancelled) return
      await runTool(task, 'visit.listRecent', { days: 7 }, '读取 12 条记录，其中 4 条来自语音转写', 640)
      if (task.cancelled) return
      emit(task, { type: 'stage', label: '分析意向' })
      await sleep(260)
      await runTool(task, 'opportunity.rankIntent', { model: 'sales-v2', topN: 2 }, '高意向 2 家 · 待跟进 3 家 · 低意向 1 家', 720)
      if (task.cancelled) return
      emit(task, { type: 'stage', label: '生成结果' })
      await sleep(240)
      const text = [
        '本周销售拜访摘要（演示数据）',
        '',
        '共读取 12 条拜访记录，覆盖 6 家客户，其中 4 条来自语音转写。',
        '',
        '· 高意向（2 家）',
        '  1. 宏远精密机械 — HM46 抗磨液压油，首单 20 桶，预算 1400 元/桶以内，决策人：厂长。',
        '  2. 华兴装备 — 液压油年度框架，年用量约 120 桶，待技术确认。',
        '',
        '· 待跟进（3 家）',
        '  1. 江门机械 — 报价单已发，等客户反馈。',
        '  2. 中山精密 — 需补做油品检测，约下周上门。',
        '  3. 佛山液压 — 价格敏感，需再沟通年度框架。',
        '',
        '建议下一步',
        '1. 今天：给宏远精密机械出正式报价单。',
        '2. 明天：安排技术上门给华兴装备做油品检测。',
        '3. 本周内：补录 2 条缺客户名的拜访记录。',
      ].join('\n')
      await streamText(task, text)
    } else {
      await runTool(task, 'workspace.search', { query: prompt, scope: 'all' }, '找到 3 份相关文件、5 条记录', 700)
      if (task.cancelled) return
      await runTool(task, 'docs.summarize', { files: 3, style: 'bullet' }, '生成 5 条要点与 3 条建议', 720)
      if (task.cancelled) return
      emit(task, { type: 'stage', label: '生成结果' })
      await sleep(240)
      const text = [
        '任务已完成（演示数据）',
        '',
        `你的指令：${prompt}`,
        '',
        '· 解析意图：需要检索资料并生成结构化摘要',
        '· 调用 2 个工具，读取 3 份文件 / 5 条记录',
        '· 已生成结论与 3 条下一步建议',
        '',
        '说明：当前为本地 Mock Agent，仅用于演示 SSE 流式交互；接入真实 Agent 只需替换 AGENT_BASE_URL。',
      ].join('\n')
      await streamText(task, text)
    }

    if (task.cancelled) return
    emit(task, { type: 'done', elapsedMs: Date.now() - started })
  }

  async function streamText(task: TaskState, text: string): Promise<void> {
    const step = 4
    for (let i = 0; i < text.length; i += step) {
      if (task.cancelled) return
      emit(task, { type: 'text_delta', delta: text.slice(i, i + step) })
      await sleep(16)
    }
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const path = url.pathname

    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS)
      res.end()
      return
    }

    try {
      if (req.method === 'GET' && path === '/api/health') {
        sendJson(res, 200, { ok: true, service: 'mock-agent', time: new Date().toISOString() })
        return
      }

      if (req.method === 'POST' && path === '/api/tasks') {
        const raw = await readBody(req)
        let prompt = ''
        try {
          prompt = String((JSON.parse(raw || '{}') as { prompt?: string }).prompt ?? '').trim()
        } catch {
          /* ignore */
        }
        if (!prompt) {
          sendJson(res, 400, { error: 'prompt is required' })
          return
        }
        const id = randomUUID()
        const task: TaskState = {
          id,
          prompt,
          events: [],
          listeners: new Set(),
          finished: false,
          cancelled: false,
          timers: new Set(),
          startedAt: Date.now(),
        }
        tasks.set(id, task)
        emit(task, { type: 'task_started', taskId: id, prompt })
        void runFlow(task, prompt)
        sendJson(res, 201, { taskId: id })
        return
      }

      const eventsMatch = /^\/api\/tasks\/([^/]+)\/events$/.exec(path)
      if (req.method === 'GET' && eventsMatch) {
        const task = tasks.get(decodeURIComponent(eventsMatch[1]))
        if (!task) {
          sendJson(res, 404, { error: 'task not found' })
          return
        }
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
          ...CORS,
        })
        res.write('retry: 2000\n\n')
        for (const evt of task.events) {
          res.write(`data: ${JSON.stringify(evt)}\n\n`)
        }
        if (task.finished) {
          res.end()
          return
        }
        const listener: Listener = (evt) => {
          res.write(`data: ${JSON.stringify(evt)}\n\n`)
          if (evt.type === 'done' || evt.type === 'cancelled' || evt.type === 'error') {
            setTimeout(() => {
              try {
                res.end()
              } catch {
                /* ignore */
              }
            }, 60)
          }
        }
        task.listeners.add(listener)
        req.on('close', () => {
          task.listeners.delete(listener)
        })
        return
      }

      const cancelMatch = /^\/api\/tasks\/([^/]+)\/cancel$/.exec(path)
      if (req.method === 'POST' && cancelMatch) {
        const task = tasks.get(decodeURIComponent(cancelMatch[1]))
        if (!task) {
          sendJson(res, 404, { error: 'task not found' })
          return
        }
        if (!task.finished) {
          task.cancelled = true
          emit(task, { type: 'cancelled' })
        }
        sendJson(res, 200, { ok: true })
        return
      }

      sendJson(res, 404, { error: 'not found' })
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : 'internal error' })
    }
  })

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      resolve({
        url: `http://127.0.0.1:${port}`,
        port,
        close: () =>
          new Promise<void>((res) => {
            for (const t of tasks.values()) {
              for (const timer of t.timers) clearTimeout(timer)
            }
            server.close(() => res())
          }),
      })
    })
  })
}
