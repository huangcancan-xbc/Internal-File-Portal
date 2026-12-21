import { useRef, useState } from 'react'
import {
  Copy, Download, Eye, Folder, FolderInput, FolderPlus, PenLine, Search, Trash2, Upload,
} from 'lucide-react'
import {
  batchCopyFiles, batchDeleteFiles, batchMoveFiles, copyFile, createDirectory, deleteFile,
  downloadFile, renameDirectory, uploadFiles,
} from '../api/index.js'
import { useFileBrowser } from '../api/useFileBrowser.js'
import DirectoryPath from '../components/DirectoryPath.jsx'
import CopyModal from '../components/CopyModal.jsx'
import Modal from '../components/Modal.jsx'
import { VersionButton } from '../components/VersionPanel.jsx'
import PreviewModal from '../components/PreviewModal.jsx'
import Pagination from '../components/Pagination.jsx'
import FilterDropdown, { SortHeader, DateRangeFilter } from '../components/FilterDropdown.jsx'
import { typeColors, getTypeLabel, getTypeKey, formatSize, formatTime } from '../utils/fileUtils.js'

function DirectoryForm({ directory, parent, onClose, onSave }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event) {
    event.preventDefault()
    const name = new FormData(event.currentTarget).get('name').trim()
    if (!name) return setError('请输入目录名')
    setBusy(true)
    try {
      if (directory.id) await renameDirectory(directory.id, name)
      else await createDirectory({ name, scope: 'public', parent_id: parent?.id })
      onSave()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={directory.id ? '重命名目录' : '新建目录'} onClose={onClose} busy={busy}>
      <form className="portal-form" onSubmit={submit}>
        <label>目录名
          <input className="field" name="name" defaultValue={directory.name} required maxLength={256} autoFocus />
        </label>
        {error && <p role="alert" className="error-message">{error}</p>}
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>取消</button>
          <button className="btn primary" disabled={busy}>{directory.id ? '确认重命名' : '创建'}</button>
        </div>
      </form>
    </Modal>
  )
}

function FileFilters({ browser }) {
  const { filterOptions, filters, handleFilterChange, handleSort, sortBy, sortOrder } = browser
  const sortProps = { sortBy, sortOrder, onSort: handleSort }
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <form className="flex flex-wrap items-center gap-2" onSubmit={browser.handleSearch}>
        <label className="search-box flex-1">
          <Search size={16} />
          <input className="field" type="search" aria-label="搜索文件名" placeholder="搜索文件名…"
            value={browser.search} onChange={e => browser.setSearch(e.target.value)} />
        </label>
        <button className="btn">搜索</button>
        {browser.hasFilters && <button className="text-button" type="button" onClick={browser.resetFilters}>重置筛选</button>}
      </form>
      <div className="flex flex-wrap gap-x-4 gap-y-2 items-center">
        <FilterDropdown label="类型" options={filterOptions.file_types} value={filters.file_type}
          onChange={v => handleFilterChange('file_type', v)} formatOption={v => `${getTypeLabel(v)} (.${v})`} />
        <FilterDropdown label="上传人" options={filterOptions.uploaders} value={filters.uploader}
          onChange={v => handleFilterChange('uploader', v)} />
        <SortHeader label="大小" sortKey="file_size" {...sortProps} />
        <SortHeader label="上传时间" sortKey="created_at" {...sortProps} />
        <DateRangeFilter label="日期" startTime={filters.startTime} endTime={filters.endTime}
          onStartChange={v => handleFilterChange('startTime', v)}
          onEndChange={v => handleFilterChange('endTime', v)} onClear={browser.clearDates} />
      </div>
    </div>
  )
}

export default function FileBrowser({ scope = 'public', admin = false }) {
  const browser = useFileBrowser(scope)
  const { files, loading, loadError, total, totalSize, dirs, currentDir, path, navigate,
    page, setPage, pages, selected, setSelected, fetchFiles } = browser
  const [preview, setPreview] = useState(null)
  const [editing, setEditing] = useState(null)
  const [transfer, setTransfer] = useState(null)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const picker = useRef(null)
  const personal = scope === 'private'
  const chosen = files.filter(file => selected.includes(file.id))
  const title = admin ? '文件管理' : personal ? '我的文件' : '公共目录'

  function report(summary, action) {
    const failed = summary.results.filter(item => item.status === 'failure')
    const message = `${action}成功 ${summary.success_count} 个文件`
    if (failed.length) {
      const reasons = failed.map(item => `${item.filename || item.file_id}（${item.reason}）`)
      setError(`${message}，失败 ${failed.length} 个。${reasons.join('、')}`)
    } else {
      setSuccess(message)
    }
    setSelected([])
    fetchFiles()
  }

  async function run(task) {
    if (busy) return
    setBusy(true)
    setSuccess('')
    setError('')
    try {
      await task()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  function upload(items) {
    if (!items.length) return
    run(async () => report(await uploadFiles(items, scope, currentDir?.id), '上传'))
  }

  function remove(items) {
    const label = items.length === 1 ? `「${items[0].original_filename}」` : `选中的 ${items.length} 个文件`
    if (!window.confirm(`确定将${label}移入回收站吗？`)) return
    run(async () => {
      if (items.length === 1) {
        await deleteFile(items[0].id)
        setSelected([])
        setSuccess('文件已移入回收站')
        fetchFiles()
      } else {
        const { data } = await batchDeleteFiles(items.map(file => file.id))
        report(data, '删除')
      }
      if (items.length === files.length && page > 1) setPage(page - 1)
    })
  }

  async function confirmTransfer(destination) {
    const { mode, items } = transfer
    setError('')
    setSuccess('')
    if (mode === 'copy' && items.length === 1) {
      await copyFile(items[0].id, destination)
      setSuccess('文件已复制')
      setSelected([])
      fetchFiles()
    } else {
      const move = mode === 'move'
      const submit = move ? batchMoveFiles : batchCopyFiles
      const { data } = await submit(items.map(file => file.id), destination)
      report(data, move ? '移动' : '复制')
      if (move && data.success_count === files.length && page > 1 && destination !== (currentDir?.id ?? null)) {
        setPage(page - 1)
      }
    }
    setTransfer(null)
  }

  function download(items) {
    run(async () => {
      const failed = []
      for (const file of items) {
        try { await downloadFile(file.id, file.original_filename) }
        catch (err) { failed.push(`${file.original_filename}（${err.message}）`) }
      }
      if (failed.length) setError('下载失败，' + failed.join('、'))
    })
  }

  return (
    <div className="space-y-4 text-sm" onDragOver={e => { e.preventDefault(); setDragging(true) }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false) }}
      onDrop={e => { e.preventDefault(); setDragging(false); upload([...e.dataTransfer.files]) }}>
      <header className="page-heading">
        <div>
          <h1>{title}</h1>
          <p>{admin ? '管理公共目录与文件' : personal ? '管理个人私有文件' : '浏览团队共享文件'}，点击版本号查看历史记录</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <input type="file" multiple hidden ref={picker} onChange={e => {
            upload([...e.target.files])
            e.target.value = ''
          }} />
          <button className="btn primary" disabled={busy} onClick={() => picker.current.click()}>
            <Upload size={16} /> 上传文件
          </button>
          {admin && <button className="btn" onClick={() => setEditing({})}><FolderPlus size={16} />新建目录</button>}
        </div>
      </header>

      {!!path.length && <DirectoryPath path={path} navigate={navigate} rootLabel={personal ? '全部文件' : '公共根目录'} />}
      {dirs.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
          {dirs.map(dir => (
            <div key={dir.id} className="folder-tile">
              <button className="flex flex-1 items-center gap-2 min-w-0 py-3" onClick={() => navigate([...path, dir])}>
                <Folder className="text-[var(--color-primary)] shrink-0" size={18} />
                <span className="truncate" title={dir.name}>{dir.name}</span>
              </button>
              {admin && <button className="icon-button" title="重命名" aria-label={`重命名 ${dir.name}`}
                onClick={() => setEditing(dir)}><PenLine size={15} /></button>}
            </div>
          ))}
        </div>
      )}
      <FileFilters browser={browser} />
      {(error || loadError) && <p className="error-message" role="alert">{error || loadError}</p>}
      {success && <p className="text-[var(--color-success)]" role="status">{success}</p>}

      <section className={`file-sheet ${dragging ? 'ring-2 ring-[var(--color-primary)]' : ''}`} aria-label="文件列表">
        {admin && files.length > 0 && (
          <div className="project-toolbar">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={chosen.length === files.length}
                onChange={e => setSelected(e.target.checked ? files.map(file => file.id) : [])} />
              {chosen.length ? `已选择 ${chosen.length} 个` : '全选本页'}
            </label>
            {chosen.length > 0 && (
              <div className="flex gap-3 items-center flex-wrap">
                <button className="text-button" disabled={busy} onClick={() => remove(chosen)}><Trash2 size={14} />批量删除</button>
                <button className="text-button" disabled={busy} onClick={() => setTransfer({ items: chosen, mode: 'move' })}><FolderInput size={14} />批量移动</button>
                <button className="text-button" disabled={busy} onClick={() => setTransfer({ items: chosen, mode: 'copy' })}><Copy size={14} />批量复制</button>
                <button className="text-button" disabled={busy} onClick={() => download(chosen)}><Download size={14} />批量下载</button>
                <button className="text-button" onClick={() => setSelected([])}>取消选择</button>
              </div>
            )}
          </div>
        )}
        <div className="browser-row row-head" aria-hidden="true">
          <span>文件名与版本</span><span>类型</span><span>大小</span><span>上传人</span><span>上传时间</span><span className="text-right">操作</span>
        </div>
        {files.map(file => (
          <article key={file.id} className="browser-row">
            <div className="browser-name">
              {admin && <input type="checkbox" aria-label={`选择 ${file.original_filename}`}
                checked={selected.includes(file.id)} onChange={e => setSelected(e.target.checked
                  ? [...selected, file.id] : selected.filter(id => id !== file.id))} />}
              <button className="min-w-0 text-left font-medium hover:text-[var(--color-primary)]"
                onClick={() => setPreview(file)}>{file.original_filename}</button>
              <VersionButton file={file} onChanged={fetchFiles} />
            </div>
            <span className={`type-tag ${typeColors[getTypeKey(file.file_type)]}`}>{getTypeLabel(file.file_type)}</span>
            <span className="hint">{formatSize(file.file_size)}</span>
            <span className="truncate hint" title={file.owner_name}>{file.owner_name || file.owner_account || '—'}</span>
            <time className="hint" dateTime={file.created_at}>{formatTime(file.created_at)}</time>
            <div className="browser-actions">
              <button className="icon-button" title="预览" onClick={() => setPreview(file)}><Eye size={16} /></button>
              {admin && <button className="icon-button" title="复制到目录" disabled={busy}
                onClick={() => setTransfer({ items: [file], mode: 'copy' })}><Copy size={16} /></button>}
              <button className="icon-button" title="下载到本地" disabled={busy} onClick={() => download([file])}><Download size={16} /></button>
              {admin && <button className="icon-button" title="删除" disabled={busy} onClick={() => remove([file])}><Trash2 size={16} /></button>}
            </div>
          </article>
        ))}
        {!files.length && !loadError && <p className="hint text-center py-10">{loading ? '正在加载…' : '暂无文件'}</p>}
        {(personal || dragging) && (
          <button className="browser-drop hint" disabled={busy} onClick={() => picker.current.click()}>
            {dragging ? '松开鼠标上传文件' : '拖拽文件到此处或点击上传'}
          </button>
        )}
        <Pagination page={page} pages={pages} total={total} loading={loading} onPageChange={setPage}
          totalLabel={`共 ${total} 个文件 · ${formatSize(totalSize)}`} />
      </section>
      <PreviewModal file={preview} onClose={() => setPreview(null)} />
      {transfer && <CopyModal files={transfer.items} mode={transfer.mode} scope={scope}
        onConfirm={confirmTransfer} onClose={() => setTransfer(null)} />}
      {editing && <DirectoryForm directory={editing} parent={currentDir} onClose={() => setEditing(null)}
        onSave={() => { setEditing(null); browser.fetchDirs() }} />}
    </div>
  )
}
