import { useEditorState, type Editor } from '@tiptap/react'
import { FONT_FAMILIES } from '../lib/extensions'
import type { PageSetup } from '../lib/page'

const STYLES = [
  { id: 'h1', label: 'Heading 1', run: (e: Editor) => e.chain().focus().setHeading({ level: 1 }).run(), active: (e: Editor) => e.isActive('heading', { level: 1 }) },
  { id: 'h2', label: 'Heading 2', run: (e: Editor) => e.chain().focus().setHeading({ level: 2 }).run(), active: (e: Editor) => e.isActive('heading', { level: 2 }) },
  { id: 'h3', label: 'Heading 3', run: (e: Editor) => e.chain().focus().setHeading({ level: 3 }).run(), active: (e: Editor) => e.isActive('heading', { level: 3 }) },
  { id: 'p', label: 'Body', run: (e: Editor) => e.chain().focus().setParagraph().run(), active: (e: Editor) => e.isActive('paragraph') && !e.isActive('blockquote') },
  { id: 'quote', label: 'Quote', run: (e: Editor) => e.chain().focus().toggleBlockquote().run(), active: (e: Editor) => e.isActive('blockquote') },
  { id: 'code', label: 'Code', run: (e: Editor) => e.chain().focus().toggleCodeBlock().run(), active: (e: Editor) => e.isActive('codeBlock') },
]

const ALIGNS = [
  { v: 'left', label: 'Left' }, { v: 'center', label: 'Center' }, { v: 'right', label: 'Right' }, { v: 'justify', label: 'Justify' },
] as const

export function Inspector({ editor, page, onPage, pasteKeeps, onPasteKeeps }: {
  editor: Editor
  page: PageSetup
  onPage: (p: PageSetup) => void
  pasteKeeps: boolean
  onPasteKeeps: (v: boolean) => void
}) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      styles: STYLES.map((st) => st.active(e)),
      font: (e.getAttributes('textStyle').fontFamily as string) || '',
      align: (['left', 'center', 'right', 'justify'] as const).find((a) => e.isActive({ textAlign: a })) || 'left',
      inTable: e.isActive('table'),
    }),
  })

  return (
    <aside className="inspector" aria-label="Styles and page">
      <section>
        <div className="panel-title">Styles</div>
        <div className="chips">
          {STYLES.map((st, i) => (
            <button key={st.id} className={`chip chip-${st.id} ${s.styles[i] ? 'on' : ''}`} onClick={() => st.run(editor)}>{st.label}</button>
          ))}
        </div>
      </section>

      <section>
        <div className="panel-title">Text</div>
        <label className="field">
          <span>Font</span>
          <select value={s.font} onChange={(e) => e.target.value
            ? editor.chain().focus().setFontFamily(e.target.value).run()
            : editor.chain().focus().unsetFontFamily().run()}>
            {FONT_FAMILIES.map((f) => <option key={f.label} value={f.value}>{f.label}</option>)}
          </select>
        </label>
        <div className="seg" role="group" aria-label="Alignment">
          {ALIGNS.map((a) => (
            <button key={a.v} className={s.align === a.v ? 'on' : ''} onClick={() => editor.chain().focus().setTextAlign(a.v).run()}>{a.label}</button>
          ))}
        </div>
        <label className="field">
          <span>Line spacing</span>
          <select defaultValue="" onChange={(e) => {
            const v = e.target.value
            if (v) editor.chain().focus().setLineHeight(v).run()
            else editor.chain().focus().unsetLineHeight().run()
          }}>
            <option value="">Default</option>
            <option value="1">1.0</option>
            <option value="1.15">1.15</option>
            <option value="1.5">1.5</option>
            <option value="2">2.0</option>
          </select>
        </label>
      </section>

      {s.inTable && (
        <section>
          <div className="panel-title">Table</div>
          <div className="btn-grid">
            <button onClick={() => editor.chain().focus().addRowAfter().run()}>+ Row</button>
            <button onClick={() => editor.chain().focus().addColumnAfter().run()}>+ Column</button>
            <button onClick={() => editor.chain().focus().deleteRow().run()}>− Row</button>
            <button onClick={() => editor.chain().focus().deleteColumn().run()}>− Column</button>
            <button onClick={() => editor.chain().focus().mergeOrSplit().run()}>Merge / split</button>
            <button onClick={() => editor.chain().focus().toggleHeaderRow().run()}>Header row</button>
          </div>
          <button className="danger-link" onClick={() => editor.chain().focus().deleteTable().run()}>Delete table</button>
        </section>
      )}

      <section>
        <div className="panel-title">Page</div>
        <div className="seg" role="group" aria-label="Paper size">
          {(['A4', 'Letter'] as const).map((sz) => (
            <button key={sz} className={page.size === sz ? 'on' : ''} onClick={() => onPage({ ...page, size: sz })}>{sz}</button>
          ))}
        </div>
        <div className="seg" role="group" aria-label="Orientation">
          <button className={!page.landscape ? 'on' : ''} onClick={() => onPage({ ...page, landscape: false })}>Portrait</button>
          <button className={page.landscape ? 'on' : ''} onClick={() => onPage({ ...page, landscape: true })}>Landscape</button>
        </div>
        <label className="field">
          <span>Margins</span>
          <select value={String(page.marginCm)} onChange={(e) => onPage({ ...page, marginCm: +e.target.value })}>
            {[1.27, 1.9, 2, 2.5, 2.54, 3].concat([1.27, 1.9, 2, 2.5, 2.54, 3].includes(page.marginCm) ? [] : [page.marginCm])
              .map((m) => <option key={m} value={m}>{m} cm</option>)}
          </select>
        </label>
      </section>

      <section>
        <div className="panel-title">Paste</div>
        <label className="check">
          <input type="checkbox" checked={pasteKeeps} onChange={(e) => onPasteKeeps(e.target.checked)} />
          <span>Keep source formatting</span>
        </label>
        <p className="muted small">Off: pasted text takes this document's fonts and colours.</p>
      </section>
    </aside>
  )
}
