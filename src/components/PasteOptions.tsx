// A small "Paste options" button that appears after each paste, like Word's, so you can switch
// between keeping the source formatting, matching this document, or pasting text only.
import { useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { ClipboardPaste, Brush, Type, ChevronDown } from 'lucide-react'
import { repasteAs, type PasteRecord } from '../lib/extensions'
import type { PasteMode } from '../lib/pasteNormalize'

const SOURCE_LABEL: Record<string, string> = { word: 'Word', gdocs: 'Google Docs', libreoffice: 'LibreOffice', folio: 'Folio', web: 'the web' }

export function PasteOptions({ editor }: { editor: Editor }) {
  const [rec, setRec] = useState<PasteRecord | null>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const [open, setOpen] = useState(false)
  const busy = useRef(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onPaste = (e: Event) => {
      const r = (e as CustomEvent<PasteRecord>).detail
      setRec(r)
      setOpen(false)
      requestAnimationFrame(() => {
        try {
          const c = editor.view.coordsAtPos(Math.min(r.to, editor.state.doc.content.size))
          setPos({ left: Math.min(c.right + 6, window.innerWidth - 60), top: c.bottom + 4 })
        } catch { setPos(null) }
      })
    }
    window.addEventListener('folio:pasted', onPaste)
    return () => window.removeEventListener('folio:pasted', onPaste)
  }, [editor])

  useEffect(() => {
    if (!rec) return
    const hide = () => { if (!busy.current) { setRec(null); setOpen(false) } }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') hide(); else if (!(e.ctrlKey || e.metaKey) && e.key.length === 1) hide() }
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) hide() }
    const canvas = document.querySelector('.canvas')
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onDown)
    canvas?.addEventListener('scroll', hide)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('mousedown', onDown); canvas?.removeEventListener('scroll', hide) }
  }, [rec])

  if (!rec || !pos) return null
  const use = (mode: PasteMode) => {
    busy.current = true
    repasteAs(editor as never, mode)
    busy.current = false
    setOpen(false)
  }
  const options: [PasteMode, string, React.ReactNode][] = [
    ['keep', 'Keep source formatting', <ClipboardPaste key="k" />],
    ['match', 'Match this document', <Brush key="m" />],
    ['text', 'Text only', <Type key="t" />],
  ]
  return (
    <div className="paste-options" ref={ref} style={{ left: pos.left, top: pos.top }} onMouseDown={(e) => e.preventDefault()}>
      <button className="paste-chip" title="Paste options" aria-expanded={open} onClick={() => setOpen((v) => !v)}><ClipboardPaste /><ChevronDown className="caret" /></button>
      {open && (
        <div className="paste-menu" role="menu">
          <div className="rb-menu-label">Pasted from {SOURCE_LABEL[rec.source] || 'another app'}</div>
          {options.map(([m, label, icon]) => (
            <button key={m} role="menuitemradio" aria-checked={rec.mode === m} className={`rb-item ${rec.mode === m ? 'on' : ''}`} onClick={() => use(m)}>
              <span className="rb-item-ico">{icon}</span><span className="rb-item-text">{label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
