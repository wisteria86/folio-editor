import { useEffect, useRef, useState } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import { isTracking } from '../lib/track'
import { FONT_FAMILIES, FONT_SIZES } from '../lib/extensions'
import { modKey } from '../lib/platform'
import type { AppActions } from '../lib/commands'

/** One quiet row of the formatting people reach for most. Hide it from View → Toolbar. */
export function Toolbar({ editor, app, painter, onPainter }: {
  editor: Editor
  app: AppActions
  painter: boolean
  onPainter: () => void
}) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const ts = e.getAttributes('textStyle')
      const level = ([1, 2, 3, 4] as const).find((l) => e.isActive('heading', { level: l }))
      return {
        block: level ? `h${level}` : e.isActive('codeBlock') ? 'code' : e.isActive('blockquote') ? 'quote' : 'p',
        font: (ts.fontFamily as string) || '',
        size: (ts.fontSize as string) || '',
        color: (ts.color as string) || '#1d1d1f',
        bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), strike: e.isActive('strike'),
        sup: e.isActive('superscript'), sub: e.isActive('subscript'),
        align: (['left', 'center', 'right', 'justify'] as const).find((a) => e.isActive({ textAlign: a })) || 'left',
        ul: e.isActive('bulletList'), ol: e.isActive('orderedList'), task: e.isActive('taskList'),
        canUndo: e.can().undo(), canRedo: e.can().redo(),
        tracking: isTracking(e.state),
      }
    },
  })
  const c = () => editor.chain().focus()

  return (
    <div className="toolbar" role="toolbar" aria-label="Formatting" onMouseDown={(e) => {
      const t = e.target as HTMLElement
      if (!['SELECT', 'INPUT', 'OPTION'].includes(t.tagName)) e.preventDefault()
    }}>
      <Btn title={`Undo (${modKey}+Z)`} disabled={!s.canUndo} onClick={() => c().undo().run()}>↶</Btn>
      <Btn title={`Redo (${modKey}+Shift+Z)`} disabled={!s.canRedo} onClick={() => c().redo().run()}>↷</Btn>
      <Btn title="Format painter: copy formatting, then select text to apply it" on={painter} onClick={onPainter}>🖌</Btn>
      <Sep />
      <select className="tb-select style" value={s.block} title="Style" onChange={(e) => {
        const v = e.target.value
        if (v === 'p') c().setParagraph().run()
        else if (v === 'quote') c().setParagraph().toggleBlockquote().run()
        else if (v === 'code') c().toggleCodeBlock().run()
        else c().setHeading({ level: +v[1] as 1 | 2 | 3 | 4 }).run()
      }}>
        <option value="p">Body text</option>
        <option value="h1">Heading 1</option>
        <option value="h2">Heading 2</option>
        <option value="h3">Heading 3</option>
        <option value="h4">Heading 4</option>
        <option value="quote">Quote</option>
        <option value="code">Code</option>
      </select>
      <select className="tb-select font" value={s.font} title="Font" onChange={(e) => e.target.value ? c().setFontFamily(e.target.value).run() : c().unsetFontFamily().run()}>
        {FONT_FAMILIES.map((f) => <option key={f.label} value={f.value} style={{ fontFamily: f.value || undefined }}>{f.label}</option>)}
      </select>
      <select className="tb-select size" value={s.size} title="Font size" onChange={(e) => e.target.value ? c().setFontSize(e.target.value).run() : c().unsetFontSize().run()}>
        <option value="">11</option>
        {FONT_SIZES.map((f) => <option key={f} value={f}>{f.replace('pt', '')}</option>)}
      </select>
      <span className="tb-optional">
        <Btn title="Smaller text" onClick={() => c().setFontSize(stepSize(s.size, -1)).run()}>A−</Btn>
        <Btn title="Larger text" onClick={() => c().setFontSize(stepSize(s.size, 1)).run()}>A+</Btn>
      </span>
      <Sep />
      <Btn title={`Bold (${modKey}+B)`} on={s.bold} onClick={() => c().toggleBold().run()}><b>B</b></Btn>
      <Btn title={`Italic (${modKey}+I)`} on={s.italic} onClick={() => c().toggleItalic().run()}><i>I</i></Btn>
      <Btn title={`Underline (${modKey}+U)`} on={s.underline} onClick={() => c().toggleUnderline().run()}><u>U</u></Btn>
      <Btn title="Strikethrough" on={s.strike} onClick={() => c().toggleStrike().run()}><s>S</s></Btn>
      <span className="tb-optional">
        <Btn title="Superscript" on={s.sup} onClick={() => c().toggleSuperscript().run()}>x²</Btn>
        <Btn title="Subscript" on={s.sub} onClick={() => c().toggleSubscript().run()}>x₂</Btn>
      </span>
      <ColorButton title="Text colour" value={s.color} label={<span className="a-color" style={{ borderColor: s.color }}>A</span>}
        onPick={(v) => (v ? c().setColor(v).run() : c().unsetColor().run())} palette={TEXT_COLORS} />
      <ColorButton title="Highlight" value="#fff59d" label={<span className="hl-icon">ab</span>}
        onPick={(v) => (v ? c().setHighlight({ color: v }).run() : c().unsetHighlight().run())} palette={HIGHLIGHT_COLORS} />
      <CaseMenu editor={editor} />
      <Btn title={`Clear formatting (${modKey}+\\)`} onClick={() => c().unsetAllMarks().run()}>⌫</Btn>
      <Sep />
      {(['left', 'center', 'right', 'justify'] as const).map((a) => (
        <Btn key={a} title={`Align ${a}`} on={s.align === a} onClick={() => c().setTextAlign(a).run()}><AlignIcon kind={a} /></Btn>
      ))}
      <Sep />
      <Btn title="Bulleted list" on={s.ul} onClick={() => c().toggleBulletList().run()}>•≡</Btn>
      <Btn title="Numbered list" on={s.ol} onClick={() => c().toggleOrderedList().run()}>1≡</Btn>
      <Btn title="Checklist" on={s.task} onClick={() => c().toggleTaskList().run()}>☑</Btn>
      <Btn title={`Decrease indent (${modKey}+Shift+M)`} onClick={() => c().outdentParagraph().run()}>⇤</Btn>
      <Btn title={`Increase indent (${modKey}+M)`} onClick={() => c().indentParagraph().run()}>⇥</Btn>
      <Sep />
      <Btn title="Insert table" onClick={app.insertTable}>▦</Btn>
      <Btn title="Insert image" onClick={app.insertImage}>🖼</Btn>
      <Btn title={`Insert link (${modKey}+L)`} onClick={app.insertLink}>🔗</Btn>
      <Btn title="Insert footnote" onClick={() => c().insertFootnote('').run()}>¹</Btn>
      <Btn title="Insert symbol" onClick={app.insertSymbol}>Ω</Btn>
      <Btn title="Insert equation (Alt+=)" onClick={() => app.insertEquation(false)}>∑</Btn>
      <Btn title={`Page break (${modKey}+Enter)`} onClick={() => c().setPageBreak().run()}>⤓</Btn>
      <Sep />
      <Btn title={`Comment (${modKey}+Alt+M)`} onClick={app.addComment}>💬</Btn>
      <Btn title={`Track changes (${modKey}+Shift+E)`} on={s.tracking} onClick={() => { c().setTrackChanges(!s.tracking).run(); if (!s.tracking) app.showChanges() }}>✎</Btn>
      <Btn title="Version history" onClick={app.showHistory}>🕘</Btn>
    </div>
  )
}

const TEXT_COLORS = ['#1d1d1f', '#595959', '#a6a6a6', '#c62828', '#ef6c00', '#f9a825', '#2e7d32', '#00838f', '#1565c0', '#283593', '#6a1b9a', '#ad1457']
const HIGHLIGHT_COLORS = ['#fff59d', '#ffe0b2', '#ffcdd2', '#f8bbd0', '#e1bee7', '#c5cae9', '#b3e5fc', '#b2dfdb', '#c8e6c9', '#eeeeee']

function stepSize(cur: string, dir: 1 | -1) {
  const pts = FONT_SIZES.map((f) => parseFloat(f))
  const now = cur ? parseFloat(cur) : 11
  const next = dir > 0 ? pts.find((p) => p > now) ?? pts.at(-1)! : [...pts].reverse().find((p) => p < now) ?? pts[0]
  return `${next}pt`
}

function Btn({ on, disabled, title, onClick, children }: { on?: boolean; disabled?: boolean; title: string; onClick: () => void; children: React.ReactNode }) {
  return <button className={`tb-btn ${on ? 'on' : ''}`} title={title} aria-label={title} aria-pressed={on} disabled={disabled} onClick={onClick}>{children}</button>
}
const Sep = () => <span className="tb-sep" />

function AlignIcon({ kind }: { kind: 'left' | 'center' | 'right' | 'justify' }) {
  const w = [14, 10, 14, 8]
  return (
    <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden>
      {w.map((len, i) => {
        const l = kind === 'justify' ? 14 : len
        const x = kind === 'left' || kind === 'justify' ? 1 : kind === 'right' ? 15 - l : (16 - l) / 2
        return <rect key={i} x={x} y={1 + i * 3.4} width={l} height="1.6" rx=".8" fill="currentColor" />
      })}
    </svg>
  )
}

function Popover({ open, onClose, children }: { open: boolean; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => { if (!ref.current?.parentElement?.contains(e.target as Node)) onClose() }
    window.addEventListener('mousedown', h)
    return () => window.removeEventListener('mousedown', h)
  }, [open, onClose])
  return open ? <div className="tb-pop" ref={ref}>{children}</div> : null
}

function ColorButton({ title, value, label, palette, onPick }: { title: string; value: string; label: React.ReactNode; palette: string[]; onPick: (v: string | null) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <span className="tb-wrap">
      <button className="tb-btn" title={title} aria-label={title} onClick={() => setOpen((v) => !v)}>{label}<span className="caret">▾</span></button>
      <Popover open={open} onClose={() => setOpen(false)}>
        <div className="color-grid">
          {palette.map((c) => (
            <button key={c} className="swatch-lg" style={{ background: c }} title={c} onClick={() => { onPick(c); setOpen(false) }} />
          ))}
        </div>
        <div className="color-row">
          <button onClick={() => { onPick(null); setOpen(false) }}>{title === 'Highlight' ? 'No highlight' : 'Automatic'}</button>
          <label className="custom-color">Custom… <input type="color" defaultValue={value.startsWith('#') ? value : '#1d1d1f'} onChange={(e) => onPick(e.target.value)} /></label>
        </div>
      </Popover>
    </span>
  )
}

function CaseMenu({ editor }: { editor: Editor }) {
  const [open, setOpen] = useState(false)
  const pick = (m: 'upper' | 'lower' | 'title' | 'sentence') => { editor.chain().focus().changeCase(m).run(); setOpen(false) }
  return (
    <span className="tb-wrap">
      <button className="tb-btn" title="Change case (Shift+F3 toggles)" aria-label="Change case" onClick={() => setOpen((v) => !v)}>Aa<span className="caret">▾</span></button>
      <Popover open={open} onClose={() => setOpen(false)}>
        <div className="pop-menu">
          <button onClick={() => pick('sentence')}>Sentence case.</button>
          <button onClick={() => pick('lower')}>lowercase</button>
          <button onClick={() => pick('upper')}>UPPERCASE</button>
          <button onClick={() => pick('title')}>Capitalize Each Word</button>
        </div>
      </Popover>
    </span>
  )
}
