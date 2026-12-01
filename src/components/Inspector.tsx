import { useEditorState, type Editor } from '@tiptap/react'
import { FONT_FAMILIES } from '../lib/extensions'
import type { HFAlign, PageSetup } from '../lib/page'

const STYLES = [
  { id: 'h1', label: 'Heading 1', run: (e: Editor) => e.chain().focus().setHeading({ level: 1 }).run(), active: (e: Editor) => e.isActive('heading', { level: 1 }) },
  { id: 'h2', label: 'Heading 2', run: (e: Editor) => e.chain().focus().setHeading({ level: 2 }).run(), active: (e: Editor) => e.isActive('heading', { level: 2 }) },
  { id: 'h3', label: 'Heading 3', run: (e: Editor) => e.chain().focus().setHeading({ level: 3 }).run(), active: (e: Editor) => e.isActive('heading', { level: 3 }) },
  { id: 'p', label: 'Normal', run: (e: Editor) => e.chain().focus().setParagraph().run(), active: (e: Editor) => e.isActive('paragraph') && !e.isActive('blockquote') && !e.isActive('listItem') },
  { id: 'quote', label: 'Quote', run: (e: Editor) => e.chain().focus().toggleBlockquote().run(), active: (e: Editor) => e.isActive('blockquote') },
  { id: 'code', label: 'Code', run: (e: Editor) => e.chain().focus().toggleCodeBlock().run(), active: (e: Editor) => e.isActive('codeBlock') },
]

const CELL_COLORS = ['', '#f2f2f2', '#d9d9d9', '#fde9d9', '#fff2cc', '#e2efda', '#ddebf7', '#e4dfec', '#1f3864', '#c00000']

function paraAttrs(e: Editor) {
  const p = e.isActive('heading') ? e.getAttributes('heading') : e.getAttributes('paragraph')
  return {
    indent: (p.indent as number) || 0,
    firstLine: (p.firstLine as number) || 0,
    spaceBefore: p.spaceBefore as number | null,
    spaceAfter: p.spaceAfter as number | null,
    lineHeight: (p.lineHeight as string) || '',
  }
}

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
      para: paraAttrs(e),
      inTable: e.isActive('table'),
      table: e.getAttributes('table'),
      cell: e.isActive('tableHeader') ? e.getAttributes('tableHeader') : e.getAttributes('tableCell'),
      image: e.isActive('image') ? e.getAttributes('image') : null,
      ol: e.isActive('orderedList') ? e.getAttributes('orderedList') : null,
      ul: e.isActive('bulletList') ? e.getAttributes('bulletList') : null,
    }),
  })
  const c = () => editor.chain().focus()
  const setPara = (f: Record<string, unknown>) => c().setParagraphFormat(f).run()

  return (
    <aside className="inspector" aria-label="Formatting panel">
      {s.image && (
        <section>
          <div className="panel-title">Image</div>
          <div className="seg" role="group" aria-label="Image position">
            {(['left', 'center', 'right'] as const).map((a) => (
              <button key={a} className={(s.image!.align || 'left') === a ? 'on' : ''} onClick={() => c().updateAttributes('image', { align: a }).run()}>{a[0].toUpperCase() + a.slice(1)}</button>
            ))}
          </div>
          <label className="field">
            <span>Width</span>
            <input type="number" min={40} max={1200} value={s.image.width ? Math.round(+s.image.width) : ''} placeholder="auto"
              onChange={(e) => c().updateAttributes('image', { width: e.target.value ? +e.target.value : null, height: null }).run()} />
          </label>
          <label className="field">
            <span>Alt text</span>
            <input value={(s.image.alt as string) || ''} placeholder="Describe the image" onChange={(e) => c().updateAttributes('image', { alt: e.target.value }).run()} />
          </label>
          <button className="link-btn" onClick={() => c().updateAttributes('image', { width: null, height: null }).run()}>Reset size</button>
          <p className="muted small">Drag a corner of the image to resize it.</p>
        </section>
      )}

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
          <select value={s.font} onChange={(e) => e.target.value ? c().setFontFamily(e.target.value).run() : c().unsetFontFamily().run()}>
            {FONT_FAMILIES.map((f) => <option key={f.label} value={f.value}>{f.label}</option>)}
          </select>
        </label>
        <div className="seg" role="group" aria-label="Alignment">
          {(['left', 'center', 'right', 'justify'] as const).map((a) => (
            <button key={a} className={s.align === a ? 'on' : ''} onClick={() => c().setTextAlign(a).run()}>{a[0].toUpperCase() + a.slice(1)}</button>
          ))}
        </div>
      </section>

      <section>
        <div className="panel-title">Paragraph</div>
        <label className="field">
          <span>Line spacing</span>
          <select value={s.para.lineHeight} onChange={(e) => setPara({ lineHeight: e.target.value || null })}>
            <option value="">Default</option>
            <option value="1">1.0</option>
            <option value="1.15">1.15</option>
            <option value="1.5">1.5</option>
            <option value="2">2.0</option>
            <option value="2.5">2.5</option>
            <option value="3">3.0</option>
          </select>
        </label>
        <label className="field">
          <span>Space before</span>
          <Num value={s.para.spaceBefore} unit="pt" step={6} onChange={(v) => setPara({ spaceBefore: v })} />
        </label>
        <label className="field">
          <span>Space after</span>
          <Num value={s.para.spaceAfter} unit="pt" step={6} onChange={(v) => setPara({ spaceAfter: v })} />
        </label>
        <label className="field">
          <span>Left indent</span>
          <Num value={s.para.indent || null} unit="cm" step={0.5} onChange={(v) => setPara({ indent: v || null })} />
        </label>
        <label className="field">
          <span>Special</span>
          <select value={s.para.firstLine > 0 ? 'first' : s.para.firstLine < 0 ? 'hanging' : ''} onChange={(e) => {
            const v = e.target.value
            setPara({ firstLine: v === 'first' ? 1.27 : v === 'hanging' ? -1.27 : null, ...(v === 'hanging' && !s.para.indent ? { indent: 1.27 } : {}) })
          }}>
            <option value="">None</option>
            <option value="first">First line 1.27 cm</option>
            <option value="hanging">Hanging 1.27 cm</option>
          </select>
        </label>
      </section>

      {(s.ol || s.ul) && (
        <section>
          <div className="panel-title">List</div>
          {s.ol && (
            <label className="field">
              <span>Numbering</span>
              <select value={(s.ol.type as string) || '1'} onChange={(e) => c().updateAttributes('orderedList', { type: e.target.value === '1' ? null : e.target.value }).run()}>
                <option value="1">1, 2, 3</option>
                <option value="a">a, b, c</option>
                <option value="A">A, B, C</option>
                <option value="i">i, ii, iii</option>
                <option value="I">I, II, III</option>
              </select>
            </label>
          )}
          {s.ol && (
            <label className="field">
              <span>Start at</span>
              <input type="number" min={0} value={(s.ol.start as number) ?? 1} onChange={(e) => c().updateAttributes('orderedList', { start: +e.target.value || 1 }).run()} />
            </label>
          )}
          {s.ul && (
            <div className="seg" role="group" aria-label="Bullet style">
              {([['disc', '●'], ['circle', '○'], ['square', '■']] as const).map(([v, ch]) => (
                <button key={v} className={(s.ul!.bulletStyle || 'disc') === v ? 'on' : ''} onClick={() => c().updateAttributes('bulletList', { bulletStyle: v === 'disc' ? null : v }).run()}>{ch}</button>
              ))}
            </div>
          )}
        </section>
      )}

      {s.inTable && (
        <section>
          <div className="panel-title">Table</div>
          <div className="btn-grid">
            <button onClick={() => c().addRowBefore().run()}>Row above</button>
            <button onClick={() => c().addRowAfter().run()}>Row below</button>
            <button onClick={() => c().addColumnBefore().run()}>Column left</button>
            <button onClick={() => c().addColumnAfter().run()}>Column right</button>
            <button onClick={() => c().deleteRow().run()}>Delete row</button>
            <button onClick={() => c().deleteColumn().run()}>Delete column</button>
            <button onClick={() => c().mergeCells().run()}>Merge cells</button>
            <button onClick={() => c().splitCell().run()}>Split cell</button>
            <button onClick={() => c().toggleHeaderRow().run()}>Header row</button>
            <button onClick={() => c().toggleHeaderColumn().run()}>Header column</button>
          </div>
          <div className="sub-label">Cell shading</div>
          <div className="cell-colors">
            {CELL_COLORS.map((col) => (
              <button key={col || 'none'} className={`swatch-lg ${(s.cell.background || '') === col ? 'on' : ''} ${col ? '' : 'none'}`}
                style={{ background: col || undefined }} title={col || 'No shading'}
                onClick={() => c().setCellAttribute2('background', col || null).run()} />
            ))}
            <input type="color" title="Custom shading" value={(s.cell.background as string) || '#ffffff'} onChange={(e) => c().setCellAttribute2('background', e.target.value).run()} />
          </div>
          <div className="sub-label">Vertical alignment</div>
          <div className="seg" role="group" aria-label="Vertical alignment">
            {([['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']] as const).map(([v, l]) => (
              <button key={v} className={(s.cell.verticalAlign || 'top') === v ? 'on' : ''} onClick={() => c().setCellAttribute2('verticalAlign', v === 'top' ? null : v).run()}>{l}</button>
            ))}
          </div>
          <div className="sub-label">Borders</div>
          <div className="seg" role="group" aria-label="Table borders">
            {([['all', 'All'], ['outer', 'Outside'], ['horizontal', 'Rows'], ['none', 'None']] as const).map(([v, l]) => (
              <button key={v} className={(s.table.borders || 'all') === v ? 'on' : ''} onClick={() => c().updateAttributes('table', { borders: v }).run()}>{l}</button>
            ))}
          </div>
          <button className="danger-link" onClick={() => c().deleteTable().run()}>Delete table</button>
        </section>
      )}

      <section>
        <div className="panel-title">Page</div>
        <div className="seg" role="group" aria-label="Paper size">
          {(['A4', 'Letter', 'Legal'] as const).map((sz) => (
            <button key={sz} className={page.size === sz ? 'on' : ''} onClick={() => onPage({ ...page, size: sz })}>{sz}</button>
          ))}
        </div>
        <div className="seg" role="group" aria-label="Orientation">
          <button className={!page.landscape ? 'on' : ''} onClick={() => onPage({ ...page, landscape: false })}>Portrait</button>
          <button className={page.landscape ? 'on' : ''} onClick={() => onPage({ ...page, landscape: true })}>Landscape</button>
        </div>
        <label className="field">
          <span>Margins</span>
          <select value={String(page.marginCm)} onChange={(e) => onPage({ ...page, marginCm: +e.target.value, margins: undefined })}>
            {[1.27, 1.9, 2, 2.5, 2.54, 3].concat([1.27, 1.9, 2, 2.5, 2.54, 3].includes(page.marginCm) ? [] : [page.marginCm])
              .map((m) => <option key={m} value={m}>{m} cm</option>)}
          </select>
        </label>
      </section>

      <section>
        <div className="panel-title">Header and footer</div>
        <HF label="Header" value={page.header} onChange={(header) => onPage({ ...page, header })} />
        <HF label="Footer" value={page.footer} onChange={(footer) => onPage({ ...page, footer })} />
        <div className="token-row">
          {page.footer.text ? null : <button className="link-btn" onClick={() => onPage({ ...page, footer: { text: 'Page {page} of {pages}', align: 'center' } })}>Add page numbers</button>}
        </div>
        <label className="check">
          <input type="checkbox" checked={page.differentFirst} onChange={(e) => onPage({ ...page, differentFirst: e.target.checked })} />
          <span>Hide on first page</span>
        </label>
        <p className="muted small">Use {'{page}'}, {'{pages}'}, {'{title}'} and {'{date}'} in the text.</p>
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

function Num({ value, unit, step, onChange }: { value: number | null; unit: string; step: number; onChange: (v: number | null) => void }) {
  return (
    <span className="num">
      <input type="number" step={step} min={0} value={value ?? ''} placeholder="auto" onChange={(e) => onChange(e.target.value === '' ? null : +e.target.value)} />
      <span className="unit">{unit}</span>
    </span>
  )
}

function HF({ label, value, onChange }: { label: string; value: { text: string; align: HFAlign }; onChange: (v: { text: string; align: HFAlign }) => void }) {
  return (
    <div className="hf">
      <input className="hf-input" placeholder={label} value={value.text} onChange={(e) => onChange({ ...value, text: e.target.value })} />
      <div className="seg small-seg" role="group" aria-label={`${label} alignment`}>
        {(['left', 'center', 'right'] as const).map((a) => (
          <button key={a} className={value.align === a ? 'on' : ''} onClick={() => onChange({ ...value, align: a })} title={`Align ${a}`}>{a[0].toUpperCase()}</button>
        ))}
      </div>
    </div>
  )
}
