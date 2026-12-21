import { Moon, Sun } from 'lucide-react'
import { useTheme } from './useTheme.js'

export default function ThemeToggle() {
  const { dark, toggle } = useTheme()
  const label = dark ? '切换到亮色模式' : '切换到暗色模式'
  return (
    <button type="button" className="icon-button theme-toggle" onClick={toggle}
      aria-label={label} title={label}>
      {dark ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  )
}
