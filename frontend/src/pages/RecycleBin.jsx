import { useState } from 'react'
import { Trash2, RotateCcw, Search, AlertTriangle } from 'lucide-react'
import { useResource } from '../api/useResource.js'
import { restoreFile, permanentDeleteFile, emptyRecycleBin } from '../api/index.js'
import Pagination from '../components/Pagination.jsx'
import { formatSize } from '../utils/fileUtils.js'

export default function RecycleBin() {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [failure, setError] = useState('')
  const [success, setSuccess] = useState('')

  const [keyword, setKeyword] = useState('')
  const params = new URLSearchParams({ page, per_page: 20, keyword })
  const { data, loading, error: loadError, refresh: fetchFiles } = useResource(`/files/recycle-bin?${params}`)
  const { items: files = [], pages = 0, total = 0 } = data || {}
  const error = failure || loadError

  const handleSearch = e => {
    e.preventDefault()
    setError('')
    setKeyword(search.trim())
    setPage(1)
    if (keyword === search.trim() && page === 1) fetchFiles()
  }

  const handleRestore = async (file) => {
    try {
      await restoreFile(file.id)
      setSuccess(`"${file.original_filename}" 已恢复`)
      setError('')
      if (files.length === 1 && page > 1) setPage(page - 1)
      else fetchFiles()
    } catch (err) { setError(err.message); setSuccess('') }
  }

  const handlePermanentDelete = async (file) => {
    if (!confirm(`确定永久删除 "${file.original_filename}" 的全部 ${file.version} 个版本吗？此操作不可撤销。`)) return
    try {
      await permanentDeleteFile(file.id)
      setSuccess(`"${file.original_filename}" 已永久删除`)
      setError('')
      if (files.length === 1 && page > 1) setPage(page - 1)
      else fetchFiles()
    } catch (err) { setError(err.message); setSuccess('') }
  }

  const handleEmpty = async () => {
    if (!confirm(`确定清空整个回收站吗？包括未显示的文件及全部历史版本，此操作不可撤销。`)) return
    try {
      const msg = await emptyRecycleBin()
      setPage(1)
      setSuccess(msg.message || '回收站已清空')
      setError('')
      fetchFiles()
    } catch (err) { setError(err.message); setSuccess('') }
  }

  const card = "bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] overflow-hidden"
  const th = "text-left px-5 py-3 text-xs font-medium text-[var(--color-text-subtle)] uppercase tracking-wider"
  const td = "px-5 py-3"
  const input = "w-full pl-10 pr-4 py-2.5 bg-[var(--color-bg)] border border-[var(--color-border)] rounded-lg text-sm text-[var(--color-text)] placeholder-[var(--color-text-subtle)] focus:outline-none focus:border-[var(--color-primary)]"

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3 justify-between">
        <div>
          <h1 className="text-xl font-bold text-[var(--color-text)]">回收站</h1>
          <p className="text-sm text-[var(--color-text-subtle)] mt-1">恢复文件会保留全部版本，永久删除将一并移除版本内容</p>
        </div>
        {total > 0 && (
          <button onClick={handleEmpty}
            className="flex items-center gap-2 px-4 py-2.5 bg-[var(--color-danger)] hover:bg-red-700 text-white text-sm font-medium rounded-lg cursor-pointer">
            <Trash2 size={16} /> 清空回收站
          </button>
        )}
      </div>

      <form onSubmit={handleSearch} className="flex items-center gap-3">
        <div className="relative flex-1 max-w-md">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-subtle)]" />
          <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="搜索文件名..." className={input} />
        </div>
        <button type="submit" className="px-4 py-2.5 bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white text-sm rounded-lg cursor-pointer">搜索</button>
      </form>

      {error && <div className="bg-[var(--color-danger-light)] border border-red-300 dark:border-red-800 text-[var(--color-danger)] text-sm rounded-lg px-4 py-2.5">{error}</div>}
      {success && <div className="bg-green-50 border border-green-300 dark:bg-green-900/30 dark:border-green-800 text-green-700 dark:text-green-400 text-sm rounded-lg px-4 py-2.5">{success}</div>}

      <div className={card}>
        <div className="overflow-x-auto">
          <table className="records-table recycle-table w-full text-sm">
            <thead>
              <tr className="bg-[var(--color-bg)]/50">
                <th className={th}>文件名</th><th className={th}>类型</th><th className={th}>大小</th>
                <th className={th}>删除时间</th><th className={th}>操作</th>
              </tr>
            </thead>
            <tbody>
              {files.length > 0 ? (
                files.map(file => (
                <tr key={file.id} className="border-t border-[var(--color-border)] hover:bg-[var(--color-primary-light)]">
                  <td className={`${td} text-[var(--color-text)] font-medium`}>{file.original_filename}
                    <p className="hint">{file.scope === 'project' ? `项目 #${file.project_id}` : file.scope === 'private' ? '个人文件' : '公共目录'} · {file.version} 个版本</p>
                  </td>
                  <td className={`${td} text-[var(--color-text-muted)] text-xs uppercase`}>{file.file_type || '-'}</td>
                  <td className={`${td} text-[var(--color-text-muted)] font-mono text-xs`}>{formatSize(file.file_size)}</td>
                  <td className={`${td} text-[var(--color-text-subtle)] text-xs`}>{file.updated_at ? new Date(file.updated_at).toLocaleString() : '-'}</td>
                  <td className={td}>
                    <div className="flex items-center gap-1">
                      <button onClick={() => handleRestore(file)} className="p-1.5 rounded hover:bg-green-100 dark:hover:bg-green-900/30 text-[var(--color-text-muted)] hover:text-green-600 cursor-pointer" title="恢复">
                        <RotateCcw size={14} />
                      </button>
                      <button onClick={() => handlePermanentDelete(file)} className="p-1.5 rounded hover:bg-[var(--color-danger-light)] text-[var(--color-text-muted)] hover:text-[var(--color-danger)] cursor-pointer" title="永久删除">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
              ) : !loading ? (
                <tr key="__recycle_empty__"><td colSpan={5} className="px-5 py-12 text-center text-[var(--color-text-subtle)]">
                  <AlertTriangle size={32} className="mx-auto mb-2 opacity-40" />回收站为空
                </td></tr>
              ) : null}
            </tbody>
          </table>
        </div>
        <Pagination page={page} pages={pages} total={total} loading={loading} onPageChange={setPage} totalLabel={`共 ${total} 个文件`} />
      </div>
    </div>
  )
}
