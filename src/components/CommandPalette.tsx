import { useEffect, useMemo, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { COMMANDS, matchCommands, type AppActions, type Command } from '../lib/commands'

export function CommandPalette({ editor, app, onClose, extra = [] }: { editor: Editor; app: AppActions; onClose: () => void; extra?: Command[] }) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)
  const available = useMemo(() => [...COMMANDS, ...extra].filter((c) => !c.when || c.when(editor)), [editor, extra])
  const results = useMemo(() => matchCommands(available, query), [available, query])

  useEffect(() => setIndex(0), [query])
  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [index])

  const run = (i: number) => {
    const c = results[i]
    if (!c) return
    onClose()
    // let the palette unmount and focus return before running
    requestAnimationFrame(() => c.run(editor, app))
  }

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="palette" role="dialog" aria-label="Command palette" onMouseDown={(e) => e.stopPropagation()}>
        <input
          autoFocus
          className="palette-input"
          placeholder="Type a command, like “table”, “export pdf” or “heading 2”"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((i) => Math.min(i + 1, results.length - 1)) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((i) => Math.max(i - 1, 0)) }
            else if (e.key === 'Enter') { e.preventDefault(); run(index) }
            else if (e.key === 'Escape') { e.preventDefault(); onClose(); editor.commands.focus() }
          }}
        />
        <div className="palette-list" ref={listRef}>
          {results.length === 0 && <div className="palette-empty">No command matches “{query}”.</div>}
          {results.map((c, i) => (
            <button
              key={c.id}
              className="palette-item"
              data-active={i === index}
              onMouseEnter={() => setIndex(i)}
              onClick={() => run(i)}
            >
              <span className="palette-group">{c.group}</span>
              <span className="palette-title">{c.title}</span>
              {c.shortcut && <kbd>{c.shortcut}</kbd>}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
