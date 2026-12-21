import { useState, useEffect } from 'react'
import { Download, Loader, Maximize, Minimize, Minus, Plus } from 'lucide-react'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import { downloadFile, previewFile } from '../api/index.js'
import Modal from './Modal.jsx'
import ThemeToggle from './ThemeToggle.jsx'
import './preview.css'

const IMAGE_EXTS = new Set(['jpg','jpeg','png','gif','svg','webp','ico','bmp'])
const TEXT_EXTS = new Set(['txt','csv','json','xml','yaml','yml','log','html','htm','css','js','py','sh'])
const MD_EXTS = new Set(['md','markdown'])
const OFFICE_EXTS = new Set(['docx','doc','xlsx','xls'])

export default function PreviewModal({ file, onClose }) {
  if (!file) return null
  return <Preview key={`${file.id}-${file.number}`} file={file} onClose={onClose} />
}

function Preview({ file, onClose }) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [content, setContent] = useState(null)
  const [zoom, setZoom] = useState(100)
  const [expanded, setExpanded] = useState(false)
  const readable = content?.type === 'html' || content?.type === 'text'

  const ext = file ? (file.original_filename || '').split('.').pop()?.toLowerCase() : ''
  const { id, number, original_filename: name } = file

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        if (![OFFICE_EXTS, MD_EXTS, IMAGE_EXTS, TEXT_EXTS].some(types => types.has(ext)) && ext !== 'pdf') {
          setContent({ type: 'unsupported' })
          return
        }
        const blob = await previewFile(id, number)
        if (cancelled) return

        if (OFFICE_EXTS.has(ext) || MD_EXTS.has(ext)) {
          const text = await blob.text()
          const raw = MD_EXTS.has(ext) ? await marked.parse(text) : text
          // Keep typography and contrast under the reader's control, including older Office responses.
          const data = DOMPurify.sanitize(raw, {
            USE_PROFILES: { html: true },
            FORBID_TAGS: ['style'],
            FORBID_ATTR: ['style', 'class', 'color', 'bgcolor'],
          })
          setContent({ type: 'html', data })
        } else if (ext === 'pdf') {
          const pdfBlob = new Blob([blob], { type: 'application/pdf' })
          setContent({ type: 'blob', data: URL.createObjectURL(pdfBlob), mime: 'application/pdf' })
        } else if (IMAGE_EXTS.has(ext)) {
          setContent({ type: 'blob', data: URL.createObjectURL(blob) })
        } else if (TEXT_EXTS.has(ext)) {
          const text = await blob.text()
          setContent({ type: 'text', data: text })
        }
      } catch (err) {
        if (!cancelled) setError(err.message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [id, number, ext])

  useEffect(() => {
    return () => {
      if (content?.data && content.type === 'blob') {
        URL.revokeObjectURL(content.data)
      }
    }
  }, [content])

  const handleDownload = () => downloadFile(id, name, number).catch(err => setError(err.message))
  return (
    <Modal title={number ? `v${number} · ${name}` : name} onClose={onClose}
      variant={expanded ? 'preview expanded' : 'preview'}>
      <div className="preview-layout">
        <div className="preview-toolbar">
          <span className="preview-format">{ext.toUpperCase()}</span>
          {readable && (
            <div className="preview-size" role="group" aria-label="阅读字号">
              <button className="icon-button" disabled={zoom <= 75} onClick={() => setZoom(zoom - 25)}
                title="缩小" aria-label="缩小"><Minus size={16} /></button>
              <button className="text-button" onClick={() => setZoom(100)} title="重置字号"
                aria-label={`重置字号，当前 ${zoom}%`}>{zoom}%</button>
              <button className="icon-button" disabled={zoom >= 200} onClick={() => setZoom(zoom + 25)}
                title="放大" aria-label="放大"><Plus size={16} /></button>
            </div>
          )}
          <div className="flex items-center gap-1 ml-auto">
            <ThemeToggle />
            <button className="icon-button" onClick={() => setExpanded(!expanded)}
              title={expanded ? '退出全屏阅读' : '全屏阅读'} aria-label={expanded ? '退出全屏阅读' : '全屏阅读'}>
              {expanded ? <Minimize size={17} /> : <Maximize size={17} />}
            </button>
            <button className="btn" onClick={handleDownload} aria-label="下载原文件" title="下载原文件">
              <Download size={15} /><span className="hidden sm:inline">下载原文件</span>
            </button>
          </div>
        </div>
        <div className="preview-canvas">
          {loading && <div className="preview-message" role="status" aria-label="正在加载预览">
            <Loader size={32} className="animate-spin" />
          </div>}
          {error && <p role="alert" className="error-message m-5">{error}</p>}
          {!loading && !error && content?.type === 'unsupported' && (
            <p className="preview-message">暂不支持在线预览 {ext.toUpperCase()} 文件，请下载后使用本地软件查看。</p>
          )}
          {readable && (
            <article className={`preview-document format-${ext}`} style={{ fontSize: `${zoom / 100}rem` }}>
              {content.type === 'text' ? <pre>{content.data}</pre>
                : content.data ? <div dangerouslySetInnerHTML={{ __html: content.data }} />
                : <p>没有可预览的文字内容，请下载原文件查看。</p>}
            </article>
          )}
          {content?.type === 'blob' && ext === 'pdf' && (
            <iframe src={content.data} title={name} className="w-full h-full border-0" />
          )}
          {content?.type === 'blob' && IMAGE_EXTS.has(ext) && (
            <div className="flex items-center justify-center p-4 h-full">
              <img src={content.data} alt={name} className="max-w-full max-h-full object-contain rounded-lg" />
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}
