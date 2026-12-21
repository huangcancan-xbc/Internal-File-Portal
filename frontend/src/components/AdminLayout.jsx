import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Menu, ChevronRight } from 'lucide-react'
import Sidebar from './Sidebar.jsx'
import { navigationGroups } from './navigation.js'
import WorkspaceSwitcher from './WorkspaceSwitcher.jsx'
import ThemeToggle from './ThemeToggle.jsx'
import NotificationBell from './NotificationBell.jsx'

export default function AdminLayout({ user, onLogout, isAdmin, projects = [], pending, children }) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const { pathname } = useLocation()
  const groups = navigationGroups(isAdmin)
  const links = groups.flatMap(([, items]) => items)
  const projectId = pathname.match(/^\/projects\/(\d+)\/?$/)?.[1]
  const title = projectId
    ? projects.find(project => String(project.id) === projectId)?.name || '项目文件'
    : links.find(([to]) => to === pathname.replace(/\/$/, ''))?.[2] || '个人信息'

  return (
    <div className="flex h-dvh overflow-hidden bg-[var(--color-bg)]">
      {sidebarOpen && (
        <div className="fixed inset-0 bg-black/40 z-20 lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}
      <div className={`fixed lg:static inset-y-0 left-0 z-30 w-58 shrink-0 bg-[var(--color-surface)] border-r border-[var(--color-border)] transition-transform duration-200 ${sidebarOpen ? '' : '-translate-x-full lg:translate-x-0'}`}>
        <Sidebar user={user} isAdmin={isAdmin} groups={groups} pending={pending}
          onClose={() => setSidebarOpen(false)} onLogout={onLogout} />
      </div>
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-15 shrink-0 flex items-center justify-between px-4 lg:px-8 border-b border-[var(--color-border)] bg-[var(--color-surface)]">
          <div className="flex items-center gap-1 sm:gap-2 min-w-0 text-sm text-[var(--color-text-muted)]">
            <button className="icon-button lg:hidden!" onClick={() => setSidebarOpen(true)} aria-label="打开菜单"><Menu size={20} /></button>
            <WorkspaceSwitcher key={pathname} links={links} projects={projects} pending={pending} />
            <ChevronRight size={14} className="shrink-0 opacity-60" />
            {projectId && <>
              <Link to="/projects" className="hidden sm:block shrink-0 hover:underline hover:text-[var(--color-primary)]">项目空间</Link>
              <ChevronRight size={14} className="hidden sm:block shrink-0 opacity-60" />
            </>}
            <span aria-current="page" className="truncate text-[var(--color-text)] font-medium" title={title}>{title}</span>
          </div>
          <div className="flex items-center gap-1 shrink-0 ml-2">
            <ThemeToggle />
            <NotificationBell isAdmin={isAdmin} />
          </div>
        </header>
        <main key={pathname} className="flex-1 overflow-auto p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  )
}
