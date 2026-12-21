import { useState } from 'react'
import { ArrowRight, Eye, EyeOff, LockKeyhole, UserRound } from 'lucide-react'
import { login as apiLogin } from '../api/index.js'
import ThemeToggle from '../components/ThemeToggle.jsx'

export default function Login({ onLogin }) {
  const [account, setAccount] = useState('')
  const [password, setPassword] = useState('')
  const [showPwd, setShowPwd] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const user = await apiLogin(account, password)
      onLogin(user)
    } catch (err) {
      setError(err.message || '登录失败')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="login-page">
      <header>
        <div className="flex items-center gap-3">
          <img alt="" src="/favicon.svg" width="38" height="38" />
          <span className="font-semibold text-lg">文件管控系统</span>
        </div>
        <ThemeToggle />
      </header>
      <div className="login-box">
        <div className="login-art">
          <div className="text-xs tracking-[.2em] font-semibold">INTERNAL FILE PORTAL</div>
          <h2>从协作到定稿</h2>
          <p>按项目整理文件，保留每一次修改和审核记录。</p>
          <img src="/project-folder.svg" alt="" />
        </div>
        <form onSubmit={handleSubmit} className="portal-form">
          <div className="mb-3">
            <h1 className="font-bold text-2xl">登录工作台</h1>
            <p className="mt-2 text-sm text-[var(--color-text-muted)]">使用团队账号访问项目和文件库</p>
          </div>
          <label htmlFor="account">账号
            <span className="login-field">
              <UserRound size={17} />
              <input id="account" className="field" autoComplete="username" value={account}
                onChange={e => setAccount(e.target.value)} placeholder="请输入账号" required autoFocus />
            </span>
          </label>
          <label htmlFor="password">密码
            <span className="login-field">
              <LockKeyhole size={17} />
              <input id="password" className="field" type={showPwd ? 'text' : 'password'} autoComplete="current-password"
                value={password} onChange={e => setPassword(e.target.value)} placeholder="请输入密码" required />
              <button type="button" className="icon-button" onClick={() => setShowPwd(!showPwd)}
                aria-label={showPwd ? '隐藏密码' : '显示密码'}>{showPwd ? <EyeOff size={17} /> : <Eye size={17} />}</button>
            </span>
          </label>
          {error && <p className="error-message" role="alert">{error}</p>}
          <button type="submit" className="btn primary w-full mt-3" disabled={loading || !account.trim() || !password}>
            {loading ? '正在登录…' : '登录'}<ArrowRight size={17} />
          </button>
        </form>
      </div>
    </main>
  )
}
