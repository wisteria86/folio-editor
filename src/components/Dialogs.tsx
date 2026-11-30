import { useState } from 'react'
import type { Editor } from '@tiptap/react'

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="overlay" onMouseDown={onClose} onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}>
      <div className={`dialog ${wide ? 'wide' : ''}`} role="dialog" aria-label={title} onMouseDown={(e) => e.stopPropagation()}>
        <div className="dialog-title">{title}</div>
        {children}
      </div>
    </div>
  )
}

/** Pick a table size by hovering a grid, like Word's Insert → Table. */
export function TableDialog({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const [hover, setHover] = useState({ r: 3, c: 3 })
  const [header, setHeader] = useState(true)
  const [rows, setRows] = useState('')
  const [cols, setCols] = useState('')
  const insert = (r: number, c: number) => {
    onClose()
    editor.chain().focus().insertTable({ rows: Math.max(1, Math.min(r, 100)), cols: Math.max(1, Math.min(c, 30)), withHeaderRow: header }).run()
  }
  return (
    <Modal title="Insert table" onClose={onClose}>
      <div className="grid-picker" onMouseLeave={() => setHover({ r: 3, c: 3 })}>
        {Array.from({ length: 8 }, (_, r) => (
          <div key={r} className="grid-row">
            {Array.from({ length: 10 }, (_, c) => (
              <button key={c} className={`grid-cell ${r < hover.r && c < hover.c ? 'on' : ''}`}
                aria-label={`${r + 1} by ${c + 1}`}
                onMouseEnter={() => setHover({ r: r + 1, c: c + 1 })}
                onClick={() => insert(r + 1, c + 1)} />
            ))}
          </div>
        ))}
      </div>
      <div className="grid-label">{hover.c} columns × {hover.r} rows</div>
      <div className="dialog-row">
        <label className="field inline"><span>Columns</span><input type="number" min={1} max={30} placeholder={String(hover.c)} value={cols} onChange={(e) => setCols(e.target.value)} /></label>
        <label className="field inline"><span>Rows</span><input type="number" min={1} max={100} placeholder={String(hover.r)} value={rows} onChange={(e) => setRows(e.target.value)} /></label>
        <label className="check"><input type="checkbox" checked={header} onChange={(e) => setHeader(e.target.checked)} />Header row</label>
      </div>
      <div className="dialog-actions">
        <span className="spacer" />
        <button onClick={onClose}>Cancel</button>
        <button className="primary" onClick={() => insert(+rows || hover.r, +cols || hover.c)}>Insert</button>
      </div>
    </Modal>
  )
}

const SYMBOLS: [string, string[]][] = [
  ['Common', ['©', '®', '™', '§', '¶', '†', '‡', '•', '…', '–', '—', '°', '′', '″', '№', '‰', '¦', '¿', '¡', '·']],
  ['Quotes', ['“', '”', '‘', '’', '«', '»', '‹', '›', '„', '‚']],
  ['Math', ['±', '×', '÷', '≠', '≈', '≤', '≥', '∞', '√', '∑', '∏', '∫', '∂', '∆', '∇', '∈', '∉', '∩', '∪', '⊂', '⊃', '∀', '∃', '¬', '∧', '∨', '½', '⅓', '¼', '¾', '¹', '²', '³', 'ⁿ']],
  ['Currency', ['€', '£', '¥', '¢', '₹', '₨', '₽', '₩', '₺', '₿', '$']],
  ['Arrows', ['←', '→', '↑', '↓', '↔', '↕', '⇐', '⇒', '⇔', '↵', '↻', '➜']],
  ['Greek', ['α', 'β', 'γ', 'δ', 'ε', 'θ', 'λ', 'μ', 'π', 'ρ', 'σ', 'τ', 'φ', 'ω', 'Γ', 'Δ', 'Θ', 'Λ', 'Π', 'Σ', 'Φ', 'Ω']],
  ['Shapes', ['✓', '✗', '☐', '☑', '★', '☆', '●', '○', '■', '□', '▲', '△', '◆', '◇', '♥', '♦', '♣', '♠', '☎', '✉', '✂', '☀', '☂', '☺']],
]

export function SymbolDialog({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const [recent, setRecent] = useState<string[]>(() => JSON.parse(localStorage.getItem('folio-symbols') || '[]'))
  const insert = (ch: string) => {
    editor.chain().focus().insertContent(ch).run()
    const next = [ch, ...recent.filter((r) => r !== ch)].slice(0, 16)
    setRecent(next)
    localStorage.setItem('folio-symbols', JSON.stringify(next))
  }
  return (
    <Modal title="Insert symbol" onClose={onClose} wide>
      <div className="symbols">
        {recent.length > 0 && <Group name="Recently used" chars={recent} onPick={insert} />}
        {SYMBOLS.map(([name, chars]) => <Group key={name} name={name} chars={chars} onPick={insert} />)}
      </div>
      <div className="dialog-actions">
        <span className="muted small">Click a symbol to insert it. The dialog stays open so you can add several.</span>
        <span className="spacer" />
        <button className="primary" onClick={onClose}>Done</button>
      </div>
    </Modal>
  )
}

function Group({ name, chars, onPick }: { name: string; chars: string[]; onPick: (c: string) => void }) {
  return (
    <div className="symbol-group">
      <div className="symbol-group-name">{name}</div>
      <div className="symbol-grid">
        {chars.map((c) => <button key={c} className="symbol" onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(c)}>{c}</button>)}
      </div>
    </div>
  )
}
