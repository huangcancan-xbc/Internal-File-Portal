import { NavLink } from 'react-router-dom'
import { LogOut, X } from 'lucide-react'

export default function Sidebar({ user, isAdmin, groups, pending, onClose, onLogout }) {
  return (
    <aside className="flex flex-col h-full">
      <div className="flex items-center gap-2.5 px-5 h-18 shrink-0">
        <img src="/favicon.svg" width="36" height="36" alt="" />
        <div>
          <h1 className="text-base font-bold">文件管控系统</h1>
          <p className="text-[10px] tracking-wider text-[var(--color-text-subtle)]">Internal File Portal</p>
        </div>
        <button className="icon-button ml-auto lg:hidden!" onClick={onClose} aria-label="关闭菜单">
          <X size={18} />
        </button>
      </div>
      <nav className="flex-1 px-3 overflow-y-auto">
        {groups.map(([name, links]) => (
          <div key={name} className="mt-6">
            <p className="text-xs font-medium text-[var(--color-text-subtle)] px-3 mb-2">{name}</p>
            {links.map(([to, Icon, label]) => (
              <NavLink key={to} to={to} onClick={onClose}
                className={({ isActive }) => 'nav-item' + (isActive ? ' active' : '')}>
                <Icon size={18} />{label}
                {to === '/reviews' && pending > 0 && <span className="nav-count">{pending}</span>}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      <div className="mx-3 flex items-center gap-1 py-4 border-t border-[var(--color-border)]">
        <NavLink to="/profile" onClick={onClose} title="个人信息" className="nav-item min-w-0 flex-1">
          <span className="avatar">{user.username.slice(0, 1)}</span>
          <div className="min-w-0">
            <div className="truncate font-semibold text-[var(--color-text)]">{user.username}</div>
            <div className="text-xs text-[var(--color-text-subtle)]">{isAdmin ? '系统管理员' : '个人信息'}</div>
          </div>
        </NavLink>
        <button className="icon-button" aria-label="退出登录" title="退出登录" onClick={onLogout}><LogOut size={17} /></button>
      </div>
    </aside>
  )
}
