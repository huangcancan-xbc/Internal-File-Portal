import { api, setTokens, clearToken } from './client.js'

export { api }

// ── Auth ──

export async function login(account, password, remember = false) {
  const data = await api('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ account, password, remember }),
  })
  setTokens(data.data.access_token, data.data.refresh_token)
  return data.data.user
}

export async function logout() {
  try {
    await api('/auth/logout', { method: 'POST' })
  } catch { /* Always end the local session. */ }
  clearToken()
}

export async function changePassword(oldPassword, newPassword) {
  const data = await api('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ old_password: oldPassword, new_password: newPassword }),
  })
  return data
}

// ── Admin: Users ──

export async function createUser(body) {
  const data = await api('/admin/users', {
    method: 'POST',
    body: JSON.stringify(body),
  })
  return data
}

export async function updateUser(id, body) {
  const data = await api(`/admin/users/${id}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  })
  return data
}

export async function resetPassword(id, newPassword) {
  const data = await api(`/admin/users/${id}/reset-password`, {
    method: 'POST',
    body: JSON.stringify({ new_password: newPassword }),
  })
  return data.data
}

// ── Files ──

export async function uploadFiles(files, scope, directoryId) {
  const form = new FormData()
  for (const f of files) form.append('files', f)
  form.append('scope', scope || 'public')
  if (directoryId) form.append('directory_id', directoryId)
  const data = await api('/files/upload', { method: 'POST', body: form })
  return data.data || data
}

export async function deleteFile(id) {
  const data = await api(`/files/${id}`, { method: 'DELETE' })
  return data
}

export async function restoreFile(id) {
  const data = await api(`/files/${id}/restore`, { method: 'POST' })
  return data
}

export async function permanentDeleteFile(id) {
  const data = await api(`/files/${id}/permanent`, { method: 'DELETE' })
  return data
}

export async function emptyRecycleBin() {
  const data = await api('/files/recycle-bin/empty', { method: 'DELETE' })
  return data
}

function filePath(id, version) {
  return version ? `/files/${id}/versions/${version}` : `/files/${id}`
}

export async function downloadFile(id, filename, version) {
  const blob = await api(`${filePath(id, version)}/download`, { responseType: 'blob' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename || 'download'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export function previewFile(id, version) {
  return api(`${filePath(id, version)}/preview`, { responseType: 'blob' })
}

export function saveProject(id, fields) {
  return api(id ? `/projects/${id}` : '/projects', {
    method: id ? 'PUT' : 'POST', body: JSON.stringify(fields),
  })
}

export function uploadProjectFiles(id, files, note) {
  const body = new FormData()
  for (const file of files) body.append('files', file)
  body.append('change_note', note)
  return api(`/projects/${id}/files`, { method: 'POST', body })
}

export function uploadVersion(file, source, note) {
  const body = new FormData()
  body.append('file', source)
  body.append('base_version', file.version)
  body.append('change_note', note)
  return api(`/files/${file.id}/versions`, { method: 'POST', body })
}

export function versionAction(id, number, action, data = {}) {
  return api(`${filePath(id, number)}/${action}`, { method: 'POST', body: JSON.stringify(data) })
}

export async function copyFile(id, targetDirectoryId) {
  const data = await api(`/files/${id}/copy`, {
    method: 'POST',
    body: JSON.stringify({ target_directory_id: targetDirectoryId }),
  })
  return data
}

export async function batchDeleteFiles(fileIds) {
  const data = await api('/files/batch/delete', {
    method: 'POST',
    body: JSON.stringify({ file_ids: fileIds }),
  })
  return data
}

export async function batchMoveFiles(fileIds, targetDirectoryId) {
  const data = await api('/files/batch/move', {
    method: 'POST',
    body: JSON.stringify({ file_ids: fileIds, target_directory_id: targetDirectoryId }),
  })
  return data
}

export async function batchCopyFiles(fileIds, targetDirectoryId) {
  const data = await api('/files/batch/copy', {
    method: 'POST',
    body: JSON.stringify({ file_ids: fileIds, target_directory_id: targetDirectoryId }),
  })
  return data
}

// ── Directories ──

export async function createDirectory(body) {
  const data = await api('/files/directories', {
    method: 'POST',
    body: JSON.stringify(body),
  })
  return data
}

export async function renameDirectory(id, name) {
  const data = await api(`/files/directories/${id}/rename`, {
    method: 'PUT',
    body: JSON.stringify({ name }),
  })
  return data
}

// ── Audit ──

export async function getAuditLogs(params = {}) {
  const qs = new URLSearchParams(params).toString()
  const data = await api(`/audit/logs${qs ? '?' + qs : ''}`)
  return data.data
}

export async function getCopyAudits(params = {}) {
  const qs = new URLSearchParams(params).toString()
  const data = await api(`/audit/copy${qs ? '?' + qs : ''}`)
  return data.data
}

// ── Config ──

export async function updateConfig(values) {
  const data = await api('/admin/config', {
    method: 'PUT',
    body: JSON.stringify({ values }),
  })
  return data
}

// ── Announcements ──

export async function createAnnouncement(body) {
  const data = await api('/announcements/', {
    method: 'POST',
    body: JSON.stringify(body),
  })
  return data
}

export async function deleteAnnouncement(id) {
  await api(`/announcements/${id}`, { method: 'DELETE' })
}

// ── Profile ──

export async function updateProfile(body) {
  const data = await api('/auth/profile', {
    method: 'PUT',
    body: JSON.stringify(body),
  })
  return data
}
