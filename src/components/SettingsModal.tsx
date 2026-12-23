import { useEffect, useState } from 'react'
import type { AgentSettingsPublic } from '../types'

interface Props {
  open: boolean
  settings: AgentSettingsPublic | null
  onClose: () => void
  onSave: (patch: {
    mode: 'mock' | 'real'
    baseUrl: string
    model: string
    apiKey?: string
    clearApiKey?: boolean
  }) => Promise<void>
}

export function SettingsModal({ open, settings, onClose, onSave }: Props) {
  const [mode, setMode] = useState<'mock' | 'real'>('mock')
  const [baseUrl, setBaseUrl] = useState('')
  const [model, setModel] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open && settings) {
      setMode(settings.mode)
      setBaseUrl(settings.baseUrl)
      setModel(settings.model)
      setApiKey('')
      setError(null)
    }
  }, [open, settings])

  if (!open) return null

  const submit = async () => {
    setSaving(true)
    setError(null)
    try {
      await onSave({
        mode,
        baseUrl: baseUrl.trim(),
        model: model.trim(),
        apiKey: apiKey.trim() || undefined,
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <div className="modal-title">模型设置</div>
            <div className="modal-sub">本地 Mock，或接入 OpenAI 兼容的真实模型</div>
          </div>
          <button className="modal-close" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </div>

        <div className="field">
          <label>模式</label>
          <div className="seg">
            <button
              className={mode === 'mock' ? 'on' : ''}
              onClick={() => setMode('mock')}
              type="button"
            >
              Mock（本地演示）
            </button>
            <button
              className={mode === 'real' ? 'on' : ''}
              onClick={() => setMode('real')}
              type="button"
            >
              真实模型
            </button>
          </div>
        </div>

        <div className="field">
          <label>Base URL</label>
          <input
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="https://api.deepseek.com/v1"
            spellCheck={false}
          />
          <div className="hint">OpenAI 兼容地址；会自动拼接 /chat/completions</div>
        </div>

        <div className="field">
          <label>模型</label>
          <input
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="deepseek-chat"
            spellCheck={false}
          />
        </div>

        <div className="field">
          <label>API Key</label>
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={settings?.hasApiKey ? '已配置（留空保持不变）' : 'sk-...'}
            spellCheck={false}
            autoComplete="off"
          />
          <div className="hint">仅保存在本机 Electron userData 目录；演示用，生产建议用 safeStorage 加密。</div>
        </div>

        {error && <div className="error-card">{error}</div>}

        <div className="modal-foot">
          <button className="btn-ghost" onClick={onClose} type="button">
            取消
          </button>
          <button className="btn-send" onClick={() => void submit()} disabled={saving} type="button">
            {saving ? '保存中…' : '保存'}
          </button>
        </div>
      </div>
    </div>
  )
}
