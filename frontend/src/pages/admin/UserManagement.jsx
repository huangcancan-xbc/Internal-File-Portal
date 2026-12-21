import { useState } from 'react'
import { UserPlus, Search, Key, Ban, Pencil, Trash2 } from 'lucide-react'
import Modal from '../../components/Modal.jsx'
import Pagination from '../../components/Pagination.jsx'
import { useResource } from '../../api/useResource.js'
import { createUser, updateUser, resetPassword } from '../../api/index.js'

const DEPTS = ['开发', '售前', '售后']

export default function UserManagement({ me }) {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [failure, setError] = useState('')
  const [editing, setEditing] = useState(null)
  const [resetting, setResetting] = useState(null)
  const [keyword, setKeyword] = useState('')
  const params = new URLSearchParams({ page, per_page: 20, keyword })
  const { data, loading, error: loadError, refresh: fetchUsers } = useResource(`/admin/users?${params}`)
  const { items: users = [], pages = 0, total = 0 } = data || {}
  const error = failure || loadError

  const handleSearch = e => {
    e.preventDefault()
    setError('')
    setKeyword(search.trim())
    setPage(1)
    if (keyword === search.trim() && page === 1) fetchUsers()
  }

  const handleToggleStatus = async (user) => {
    if (!confirm(`确定${user.status === 'active' ? '禁用' : '启用'} "${user.username}" 吗？`)) return
    try {
      await updateUser(user.id, { status: user.status === 'active' ? 'disabled' : 'active' })
      fetchUsers()
    } catch (err) { setError(err.message) }
  }

  const handleDelete = async (user) => {
    if (!confirm(`确定永久删除用户 "${user.username}"（${user.account}）吗？此操作不可恢复。`)) return
    try {
      await updateUser(user.id, { status: 'deleted' })
      fetchUsers()
    } catch (err) { setError(err.message) }
  }

  const card = "bg-[var(--color-surface)] rounded-xl border border-[var(--color-border)] overflow-hidden"
  const th = "text-left px-5 py-3 text-xs font-medium text-[var(--color-text-subtle)] uppercase tracking-wider"
  const td = "px-5 py-2.5"
  const input = "w-full pl-10 pr-4 py-2.5 bg-[var(--color-bg)] border border-[var(--color-border)] rounded-lg text-sm text-[var(--color-text)] placeholder-[var(--color-text-subtle)] focus:outline-none focus:border-[var(--color-primary)]"
  const btnIcon = "p-1.5 rounded hover:bg-[var(--color-primary-light)] text-[var(--color-text-muted)] cursor-pointer"

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-3 items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-[var(--color-text)]">用户管理</h1>
          <p className="text-sm text-[var(--color-text-subtle)] mt-1">管理系统用户账号与权限</p>
        </div>
        <button onClick={() => setEditing({})} className="flex items-center gap-2 px-4 py-2.5 bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white text-sm font-medium rounded-lg cursor-pointer">
          <UserPlus size={16} /> 新增用户
        </button>
      </div>

      <form onSubmit={handleSearch} className="flex items-center gap-3">
        <div className="relative flex-1 max-w-md">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-subtle)]" />
          <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="搜索账号或姓名..." className={input} />
        </div>
        <button type="submit" className="px-4 py-2.5 bg-[var(--color-surface)] border border-[var(--color-border)] hover:bg-[var(--color-primary-light)] text-[var(--color-text-muted)] text-sm rounded-lg cursor-pointer">搜索</button>
      </form>

      {error && (
        <div className="bg-[var(--color-danger-light)] border border-red-300 dark:border-red-800 text-[var(--color-danger)] text-sm rounded-lg px-4 py-2.5">{error}</div>
      )}

      <div className={card}>
        <div className="overflow-x-auto">
          <table className="records-table accounts-table w-full text-sm">
            <thead>
              <tr className="bg-[var(--color-bg)]/50">
                <th className={th}>真实姓名</th><th className={th}>用户名</th><th className={th}>部门</th>
                <th className={th}>角色</th><th className={th}>状态</th><th className={th}>操作</th>
              </tr>
            </thead>
            <tbody>
              {users.length > 0 ? (
                users.map(user => (
                  <tr key={user.id} className="border-t border-[var(--color-border)] hover:bg-[var(--color-primary-light)]">
                    <td className={`${td} text-[var(--color-text)] font-bold text-sm`}>{user.username}</td>
                    <td className={`${td} font-mono text-xs text-[var(--color-text-muted)]`}>{user.account}</td>
                    <td className={`${td} text-[var(--color-text-muted)] text-xs`}>{user.department || '-'}</td>
                    <td className={td}>
                      <span className={`px-2 py-0.5 rounded text-xs font-medium ${user.role === 'admin' ? 'bg-[var(--color-primary-light)] text-[var(--color-primary)]' : 'bg-[var(--color-border)] text-[var(--color-text-muted)]'}`}>
                        {user.role === 'admin' ? '管理员' : '普通用户'}
                      </span>
                    </td>
                    <td className={td}>
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${user.status === 'active' ? 'bg-[var(--color-success-light)] text-[var(--color-success)]' : 'bg-[var(--color-danger-light)] text-[var(--color-danger)]'}`}>
                      {user.status === 'active' ? '启用' : user.status === 'locked' ? '已锁定' : '禁用'}
                    </span>
                  </td>
                  <td className={td}>
                    <div className="flex items-center gap-1">
                      <button className={btnIcon} onClick={() => setEditing(user)} title="编辑"><Pencil size={14} /></button>
                      <button className={btnIcon} onClick={() => setResetting(user)} title="重置密码"><Key size={14} /></button>
                      {me.id !== user.id && user.status !== 'deleted' && (
                        <button className="p-1.5 rounded hover:bg-[var(--color-danger-light)] text-[var(--color-text-muted)] hover:text-[var(--color-danger)] cursor-pointer" onClick={() => handleToggleStatus(user)} title={user.status === 'active' ? '禁用' : '启用'}><Ban size={14} /></button>
                      )}
                      {user.status === 'disabled' && (
                        <button className="p-1.5 rounded hover:bg-red-100 text-[var(--color-text-muted)] hover:text-red-600 cursor-pointer" onClick={() => handleDelete(user)} title="永久删除"><Trash2 size={14} /></button>
                      )}
                    </div>
                  </td>
                </tr>
                ))
                ) : !loading ? (
                  <tr key="__users_empty__"><td colSpan={6} className="px-5 py-8 text-center text-[var(--color-text-subtle)] text-sm">暂无用户</td></tr>
                ) : null}
            </tbody>
          </table>
        </div>
        <Pagination page={page} pages={pages} total={total} loading={loading}
          onPageChange={setPage} totalLabel={`共 ${total} 个用户`} />
      </div>
      {editing && <UserForm user={editing} onClose={() => setEditing(null)}
        onSave={() => { setEditing(null); setError(''); fetchUsers() }} />}
      {resetting && <ResetPassword user={resetting} onClose={() => setResetting(null)} onSave={fetchUsers} />}
    </div>
  )
}

function UserForm({ user, onClose, onSave }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const create = !user.id

  async function submit(event) {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget))
    values.username = values.username.trim()
    if (!values.username) return setError('请填写真实姓名')
    setBusy(true)
    try {
      if (create) await createUser(values)
      else await updateUser(user.id, values)
      onSave()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={create ? '新增用户' : `编辑用户 · ${user.account}`} onClose={onClose} busy={busy}>
      <form className="portal-form" onSubmit={submit}>
        <label>真实姓名<input className="field" name="username" required maxLength={64} defaultValue={user.username} /></label>
        <label>用户名<input className="field" name="account" required={!create} defaultValue={user.account}
          maxLength={64} placeholder={create ? '留空按姓名拼音生成' : ''} /></label>
        {create && <label>密码<input name="password" type="password" autoComplete="new-password" required className="field" /></label>}
        <label>部门
          <select className="field" name="department" defaultValue={user.department ?? DEPTS[0]}>
            {!create && !user.department && <option value="">未设置</option>}
            {DEPTS.map(d => <option key={d}>{d}</option>)}
          </select>
        </label>
        <label>角色
          <select className="field" name="role" defaultValue={user.role || 'user'}>
            <option value="user">普通用户</option><option value="admin">管理员</option>
          </select>
        </label>
        {error && <p className="error-message" role="alert">{error}</p>}
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>取消</button>
          <button className="btn primary" disabled={busy}>{create ? '创建' : '保存'}</button>
        </div>
      </form>
    </Modal>
  )
}

function ResetPassword({ user, onClose, onSave }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)

  async function submit(event) {
    event.preventDefault()
    const password = new FormData(event.currentTarget).get('password')
    setBusy(true)
    try {
      const data = await resetPassword(user.id, password || undefined)
      setResult({ generated: password ? '' : data.new_password })
      onSave()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={`重置密码 · ${user.account}`} onClose={onClose} busy={busy}>
      {result ? (
        <div className="portal-form">
          <p role="status">密码已重置</p>
          {result.generated && <label>自动生成的新密码（仅本次显示）
            <input className="field font-mono" readOnly value={result.generated} onFocus={e => e.target.select()} />
          </label>}
          <div className="form-actions"><button className="btn primary" onClick={onClose}>完成</button></div>
        </div>
      ) : (
        <form className="portal-form" onSubmit={submit}>
          <label>新密码<input className="field" name="password" type="password" autoComplete="new-password"
            placeholder="留空自动生成" /></label>
          {error && <p className="error-message" role="alert">{error}</p>}
          <div className="form-actions">
            <button type="button" className="btn" onClick={onClose} disabled={busy}>取消</button>
            <button className="btn primary" disabled={busy}>确认重置</button>
          </div>
        </form>
      )}
    </Modal>
  )
}
