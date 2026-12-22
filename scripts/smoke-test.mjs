// 冒烟测试：启动 Mock Agent（dist-electron/mock-server.js），走一遍 POST -> SSE -> done。
// 用法：node scripts/smoke-test.mjs
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const { startMockAgentServer } = require('../dist-electron/mock-server.js')

const server = await startMockAgentServer()
console.log('mock server:', server.url)

try {
  const health = await fetch(`${server.url}/api/health`).then((r) => r.json())
  assert.equal(health.ok, true)

  // 1) 正常任务
  const task = await fetch(`${server.url}/api/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: '帮我整理本周销售拜访记录，找出高意向客户' }),
  }).then((r) => r.json())
  assert.ok(task.taskId, 'taskId returned')

  const res = await fetch(`${server.url}/api/tasks/${task.taskId}/events`)
  assert.match(res.headers.get('content-type') ?? '', /text\/event-stream/)
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  const events = []
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    let idx
    while ((idx = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, idx)
      buf = buf.slice(idx + 2)
      for (const line of chunk.split('\n')) {
        if (line.startsWith('data: ')) events.push(JSON.parse(line.slice(6)))
      }
    }
    if (events.some((e) => e.type === 'done' || e.type === 'error')) break
  }
  const types = events.map((e) => e.type)
  console.log('events:', types.join(' -> '))
  assert.equal(types[0], 'task_started')
  assert.ok(types.includes('stage'))
  assert.ok(types.includes('tool_call'))
  assert.ok(types.includes('tool_result'))
  assert.ok(types.includes('text_delta'))
  assert.ok(types.includes('done'))
  const text = events.filter((e) => e.type === 'text_delta').map((e) => e.delta).join('')
  assert.ok(text.includes('宏远精密机械'), 'streamed text assembled')
  const toolIdOrder = events.filter((e) => e.type === 'tool_call').map((e) => e.id)
  const resultIds = events.filter((e) => e.type === 'tool_result').map((e) => e.id)
  assert.deepEqual(toolIdOrder, resultIds, 'tool_result ids match tool_call ids')

  // 2) 取消
  const task2 = await fetch(`${server.url}/api/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: '测试取消' }),
  }).then((r) => r.json())
  await new Promise((r) => setTimeout(r, 150))
  await fetch(`${server.url}/api/tasks/${task2.taskId}/cancel`, { method: 'POST' })
  // 取消后，事件流会立即以 cancelled 收尾
  const res2 = await fetch(`${server.url}/api/tasks/${task2.taskId}/events`)
  const t2 = await res2.text()
  assert.ok(t2.includes('"type":"cancelled"'), 'cancelled event delivered')
  console.log('cancel test ok')

  console.log('ALL OK')
} finally {
  await server.close()
}
