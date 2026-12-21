import { useEffect, useId, useRef } from 'react'
import { X } from 'lucide-react'

export default function Modal({ title, children, onClose, variant = '', busy = false }) {
  const dialog = useRef(null)
  const label = useId()
  useEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])

  return (
    <dialog ref={dialog} className={`portal-dialog ${variant}`} aria-labelledby={label}
      onCancel={event => { event.preventDefault(); if (!busy) onClose() }}
      onClick={event => { if (event.target === dialog.current && !busy) onClose() }}>
      <div className="flex flex-col max-h-[inherit] h-full">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--color-border)] px-5 py-4">
          <h2 id={label} className="truncate font-semibold">{title}</h2>
          <button type="button" disabled={busy} className="icon-button" aria-label="关闭" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="overflow-y-auto flex-1">{children}</div>
      </div>
    </dialog>
  )
}
