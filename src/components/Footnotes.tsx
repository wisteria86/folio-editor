import { useEffect, useRef } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'

/** The notes area under the page text. Each note is edited right here. */
export function Footnotes({ editor, focusPos, onFocused }: { editor: Editor; focusPos: number | null; onFocused: () => void }) {
  const notes = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const list: { pos: number; text: string }[] = []
      e.state.doc.descendants((n, pos) => { if (n.type.name === 'footnote') list.push({ pos, text: n.attrs.text }) })
      return list
    },
    equalityFn: (a, b) => !!b && JSON.stringify(a) === JSON.stringify(b),
  })
  const refs = useRef(new Map<number, HTMLTextAreaElement>())
  const known = useRef<number | null>(null)

  // A freshly inserted, empty note gets the cursor so you can type it straight away.
  useEffect(() => {
    const prev = known.current
    known.current = notes.length
    if (prev === null || notes.length <= prev) return
    const fresh = notes.find((n) => n.text === '')
    if (fresh) requestAnimationFrame(() => refs.current.get(fresh.pos)?.focus())
  }, [notes])

  useEffect(() => {
    if (focusPos == null) return
    const el = refs.current.get(focusPos)
    if (el) { el.focus(); el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); onFocused() }
  }, [focusPos, notes, onFocused])

  if (!notes.length) return null
  const update = (pos: number, text: string) => {
    const node = editor.state.doc.nodeAt(pos)
    if (!node || node.type.name !== 'footnote') return
    editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, text }))
  }
  return (
    <section className="footnotes" aria-label="Footnotes">
      {notes.map((n, i) => (
        <div key={n.pos} className="footnote-row">
          <button className="footnote-num" title="Go to reference" onClick={() => editor.chain().focus().setNodeSelection(n.pos).scrollIntoView().run()}>{i + 1}</button>
          <textarea
            ref={(el) => { if (el) refs.current.set(n.pos, el); else refs.current.delete(n.pos) }}
            rows={1}
            value={n.text}
            placeholder="Type the footnote…"
            onChange={(e) => update(n.pos, e.target.value)}
            onInput={(e) => { const t = e.currentTarget; t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px' }}
            onKeyDown={(e) => {
              if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) {
                e.preventDefault()
                editor.chain().focus().setTextSelection(n.pos + 1).run()
              }
            }}
          />
        </div>
      ))}
    </section>
  )
}
