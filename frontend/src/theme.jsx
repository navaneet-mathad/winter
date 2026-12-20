import { createContext, useContext, useEffect, useState } from 'react'

const ThemeCtx = createContext(null)
function initial() {
  try {
    const saved = localStorage.getItem('rbc-theme')
    if (saved === 'light' || saved === 'dark') return saved
  } catch { /* storage unavailable */ }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(initial)
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0b1120' : '#f6f7f9')
  }, [theme])
  const toggle = () => setTheme((x) => {
    const next = x === 'dark' ? 'light' : 'dark'
    try { localStorage.setItem('rbc-theme', next) } catch { /* ignore */ }
    return next
  })
  return <ThemeCtx.Provider value={{ theme, toggle }}>{children}</ThemeCtx.Provider>
}
export const useTheme = () => useContext(ThemeCtx)
