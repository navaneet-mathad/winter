import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { LANGS, STRINGS } from './locales.js'
import { EXTRA } from './strings.js'

export { LANGS }
const LANG_BY_CODE = Object.fromEntries(LANGS.map((l) => [l.code, l]))

// Fonts per script: Anek (Ek Type, an Indian foundry; one design across 10 scripts) for headings,
// Noto Sans for body text in Indian scripts. Self-hosted, and only the chosen script is downloaded.
const FONT_LOADERS = {
  hi: () => [import('@fontsource/anek-devanagari/700.css'), import('@fontsource/noto-sans-devanagari/400.css'), import('@fontsource/noto-sans-devanagari/700.css')],
  bn: () => [import('@fontsource/anek-bangla/700.css'), import('@fontsource/noto-sans-bengali/400.css'), import('@fontsource/noto-sans-bengali/700.css')],
  ta: () => [import('@fontsource/anek-tamil/700.css'), import('@fontsource/noto-sans-tamil/400.css'), import('@fontsource/noto-sans-tamil/700.css')],
  te: () => [import('@fontsource/anek-telugu/700.css'), import('@fontsource/noto-sans-telugu/400.css'), import('@fontsource/noto-sans-telugu/700.css')],
  kn: () => [import('@fontsource/anek-kannada/700.css'), import('@fontsource/noto-sans-kannada/400.css'), import('@fontsource/noto-sans-kannada/700.css')],
  ml: () => [import('@fontsource/anek-malayalam/700.css'), import('@fontsource/noto-sans-malayalam/400.css'), import('@fontsource/noto-sans-malayalam/700.css')],
  gu: () => [import('@fontsource/anek-gujarati/700.css'), import('@fontsource/noto-sans-gujarati/400.css'), import('@fontsource/noto-sans-gujarati/700.css')],
  pa: () => [import('@fontsource/anek-gurmukhi/700.css'), import('@fontsource/noto-sans-gurmukhi/400.css'), import('@fontsource/noto-sans-gurmukhi/700.css')],
  or: () => [import('@fontsource/anek-odia/700.css'), import('@fontsource/noto-sans-oriya/400.css'), import('@fontsource/noto-sans-oriya/700.css')],
  ur: () => [import('@fontsource/noto-nastaliq-urdu/400.css'), import('@fontsource/noto-nastaliq-urdu/700.css')],
}
FONT_LOADERS.mr = FONT_LOADERS.hi
FONT_LOADERS.as = FONT_LOADERS.bn
const loaded = new Set()

function loadFonts(code) {
  if (!FONT_LOADERS[code] || loaded.has(code)) return
  loaded.add(code)
  Promise.all(FONT_LOADERS[code]()).catch(() => loaded.delete(code))
}

function initialLang() {
  try {
    const saved = localStorage.getItem('rbc-lang')
    if (saved && LANG_BY_CODE[saved]) return saved
  } catch {
    /* storage unavailable */
  }
  const browser = (navigator.language || 'en').slice(0, 2)
  return LANG_BY_CODE[browser] ? browser : 'en'
}

const LangContext = createContext(null)

export function LangProvider({ children }) {
  const [lang, setLangState] = useState(initialLang)

  useEffect(() => {
    const meta = LANG_BY_CODE[lang]
    document.documentElement.lang = lang
    document.documentElement.dir = meta.dir || 'ltr'
    loadFonts(lang)
  }, [lang])

  const setLang = (code) => {
    if (!LANG_BY_CODE[code]) return
    setLangState(code)
    try {
      localStorage.setItem('rbc-lang', code)
    } catch {
      /* ignore */
    }
  }
  const t = (key, vars = {}) => {
    let s = STRINGS[lang]?.[key] ?? EXTRA[lang]?.[key] ?? EXTRA.en[key] ?? STRINGS.en[key] ?? key
    Object.entries(vars).forEach(([k, v]) => (s = s.replaceAll(`{${k}}`, v)))
    return s
  }
  return <LangContext.Provider value={{ lang, setLang, t, meta: LANG_BY_CODE[lang] }}>{children}</LangContext.Provider>
}

export const useLang = () => useContext(LangContext)

/** Language switcher: native names, so people find their own script. */
export function LanguagePicker() {
  const { lang, setLang, t, meta } = useLang()
  const [open, setOpen] = useState(false)
  const box = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const onDoc = (e) => box.current && !box.current.contains(e.target) && setOpen(false)
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', onDoc)
    document.addEventListener('keydown', onKey)
    box.current?.querySelector('[aria-selected="true"]')?.focus()
    return () => {
      document.removeEventListener('pointerdown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="rel" ref={box}>
      <button className="chip-btn" onClick={() => setOpen((o) => !o)} aria-haspopup="listbox"
        aria-expanded={open} aria-label={`${t('language')}: ${meta.english}`}>
        <span aria-hidden>{meta.short}</span>
        <span className="hide-sm" lang={lang}>{meta.native}</span>
        <span className="chev" aria-hidden>▾</span>
      </button>
      {open && (
        <div className="popover" role="dialog" aria-label={t('language')}>
          <div className="pop-list" role="listbox" aria-label={t('language')}>
            {LANGS.map((l) => (
              <button key={l.code} role="option" aria-selected={l.code === lang} dir="ltr" className="pop-opt"
                onMouseEnter={() => loadFonts(l.code)} onFocus={() => loadFonts(l.code)}
                onClick={() => { setLang(l.code); setOpen(false) }}>
                <span lang={l.code} dir={l.dir || 'ltr'}>{l.native}</span>
                <span className="sub">{l.english}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
