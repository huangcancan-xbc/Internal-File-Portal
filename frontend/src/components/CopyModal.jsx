import { useState } from 'react'
import { Copy, FolderInput, Folder, ChevronRight } from 'lucide-react'
import { useDirectories } from '../api/useFileBrowser.js'
import DirectoryPath from './DirectoryPath.jsx'
import Modal from './Modal.jsx'

export default function CopyModal({ files: batchItems, mode = 'copy', scope, onConfirm, onClose }) {
  const isBatch = batchItems.length > 1
  const isMove = mode === 'move'

  const { currentDir, path, dirs, setPath } = useDirectories(scope)
  const [confirming, setConfirming] = useState(false)
  const [failure, setFailure] = useState('')

  const handleConfirm = async () => {
    setConfirming(true)
    try {
      await onConfirm(currentDir?.id ?? null)
    } catch (error) {
      setFailure(error.message)
    } finally {
      setConfirming(false)
    }
  }

  const title = isMove ? (isBatch ? '批量移动到…' : '移动到…') : (isBatch ? '批量复制到…' : '复制到…')
  const confirmLabel = isMove
    ? (confirming ? '移动中…' : (isBatch ? `移动 ${batchItems.length} 个文件` : '确认移动'))
    : (confirming ? '复制中…' : (isBatch ? `复制 ${batchItems.length} 个文件` : '确认复制'))
  const Icon = isMove ? FolderInput : Copy

  return (
    <Modal title={title} onClose={onClose} busy={confirming}>
        <div className="px-5 py-3 border-b border-[var(--color-border)] bg-[var(--color-bg)]">
          <p className="text-xs text-[var(--color-text-subtle)]">{isBatch ? `已选 ${batchItems.length} 个文件` : '源文件'}</p>
          {isBatch ? (
            <ul className="mt-1 max-h-20 overflow-y-auto text-sm text-[var(--color-text)] space-y-0.5">
              {batchItems.slice(0, 5).map(f => (
                <li key={f.id} className="truncate">{f.original_filename}</li>
              ))}
              {batchItems.length > 5 && (
                <li className="text-xs text-[var(--color-text-subtle)]">…还有 {batchItems.length - 5} 个</li>
              )}
            </ul>
          ) : (
            <p className="text-sm font-medium text-[var(--color-text)] truncate">{batchItems[0].original_filename}</p>
          )}
        </div>

        <div className="px-5 py-3 space-y-2">
          <DirectoryPath path={path} navigate={setPath} rootLabel={scope === 'public' ? '公共根目录' : '我的根目录'} />
          {failure && <p className="error-message" role="alert">{failure}</p>}

          <div className="max-h-48 overflow-y-auto space-y-1 border border-[var(--color-border)] rounded-lg p-2">
            {dirs.loading && <p className="text-xs text-[var(--color-text-subtle)] text-center py-4">加载中…</p>}
            {dirs.error && <p className="error-message">{dirs.error}</p>}
            {!dirs.loading && !dirs.error && !dirs.data?.length && (
              <p className="text-xs text-[var(--color-text-subtle)] text-center py-4">此目录下无子目录</p>
            )}
            {dirs.data?.map(dir => (
              <button key={dir.id} onClick={() => setPath([...path, dir])}
                className="flex items-center gap-2 w-full px-3 py-2 rounded-lg hover:bg-[var(--color-primary-light)] text-left cursor-pointer">
                <Folder size={16} className="text-[var(--color-primary)] shrink-0" />
                <span className="text-sm text-[var(--color-text)] truncate">{dir.name}</span>
                <ChevronRight size={14} className="text-[var(--color-text-subtle)] ml-auto shrink-0" />
              </button>
            ))}
          </div>

          <p className="text-xs text-[var(--color-text-subtle)]">
            目标位置：<span className="font-medium break-all text-[var(--color-text)]">
              {currentDir ? currentDir.path : (scope === 'public' ? '公共根目录' : '我的根目录')}
            </span>
          </p>
        </div>

        <div className="px-5 py-3 border-t border-[var(--color-border)] flex justify-end gap-2">
          <button disabled={confirming} onClick={onClose}
            className="px-4 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-primary-light)] rounded-lg cursor-pointer">
            取消
          </button>
          <button onClick={handleConfirm} disabled={confirming}
            className="flex items-center gap-2 px-4 py-2 bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white text-sm rounded-lg cursor-pointer disabled:opacity-60">
            <Icon size={14} /> {confirmLabel}
          </button>
        </div>
    </Modal>
  )
}
