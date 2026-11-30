import { BubbleMenu } from '@tiptap/react/menus'
import { useEditorState, type Editor } from '@tiptap/react'
import { FONT_SIZES } from '../lib/extensions'
import { modKey } from '../lib/platform'

const COLORS = ['#1d1d1f', '#c62828', '#ef6c00', '#2e7d32', '#1565c0', '#6a1b9a', '#757575']
const HIGHLIGHTS = ['#fff59d', '#c8e6c9', '#b3e5fc', '#f8bbd0', '#ffe0b2']

/** Appears over selected text. The everyday formatting, nothing else. */
export function BubbleToolbar({ editor, onLink, onComment }: { editor: Editor; onLink: () => void; onComment: () => void }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      strike: e.isActive('strike'),
      link: e.isActive('link'),
      h1: e.isActive('heading', { level: 1 }),
      h2: e.isActive('heading', { level: 2 }),
      h3: e.isActive('heading', { level: 3 }),
      size: (e.getAttributes('textStyle').fontSize as string) || '',
      color: (e.getAttributes('textStyle').color as string) || '',
    }),
  })

  const block = s.h1 ? 'h1' : s.h2 ? 'h2' : s.h3 ? 'h3' : 'p'

  return (
    <BubbleMenu
      editor={editor}
      options={{ placement: 'top', offset: 8 }}
      shouldShow={({ editor: e, state }) =>
        !state.selection.empty && !e.isActive('image') && !e.isActive('pageBreak') && e.isEditable}
    >
      <div className="bubble" onMouseDown={(e) => { if ((e.target as HTMLElement).tagName !== 'SELECT') e.preventDefault() }}>
        <select
          className="bubble-select"
          value={block}
          title="Text style"
          onChange={(e) => {
            const v = e.target.value
            if (v === 'p') editor.chain().focus().setParagraph().run()
            else editor.chain().focus().setHeading({ level: +v[1] as 1 | 2 | 3 }).run()
          }}
        >
          <option value="p">Body</option>
          <option value="h1">Heading 1</option>
          <option value="h2">Heading 2</option>
          <option value="h3">Heading 3</option>
        </select>
        <select
          className="bubble-select narrow"
          value={s.size}
          title="Size"
          onChange={(e) => e.target.value
            ? editor.chain().focus().setFontSize(e.target.value).run()
            : editor.chain().focus().unsetFontSize().run()}
        >
          <option value="">Size</option>
          {FONT_SIZES.map((f) => <option key={f} value={f}>{f.replace('pt', '')}</option>)}
        </select>
        <span className="bubble-sep" />
        <button className={s.bold ? 'on' : ''} title={`Bold (${modKey}+B)`} onClick={() => editor.chain().focus().toggleBold().run()}><b>B</b></button>
        <button className={s.italic ? 'on' : ''} title={`Italic (${modKey}+I)`} onClick={() => editor.chain().focus().toggleItalic().run()}><i>I</i></button>
        <button className={s.underline ? 'on' : ''} title={`Underline (${modKey}+U)`} onClick={() => editor.chain().focus().toggleUnderline().run()}><u>U</u></button>
        <button className={s.strike ? 'on' : ''} title="Strikethrough" onClick={() => editor.chain().focus().toggleStrike().run()}><s>S</s></button>
        <span className="bubble-sep" />
        <div className="swatches" title="Text colour">
          {COLORS.map((c) => (
            <button key={c} className={`swatch ${s.color === c ? 'on' : ''}`} style={{ background: c }} aria-label={`Text colour ${c}`}
              onClick={() => c === COLORS[0] ? editor.chain().focus().unsetColor().run() : editor.chain().focus().setColor(c).run()} />
          ))}
        </div>
        <div className="swatches" title="Highlight">
          {HIGHLIGHTS.map((c) => (
            <button key={c} className="swatch hl" style={{ background: c }} aria-label={`Highlight ${c}`}
              onClick={() => editor.chain().focus().toggleHighlight({ color: c }).run()} />
          ))}
        </div>
        <span className="bubble-sep" />
        <button className={s.link ? 'on' : ''} title={`Link (${modKey}+L)`} onClick={onLink}>Link</button>
        <button title={`Comment (${modKey}+Alt+M)`} onClick={onComment}>Comment</button>
        <button title="Clear formatting" onClick={() => editor.chain().focus().unsetAllMarks().run()}>Clear</button>
      </div>
    </BubbleMenu>
  )
}
