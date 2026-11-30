import { useEffect, useRef, useState } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import { commentRanges, newId, type Comments, type CommentThread } from '../lib/formatting'

const when = (iso: string) => {
  const d = new Date(iso)
  const today = new Date().toDateString() === d.toDateString()
  return today ? d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export function CommentsPanel({ editor, comments, setComments, active, setActive, author, setAuthor }: {
  editor: Editor
  comments: Comments
  setComments: (fn: (c: Comments) => Comments) => void
  active: string | null
  setActive: (id: string | null) => void
  author: string
  setAuthor: (a: string) => void
}) {
  const [showResolved, setShowResolved] = useState(false)
  // Threads in the order they appear in the document; deleted text hides its thread.
  const order = useEditorState({
    editor,
    selector: ({ editor: e }) => [...commentRanges(e.state.doc).entries()].map(([id, r]) => ({ id, quote: r.quote, from: r.from })),
    equalityFn: (a, b) => !!b && JSON.stringify(a) === JSON.stringify(b),
  })
  const threads = order.filter((o) => comments[o.id]).map((o) => ({ ...o, thread: comments[o.id] }))
  const visible = threads.filter((t) => showResolved || !t.thread.resolved)
  const resolvedCount = threads.filter((t) => t.thread.resolved).length

  const update = (id: string, fn: (t: CommentThread) => CommentThread | null) =>
    setComments((all) => {
      const next = { ...all }
      const t = fn(all[id])
      if (t) next[id] = t
      else delete next[id]
      return next
    })
  const remove = (id: string) => {
    editor.commands.removeComment(id)
    update(id, () => null)
    setActive(null)
  }

  return (
    <div className="comments-panel">
      <div className="comments-head">
        <label className="author">
          <span>Your name</span>
          <input value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Your name" />
        </label>
        {resolvedCount > 0 && (
          <label className="check small"><input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} />Show resolved ({resolvedCount})</label>
        )}
      </div>
      {visible.length === 0 && (
        <p className="muted small empty-note">Select some text and press <kbd>Ctrl+Alt+M</kbd>, or use the comment button on the toolbar, to leave a note.</p>
      )}
      {visible.map(({ id, quote, from, thread }) => (
        <Thread
          key={id}
          thread={thread}
          quote={quote}
          active={active === id}
          onFocus={() => {
            setActive(id)
            editor.chain().setTextSelection(from).scrollIntoView().run()
          }}
          onChange={(t) => update(id, () => t)}
          onReply={(text) => update(id, (t) => ({ ...t, replies: [...t.replies, { id: newId('r'), author: author || 'Me', date: new Date().toISOString(), text }] }))}
          onResolve={() => { update(id, (t) => ({ ...t, resolved: !t.resolved })); setActive(null) }}
          onDelete={() => remove(id)}
        />
      ))}
    </div>
  )
}

function Thread({ thread, quote, active, onFocus, onChange, onReply, onResolve, onDelete }: {
  thread: CommentThread
  quote: string
  active: boolean
  onFocus: () => void
  onChange: (t: CommentThread) => void
  onReply: (text: string) => void
  onResolve: () => void
  onDelete: () => void
}) {
  const [reply, setReply] = useState('')
  const [editing, setEditing] = useState(!thread.text)
  const ref = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (active) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [active])
  useEffect(() => { if (editing) input.current?.focus() }, [editing])

  return (
    <div ref={ref} className={`thread ${active ? 'active' : ''} ${thread.resolved ? 'resolved' : ''}`} onMouseDown={(e) => { if ((e.target as HTMLElement).closest('button, textarea, input')) return; onFocus() }}>
      <div className="thread-quote">“{quote.length > 80 ? quote.slice(0, 80) + '…' : quote}”</div>
      <div className="comment">
        <div className="comment-meta"><strong>{thread.author}</strong><span>{when(thread.date)}</span></div>
        {editing ? (
          <textarea ref={input} className="comment-input" value={thread.text} placeholder="Write a comment…" rows={2}
            onChange={(e) => onChange({ ...thread, text: e.target.value })}
            onBlur={() => { if (!thread.text.trim()) onDelete(); else setEditing(false) }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); (e.target as HTMLTextAreaElement).blur() }
              if (e.key === 'Escape') { e.preventDefault(); (e.target as HTMLTextAreaElement).blur() }
            }} />
        ) : (
          <div className="comment-text" onDoubleClick={() => setEditing(true)}>{thread.text}</div>
        )}
      </div>
      {thread.replies.map((r) => (
        <div key={r.id} className="comment reply">
          <div className="comment-meta"><strong>{r.author}</strong><span>{when(r.date)}</span></div>
          <div className="comment-text">{r.text}</div>
        </div>
      ))}
      {active && !editing && (
        <div className="reply-box">
          <textarea rows={1} value={reply} placeholder="Reply…" onChange={(e) => setReply(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && reply.trim()) { e.preventDefault(); onReply(reply.trim()); setReply('') }
            }} />
        </div>
      )}
      <div className="thread-actions">
        <button onClick={onResolve}>{thread.resolved ? 'Reopen' : 'Resolve'}</button>
        {!editing && <button onClick={() => setEditing(true)}>Edit</button>}
        <button className="danger" onClick={onDelete}>Delete</button>
      </div>
    </div>
  )
}
