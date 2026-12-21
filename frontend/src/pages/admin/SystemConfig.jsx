import { useState } from 'react'
import { Shield, FileUp, ScrollText, Save } from 'lucide-react'
import { updateConfig } from '../../api/index.js'
import { useResource } from '../../api/useResource.js'

const MB = 1024 * 1024
const groups = [
  {
    title: '登录安全', icon: Shield,
    fields: [
      { key: 'SESSION_TIMEOUT_MINUTES', label: '会话超时（分钟）', initial: 30, hint: '预留设置，当前按登录令牌有效期退出' },
      { key: 'LOGIN_MAX_ATTEMPTS', label: '密码错误上限', initial: 5, hint: '连续错误达此次数后锁定' },
      { key: 'LOGIN_LOCKOUT_MINUTES', label: '锁定时长（分钟）', initial: 30, hint: '锁定后自动解锁时间' },
    ],
  },
  {
    title: '文件上传', icon: FileUp,
    fields: [
      { key: 'SINGLE_FILE_MAX_SIZE', label: '单文件大小（MB）', initial: 50, unit: MB, hint: '同样适用于上传新版本' },
      { key: 'BATCH_MAX_SIZE', label: '批量总大小（MB）', initial: 200, unit: MB, hint: '同时受服务器单次请求大小限制' },
    ],
  },
  {
    title: '审计日志', icon: ScrollText,
    fields: [
      { key: 'LOG_RETENTION_DAYS', label: '日志留存天数', initial: 365, hint: '记录留存要求，系统不会自动清理审计日志' },
    ],
  },
]

export default function SystemConfig() {
  const { data, loading, error, refresh } = useResource('/admin/config')
  if (loading) return <p className="hint">正在读取配置…</p>
  if (error) return (
    <div className="space-y-3">
      <p className="error-message" role="alert">配置读取失败。{error}</p>
      <button className="btn" onClick={refresh}>重新读取</button>
    </div>
  )
  return <SettingsForm settings={Object.fromEntries(data.map(item => [item.key, item.value]))} />
}

function SettingsForm({ settings }) {
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const values = {}
    for (const { fields } of groups) {
      for (const { key, unit = 1, label } of fields) {
        const value = Number(form.get(key)) * unit
        if (!Number.isSafeInteger(value) || value < 1) {
          setError(`请检查「${label}」，换算后必须是有效的正整数`)
          return
        }
        values[key] = String(value)
      }
    }
    setBusy(true)
    setSaved(false)
    setError('')
    try {
      await updateConfig(values)
      setSaved(true)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={save} onChange={() => setSaved(false)} className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-xl font-bold">系统配置</h1>
        <p className="hint mt-1">管理登录策略、上传限额与日志留存要求</p>
      </div>
      {groups.map(({ title, icon: Icon, fields }) => (
        <fieldset key={title} disabled={busy} className="bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] min-w-0">
          <h2 className="px-5 py-4 border-b border-[var(--color-border)] flex items-center gap-2.5 font-semibold">
            <Icon size={18} /> {title}
          </h2>
          <div className="p-5 grid gap-5 sm:grid-cols-[repeat(auto-fit,minmax(180px,1fr))]">
            {fields.map(({ key, label, hint, initial, unit = 1 }) => (
              <label key={key} className="grid content-start gap-1.5 text-sm min-w-0">
                {label}
                <input type="number" className="field w-full min-w-0" name={key} required
                  min={1 / unit} step={unit === 1 ? 1 : 'any'}
                  defaultValue={settings[key] ? Number(settings[key]) / unit : initial} />
                <span className="hint">{hint}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      {error && <p role="alert" className="error-message">{error}</p>}
      <div className="flex items-center gap-3">
        <button disabled={busy} className="btn primary"><Save size={16} />{busy ? '保存中…' : '保存配置'}</button>
        {saved && <span className="text-sm text-[var(--color-success)]" role="status">配置已保存</span>}
      </div>
    </form>
  )
}
