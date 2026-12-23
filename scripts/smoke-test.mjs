// 冒烟测试：启动本地 Agent（dist-electron/mock-server.js），覆盖
//  1) Mock 模式 SSE 事件流  2) 真实模型（OpenAI 兼容）流式代理  3) 取消
//  4) 多会话持久化（落盘后重启服务仍能读回）
// 用法：node scripts/smoke-test.mjs
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const require = createRequire(import.meta.url)
const { startMockAgentServer } = require('../dist-electron/mock-server.js')

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-smoke-'))
let server = await startMockAgentServer({ dataDir })
let upstream = null

async function collectSse(url) {
  const res = await fetch(url)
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
    if (events.some((e) => e.type === 'done' || e.type === 'error' || e.type === 'cancelled')) break
  }
  return events
}

try {
  const health = await fetch(`${server.url}/api/health`).then((r) => r.json())
  assert.equal(health.ok, true)

  // 1) Mock 模式
  const task = await fetch(`${server.url}/api/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: '帮我整理本周销售拜访记录，找出高意向客户' }),
  }).then((r) => r.json())
  assert.ok(task.taskId, 'taskId returned')

  const events = await collectSse(`${server.url}/api/tasks/${task.taskId}/events`)
  const types = events.map((e) => e.type)
  console.log('mock events:', types.filter((t, i) => t !== 'text_delta' || types[i - 1] !== 'text_delta').join(' -> '))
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

  // 2) 真实模型：起一个本地 OpenAI 兼容上游，验证请求头 / 模型 / 流式解析
  let received = null
  upstream = http.createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      try {
        received = {
          url: req.url,
          authorization: req.headers.authorization,
          body: JSON.parse(raw || '{}'),
        }
      } catch {
        received = { url: req.url, authorization: req.headers.authorization, body: {} }
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        Connection: 'keep-alive',
      })
      const chunks = ['你好，', '我是测试模型。', 'Electron 有主进程与渲染进程。']
      for (const c of chunks) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`)
      }
      res.write('data: [DONE]\n\n')
      res.end()
    })
  })
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve))
  const upPort = upstream.address().port

  const saved = await fetch(`${server.url}/api/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode: 'real',
      baseUrl: `http://127.0.0.1:${upPort}/v1`,
      model: 'test-model',
      apiKey: 'test-key',
    }),
  }).then((r) => r.json())
  assert.equal(saved.mode, 'real')
  assert.equal(saved.hasApiKey, true)
  assert.equal(saved.apiKey, undefined, 'apiKey is not exposed by GET /api/settings')

  const task3 = await fetch(`${server.url}/api/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: '用一句话解释 Electron 进程模型' }),
  }).then((r) => r.json())
  const events3 = await collectSse(`${server.url}/api/tasks/${task3.taskId}/events`)
  const types3 = events3.map((e) => e.type)
  console.log('real-mode events:', types3.filter((t, i) => t !== 'text_delta' || types3[i - 1] !== 'text_delta').join(' -> '))
  assert.equal(types3[0], 'task_started')
  assert.ok(types3.includes('text_delta'))
  assert.equal(types3.at(-1), 'done')
  const text3 = events3.filter((e) => e.type === 'text_delta').map((e) => e.delta).join('')
  assert.equal(text3, '你好，我是测试模型。Electron 有主进程与渲染进程。')
  assert.equal(received?.url, '/v1/chat/completions')
  assert.equal(received?.authorization, 'Bearer test-key')
  assert.equal(received?.body?.model, 'test-model')
  assert.equal(received?.body?.stream, true)
  console.log('real-mode upstream call ok')

  // 切回 Mock，准备取消测试
  await fetch(`${server.url}/api/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'mock' }),
  })

  // 3) 取消
  const task2 = await fetch(`${server.url}/api/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: '测试取消' }),
  }).then((r) => r.json())
  await new Promise((r) => setTimeout(r, 150))
  await fetch(`${server.url}/api/tasks/${task2.taskId}/cancel`, { method: 'POST' })
  const t2 = await (await fetch(`${server.url}/api/tasks/${task2.taskId}/events`)).text()
  assert.ok(t2.includes('"type":"cancelled"'), 'cancelled event delivered')
  console.log('cancel test ok')

  // 4) 多会话持久化：列表里有任务；重启服务后还能读回
  const sessions = await fetch(`${server.url}/api/sessions`).then((r) => r.json())
  assert.ok(sessions.sessions.length >= 3, 'sessions listed')
  assert.ok(sessions.sessions.some((s) => s.id === task.taskId && s.status === 'done'))
  assert.ok(fs.existsSync(path.join(dataDir, 'sessions.json')), 'sessions.json written')
  await server.close()
  server = null

  server = await startMockAgentServer({ dataDir })
  const sessions2 = await fetch(`${server.url}/api/sessions`).then((r) => r.json())
  assert.ok(sessions2.sessions.some((s) => s.id === task.taskId && s.status === 'done'), 'sessions survive restart')
  const settingsAfter = await fetch(`${server.url}/api/settings`).then((r) => r.json())
  assert.equal(settingsAfter.mode, 'mock', 'settings survive restart')
  console.log('persistence test ok')

  console.log('ALL OK')
} finally {
  if (server) await server.close()
  if (upstream) upstream.close()
  fs.rmSync(dataDir, { recursive: true, force: true })
}
