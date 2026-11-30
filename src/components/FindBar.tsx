import { useEffect, useMemo, useState } from 'react'
import type { Editor } from '@tiptap/react'

interface Hit { from: number; to: number }

function findAll(editor: Editor, query: string, caseSensitive: boolean, regex: boolean): Hit[] {
  if (!query) return []
  let re: RegExp
  try {
    re = new RegExp(regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), caseSensitive ? 'g' : 'gi')
  } catch { return [] }
  const hits: Hit[] = []
  editor.state.doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    // Map text offsets to document positions within this block.
    let text = ''
    const map: number[] = []
    node.forEach((child, offset) => {
      if (child.isText) {
        for (let i = 0; i < child.text!.length; i++) map.push(pos + 1 + offset + i)
        text += child.text
      } else { map.push(-1); text += '￼' }
    })
    re.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(text))) {
      if (!m[0].length) { re.lastIndex++; continue }
      const from = map[m.index], last = map[m.index + m[0].length - 1]
      if (from >= 0 && last >= 0) hits.push({ from, to: last + 1 })
    }
    return false
  })
  return hits
}

export function FindBar({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [replace, setReplace] = useState('')
  const [caseSensitive, setCase] = useState(false)
  const [regex, setRegex] = useState(false)
  const [index, setIndex] = useState(0)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    const bump = () => setVersion((v) => v + 1)
    editor.on('update', bump)
    return () => { editor.off('update', bump) }
  }, [editor])

  const hits = useMemo(() => findAll(editor, query, caseSensitive, regex), [editor, query, caseSensitive, regex, version])

  const select = (i: number) => {
    const h = hits[i]
    if (!h) return
    setIndex(i)
    editor.chain().setTextSelection(h).scrollIntoView().run()
  }
  useEffect(() => { if (hits.length) select(Math.min(index, hits.length - 1)) }, [query, caseSensitive, regex]) // eslint-disable-line

  const replaceOne = () => {
    const h = hits[index]
    if (!h) return
    editor.chain().focus().insertContentAt(h, replace).run()
  }
  const replaceAll = () => {
    if (!hits.length) return
    const tr = editor.state.tr
    for (const h of [...hits].reverse()) {
      if (replace) tr.insertText(replace, h.from, h.to)
      else tr.delete(h.from, h.to)
    }
    editor.view.dispatch(tr)
  }

  return (
    <div className="findbar" role="search">
      <input autoFocus placeholder="Find" value={query} onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); select(e.shiftKey ? (index - 1 + hits.length) % hits.length : (index + 1) % hits.length) }
          if (e.key === 'Escape') { onClose(); editor.commands.focus() }
        }} />
      <span className="find-count">{query ? `${hits.length ? index + 1 : 0} of ${hits.length}` : ''}</span>
      <button onClick={() => select((index - 1 + hits.length) % hits.length)} disabled={!hits.length} title="Previous (Shift+Enter)">↑</button>
      <button onClick={() => select((index + 1) % hits.length)} disabled={!hits.length} title="Next (Enter)">↓</button>
      <input placeholder="Replace with" value={replace} onChange={(e) => setReplace(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape') { onClose(); editor.commands.focus() } }} />
      <button onClick={replaceOne} disabled={!hits.length}>Replace</button>
      <button onClick={replaceAll} disabled={!hits.length}>All</button>
      <label className="check small"><input type="checkbox" checked={caseSensitive} onChange={(e) => setCase(e.target.checked)} />Aa</label>
      <label className="check small" title="Regular expression"><input type="checkbox" checked={regex} onChange={(e) => setRegex(e.target.checked)} />.*</label>
      <button className="close" onClick={() => { onClose(); editor.commands.focus() }} aria-label="Close find">✕</button>
    </div>
  )
}
