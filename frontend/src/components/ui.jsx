import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { IconAlert, IconCheck, IconInfo } from './icons.jsx'
import { useLang } from '../i18n.jsx'

// ---------------------------------------------------------------- toasts
const ToastCtx = createContext(() => {})

export function ToastProvider({ children }) {
  const [items, setItems] = useState([])
  const push = useCallback((message, kind = 'ok') => {
    const id = Math.random().toString(36).slice(2)
    setItems((xs) => [...xs.slice(-2), { id, message, kind }])
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), kind === 'err' ? 7000 : 4000)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((x) => (
          <div key={x.id} className={`toast ${x.kind}`}>
            {x.kind === 'err' ? <IconAlert /> : <IconCheck />}
            <span>{x.message}</span>
            <button onClick={() => setItems((xs) => xs.filter((y) => y.id !== x.id))} aria-label="Dismiss">×</button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}
export const useToast = () => useContext(ToastCtx)

// ---------------------------------------------------------------- dialogs
export function Dialog({ title, children, onClose, actions, labelledBy = 'dlg-title' }) {
  const ref = useRef(null)
  useEffect(() => {
    const prev = document.activeElement
    const el = ref.current
    const focusables = () => [...el.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((x) => !x.disabled)
    ;(focusables()[0] || el).focus()
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.()
      if (e.key === 'Tab') {
        const f = focusables()
        if (!f.length) return
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus() }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus() }
      }
    }
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
      prev?.focus?.()
    }
  }, [onClose])
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby={labelledBy} ref={ref} tabIndex={-1}>
        <h3 id={labelledBy}>{title}</h3>
        {children}
        {actions && <div className="modal-actions">{actions}</div>}
      </div>
    </div>
  )
}

/** const confirm = useConfirm(); if (await confirm({title, body, danger})) ... */
const ConfirmCtx = createContext(null)
export function ConfirmProvider({ children }) {
  const [state, setState] = useState(null)
  const { t } = useLang()
  const ask = useCallback((opts) => new Promise((resolve) => setState({ ...opts, resolve })), [])
  const done = (v) => { state?.resolve(v); setState(null) }
  return (
    <ConfirmCtx.Provider value={ask}>
      {children}
      {state && (
        <Dialog title={state.title} onClose={() => done(false)} actions={<>
          <button className="btn btn-secondary" onClick={() => done(false)}>{state.cancelLabel || t('cancel')}</button>
          <button className={`btn ${state.danger ? 'btn-danger' : 'btn-primary'}`} onClick={() => done(true)}>{state.confirmLabel || t('confirm')}</button>
        </>}>
          {state.body && <p className="text-2">{state.body}</p>}
        </Dialog>
      )}
    </ConfirmCtx.Provider>
  )
}
export const useConfirm = () => useContext(ConfirmCtx)

// ---------------------------------------------------------------- states
export function Skeleton({ lines = 3, card = false }) {
  if (card) return <div className="skeleton sk-card" aria-hidden />
  return (
    <div aria-hidden>
      <div className="skeleton sk-title" />
      {Array.from({ length: lines }).map((_, i) => <div key={i} className="skeleton sk-line" style={{ width: `${90 - i * 12}%` }} />)}
    </div>
  )
}

export function SkeletonList({ n = 4 }) {
  const { t } = useLang()
  return (
    <div className="shelter-list" role="status" aria-label={t('loading')}>
      {Array.from({ length: n }).map((_, i) => <div key={i} className="skeleton sk-card" />)}
      <span className="sr-only">{t('loading')}</span>
    </div>
  )
}

export function EmptyState({ icon: Icon = IconInfo, title, children, action }) {
  return (
    <div className="empty">
      <Icon />
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  )
}

export function ErrorState({ message, onRetry }) {
  const { t } = useLang()
  return (
    <div className="alert alert-danger" role="alert">
      <IconAlert />
      <div>
        <p><b>{t('loadError')}</b>{message && <span className="muted small"> ({message})</span>}</p>
        {onRetry && <button className="btn btn-secondary btn-sm" onClick={onRetry}>{t('retry')}</button>}
      </div>
    </div>
  )
}

export function Alert({ kind = 'info', children, icon }) {
  const Icon = icon || (kind === 'ok' ? IconCheck : kind === 'info' ? IconInfo : IconAlert)
  return <div className={`alert alert-${kind}`} role={kind === 'danger' ? 'alert' : undefined}><Icon /><div>{children}</div></div>
}

/** Simple, accessible bar chart: one bar per day. */
export function OccupancyBars({ history = [], capacity, labels }) {
  if (!history.length) return null
  const max = Math.max(capacity || 0, ...history.map((h) => h.occupied), 1)
  const first = history[0]?.date
  const last = history[history.length - 1]?.date
  return (
    <figure style={{ margin: 0 }}>
      <div className="bars" role="img" aria-label={labels.aria}>
        {history.map((h) => {
          const over = capacity && h.occupied > capacity
          return (
            <div key={h.date} className={`bar ${h.source === 'shelter_staff' ? 'staff' : ''} ${over ? 'over' : ''}`}
              title={`${h.date}: ${h.occupied}${capacity ? ` / ${capacity}` : ''}`}>
              <span style={{ height: `${Math.max(2, (h.occupied / max) * 100)}%` }} />
            </div>
          )
        })}
      </div>
      <div className="bars-x"><span>{fmtDate(first)}</span><span>{fmtDate(last)}</span></div>
      <div className="legend">
        <span><i style={{ background: 'var(--primary)' }} />{labels.dusib}</span>
        <span><i style={{ background: 'var(--accent)' }} />{labels.staff}</span>
        <span><i style={{ background: 'var(--danger)' }} />{labels.over}</span>
      </div>
      <table className="sr-only">
        <caption>{labels.aria}</caption>
        <tbody>{history.map((h) => <tr key={h.date}><th>{h.date}</th><td>{h.occupied}</td></tr>)}</tbody>
      </table>
    </figure>
  )
}

export function fmtDate(iso, opts = { day: 'numeric', month: 'short' }) {
  if (!iso) return ''
  const d = iso.length === 10 ? new Date(`${iso}T12:00:00`) : new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(document.documentElement.lang || 'en', opts)
}

/** A table that becomes a stack of labelled cards on phones: each cell gets its column header as a label. */
export function RTable({ children, style }) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const label = () => {
      const heads = [...el.querySelectorAll('thead th')].map((th) => th.textContent.trim())
      el.querySelectorAll('tbody tr').forEach((tr) => [...tr.children].forEach((td, i) => { if (heads[i]) td.setAttribute('data-label', heads[i]) }))
    }
    label()
    const mo = new MutationObserver(label)
    mo.observe(el, { childList: true, subtree: true })
    return () => mo.disconnect()
  }, [])
  return <div ref={ref} className="table-wrap rtable" style={style}>{children}</div>
}
