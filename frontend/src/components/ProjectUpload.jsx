import { useState } from 'react'
import { CloudUpload, X } from 'lucide-react'
import { uploadProjectFiles } from '../api/index.js'
import { formatSize } from '../utils/fileUtils.js'
import Modal from './Modal.jsx'

export default function ProjectUpload({ project, onClose, onSaved }) {
  const [files, setFiles] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [drag, setDrag] = useState(false)
  const add = incoming => {
    setError('')
    setFiles([...files, ...incoming])
  }
  const submit = async event => {
    event.preventDefault()
    setBusy(true)
    try {
      const note = new FormData(event.currentTarget).get('note')
      const { data } = await uploadProjectFiles(project.id, files, note)
      const failed = data.results.filter(r => r.status === 'failure')
      if (data.success_count) onSaved(data)
      if (failed.length) {
        setFiles(files.filter((_, i) => data.results[i].status === 'failure'))
        setError(`上传成功 ${data.success_count} 个。` + failed.map(r => `${r.filename} · ${r.reason}`).join('；'))
      } else {
        onClose()
      }
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  return (
    <Modal title="上传项目文件" onClose={onClose} busy={busy}>
      <form className="portal-form" onSubmit={submit}>
        <p className="hint break-all">上传到「{project.name}」。新文件从 v1 草稿开始，更新已有文件请打开版本记录。</p>
        <label className={`dropzone ${drag ? 'drag' : ''}`}
          onDragOver={e => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)}
          onDrop={e => { e.preventDefault(); setDrag(false); if (!busy) add(e.dataTransfer.files) }}>
          <CloudUpload size={30} />
          点击选择或拖拽文件到这里
          <span className="hint">支持批量上传，同名文件不会被覆盖</span>
          <input className="sr-only" type="file" multiple disabled={busy}
            onChange={e => { add(e.target.files); e.target.value = '' }} />
        </label>
        {!!files.length && (
          <ul className="max-h-40 overflow-y-auto">
            {files.map((file, i) => (
              <li key={i} className="flex items-center gap-3">
                <span className="truncate flex-1">{file.name}</span>
                <span className="hint">{formatSize(file.size)}</span>
                <button type="button" className="icon-button" aria-label={`移除 ${file.name}`} disabled={busy}
                  onClick={() => setFiles(files.filter((_, index) => index !== i))}><X size={15} /></button>
              </li>
            ))}
          </ul>
        )}
        <label>首版说明（选填）
          <textarea className="field" name="note" placeholder="本批文件的用途或修改内容" rows={2} maxLength={500} />
        </label>
        {error && <p className="error-message" role="alert">{error}</p>}
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>取消</button>
          <button className="btn primary" disabled={busy || !files.length}>{busy ? '上传中…' : `上传文件（${files.length}）`}</button>
        </div>
      </form>
    </Modal>
  )
}
