import { describe, expect, it } from 'vitest'
import { buildBlocks, doneInfo } from './blocks'
import type { AgentEvent } from '../types'

describe('buildBlocks', () => {
  it('合并连续的 text_delta，并保留 stage 顺序', () => {
    const events: AgentEvent[] = [
      { type: 'task_started', taskId: 't1', prompt: 'hi' },
      { type: 'stage', label: '理解任务' },
      { type: 'text_delta', delta: '你' },
      { type: 'text_delta', delta: '好' },
      { type: 'done', elapsedMs: 1234 },
    ]
    expect(buildBlocks(events)).toEqual([
      { kind: 'stage', label: '理解任务' },
      { kind: 'text', text: '你好' },
    ])
    expect(doneInfo(events)).toEqual({ elapsedMs: 1234 })
  })

  it('按 id 关联 tool_call 与 tool_result', () => {
    const events: AgentEvent[] = [
      { type: 'tool_call', id: 'a', name: 'crm.searchCustomers', args: { days: 7 } },
      { type: 'tool_call', id: 'b', name: 'visit.listRecent', args: {} },
      { type: 'tool_result', id: 'a', status: 'success', summary: 'ok', durationMs: 42 },
      { type: 'text_delta', delta: '完成' },
    ]
    const blocks = buildBlocks(events)
    expect(blocks[0]).toMatchObject({
      kind: 'tool',
      id: 'a',
      result: { status: 'success', summary: 'ok', durationMs: 42 },
    })
    expect(blocks[1]).toMatchObject({ kind: 'tool', id: 'b' })
    expect((blocks[1] as { result?: unknown }).result).toBeUndefined()
    expect(blocks[2]).toEqual({ kind: 'text', text: '完成' })
  })

  it('stage / tool 会打断文本块，形成新的文本块', () => {
    const events: AgentEvent[] = [
      { type: 'text_delta', delta: 'A' },
      { type: 'stage', label: '下一步' },
      { type: 'text_delta', delta: 'B' },
    ]
    const blocks = buildBlocks(events)
    expect(blocks.map((b) => b.kind)).toEqual(['text', 'stage', 'text'])
    expect(blocks[0]).toEqual({ kind: 'text', text: 'A' })
    expect(blocks[2]).toEqual({ kind: 'text', text: 'B' })
  })

  it('error 事件生成 error 块；没有 done 时 doneInfo 为 null', () => {
    const events: AgentEvent[] = [{ type: 'error', message: 'boom' }]
    expect(buildBlocks(events)).toEqual([{ kind: 'error', message: 'boom' }])
    expect(doneInfo(events)).toBeNull()
  })
})
