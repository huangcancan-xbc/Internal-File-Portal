import { useState } from 'react'
import { saveProject } from '../api/index.js'
import { useResource } from '../api/useResource.js'
import Modal from './Modal.jsx'

export default function ProjectForm({ project, user, onClose, onSaved }) {
  const { data: people = [], loading, error } = useResource('/projects/people')
  const owner = project?.owner_id || user.id
  const [reviewer, setReviewer] = useState(project?.reviewer_id || '')
  const [members, setMembers] = useState(() => project?.members.filter(m => m.active).map(m => m.id) || [])
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const matches = people.filter(p => (p.username + p.account).toLowerCase().includes(search.trim().toLowerCase()))
  const submit = async event => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    try {
      const result = await saveProject(project?.id, {
        name: form.get('name'), description: form.get('description'),
        reviewer_id: reviewer ? Number(reviewer) : null, member_ids: members,
      })
      onSaved(result.data)
    } catch (err) {
      setFailure(err.message)
      setBusy(false)
    }
  }

  return (
    <Modal title={project ? '项目设置' : '新建项目'} onClose={onClose} busy={busy}>
      <form className="portal-form" onSubmit={submit}>
        <label>项目名称
          <input className="field" name="name" defaultValue={project?.name} required maxLength={120}
            placeholder="例如，城市展厅改造方案" />
        </label>
        <label>项目说明（选填）
          <textarea className="field" name="description" defaultValue={project?.description}
            rows={2} placeholder="项目范围或文件归档要求" maxLength={500} />
        </label>
        <label>定稿审核人
          <select className="field" value={reviewer} onChange={e => setReviewer(e.target.value)}>
            <option value="">暂不指定，稍后设置</option>
            {!loading && reviewer && !people.some(p => p.id === Number(reviewer)) &&
              <option value={reviewer} disabled>原审核人不可用，请重新选择</option>}
            {people.map(p => <option key={p.id} value={p.id}>{p.username}（{p.account}）</option>)}
          </select>
          <span className="hint">审核人自动加入项目，不能审核自己编写或送审的版本。</span>
        </label>
        <fieldset>
          <legend className="font-medium">项目成员</legend>
          <p className="hint mt-1">成员可查看、下载和更新全部项目文件。可只保留负责人，独立完成项目。</p>
          <input type="search" className="field my-2" placeholder="搜索姓名或账号" aria-label="搜索项目成员"
            value={search} onChange={e => setSearch(e.target.value)} />
          <div className="max-h-40 overflow-y-auto space-y-1">
            {matches.map(p => {
              const required = p.id === owner || p.id === Number(reviewer)
              return (
                <label className="member-row" key={p.id}>
                  <input type="checkbox" checked={required || members.includes(p.id)} disabled={required}
                    onChange={e => setMembers(e.target.checked ? [...members, p.id] : members.filter(id => id !== p.id))} />
                  <span className="truncate">{p.username} <span className="hint">{p.account}</span></span>
                  <span className="hint ml-auto shrink-0">{p.id === owner ? '负责人' : required ? '审核人' : ''}</span>
                </label>
              )
            })}
            {!matches.length && <p className="hint py-2 text-center">{loading ? '正在加载…' : '没有匹配的成员'}</p>}
          </div>
        </fieldset>
        {(failure || error) && <p role="alert" className="error-message">{failure || error}</p>}
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>取消</button>
          <button className="btn primary" disabled={busy || loading || !!error}>{project ? '保存设置' : '创建项目'}</button>
        </div>
      </form>
    </Modal>
  )
}
