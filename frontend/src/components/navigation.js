import {
  LayoutDashboard, Users, FolderOpen, ScrollText, Settings, FileText, Globe,
  Trash2, Folders, ClipboardCheck,
} from 'lucide-react'

const workspace = [
  ['/projects', Folders, '项目空间'],
  ['/reviews', ClipboardCheck, '待我审核'],
]
const publicFiles = [
  ['/my-files', FileText, '我的文件'],
  ['/public-files', Globe, '公共目录'],
]
const adminFiles = [
  ['/files', FolderOpen, '文件管理'],
  ['/recycle-bin', Trash2, '回收站'],
]
const management = [
  ['/dashboard', LayoutDashboard, '系统概览'],
  ['/users', Users, '用户管理'],
  ['/audit', ScrollText, '审计日志'],
  ['/config', Settings, '系统配置'],
]

export function navigationGroups(isAdmin) {
  const groups = [
    ['团队协作', workspace],
    ['文件库', isAdmin ? adminFiles : publicFiles],
  ]
  if (isAdmin) groups.push(['系统管理', management])
  return groups
}
