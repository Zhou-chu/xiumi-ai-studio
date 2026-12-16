import { createContext, useContext, useEffect, useId, useLayoutEffect, useState, type ReactNode } from 'react'
import { Help } from './Help'
import { COLOR_MODE_KEY, saveColorMode } from './colorMode'
import {
  ACCENT_VAR_NAMES, accentVars, readUiAccent, readUiFont, readUiTheme, resolveUiTheme,
  UI_ACCENT_KEY, UI_FONT_KEY, UI_THEME_KEY, uiFontStack, type UiAccent, type UiFont,
  type UiThemePreference,
} from './uiTheme'

type ColorModeState = {
  preference: UiThemePreference
  resolved: 'light' | 'dark'
  setPreference: (preference: UiThemePreference) => void
  accent: UiAccent
  setAccent: (accent: UiAccent) => void
  font: UiFont
  setFont: (font: UiFont) => void
}

const ColorModeContext = createContext<ColorModeState | null>(null)
const read = (key: string) => window.localStorage.getItem(key)
const remember = (key: string, value: string) => {
  try { window.localStorage.setItem(key, value) } catch { /* session-only fallback */ }
}
export const useColorMode = () => useContext(ColorModeContext)

export function ColorModeProvider({ children }: { children: ReactNode }) {
  const [preference, setStoredPreference] = useState(() => readUiTheme(read))
  const [accent, setStoredAccent] = useState(() => readUiAccent(read))
  const [font, setStoredFont] = useState(() => readUiFont(read))
  const [now, setNow] = useState(() => new Date())
  const theme = resolveUiTheme(preference, now)
  const resolved = theme === 'mono-dark' ? 'dark' : 'light'

  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.colorMode = resolved
    if (theme === 'upstream') delete root.dataset.uiTheme
    else root.dataset.uiTheme = theme
    for (const name of ACCENT_VAR_NAMES) root.style.removeProperty(name)
    const vars = accentVars(accent, resolved === 'dark')
    if (vars) {
      root.dataset.uiAccent = accent
      for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value)
    } else delete root.dataset.uiAccent
    if (font === 'default') {
      delete root.dataset.uiFont
      root.style.removeProperty('--ui-font')
    } else {
      root.dataset.uiFont = font
      root.style.setProperty('--ui-font', uiFontStack(font))
    }
  }, [accent, font, resolved, theme])

  useEffect(() => {
    const refresh = () => setNow(new Date())
    // A minute-aligned check catches day/night, clock, timezone and DST changes.
    let timer: ReturnType<typeof setTimeout>
    const tick = () => {
      refresh()
      timer = setTimeout(tick, 60_000 - (Date.now() % 60_000))
    }
    tick()
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', refresh)
    document.addEventListener('visibilitychange', refresh)
    const sync = (event: StorageEvent) => {
      if (event.key !== null && ![COLOR_MODE_KEY, UI_THEME_KEY, UI_ACCENT_KEY, UI_FONT_KEY].includes(event.key)) return
      try {
        if (event.storageArea !== window.localStorage) return
        const changed = (key: string) => event.key === null ? null : event.key === key ? event.newValue : read(key)
        setStoredPreference(readUiTheme(changed))
        setStoredAccent(readUiAccent(changed))
        setStoredFont(readUiFont(changed))
        refresh()
      } catch { /* storage can be unavailable */ }
    }
    window.addEventListener('storage', sync)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pageshow', refresh)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('storage', sync)
    }
  }, [])

  const setPreference = (next: UiThemePreference) => {
    setStoredPreference(next)
    setNow(new Date())
    remember(UI_THEME_KEY, next)
    saveColorMode(next === 'mono-dark' ? 'dark' : next === 'mono-auto' ? 'auto' : 'light')
  }
  const setAccent = (next: UiAccent) => { setStoredAccent(next); remember(UI_ACCENT_KEY, next) }
  const setFont = (next: UiFont) => { setStoredFont(next); remember(UI_FONT_KEY, next) }

  return <ColorModeContext.Provider value={{ preference, resolved, setPreference, accent, setAccent, font, setFont }}>{children}</ColorModeContext.Provider>
}

/** A native select remains keyboard, screen-reader and touch accessible on narrow screens. */
export function ColorModeControl() {
  const state = useContext(ColorModeContext)
  const descriptionId = useId()
  if (!state) return null
  return (
    <div className="color-mode-control">
      <Help title="界面主题">按设备本地时间，07:00–19:00 为浅色，其余时间为深色。也可手动选择并记住，仅改变界面，不影响文章和导出。</Help>
      <span aria-hidden="true">{state.resolved === 'dark' ? '☾' : '☀'}</span>
      <select aria-label="界面主题" aria-describedby={descriptionId} data-testid="color-mode-select" value={state.preference === 'upstream' ? 'upstream' : state.preference.slice(5)}
        onChange={(event) => {
          const choice = event.target.value
          state.setPreference(choice === 'upstream' ? 'upstream' : choice === 'light' ? 'mono-light' : choice === 'dark' ? 'mono-dark' : 'mono-auto')
        }}>
        <option value="auto">自动 · 本地昼夜</option>
        <option value="light">浅色</option>
        <option value="dark">深色</option>
        <option value="upstream">上游默认配色</option>
      </select>
      <span id={descriptionId} className="color-mode-description">按设备本地时间，07:00–19:00 为浅色，其余时间为深色；手动选择会记住。仅改变界面，不影响文章和导出。</span>
    </div>
  )
}
