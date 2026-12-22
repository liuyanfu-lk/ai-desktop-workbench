import type { AgentEvent } from '../types'

export type Block =
  | { kind: 'stage'; label: string }
  | {
      kind: 'tool'
      id: string
      name: string
      args: Record<string, unknown>
      result?: { status: 'success' | 'error'; summary: string; durationMs: number }
    }
  | { kind: 'text'; text: string }
  | { kind: 'error'; message: string }

export function buildBlocks(events: AgentEvent[]): Block[] {
  const blocks: Block[] = []
  let textBlock: { kind: 'text'; text: string } | null = null
  const toolIndex = new Map<string, number>()

  for (const evt of events) {
    if (evt.type === 'text_delta') {
      if (!textBlock) {
        textBlock = { kind: 'text', text: '' }
        blocks.push(textBlock)
      }
      textBlock.text += evt.delta
      continue
    }

    textBlock = null

    if (evt.type === 'stage') {
      blocks.push({ kind: 'stage', label: evt.label })
    } else if (evt.type === 'tool_call') {
      toolIndex.set(evt.id, blocks.length)
      blocks.push({ kind: 'tool', id: evt.id, name: evt.name, args: evt.args })
    } else if (evt.type === 'tool_result') {
      const idx = toolIndex.get(evt.id)
      if (idx !== undefined) {
        const b = blocks[idx]
        if (b && b.kind === 'tool') {
          b.result = { status: evt.status, summary: evt.summary, durationMs: evt.durationMs }
        }
      }
    } else if (evt.type === 'error') {
      blocks.push({ kind: 'error', message: evt.message })
    }
  }

  return blocks
}

export function doneInfo(events: AgentEvent[]): { elapsedMs: number } | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]
    if (e.type === 'done') return { elapsedMs: e.elapsedMs }
  }
  return null
}
