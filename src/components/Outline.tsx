import { useState } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import type { Node as PMNode } from '@tiptap/pm/model'
import { ChevronDown, ChevronUp, GripVertical, X } from 'lucide-react'

interface Heading { level: number; text: string; pos: number; top: boolean }

/** The range of a section: its heading and everything up to the next heading of the same or a higher level. */
export function sectionRange(doc: PMNode, pos: number): { from: number; to: number } | null {
  const h = doc.nodeAt(pos)
  if (!h || h.type.name !== 'heading') return null
  const level = h.attrs.level as number
  let to = doc.content.size
  let found = false
  doc.forEach((node, offset) => {
    if (found || offset <= pos) return
    if (node.type.name === 'heading' && (node.attrs.level as number) <= level) { to = offset; found = true }
  })
  return { from: pos, to }
}

/** Moves the section starting at `pos` so it starts at `target` (a top-level position). */
export function moveSection(editor: Editor, pos: number, target: number) {
  const { state } = editor
  const r = sectionRange(state.doc, pos)
  if (!r || (target >= r.from && target <= r.to)) return false
  const slice = state.doc.slice(r.from, r.to)
  const tr = state.tr.delete(r.from, r.to)
  const at = tr.mapping.map(target, target > r.from ? -1 : 1)
  tr.insert(at, slice.content)
  editor.view.dispatch(tr.scrollIntoView())
  return true
}

export function Outline({ editor, onClose }: { editor: Editor; onClose?: () => void }) {
  const { headings, active } = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const list: Heading[] = []
      e.state.doc.descendants((node, pos, parent) => {
        if (node.type.name === 'heading') list.push({ level: node.attrs.level, text: node.textContent, pos, top: parent === e.state.doc })
        return node.type.name !== 'heading' && node.type.name !== 'paragraph'
      })
      const at = e.state.selection.from
      let current = -1
      list.forEach((h, i) => { if (h.pos <= at) current = i })
      return { headings: list, active: current }
    },
    equalityFn: (a, b) => !!b && a.active === b.active && JSON.stringify(a.headings) === JSON.stringify(b.headings),
  })
  const [drag, setDrag] = useState<number | null>(null)
  const [over, setOver] = useState<{ i: number; after: boolean } | null>(null)

  const go = (pos: number) => {
    editor.chain().focus().setTextSelection(pos + 1).run()
    const dom = editor.view.nodeDOM(pos) as HTMLElement | null
    dom?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  // Up and down move a section past its neighbour of the same level.
  const step = (i: number, dir: -1 | 1) => {
    const h = headings[i]
    const doc = editor.state.doc
    if (dir < 0) {
      for (let j = i - 1; j >= 0; j--) {
        if (headings[j].level < h.level) return
        if (headings[j].level === h.level && headings[j].top) { moveSection(editor, h.pos, headings[j].pos); return }
      }
    } else {
      for (let j = i + 1; j < headings.length; j++) {
        if (headings[j].level < h.level) return
        if (headings[j].level === h.level && headings[j].top) { const r = sectionRange(doc, headings[j].pos); if (r) moveSection(editor, h.pos, r.to); return }
      }
    }
  }

  const drop = (i: number, after: boolean) => {
    if (drag == null) return
    const src = headings[drag]
    const dst = headings[i]
    let target = dst.pos
    if (after) { const r = sectionRange(editor.state.doc, dst.pos); target = r ? r.to : dst.pos }
    if (src.top && dst.top) moveSection(editor, src.pos, target)
    setDrag(null); setOver(null)
  }

  return (
    <nav className="outline" aria-label="Document outline">
      <div className="pane-head">
        <span>Outline</span>
        {onClose && <button className="pane-close" title="Close the outline" aria-label="Close the outline" onClick={onClose}><X /></button>}
      </div>
      {headings.length === 0 && <p className="pane-empty">Headings you add appear here. Type <kbd>#</kbd> and a space to start one.</p>}
      {headings.length > 1 && <p className="pane-hint">Drag a heading to move its whole section.</p>}
      {headings.map((h, i) => (
        <div
          key={`${h.pos}-${i}`}
          className={`outline-row level-${h.level} ${i === active ? 'active' : ''} ${drag === i ? 'dragging' : ''} ${over?.i === i ? (over.after ? 'drop-after' : 'drop-before') : ''}`}
          draggable={h.top}
          onDragStart={(e) => { setDrag(i); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-folio-section', String(i)) }}
          onDragEnd={() => { setDrag(null); setOver(null) }}
          onDragOver={(e) => { if (drag == null) return; e.preventDefault(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setOver({ i, after: e.clientY > r.top + r.height / 2 }) }}
          onDragLeave={() => setOver(null)}
          onDrop={(e) => { e.preventDefault(); if (over) drop(i, over.after) }}
        >
          {h.top && <GripVertical className="grip" aria-hidden />}
          <button className={`outline-item level-${h.level} ${i === active ? 'active' : ''}`} onClick={() => go(h.pos)} title={h.text}>
            {h.text || <span className="muted">Untitled heading</span>}
          </button>
          {h.top && (
            <span className="outline-move">
              <button title="Move section up" aria-label="Move section up" onClick={() => step(i, -1)}><ChevronUp /></button>
              <button title="Move section down" aria-label="Move section down" onClick={() => step(i, 1)}><ChevronDown /></button>
            </span>
          )}
        </div>
      ))}
    </nav>
  )
}
