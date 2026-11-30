import { forwardRef, useEffect, useImperativeHandle, useMemo, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { COMMANDS, matchCommands, type AppActions } from '../lib/commands'

export interface SlashState { query: string; from: number; to: number; x: number; y: number }
export interface SlashHandle { onKey(e: KeyboardEvent): boolean }

const SLASH = COMMANDS.filter((c) => c.slash)

/** The "/" menu: type / at the start of an empty line to insert a block. */
export const SlashMenu = forwardRef<SlashHandle, { editor: Editor; app: AppActions; state: SlashState; onClose: () => void }>(
  function SlashMenu({ editor, app, state, onClose }, ref) {
    const items = useMemo(() => matchCommands(SLASH, state.query), [state.query])
    const [index, setIndex] = useState(0)
    useEffect(() => setIndex(0), [state.query])

    const choose = (i: number) => {
      const c = items[i]
      if (!c) return
      editor.chain().focus().deleteRange({ from: state.from, to: state.to }).run()
      onClose()
      c.run(editor, app)
    }

    useImperativeHandle(ref, () => ({
      onKey(e) {
        if (e.key === 'ArrowDown') { setIndex((i) => (i + 1) % Math.max(items.length, 1)); return true }
        if (e.key === 'ArrowUp') { setIndex((i) => (i - 1 + items.length) % Math.max(items.length, 1)); return true }
        if (e.key === 'Enter' || e.key === 'Tab') { if (!items.length) return false; choose(index); return true }
        if (e.key === 'Escape') { onClose(); return true }
        return false
      },
    }))

    if (!items.length) return null
    return (
      <div className="slash-menu" style={{ left: state.x, top: state.y }} onMouseDown={(e) => e.preventDefault()}>
        {items.map((c, i) => (
          <button key={c.id} className="slash-item" data-active={i === index} onMouseEnter={() => setIndex(i)} onClick={() => choose(i)}>
            <span>{c.title}</span>
            {c.shortcut && <kbd>{c.shortcut}</kbd>}
          </button>
        ))}
      </div>
    )
  },
)
