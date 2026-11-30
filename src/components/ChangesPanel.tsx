import { useEditorState, type Editor } from '@tiptap/react'
import { TextSelection } from '@tiptap/pm/state'
import { isTracking, listChanges } from '../lib/track'

const when = (iso: string) => {
  if (!iso) return ''
  const d = new Date(iso)
  const today = new Date().toDateString() === d.toDateString()
  return today ? d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

const clip = (s: string, n = 120) => (s.length > n ? s.slice(0, n) + '…' : s)

export function ChangesPanel({ editor, author, setAuthor }: { editor: Editor; author: string; setAuthor: (a: string) => void }) {
  const { changes, tracking } = useEditorState({
    editor,
    selector: ({ editor: e }) => ({ changes: listChanges(e.state.doc), tracking: isTracking(e.state) }),
    equalityFn: (a, b) => !!b && a.tracking === b.tracking && JSON.stringify(a.changes) === JSON.stringify(b.changes),
  })

  const jump = (from: number) => {
    const { state, view } = editor
    view.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(Math.min(from + 1, state.doc.content.size)))).scrollIntoView())
    view.focus()
  }

  return (
    <div className="comments-panel changes-panel">
      <div className="comments-head">
        <label className="author">
          <span>Your name</span>
          <input value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Your name" />
        </label>
        <label className="switch">
          <input type="checkbox" checked={tracking} onChange={(e) => editor.chain().focus().setTrackChanges(e.target.checked).run()} />
          <span>Track my changes</span>
          <kbd>Ctrl+Shift+E</kbd>
        </label>
        {changes.length > 0 && (
          <div className="changes-all">
            <button onClick={() => editor.chain().focus().acceptAllChanges().run()}>Accept all</button>
            <button onClick={() => editor.chain().focus().rejectAllChanges().run()}>Reject all</button>
          </div>
        )}
      </div>
      {changes.length === 0 && (
        <p className="muted small empty-note">
          {tracking
            ? 'Your edits will show up here as you make them, ready to accept or reject.'
            : 'Turn on “Track my changes” to suggest edits: new text is underlined and deleted text is struck through instead of disappearing.'}
        </p>
      )}
      {changes.map((c) => (
        <div key={c.id} className="thread change" onClick={() => jump(c.from)}>
          <div className="comment-meta"><strong>{c.author || 'Someone'}</strong><span>{when(c.date)}</span></div>
          <div className="change-body">
            {c.deleted && <div><span className="change-kind">Deleted</span> <del className="tc-del">{clip(c.deleted)}</del></div>}
            {c.inserted && <div><span className="change-kind">{c.deleted ? 'Replaced with' : 'Inserted'}</span> <ins className="tc-ins">{clip(c.inserted)}</ins></div>}
          </div>
          <div className="thread-actions">
            <button onClick={(e) => { e.stopPropagation(); editor.chain().focus().acceptChange(c.id).run() }}>✓ Accept</button>
            <button onClick={(e) => { e.stopPropagation(); editor.chain().focus().rejectChange(c.id).run() }}>✕ Reject</button>
          </div>
        </div>
      ))}
    </div>
  )
}
