import { useState, useCallback } from 'react'
import { Search, Download, X, Loader2 } from 'lucide-react'
import { dateRange } from '../../utils/dateRange.js'
import { getAuditLogs, getCopyAudits } from '../../api/index.js'
import Pagination from '../../components/Pagination.jsx'
import FilterDropdown, { DateRangeFilter } from '../../components/FilterDropdown.jsx'
import { useResource } from '../../api/useResource.js'
import { ACTION_LABEL, MODULE_LABEL } from '../../utils/auditLabels.js'

const ACTION_COLORS = {
  login: 'bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400',
  logout: 'bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400',
  upload: 'bg-green-50 text-green-600 dark:bg-green-900/30 dark:text-green-400',
  download: 'bg-green-50 text-green-600 dark:bg-green-900/30 dark:text-green-400',
  preview: 'bg-[var(--color-primary-light)] text-[var(--color-primary)]',
  delete: 'bg-red-50 text-red-600 dark:bg-red-900/30 dark:text-red-400',
  restore: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400',
  permanent_delete: 'bg-red-50 text-red-600 dark:bg-red-900/30 dark:text-red-400',
  empty_recycle_bin: 'bg-red-50 text-red-600 dark:bg-red-900/30 dark:text-red-400',
  rename: 'bg-sky-50 text-sky-600 dark:bg-sky-900/30 dark:text-sky-400',
  move: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-400',
  copy: 'bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400',
  create_user: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400',
  update_user: 'bg-teal-50 text-teal-600 dark:bg-teal-900/30 dark:text-teal-400',
  update_profile: 'bg-teal-50 text-teal-600 dark:bg-teal-900/30 dark:text-teal-400',
  delete_user: 'bg-rose-50 text-rose-600 dark:bg-rose-900/30 dark:text-rose-400',
  set_permissions: 'bg-purple-50 text-purple-600 dark:bg-purple-900/30 dark:text-purple-400',
  reset_password: 'bg-orange-50 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400',
  change_password: 'bg-orange-50 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400',
  create_directory: 'bg-cyan-50 text-cyan-600 dark:bg-cyan-900/30 dark:text-cyan-400',
  delete_directory: 'bg-rose-50 text-rose-600 dark:bg-rose-900/30 dark:text-rose-400',
  rename_directory: 'bg-sky-50 text-sky-600 dark:bg-sky-900/30 dark:text-sky-400',
}

const TABS = [
  { key: '', label: '全部日志' },
  { key: 'file', label: '文件操作' },
  { key: 'user', label: '账号操作' },
  { key: 'copy', label: '文件拷贝' },
  { key: 'auth', label: '登录日志' },
]

const EMPTY_FILTERS = {
  account: '', username: '', action: '', ip: '', startTime: '', endTime: '',
}

const PER_PAGE = 20

function fmt(obj, key) { return obj[key] || key }

function fmtTime(iso) {
  if (!iso) return '-'
  return new Date(iso).toLocaleString('zh-CN', { hour12: false })
}

function copyLog(row) {
  return {
    ...row, action: 'copy', module: 'copy',
    detail: `${row.source_filename} · ${row.source_path} → ${row.target_path}`,
  }
}

export default function AuditLog() {
  const [page, setPage] = useState(1)
  const [module, setModule] = useState('')
  const [search, setSearch] = useState('')
  const [hideDeleted, setHideDeleted] = useState(true)
  const [filters, setFilters] = useState(EMPTY_FILTERS)

  const setFilter = useCallback((key, value) => {
    setFilters(prev => ({ ...prev, [key]: value }))
    setPage(1)
  }, [])

  const clearFilters = useCallback(() => {
    setSearch('')
    setFilters(EMPTY_FILTERS)
    setPage(1)
  }, [])

  const hasActiveFilters = search || Object.values(filters).some(Boolean)
  const copies = module === 'copy'
  const optionsQuery = new URLSearchParams({ hide_deleted: Number(hideDeleted), module })
  const { data: options = {} } = useResource(`/audit/log-options?${optionsQuery}`)
  const range = dateRange(filters)
  const params = {
    user_account: filters.account || search, username: filters.username, ip: filters.ip,
    ...(!copies && { module, action: filters.action }), ...range.params,
    hide_deleted: Number(hideDeleted),
  }
  const query = new URLSearchParams({ ...params, page, per_page: PER_PAGE })
  const { data, loading, error: loadError, refresh } = useResource(
    range.error ? null : `/audit/${copies ? 'copy' : 'logs'}?${query}`)
  const error = range.error || loadError
  const { items = [], total = 0, pages = 0 } = data || {}
  const logs = copies ? items.map(copyLog) : items
  const handleSearch = e => { e.preventDefault(); setPage(1); refresh() }
  const switchTab = key => {
    setModule(key)
    setFilter('action', '')
  }

  const handleExport = async () => {
    try {
      const fetchPage = copies ? getCopyAudits : getAuditLogs
      const data = await fetchPage({ ...params, page: 1, per_page: 200 })
      const items = data.items || []
      for (let page = 2; page <= data.pages; page++) {
        const next = await fetchPage({ ...params, page, per_page: 200 })
        items.push(...next.items)
      }
      if (items.length === 0) { alert('没有可导出的日志'); return }

      const header = ['登录账号', '姓名', '操作', '模块', '详情', 'IP', '时间']
      const rows = (copies ? items.map(copyLog) : items).map(log => [
        log.account || '', log.username || '',
        fmt(ACTION_LABEL, log.action), fmt(MODULE_LABEL, log.module),
        log.detail || '',
        log.ip || '', fmtTime(log.created_at),
      ])
      const quote = value => {
        const text = String(value).replace(/"/g, '""')
        return '"' + (/^\s*[=+@-]/.test(text) ? "'" : '') + text + '"'
      }
      const csv = '\uFEFF' + [header, ...rows].map(r => r.map(quote).join(',')).join('\n')

      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `审计日志_${new Date().toISOString().slice(0, 10)}.csv`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } catch (err) { alert('导出失败: ' + err.message) }
  }

  // ── Style tokens ──
  const card = "bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] overflow-hidden"
  const td = "px-3 py-2.5"
  const inputCls = "w-full pl-10 pr-4 py-2.5 bg-[var(--color-bg)] border border-[var(--color-border)] rounded-lg text-sm text-[var(--color-text)] placeholder-[var(--color-text-subtle)] focus:outline-none focus:border-[var(--color-primary)]"

  return (
    <div className="space-y-6">
      {/* ── Header ── */}
      <div className="flex flex-wrap gap-3 items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-[var(--color-text)]">审计日志</h1>
          <p className="text-sm text-[var(--color-text-subtle)] mt-1">查询并导出团队操作与文件拷贝记录</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => { setHideDeleted(!hideDeleted); setPage(1) }}
            className={`group flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-full border-2 cursor-pointer transition-all duration-200 ${
              hideDeleted
                ? 'bg-[var(--color-primary)] border-[var(--color-primary)] text-white shadow-sm hover:bg-[var(--color-primary-hover)]'
                : 'bg-[var(--color-surface)] border-[var(--color-border)] text-[var(--color-text-muted)] hover:border-[var(--color-primary)] hover:text-[var(--color-primary)]'
            }`}>
            <span className={`relative w-8 h-[18px] rounded-full transition-colors duration-200 ${
              hideDeleted ? 'bg-white/30' : 'bg-[var(--color-border)]'
            }`}>
              <span className={`absolute top-[2px] w-[14px] h-[14px] rounded-full shadow-sm transition-all duration-200 ${
                hideDeleted
                  ? 'left-[16px] bg-white'
                  : 'left-[2px] bg-[var(--color-text-subtle)]'
              }`} />
            </span>
            <span>{hideDeleted ? '隐藏已删除账户' : '显示全部账户'}</span>
          </button>
          <button onClick={handleExport} disabled={!!range.error}
            className="flex items-center gap-2 px-4 py-2.5 bg-[var(--color-surface)] border border-[var(--color-border)] hover:bg-[var(--color-primary-light)] text-[var(--color-text-muted)] text-sm font-medium rounded-lg cursor-pointer">
            <Download size={16} /> 导出日志
          </button>
        </div>
      </div>

      {/* ── Tabs ── */}
      <div className="flex items-center gap-1 bg-[var(--color-surface)] rounded-lg border border-[var(--color-border)] p-1 w-fit flex-wrap">
        {TABS.map(tab => (
          <button key={tab.key} onClick={() => { switchTab(tab.key) }}
            className={`px-4 py-2 text-sm font-medium rounded-md cursor-pointer transition-colors ${
              module === tab.key
                ? 'bg-[var(--color-primary)] text-white shadow-sm'
                : 'text-[var(--color-text-muted)] hover:bg-[var(--color-primary-light)]'
            }`}>
            {tab.label}
          </button>
        ))}
      </div>

      {/* ── Search bar ── */}
      <form onSubmit={handleSearch} className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 max-w-md">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-subtle)]" />
          <input type="text" value={search} onChange={e => { setSearch(e.target.value); setFilter('account', '') }}
            placeholder="搜索登录账号..." className={inputCls} />
        </div>
        <button type="submit"
          className="px-4 py-2.5 bg-[var(--color-surface)] border border-[var(--color-border)] hover:bg-[var(--color-primary-light)] text-[var(--color-text-muted)] text-sm rounded-lg cursor-pointer">
          搜索
        </button>
        {hasActiveFilters && (
          <button onClick={clearFilters} type="button"
            className="flex items-center gap-1 px-3 py-2.5 text-xs text-[var(--color-primary)] hover:bg-[var(--color-primary-light)] rounded-lg cursor-pointer transition-colors">
            <X size={14} /> 清除筛选
          </button>
        )}
      </form>

      {/* ── Error ── */}
      {error && (
        <div className="bg-[var(--color-danger-light)] border border-red-300 dark:border-red-800 text-[var(--color-danger)] text-sm rounded-lg px-4 py-2.5">
          {error}
        </div>
      )}

      {/* ── Table with integrated filters ── */}
      <div className={card}>
        <div className="overflow-x-auto">
          <table className="records-table audit-table w-full text-sm">
            <thead>
              <tr className="bg-[var(--color-bg)]/50 border-b border-[var(--color-border)]">
                <th className="text-left px-3 py-3 whitespace-nowrap">
                  <FilterDropdown label="登录账号" options={options.accounts} value={filters.account} onChange={v => { setSearch(''); setFilter('account', v) }} />
                </th>
                <th className="text-left px-3 py-3 whitespace-nowrap">
                  <FilterDropdown label="姓名" options={options.usernames} value={filters.username} onChange={v => setFilter('username', v)} />
                </th>
                <th className="text-left px-3 py-3 whitespace-nowrap">
                  {copies ? "操作" : <FilterDropdown label="操作" options={options.actions} value={filters.action} onChange={v => setFilter('action', v)} formatOption={v => fmt(ACTION_LABEL, v)} />}
                </th>
                <th className="text-left px-3 py-3 whitespace-nowrap">
                  {copies ? "模块" : <FilterDropdown label="模块" options={options.modules} value={module} onChange={switchTab} formatOption={v => fmt(MODULE_LABEL, v)} />}
                </th>
                <th className="text-left px-5 py-3 text-xs font-medium text-[var(--color-text-subtle)] uppercase tracking-wider whitespace-nowrap">
                  详情
                </th>
                <th className="text-left px-3 py-3 whitespace-nowrap">
                  <FilterDropdown label="IP" options={options.ips} value={filters.ip} onChange={v => setFilter('ip', v)} />
                </th>
                <th className="text-left px-3 py-3 whitespace-nowrap">
                  <DateRangeFilter label="时间" startTime={filters.startTime} endTime={filters.endTime}
                    onStartChange={v => setFilter('startTime', v)}
                    onEndChange={v => setFilter('endTime', v)}
                    onClear={() => { setFilter('startTime', ''); setFilter('endTime', '') }} />
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center">
                    <Loader2 size={20} className="animate-spin mx-auto text-[var(--color-primary)]" />
                    <span className="text-xs text-[var(--color-text-subtle)] mt-2 block">加载中...</span>
                  </td>
                </tr>
              ) : logs.length > 0 ? (
                logs.map(log => (
                  <tr key={log.id} className="border-t border-[var(--color-border)] hover:bg-[var(--color-primary-light)] transition-colors">
                    <td className={`${td} font-mono text-xs text-[var(--color-text-muted)]`}>{log.account}</td>
                    <td className={`${td} text-[var(--color-text)] font-medium whitespace-nowrap`}>{log.username}</td>
                    <td className={td}>
                      <span className={`px-2 py-0.5 rounded text-xs font-medium whitespace-nowrap ${ACTION_COLORS[log.action] || 'bg-[var(--color-primary-light)] text-[var(--color-primary)]'}`}>
                        {fmt(ACTION_LABEL, log.action)}
                      </span>
                    </td>
                    <td className={`${td} text-[var(--color-text-subtle)] text-xs whitespace-nowrap`}>{fmt(MODULE_LABEL, log.module)}</td>
                    <td className={`${td} text-[var(--color-text-muted)] text-xs min-w-40 max-w-[280px] break-all`}>
                      <span title={log.detail || ''} className={copies ? 'break-all' : 'line-clamp-2 cursor-default'}>{log.detail || '-'}</span>
                    </td>
                    <td className={`${td} font-mono text-xs text-[var(--color-text-subtle)] whitespace-nowrap`}>{log.ip}</td>
                    <td className={`${td} font-mono text-xs text-[var(--color-text-subtle)] whitespace-nowrap`}>{fmtTime(log.created_at)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center text-[var(--color-text-subtle)] text-sm">
                    暂无日志记录
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <Pagination page={page} pages={pages} total={total} loading={loading} onPageChange={setPage} totalLabel={`共 ${total} 条日志（永久留存，不可删除）`} />
      </div>
    </div>
  )
}
