import { useMemo, useState } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { CheckCheck, CircleCheck, Wand2 } from 'lucide-react'
import { checkDocument, fixAll, fixOne, KIND_LABELS, type Issue, type IssueKind } from '../lib/checker'

const ORDER: IssueKind[] = ['structure', 'consistency', 'mistake', 'spacing', 'accessibility']

export function CheckPanel({ editor, toast }: { editor: Editor; toast: (m: string) => void }) {
  const doc = useEditorState({ editor, selector: ({ editor: e }) => e.state.doc })
  const issues = useMemo(() => checkDocument(doc), [doc])
  const [ignored, setIgnored] = useState<Set<string>>(new Set())
  const key = (i: Issue) => `${i.title}|${i.detail}`
  const shown = issues.filter((i) => !ignored.has(key(i)))
  const fixable = shown.filter((i) => i.fix).length

  const jump = (i: Issue) => {
    const { state, view } = editor
    const node = state.doc.nodeAt(i.from)
    const sel = node && !node.isText && (node.isAtom || node.type.name === 'image' || node.type.name === 'table')
      ? (node.type.name === 'table' ? TextSelection.near(state.doc.resolve(i.from + 1)) : NodeSelection.create(state.doc, i.from))
      : TextSelection.create(state.doc, Math.min(i.from + (node && !node.isText && node.isTextblock ? 1 : 0), state.doc.content.size), Math.min(i.to - (node && node.isTextblock ? 1 : 0), state.doc.content.size))
    view.dispatch(state.tr.setSelection(sel).scrollIntoView())
    view.focus()
  }

  return (
    <div className="comments-panel check-panel">
      <div className="check-head">
        {shown.length === 0 ? (
          <div className="check-clean"><CircleCheck /><div><strong>All clear</strong><span>No formatting problems found.</span></div></div>
        ) : (
          <>
            <div className="check-count"><strong>{shown.length}</strong> {shown.length === 1 ? 'thing' : 'things'} to look at</div>
            {fixable > 0 && (
              <button className="primary check-fixall" onClick={() => { const n = fixAll(editor); toast(`Fixed ${n} ${n === 1 ? 'thing' : 'things'}.`) }}>
                <Wand2 />Fix all {fixable}
              </button>
            )}
          </>
        )}
      </div>
      {ORDER.map((kind) => {
        const list = shown.filter((i) => i.kind === kind)
        if (!list.length) return null
        return (
          <section key={kind} className="check-group">
            <div className="check-group-title">{KIND_LABELS[kind]} <span>{list.length}</span></div>
            {list.map((i) => (
              <div key={i.id} className="check-item" onClick={() => jump(i)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') jump(i) }}>
                <div className="check-title">{i.title}</div>
                <div className="check-detail">{i.detail}</div>
                <div className="check-actions">
                  {i.fix && <button onClick={(e) => { e.stopPropagation(); fixOne(editor, i) }}><CheckCheck />{i.fixLabel || 'Fix'}</button>}
                  <button className="quiet" onClick={(e) => { e.stopPropagation(); setIgnored(new Set([...ignored, key(i)])) }}>Ignore</button>
                </div>
              </div>
            ))}
          </section>
        )
      })}
    </div>
  )
}
