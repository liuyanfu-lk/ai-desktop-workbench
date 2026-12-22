import { useEffect, useRef, useState, type KeyboardEvent } from 'react'

interface Props {
  onSend: (text: string) => void
  onCancel: () => void
  running: boolean
}

export function Composer({ onSend, onCancel, running }: Props) {
  const [text, setText] = useState('')
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(120, el.scrollHeight)}px`
  }, [text])

  const submit = () => {
    const t = text.trim()
    if (!t) return
    onSend(t)
    setText('')
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      submit()
    }
  }

  return (
    <div className="composer-wrap">
      <div className="composer">
        <textarea
          ref={inputRef}
          className="composer-input"
          placeholder="输入一个任务，例如：帮我整理本周销售拜访记录…"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          rows={1}
        />
        {running && (
          <button className="btn-stop" onClick={onCancel}>
            停止
          </button>
        )}
        <button className="btn-send" onClick={submit} disabled={!text.trim()}>
          发送
        </button>
      </div>
      <div className="composer-hint">Enter 发送 · Shift + Enter 换行</div>
    </div>
  )
}
