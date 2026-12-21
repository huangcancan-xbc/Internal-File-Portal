import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft, BadgeCheck, ClipboardCheck, Download, FileText, Folder, FolderPlus,
  History, Plus, RefreshCw, Search, Settings2, Trash2, Upload, Users,
} from 'lucide-react'
import { deleteFile, downloadFile } from '../api/index.js'
import { useResource } from '../api/useResource.js'
import Pagination from '../components/Pagination.jsx'
import ProjectForm from '../components/ProjectForm.jsx'
import ProjectUpload from '../components/ProjectUpload.jsx'
import VersionPanel, { ReviewStatus } from '../components/VersionPanel.jsx'
import { formatTime, formatSize, typeColors, getTypeKey } from '../utils/fileUtils.js'

function SearchBox({ value, onChange, placeholder }) {
  return (
    <label className="search-box">
      <Search size={16} />
      <input type="search" className="field" aria-label={placeholder} placeholder={placeholder}
        value={value} onChange={e => onChange(e.target.value)} />
    </label>
  )
}

function AvatarGroup({ members }) {
  return (
    <div className="avatar-group" title={members.map(m => m.username).join('、')}>
      {members.slice(0, 4).map(m => <span className="avatar" key={m.id}>{m.username.slice(0, 1)}</span>)}
      {members.length > 4 && <span className="avatar">+{members.length - 4}</span>}
    </div>
  )
}

function ProjectsHome({ projects, user, onCreate }) {
  const [search, setSearch] = useState('')
  const [mine, setMine] = useState(false)
  const filtered = projects.filter(p => (!mine || p.owner_id === user.id)
    && (p.name + p.description).toLowerCase().includes(search.trim().toLowerCase()))

  return (
    <div>
      <div className="page-heading">
        <div>
          <h1>项目空间</h1>
          <p>集中管理项目文件、版本记录和团队定稿。</p>
        </div>
        <button className="btn primary" onClick={onCreate}><Plus size={17} />新建项目</button>
      </div>
      {projects.length > 0 && (
        <div className="project-toolbar">
          <div className="tabs">
            <button aria-pressed={!mine} onClick={() => setMine(false)}>全部项目 <span>{projects.length}</span></button>
            <button aria-pressed={mine} onClick={() => setMine(true)}>我负责的</button>
          </div>
          <SearchBox value={search} onChange={setSearch} placeholder="搜索项目" />
        </div>
      )}
      {!projects.length ? (
        <div className="empty-state welcome">
          <img src="/project-folder.svg" alt="" width="200" height="148" />
          <h2>创建第一个项目</h2>
          <p>可以独立整理文件，也可以邀请成员共同更新方案、图纸和演示文稿。</p>
          <button className="btn primary" onClick={onCreate}><FolderPlus size={16} />创建项目</button>
        </div>
      ) : !filtered.length ? (
        <div className="empty-state"><Search size={30} /><h2>没有匹配的项目</h2>
          <button className="btn" onClick={() => { setMine(false); setSearch('') }}>清除筛选</button>
        </div>
      ) : (
        <div className="project-grid">
          {filtered.map(p => (
            <Link key={p.id} className="project-card" to={`/projects/${p.id}`}>
              <div className="flex justify-between items-center mb-5">
                <span className={`folder-mark tint-${p.id % 4}`}><Folder size={26} fill="currentColor" /></span>
                <AvatarGroup members={p.members} />
              </div>
              <h2 className="truncate font-semibold text-lg">{p.name}</h2>
              <p className="hint truncate mt-1">{p.description || `负责人 · ${p.members.find(m => m.id === p.owner_id)?.username}`}</p>
              <div className="flex items-center gap-4 text-[var(--color-text-muted)] text-sm mt-5">
                <span>{p.file_count} 个文件</span>
                <span>{p.final_count} 份定稿</span>
                {p.pending_count > 0 && <span className="status pending ml-auto">{p.pending_count} 待审核</span>}
              </div>
              <div className="progress"><div style={{ width: `${p.file_count ? 100 * p.final_count / p.file_count : 0}%` }} /></div>
              <p className="hint">最近更新于 {formatTime(p.updated_at)}</p>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

const filters = [
  ['', '全部文件', 'file_count'], ['pending', '待审核', 'pending_count'], ['final', '团队定稿', 'final_count'],
  ['draft', '草稿'], ['rejected', '已退回'],
]

function ProjectFiles({ project, user, onEdit, onChanged }) {
  const inbox = !project
  const [tab, setTab] = useState('')
  const [keyword, setKeyword] = useState('')
  const [page, setPage] = useState(1)
  const [uploading, setUploading] = useState(false)
  const [selected, setSelected] = useState(null)
  const [failure, setFailure] = useState('')
  const [message, setMessage] = useState('')
  const params = new URLSearchParams({ page, status: tab, keyword: keyword.trim() })
  const path = inbox ? '/projects/reviews' : `/projects/${project.id}/files`
  const { data, error, loading, refresh } = useResource(`${path}?${params}`)
  const reviewer = project?.members.find(m => m.id === project.reviewer_id)
  const reload = () => { refresh(); onChanged(); setFailure(''); setMessage('') }
  const uploaded = result => {
    setTab('')
    setKeyword('')
    setPage(1)
    reload()
    setMessage(`已上传 ${result.success_count} 个文件，打开版本记录可提交审核。`)
  }
  const remove = async file => {
    if (!window.confirm(`将「${file.original_filename}」及全部版本移入回收站？`)) return
    try {
      await deleteFile(file.id)
      if (data.items.length === 1 && page > 1) setPage(page - 1)
      reload()
    } catch (err) { setFailure(err.message) }
  }
  return (
    <div>
      {!inbox && <Link className="text-button mb-3" to="/projects"><ArrowLeft size={15} />全部项目</Link>}
      <div className="page-heading">
        {inbox ? <div><h1>待我审核</h1><p>查看各项目送审的版本，核对内容后定稿或退回修改。</p></div> : (
          <div className="min-w-0">
            <h1 className="break-all">{project.name}</h1>
            {project.description && <p className="break-all">{project.description}</p>}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-3 text-[var(--color-text-muted)] text-sm">
              <AvatarGroup members={project.members} />
              <span>{project.members.length} 名成员</span>
              <span className="inline-flex items-center gap-1.5"><ClipboardCheck size={15} />
                审核人 {reviewer ? reviewer.username + (reviewer.active ? '' : '（不可用）') : '未指定'}
              </span>
            </div>
          </div>
        )}
        <div className="flex items-center gap-2 shrink-0">
          {project?.can_manage && <button className="btn" onClick={onEdit}><Settings2 size={16} />项目设置</button>}
          {!inbox && <button className="btn primary" onClick={() => setUploading(true)}><Upload size={16} />上传文件</button>}
        </div>
      </div>
      <section className="file-sheet">
        <div className="project-toolbar">
          {inbox ? <h2 className="font-semibold flex gap-2 items-center"><Users size={17} />审核队列</h2>
            : <div className="tabs">
              {filters.map(([value, label, count]) => (
                <button key={value} aria-pressed={tab === value} onClick={() => { setTab(value); setPage(1) }}>
                  {label}{count && <span>{project[count]}</span>}
                </button>
              ))}
            </div>}
          <div className="flex gap-2 items-center">
            <SearchBox value={keyword} onChange={value => { setKeyword(value); setPage(1) }} placeholder="搜索文件名" />
            <button className="icon-button" title="刷新" aria-label="刷新" onClick={reload} disabled={loading}>
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>
        {(error || failure) && <p role="alert" className="error-message m-4">{error || failure}</p>}
        {message && <p role="status" className="text-sm text-[var(--color-success)] px-5 py-3">{message}</p>}
        {loading && !data && <p className="hint p-6">正在加载文件…</p>}
        {data?.items.length > 0 && <>
          <div className="project-row row-head">
            <span>文件名</span>
            <span>{inbox ? '所属项目' : '最新版本'}</span>
            <span>{inbox ? '送审时间' : '最近更新'}</span>
            <span>{inbox ? '版本' : '团队定稿'}</span>
            <span className="text-right">操作</span>
          </div>
          {data.items.map(file => (
            <div className="project-row" key={file.id}>
              <button className="file-name" onClick={() => setSelected(file)}>
                <span className={`file-mark ${typeColors[getTypeKey(file.file_type)]}`}><FileText size={21} /></span>
                <span className="min-w-0">
                  <strong className="block truncate font-medium">{file.original_filename}</strong>
                  <span className="block truncate hint">{formatSize(file.file_size)} · {file.change_note}</span>
                </span>
              </button>
              <div className="flex flex-wrap gap-2 items-center">
                {inbox ? <Link className="truncate hover:underline" to={`/projects/${file.project_id}`}>{file.project_name}</Link>
                  : <><span className="font-medium">v{file.version}</span><ReviewStatus status={file.review_status} /></>}
              </div>
              <div className="hint"><p className="truncate">{file.author_name}</p>{formatTime(inbox ? file.submitted_at : file.updated_at)}</div>
              <div>
                {inbox ? `v${file.version}` : file.final_version ? (
                  <button className="final-link" title={`下载团队定稿 v${file.final_version}`}
                    onClick={() => downloadFile(file.id, file.original_filename, file.final_version).catch(e => setFailure(e.message))}>
                    <BadgeCheck size={15} />v{file.final_version}<Download size={14} />
                  </button>
                ) : <span className="hint">未定稿</span>}
              </div>
              <div className="flex items-center justify-end gap-2">
                <button className={inbox ? 'btn primary' : 'text-button'} onClick={() => setSelected(file)}>
                  {!inbox && <History size={15} />}{inbox ? '去审核' : '版本记录'}
                </button>
                {!inbox && user.role === 'admin' && (
                  <button className="icon-button" title="移入回收站" aria-label="移入回收站" onClick={() => remove(file)}><Trash2 size={15} /></button>
                )}
              </div>
            </div>
          ))}
          <Pagination {...data} loading={loading} onPageChange={setPage} />
        </>}
        {data && !data.items.length && <div className="empty-state">
          {inbox ? <ClipboardCheck size={38} /> : <Folder size={38} />}
          <h2>{keyword || tab ? '没有符合条件的文件' : inbox ? '暂无待审核文件' : '还没有项目文件'}</h2>
          {!inbox && !keyword && !tab && <p>上传首版文件后，成员就可以在这里继续更新和送审。</p>}
          {(keyword || tab || page > 1) && <button className="btn" onClick={() => { setKeyword(''); setTab(''); setPage(1) }}>重置筛选</button>}
        </div>}
      </section>
      {selected && <VersionPanel file={selected} onClose={() => setSelected(null)} onChanged={reload} />}
      {uploading && <ProjectUpload project={project} onClose={() => setUploading(false)} onSaved={uploaded} />}
    </div>
  )
}

export default function Projects({ projects, user, inbox }) {
  const { projectId } = useParams()
  const [editing, setEditing] = useState(false)
  const navigate = useNavigate()
  const project = projects.data?.find(p => p.id === Number(projectId))
  const saved = updated => {
    setEditing(false)
    projects.refresh()
    if (!project) navigate(`/projects/${updated.id}`)
  }
  if (projects.error) return <div className="error-message">{projects.error} <button className="btn" onClick={projects.refresh}>重试</button></div>
  if (!projects.data || (projectId && !project && projects.loading)) return <p className="hint">正在加载项目…</p>
  if (projectId && !project) return <div className="empty-state">
    <h2>项目不存在或你已离开该项目</h2>
    <Link to="/projects" className="btn">返回项目空间</Link>
  </div>

  return (
    <>
      {project || inbox
        ? <ProjectFiles project={project} user={user} onEdit={() => setEditing(true)} onChanged={projects.refresh} />
        : <ProjectsHome projects={projects.data} onCreate={() => setEditing(true)} user={user} />}
      {editing && <ProjectForm user={user} project={project} onClose={() => setEditing(false)} onSaved={saved} />}
    </>
  )
}
