import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { useState, useEffect } from 'react'
import AdminLayout from './components/AdminLayout.jsx'
import { useResource } from './api/useResource.js'
import Projects from './pages/Projects.jsx'
import Login from './pages/Login.jsx'
import { logout as apiLogout } from './api/index.js'

// Admin pages
import Dashboard from './pages/admin/Dashboard.jsx'
import UserManagement from './pages/admin/UserManagement.jsx'
import AuditLog from './pages/admin/AuditLog.jsx'
import SystemConfig from './pages/admin/SystemConfig.jsx'

// Shared pages
import FileBrowser from './pages/FileBrowser.jsx'
import RecycleBin from './pages/RecycleBin.jsx'
import Profile from './pages/Profile.jsx'

export default function App() {
  const [auth, setAuth] = useState(() => {
    try {
      const saved = localStorage.getItem('auth')
      return saved ? JSON.parse(saved) : null
    } catch {
      localStorage.removeItem('auth')
      return null
    }
  })

  // Listen for token expiration events from API client
  useEffect(() => {
    const onExpired = () => setAuth(null)
    window.addEventListener('auth:expired', onExpired)
    return () => window.removeEventListener('auth:expired', onExpired)
  }, [])

  const handleLogin = (user) => {
    localStorage.setItem('auth', JSON.stringify(user))
    setAuth(user)
  }

  const handleLogout = async () => {
    await apiLogout()
    localStorage.removeItem('auth')
    setAuth(null)
  }

  if (!auth) {
    return (
      <Routes>
        <Route path="/login" element={<Login onLogin={handleLogin} />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    )
  }

  return <Workspace key={auth.id} user={auth} onUpdate={handleLogin} onLogout={handleLogout} />
}

function Workspace({ user, onUpdate, onLogout }) {
  const isAdmin = user.role === 'admin'
  const location = useLocation()
  const projects = useResource('/projects', location.pathname)
  const { refresh } = projects
  const pending = projects.data?.reduce((count, p) =>
    count + (p.reviewer_id === user.id ? p.pending_count : 0), 0) || 0

  useEffect(() => {
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [refresh])

  return (
    <AdminLayout user={user} onLogout={onLogout} isAdmin={isAdmin}
      projects={projects.data} pending={pending}>
      <Routes key={location.pathname}>
        <Route path="/projects" element={<Projects user={user} projects={projects} />} />
        <Route path="/projects/:projectId" element={<Projects user={user} projects={projects} />} />
        <Route path="/reviews" element={<Projects user={user} projects={projects} inbox />} />
        <Route path="/profile" element={<Profile user={user} onUpdate={onUpdate} />} />
        {isAdmin ? <>
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/users" element={<UserManagement me={user} />} />
          <Route path="/files" element={<FileBrowser admin />} />
          <Route path="/recycle-bin" element={<RecycleBin />} />
          <Route path="/audit" element={<AuditLog />} />
          <Route path="/config" element={<SystemConfig />} />
        </> : <>
          <Route path="/my-files" element={<FileBrowser scope="private" />} />
          <Route path="/public-files" element={<FileBrowser />} />
        </>}
        <Route path="*" element={<Navigate to="/projects" replace />} />
      </Routes>
    </AdminLayout>
  )
}
