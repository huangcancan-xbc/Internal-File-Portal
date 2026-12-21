import { useEffect, useCallback } from 'react'
import {
  Users, FolderOpen, ScrollText, Folders, TrendingUp,
  Clock, HardDrive, Trash2, RefreshCw
} from 'lucide-react'
import { useResource } from '../../api/useResource.js'
import { formatSize } from '../../utils/fileUtils.js'
import { ACTION_LABEL as actionLabel, MODULE_LABEL as moduleLabel } from '../../utils/auditLabels.js'

function t(obj, key) { return obj[key] || key }

const iconBg = {
  sky: 'bg-sky-100 text-sky-600 dark:bg-sky-900/40 dark:text-sky-400',
  emerald: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-400',
  amber: 'bg-amber-100 text-amber-600 dark:bg-amber-900/40 dark:text-amber-400',
  purple: 'bg-purple-100 text-purple-600 dark:bg-purple-900/40 dark:text-purple-400',
}

export default function Dashboard() {
  const { data: stats = {}, loading, error, refresh } = useResource('/admin/stats')
  const { data, error: logError, loading: logsLoading, refresh: refreshLogs } = useResource('/audit/logs?per_page=5')
  const recentLogs = data?.items || []
  const load = useCallback(() => {
    refresh()
    refreshLogs()
  }, [refresh, refreshLogs])

  // Auto-refresh when user returns to this tab/page
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') load()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [load])

  const kpiCards = [
    { label: '用户总数', value: stats.users, icon: Users, color: 'sky', change: `已启用 ${stats.active_users ?? '—'}` },
    { label: '文件总数', value: stats.files, icon: FolderOpen, color: 'emerald', change: '全部文件' },
    { label: '操作日志', value: stats.logs, icon: TrendingUp, color: 'amber', change: '累计记录' },
    { label: '回收站', value: stats.deleted_files, icon: Trash2, color: 'purple', change: '已删除文件' },
  ]

  const cardClass = "bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] p-5 hover:shadow-md hover:border-[var(--color-border-light)]"
  const thClass = "text-left px-5 py-3 text-xs font-medium text-[var(--color-text-subtle)] uppercase tracking-wider"
  const tdClass = "px-5 py-3"

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-[var(--color-text)]">系统概览</h1>
          <p className="text-sm text-[var(--color-text-subtle)] mt-1">查看用户、文件和项目审核情况</p>
        </div>
        <button onClick={load}
          className="p-2 rounded-lg hover:bg-[var(--color-primary-light)] text-[var(--color-text-muted)] cursor-pointer"
          title="刷新数据">
          <RefreshCw size={18} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      {error && <p role="alert" className="error-message">{error}</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpiCards.map(({ label, value, icon: Icon, color, change }) => (
          <div key={label} className={cardClass}>
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-medium text-[var(--color-text-muted)]">{label}</span>
              <div className={`p-2 rounded-lg ${iconBg[color]}`}><Icon size={18} /></div>
            </div>
            <div className="text-2xl font-bold text-[var(--color-text)]">{loading ? '...' : value ?? '—'}</div>
            <div className="text-xs text-[var(--color-text-subtle)] mt-1">{change}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] overflow-hidden">
          <div className="px-5 py-4 border-b border-[var(--color-border)] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ScrollText size={18} className="text-[var(--color-text-muted)]" />
              <h2 className="font-semibold text-[var(--color-text)]">最近操作日志</h2>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="records-table recent-table w-full text-sm">
              <thead>
                <tr className="bg-[var(--color-bg)]/50">
                  <th className={thClass}>姓名</th><th className={thClass}>操作</th><th className={thClass}>模块</th>
                  <th className={thClass}>详情</th><th className={thClass}>IP</th>
                </tr>
              </thead>
              <tbody>
                {recentLogs.length > 0 ? (
                  recentLogs.map(log => (
                  <tr key={log.id} className="border-t border-[var(--color-border)] hover:bg-[var(--color-primary-light)]">
                    <td className={`${tdClass} text-[var(--color-text)] font-medium`}>{log.username || log.account}</td>
                    <td className={tdClass}><span className="px-2 py-0.5 bg-[var(--color-primary-light)] text-[var(--color-primary)] rounded text-xs">{t(actionLabel, log.action)}</span></td>
                    <td className={`${tdClass} text-[var(--color-text-subtle)] text-xs`}>{t(moduleLabel, log.module)}</td>
                    <td className={`${tdClass} text-[var(--color-text-muted)] text-xs max-w-[200px]`}>
                      <span title={log.detail || ''} className="line-clamp-2 cursor-default">{log.detail || '-'}</span>
                    </td>
                    <td className={`${tdClass} text-[var(--color-text-subtle)] font-mono text-xs`}>{log.ip}</td>
                  </tr>
                  ))
                ) : !logsLoading ? (
                  <tr key="__dashboard_empty__"><td colSpan={5} className="px-5 py-8 text-center text-[var(--color-text-subtle)] text-sm">{logError || '暂无操作记录'}</td></tr>
                ) : null}

              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] p-5">
          <h2 className="font-semibold text-[var(--color-text)] mb-4">项目与存储</h2>
          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm text-[var(--color-text-muted)]"><HardDrive size={16} />最新版本总大小</div>
                <span className="text-sm font-bold text-[var(--color-text)]">{loading ? '...' : formatSize(stats.total_size)}</span>
              </div>
            </div>
            <div className="flex items-center justify-between"><div className="flex items-center gap-2 text-sm text-[var(--color-text-muted)]"><Users size={16} />已启用用户</div><span className="text-sm font-medium text-[var(--color-text)]">{loading ? '...' : stats.active_users ?? '—'} 人</span></div>
            <div className="flex items-center justify-between"><div className="flex items-center gap-2 text-sm text-[var(--color-text-muted)]"><Folders size={16} />项目总数</div><span className="text-sm font-medium text-[var(--color-text)]">{stats.projects ?? '—'}</span></div>
            <div className="flex items-center justify-between"><div className="flex items-center gap-2 text-sm text-[var(--color-text-muted)]"><Clock size={16} />待审核文件</div><span className="text-sm font-medium text-[var(--color-text)]">{stats.pending_reviews ?? '—'}</span></div>
          </div>
        </div>
      </div>
    </div>
  )
}
