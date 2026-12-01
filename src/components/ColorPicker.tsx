// Word-style colour picker: theme colours with tints and shades, standard colours,
// recent colours, a full custom picker with hex entry, and an eyedropper where available.
import { useEffect, useRef, useState } from 'react'

const THEME = ['#ffffff', '#000000', '#e7e6e6', '#44546a', '#4472c4', '#ed7d31', '#a5a5a5', '#ffc000', '#5b9bd5', '#70ad47']
const STANDARD = ['#c00000', '#ff0000', '#ffc000', '#ffff00', '#92d050', '#00b050', '#00b0f0', '#0070c0', '#002060', '#7030a0']
export const HIGHLIGHTS = ['#ffff00', '#00ff00', '#00ffff', '#ff00ff', '#0000ff', '#ff0000', '#000080', '#008080', '#008000', '#800080', '#800000', '#808000', '#808080', '#c0c0c0', '#fff59d', '#ffe0b2', '#ffcdd2', '#e1bee7', '#c5cae9', '#b2dfdb']

function mix(hex: string, amount: number) {
  // amount > 0 lightens towards white, < 0 darkens towards black
  const n = parseInt(hex.slice(1), 16)
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.round(amount > 0 ? c + (255 - c) * amount : c * (1 + amount)))
  return '#' + ch.map((c) => c.toString(16).padStart(2, '0')).join('')
}
const TINTS = [0.8, 0.6, 0.4, -0.25, -0.5]

const RECENT_KEY = 'folio-recent-colors'
const loadRecent = (): string[] => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]') } catch { return [] } }
function pushRecent(c: string) {
  const next = [c, ...loadRecent().filter((x) => x !== c)].slice(0, 10)
  localStorage.setItem(RECENT_KEY, JSON.stringify(next))
}

export function ColorPanel({ value, onPick, noneLabel, highlight }: { value?: string | null; onPick: (c: string | null) => void; noneLabel: string; highlight?: boolean }) {
  const [hex, setHex] = useState(value && value.startsWith('#') ? value : '#000000')
  const [recent] = useState(loadRecent)
  const pick = (c: string | null) => { if (c) pushRecent(c); onPick(c) }
  const eyedropper = (window as unknown as { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper
  return (
    <div className="color-panel" onMouseDown={(e) => { if ((e.target as HTMLElement).tagName !== 'INPUT') e.preventDefault() }}>
      <button className="color-none" onClick={() => pick(null)}>{noneLabel}</button>
      {highlight ? (
        <>
          <div className="color-label">Highlight colours</div>
          <div className="color-grid10">{HIGHLIGHTS.map((c) => <Swatch key={c} c={c} on={value === c} onPick={pick} />)}</div>
        </>
      ) : (
        <>
          <div className="color-label">Theme colours</div>
          <div className="color-grid10">{THEME.map((c) => <Swatch key={c} c={c} on={value === c} onPick={pick} />)}</div>
          <div className="color-grid10 tints">
            {TINTS.map((t) => THEME.map((c) => { const v = mix(c, c === '#ffffff' ? -Math.abs(t) * 0.6 : c === '#000000' ? Math.abs(t) : t); return <Swatch key={c + t} c={v} on={value === v} onPick={pick} /> }))}
          </div>
          <div className="color-label">Standard colours</div>
          <div className="color-grid10">{STANDARD.map((c) => <Swatch key={c} c={c} on={value === c} onPick={pick} />)}</div>
        </>
      )}
      {recent.length > 0 && (
        <>
          <div className="color-label">Recent colours</div>
          <div className="color-grid10">{recent.map((c) => <Swatch key={c} c={c} on={value === c} onPick={pick} />)}</div>
        </>
      )}
      <div className="color-label">Custom colour</div>
      <div className="color-custom">
        <input type="color" value={/^#[0-9a-f]{6}$/i.test(hex) ? hex : '#000000'} onChange={(e) => setHex(e.target.value)} aria-label="Pick a colour" />
        <input className="hex" value={hex} onChange={(e) => setHex(e.target.value)} spellCheck={false} aria-label="Hex colour" onKeyDown={(e) => { if (e.key === 'Enter' && /^#[0-9a-f]{3,8}$/i.test(hex)) pick(hex) }} />
        {eyedropper && (
          <button title="Pick a colour from the screen" onClick={async () => { try { const r = await new eyedropper().open(); setHex(r.sRGBHex); pick(r.sRGBHex) } catch { /* cancelled */ } }}>⌖</button>
        )}
        <button className="primary" disabled={!/^#[0-9a-f]{3,8}$/i.test(hex)} onClick={() => pick(hex)}>Apply</button>
      </div>
    </div>
  )
}

function Swatch({ c, on, onPick }: { c: string; on: boolean; onPick: (c: string) => void }) {
  return <button className={`swatch ${on ? 'on' : ''}`} style={{ background: c }} title={c} aria-label={c} onClick={() => onPick(c)} />
}

/** A split button: click the colour to reapply the last one, the arrow to open the picker. */
export function ColorButton({ title, icon, value, onPick, noneLabel = 'Automatic', highlight }: {
  title: string; icon: React.ReactNode; value?: string | null; onPick: (c: string | null) => void; noneLabel?: string; highlight?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [last, setLast] = useState<string | null>(value || null)
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('mousedown', h)
    return () => window.removeEventListener('mousedown', h)
  }, [open])
  const swatch = last || value || (highlight ? '#ffff00' : '#c00000')
  return (
    <span className="split-color" ref={ref}>
      <button className="rb-btn sm" title={title} aria-label={title} onClick={() => onPick(swatch)}>
        <span className="color-icon">{icon}<span className="color-bar" style={{ background: swatch }} /></span>
      </button>
      <button className="rb-btn sm caret-btn" title={`${title} options`} aria-label={`${title} options`} onClick={() => setOpen((v) => !v)}>▾</button>
      {open && (
        <div className="rb-pop">
          <ColorPanel value={value} highlight={highlight} noneLabel={noneLabel} onPick={(c) => { if (c) setLast(c); onPick(c); setOpen(false) }} />
        </div>
      )}
    </span>
  )
}
