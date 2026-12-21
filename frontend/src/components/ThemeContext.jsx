import { useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { ThemeContext } from './useTheme.js'

export function ThemeProvider({ children }) {
  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem('theme')
    if (saved) return saved === 'dark'
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  })

  const reveal = useRef(null)
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    localStorage.setItem('theme', dark ? 'dark' : 'light')
  }, [dark])

  const toggle = event => {
    const change = () => setDark(previous => !previous)
    reveal.current?.skipTransition()
    if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      change()
      return
    }

    // Keyboard clicks have no pointer coordinates. Start at the button's center.
    const rect = event.currentTarget.getBoundingClientRect()
    const x = event.detail ? event.clientX : rect.left + rect.width / 2
    const y = event.detail ? event.clientY : rect.top + rect.height / 2
    const radius = Math.ceil(Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)))
    const root = document.documentElement
    root.style.setProperty('--theme-origin', `${x}px ${y}px`)
    root.style.setProperty('--theme-radius', `${radius}px`)
    root.classList.add('theme-reveal')
    const transition = document.startViewTransition(() => flushSync(change))
    reveal.current = transition
    Promise.allSettled([transition.ready, transition.finished]).then(() => {
      if (transition !== reveal.current) return
      reveal.current = null
      root.classList.remove('theme-reveal')
      root.style.removeProperty('--theme-origin')
      root.style.removeProperty('--theme-radius')
    })
  }

  return (
    <ThemeContext.Provider value={{ dark, toggle }}>
      {children}
    </ThemeContext.Provider>
  )
}
