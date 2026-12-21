import { useEffect, useId, useRef, useState } from 'react'
import { NavLink } from 'react-router-dom'
import { Check, ChevronDown, Folder, PanelsTopLeft } from 'lucide-react'

export default function WorkspaceSwitcher({ links, projects, pending }) {
  const [open, setOpen] = useState(false)
  const container = useRef(null)
  const trigger = useRef(null)
  const panelId = useId()

  useEffect(() => {
    if (!open) return
    const dismiss = event => {
      if (!container.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open])

  const onKeyDown = event => {
    if (event.key === 'Escape' && open) {
      setOpen(false)
      trigger.current.focus()
    }
  }

  return (
    <div className="relative shrink-0" ref={container} onKeyDown={onKeyDown}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}>
      <button className="workspace-trigger" type="button" ref={trigger}
        aria-label="工作台" title="工作台 · 快速切换" aria-expanded={open}
        aria-controls={open ? panelId : undefined} onClick={() => setOpen(!open)}>
        <PanelsTopLeft size={16} /><span>工作台</span><ChevronDown size={14} />
      </button>
      {open && (
        <nav className="workspace-shortcuts" id={panelId} aria-label="快速切换"
          onClick={event => { if (event.target.closest('a')) setOpen(false) }}>
          <p>快速切换</p>
          <div className="grid grid-cols-2 gap-1">
            {links.map(([to, Icon, label]) => (
              <NavLink key={to} to={to} end>
                <Icon size={16} />{label}
                {to === '/reviews' && pending > 0 && <span className="nav-count">{pending}</span>}
              </NavLink>
            ))}
          </div>
          {projects.length > 0 && (
            <div className="border-t border-[var(--color-border)] mt-2 pt-2">
              <p>最近更新的项目</p>
              {projects.slice(0, 4).map(project => (
                <NavLink key={project.id} to={`/projects/${project.id}`} end>
                  {({ isActive }) => <>
                    <Folder className={`shrink-0 tint-${project.id % 4}`} size={16} fill="currentColor" />
                    <span className="truncate">{project.name}</span>
                    {isActive && <Check size={15} className="ml-auto shrink-0" />}
                  </>}
                </NavLink>
              ))}
            </div>
          )}
        </nav>
      )}
    </div>
  )
}
