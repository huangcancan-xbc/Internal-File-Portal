import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BadgeCheck, Check, Download, Eye, FolderInput, History, RotateCcw, Send, Upload } from 'lucide-react'
import { api, downloadFile, uploadVersion, versionAction } from '../api/index.js'
import { useResource } from '../api/useResource.js'
import { formatSize, formatTime } from '../utils/fileUtils.js'
import Modal from './Modal.jsx'
import PreviewModal from './PreviewModal.jsx'

const labels = { draft: '草稿', pending: '待审核', rejected: '已退回', approved: '审核通过' }

export function ReviewStatus({ status }) {
  return labels[status] && <span className={`status ${status}`}>{labels[status]}</span>
}

export function VersionButton({ file, onChanged }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="version-tag" onClick={() => setOpen(true)} title="版本记录与更新"
        aria-label={`${file.original_filename} 的版本记录`}>
        <History size={14} /> v{file.version}
      </button>
      {open && <VersionPanel file={file} onChanged={onChanged} onClose={() => setOpen(false)} />}
    </>
  )
}

function ImportForm({ file, onClose, onSave }) {
  const { data: projects, loading, error } = useResource('/projects')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const submit = async event => {
    event.preventDefault()
    const id = new FormData(event.currentTarget).get('project')
    setBusy(true)
    try {
      const result = await api(`/projects/${id}/import`, {
        method: 'POST', body: JSON.stringify({ file_id: file.id, base_version: file.version }),
      })
      onSave(result.message)
    } catch (err) {
      setFailure(err.message)
      setBusy(false)
    }
  }
  return (
    <Modal title="收录到项目" onClose={onClose} busy={busy}>
      <form className="portal-form" onSubmit={submit}>
        <p className="break-all">将「{file.original_filename}」的 v{file.version} 复制为项目草稿。项目全体成员均可查看和下载该副本，原文件和其他历史版本保持不变。</p>
        {projects?.length === 0 ? <Link className="text-button" to="/projects">请先创建或加入项目</Link> :
          <label>目标项目
            <select className="field" name="project" defaultValue="" required>
              <option value="" disabled>{loading ? '加载中…' : '请选择项目'}</option>
              {projects?.map(p => <option key={p.id} value={p.id}>{p.name} · #{p.id}</option>)}
            </select>
          </label>}
        {(failure || error) && <p role="alert" className="error-message">{failure || error}</p>}
        <div className="form-actions">
          <button type="button" className="btn" disabled={busy} onClick={onClose}>取消</button>
          <button className="btn primary" disabled={busy || !projects?.length}>确认收录</button>
        </div>
      </form>
    </Modal>
  )
}

function RevisionForm({ file, source, onClose, onSave }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async event => {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const note = fields.get('note').trim()
    if (!source && !note) return setError('请填写更新说明')
    setBusy(true)
    try {
      const result = source
        ? await versionAction(file.id, source, 'restore', { base_version: file.version, change_note: note })
        : await uploadVersion(file, fields.get('file'), note)
      onSave(result.message)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }
  return (
    <Modal title={source ? `恢复 v${source}` : '上传新版本'} onClose={onClose} busy={busy}>
      <form className="portal-form" onSubmit={submit}>
        <p className="break-all text-sm font-medium">{file.original_filename}</p>
        <p className="hint">
          将创建 v{file.version + 1}，保留全部历史版本。{file.project_id && '新版本为草稿，已有定稿保持不变。'}
        </p>
        {!source && (
          <label>选择 .{file.file_type} 文件
            <input className="field" type="file" name="file" accept={`.${file.file_type}`} required />
          </label>
        )}
        <label>更新说明{source && '（选填）'}
          <textarea name="note" className="field" maxLength={500} rows={3} required={!source}
            placeholder={source ? `从 v${source} 恢复` : '简要说明本次修改，方便同事回溯'} />
        </label>
        {error && <p className="error-message" role="alert">{error}</p>}
        <div className="form-actions">
          <button type="button" className="btn" disabled={busy} onClick={onClose}>取消</button>
          <button className="btn primary" disabled={busy}>{busy ? '保存中…' : source ? '恢复为新版本' : '上传新版本'}</button>
        </div>
      </form>
    </Modal>
  )
}

export default function VersionPanel({ file, onClose, onChanged }) {
  const { data, error, loading, refresh } = useResource(`/files/${file.id}/versions`)
  const [preview, setPreview] = useState(null)
  const [revision, setRevision] = useState(null)
  const [importing, setImporting] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [message, setMessage] = useState('')
  const current = data?.versions[0]
  const project = data?.project
  const reviewer = project?.members.find(m => m.id === project.reviewer_id)
  const final = data?.versions.find(v => v.number === data.file.final_version)

  const saved = msg => {
    setRevision(null)
    setImporting(false)
    setMessage(msg)
    setFailure('')
    setNote('')
    refresh()
    onChanged()
  }
  const decide = async decision => {
    if (decision === 'reject' && !note.trim()) return setFailure('退回时请填写审核意见')
    setBusy(true)
    setFailure('')
    try {
      const result = decision === 'submit'
        ? await versionAction(file.id, current.number, 'submit')
        : await versionAction(file.id, current.number, 'review', { decision, review_note: note })
      saved(result.message)
    } catch (err) {
      setFailure(err.message)
      if (err.status === 409) refresh()
    } finally {
      setBusy(false)
    }
  }
  const download = version => downloadFile(file.id, version.original_filename, version.number)
    .catch(err => setFailure(err.message))

  return (
    <Modal title="版本记录" variant="drawer" onClose={onClose} busy={busy}>
      {loading && !data && <p className="p-6 hint">正在加载版本记录…</p>}
      {error && <p role="alert" className="error-message m-5">{error}</p>}
      {data && (
        <div className="version-panel text-sm">
          <div className="p-5 border-b border-[var(--color-border)]">
            <h3 className="text-lg font-semibold break-all">{data.file.original_filename}</h3>
            <div className="flex flex-wrap items-center gap-2 mt-2">
              <span className="hint">最新版本 v{current.number}</span>
              <ReviewStatus status={current.status} />
              <span className="hint">{formatSize(current.file_size)}</span>
            </div>
            {project && (
              <div className="mt-4 flex flex-wrap justify-between gap-2 items-center">
                <span className="hint">审核人 {reviewer?.username || '未指定'}{reviewer && !reviewer.active && '（不可用）'}</span>
                {final && <button className="final-link" onClick={() => download(final)} title="下载团队定稿">
                  <BadgeCheck size={16} />团队定稿 v{final.number}<Download size={14} />
                </button>}
              </div>
            )}
            {project && current.status === 'draft' && !data.can_submit && (
              <p className="hint mt-3">送审前请在项目设置中指定可用的审核人。审核人须与版本作者和送审人不同。</p>
            )}
            {current.status === 'pending' && !data.can_review && (
              <p className="hint mt-3">此版本已锁定，等待审核。作者和送审人不能审核自己的版本。</p>
            )}
            {data.can_review && (
              <label className="block mt-4 font-medium">审核意见
                <textarea className="field mt-2" rows={2} maxLength={500} value={note}
                  placeholder="退回时请说明需要修改的内容" onChange={e => setNote(e.target.value)} />
              </label>
            )}
            {(data.can_update || data.can_review || data.can_import) && (
              <div className="flex flex-wrap gap-2 mt-4">
                {data.can_import && <button className="btn" disabled={loading || busy}
                  onClick={() => setImporting(true)}><FolderInput size={15} />收录到项目</button>}
                {data.can_update && <button className={data.can_submit ? 'btn' : 'btn primary'}
                  disabled={busy || loading} onClick={() => setRevision({})}><Upload size={15} />上传新版本</button>}
                {data.can_submit && <button className="btn primary" disabled={busy || loading}
                  onClick={() => decide('submit')}><Send size={15} />提交审核</button>}
                {data.can_review && <>
                  <button className="btn" disabled={busy || loading} onClick={() => decide('reject')}>退回修改</button>
                  <button className="btn primary" disabled={busy || loading} onClick={() => decide('approve')}>
                    <Check size={16} />通过并定稿
                  </button>
                </>}
              </div>
            )}
            {failure ? <p role="alert" className="error-message mt-3">{failure}</p>
              : message && <p role="status" className="mt-3 text-[var(--color-success)]">{message}</p>}
          </div>
          <div className="p-5">
            <h3 className="font-semibold mb-5">更新日志 <span className="hint">（{data.versions.length}）</span></h3>
            <ol className="timeline">
              {data.versions.map(v => (
                <li key={v.number}>
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-base">v{v.number}</strong>
                    {v.number === final?.number ? <span className="status approved">团队定稿</span>
                      : <ReviewStatus status={v.status} />}
                    {v.restored_from && <span className="hint">恢复自 v{v.restored_from}</span>}
                  </div>
                  <p className="hint mt-1">{v.author_name} · {formatTime(v.created_at)} · {formatSize(v.file_size)}</p>
                  {v.original_filename !== data.file.original_filename && <p className="hint break-all">原文件名 {v.original_filename}</p>}
                  <p className="my-2 whitespace-pre-wrap break-words">{v.change_note}</p>
                  {v.submitted_at && <div className="review-log">
                    <p>{v.submitter_name} 提交审核 · {formatTime(v.submitted_at)}</p>
                    {v.reviewed_at && <p>{v.reviewer_name} {labels[v.status]} · {formatTime(v.reviewed_at)}</p>}
                    {v.review_note && <p className="whitespace-pre-wrap break-words">{v.review_note}</p>}
                  </div>}
                  <div className="flex flex-wrap items-center gap-4 mt-1">
                    <button className="text-button" onClick={() => setPreview({ ...v, id: file.id })}><Eye size={14} />预览</button>
                    <button className="text-button" onClick={() => download(v)}><Download size={14} />下载</button>
                    {data.can_update && v.number < current.number && (
                      <button className="text-button" disabled={loading || busy}
                        onClick={() => setRevision({ source: v.number })}><RotateCcw size={14} />恢复此版</button>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
      {importing && <ImportForm file={data.file} onSave={saved} onClose={() => { setImporting(false); refresh() }} />}
      {revision && <RevisionForm file={data.file} source={revision.source} onSave={saved}
        onClose={() => { setRevision(null); refresh() }} />}
      <PreviewModal file={preview} onClose={() => setPreview(null)} />
    </Modal>
  )
}
