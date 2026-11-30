import { useEditorState, type Editor } from '@tiptap/react'

interface Heading { level: number; text: string; pos: number }

export function Outline({ editor }: { editor: Editor }) {
  const { headings, active } = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const list: Heading[] = []
      e.state.doc.descendants((node, pos) => {
        if (node.type.name === 'heading') list.push({ level: node.attrs.level, text: node.textContent, pos })
        return node.type.name !== 'heading' && node.type.name !== 'paragraph'
      })
      const at = e.state.selection.from
      let current = -1
      list.forEach((h, i) => { if (h.pos <= at) current = i })
      return { headings: list, active: current }
    },
    equalityFn: (a, b) => !!b && a.active === b.active && JSON.stringify(a.headings) === JSON.stringify(b.headings),
  })

  const go = (pos: number) => {
    editor.chain().focus().setTextSelection(pos + 1).run()
    const dom = editor.view.nodeDOM(pos) as HTMLElement | null
    dom?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <nav className="outline" aria-label="Document outline">
      <div className="panel-title">Outline</div>
      {headings.length === 0 && <p className="muted small">Headings you add appear here. Type <kbd>#</kbd> and a space to start one.</p>}
      {headings.map((h, i) => (
        <button
          key={`${h.pos}-${i}`}
          className={`outline-item level-${h.level} ${i === active ? 'active' : ''}`}
          onClick={() => go(h.pos)}
          title={h.text}
        >
          {h.text || <span className="muted">Untitled heading</span>}
        </button>
      ))}
    </nav>
  )
}
