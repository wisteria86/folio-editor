// Word-style dialogs: Font, Paragraph, Style (create and modify), Manage styles,
// Page setup (margins, paper, header and footer, page background), Video and audio,
// Bookmark and Cross-reference.
import { useEffect, useMemo, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { Modal } from './Dialogs'
import { ColorButton } from './ColorPicker'
import { MORE_FONTS, systemFonts, type UnderlineVariant, type TextEffect } from '../lib/textfx'
import { allStyles, loadMyStyles, saveMyStyles, newStyleId, styleCss, BUILT_IN_STYLES, type StyleDef, type StyleSheet } from '../lib/styles'
import { MARGIN_PRESETS, PAGE_MM, marginsOf, type PageSetup, type PaperSize, type HFAlign } from '../lib/page'
import { embedUrl, referenceTargets, type MediaAttrs } from '../lib/blocks'

// ---------------------------------------------------------------------------
// Font list shared by the ribbon and dialogs: common fonts plus the ones installed here.

let fontCache: string[] | null = null
export function useFonts() {
  const [fonts, setFonts] = useState<{ label: string; value: string }[]>(() => withSystem(fontCache))
  useEffect(() => {
    if (fontCache) return
    void systemFonts().then((list) => { fontCache = list; setFonts(withSystem(list)) })
  }, [])
  return fonts
}
function withSystem(sys: string[] | null) {
  const out = [...MORE_FONTS]
  const have = new Set(out.map((f) => f.label))
  for (const f of sys || []) if (!have.has(f)) { out.push({ label: f, value: /\s/.test(f) ? `"${f}"` : f }); have.add(f) }
  return out.sort((a, b) => a.label.localeCompare(b.label))
}
export const fontLabel = (v: string) => v.split(',')[0].replace(/["']/g, '').trim()

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="fd-row"><span>{label}</span>{children}</label>
}

function Num({ value, onChange, step = 1, min, max, unit }: { value: number | null | undefined; onChange: (v: number | null) => void; step?: number; min?: number; max?: number; unit?: string }) {
  return (
    <span className="fd-num">
      <input type="number" value={value ?? ''} step={step} min={min} max={max} onChange={(e) => onChange(e.target.value === '' ? null : +e.target.value)} />
      {unit && <em>{unit}</em>}
    </span>
  )
}

function Tabs<T extends string>({ tabs, value, onChange }: { tabs: [T, string][]; value: T; onChange: (t: T) => void }) {
  return (
    <div className="fd-tabs" role="tablist">
      {tabs.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={value === id} className={value === id ? 'on' : ''} onClick={() => onChange(id)}>{label}</button>)}
    </div>
  )
}

function Actions({ onClose, onOk, okLabel = 'OK', children }: { onClose: () => void; onOk: () => void; okLabel?: string; children?: React.ReactNode }) {
  return (
    <div className="dialog-actions">
      {children}
      <span className="spacer" />
      <button type="button" onClick={onClose}>Cancel</button>
      <button type="button" className="primary" onClick={onOk}>{okLabel}</button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Font dialog

interface FontState {
  font: string; size: string; color: string | null; highlight: string | null; shading: string | null
  bold: boolean; italic: boolean; underline: UnderlineVariant | 'none'; underlineColor: string | null
  strike: 'none' | 'single' | 'double'; script: 'none' | 'super' | 'sub'
  smallCaps: boolean; allCaps: boolean; hidden: boolean; effect: TextEffect | ''
  letterSpacing: number | null; textScale: number | null; baselineShift: number | null
}

function readFont(e: Editor): FontState {
  const ts = e.getAttributes('textStyle')
  const ul = e.getAttributes('underline')
  const st = e.getAttributes('strike')
  return {
    font: (ts.fontFamily as string) || '', size: ((ts.fontSize as string) || '').replace('pt', ''), color: (ts.color as string) || null,
    highlight: (e.getAttributes('highlight').color as string) || null, shading: (ts.shading as string) || null,
    bold: e.isActive('bold'), italic: e.isActive('italic'),
    underline: e.isActive('underline') ? ((ul.variant as UnderlineVariant) || 'single') : 'none', underlineColor: (ul.color as string) || null,
    strike: e.isActive('strike') ? (st.double ? 'double' : 'single') : 'none',
    script: e.isActive('superscript') ? 'super' : e.isActive('subscript') ? 'sub' : 'none',
    smallCaps: !!ts.smallCaps, allCaps: !!ts.allCaps, hidden: !!ts.hidden, effect: (ts.effect as TextEffect) || '',
    letterSpacing: (ts.letterSpacing as number) ?? null, textScale: (ts.textScale as number) ?? null, baselineShift: (ts.baselineShift as number) ?? null,
  }
}

export function FontDialog({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const [s, setS] = useState<FontState>(() => readFont(editor))
  const [tab, setTab] = useState<'font' | 'advanced'>('font')
  const fonts = useFonts()
  const set = <K extends keyof FontState>(k: K, v: FontState[K]) => setS((p) => ({ ...p, [k]: v }))

  const apply = () => {
    let c = editor.chain().focus()
    c = s.font ? c.setFontFamily(s.font) : c.unsetFontFamily()
    c = s.size ? c.setFontSize(`${parseFloat(s.size)}pt`) : c.unsetFontSize()
    c = s.color ? c.setColor(s.color) : c.unsetColor()
    c = s.highlight ? c.setHighlight({ color: s.highlight }) : c.unsetHighlight()
    c = s.bold ? c.setBold() : c.unsetBold()
    c = s.italic ? c.setItalic() : c.unsetItalic()
    c = c.setUnderlineStyle(s.underline === 'none' ? null : s.underline, s.underlineColor)
    c = s.strike === 'none' ? c.unsetStrike() : c.setMark('strike', { double: s.strike === 'double' ? true : null })
    c = c.unsetSuperscript().unsetSubscript()
    if (s.script === 'super') c = c.setSuperscript()
    if (s.script === 'sub') c = c.setSubscript()
    c = c.setTextAttr('smallCaps', s.smallCaps ? 'true' : null).setTextAttr('allCaps', s.allCaps ? 'true' : null).setTextAttr('hidden', s.hidden ? 'true' : null)
      .setTextAttr('effect', s.effect || null).setTextAttr('shading', s.shading)
      .setTextAttr('letterSpacing', s.letterSpacing || null).setTextAttr('textScale', s.textScale && s.textScale !== 100 ? s.textScale : null)
      .setTextAttr('baselineShift', s.baselineShift || null)
    c.run()
    onClose()
  }

  const preview: React.CSSProperties = {
    fontFamily: s.font || undefined, fontSize: s.size ? `${s.size}pt` : undefined, color: s.color || undefined,
    background: s.highlight || s.shading || undefined, fontWeight: s.bold ? 700 : 400, fontStyle: s.italic ? 'italic' : 'normal',
    textDecorationLine: [s.underline !== 'none' && 'underline', s.strike !== 'none' && 'line-through'].filter(Boolean).join(' ') || 'none',
    textDecorationStyle: s.underline === 'none' ? (s.strike === 'double' ? 'double' : undefined) : (s.underline === 'thick' || s.underline === 'single' ? 'solid' : s.underline),
    textDecorationThickness: s.underline === 'thick' ? '3px' : undefined, textDecorationColor: s.underlineColor || undefined,
    fontVariant: s.smallCaps ? 'small-caps' : undefined, textTransform: s.allCaps ? 'uppercase' : undefined,
    letterSpacing: s.letterSpacing ? `${s.letterSpacing}pt` : undefined, opacity: s.hidden ? 0.4 : 1,
    textShadow: s.effect === 'shadow' ? '1px 1px 2px rgba(0,0,0,.35)' : s.effect === 'glow' ? '0 0 4px rgba(47,111,222,.8)' : s.effect === 'emboss' ? '-1px -1px 0 #fff, 1px 1px 0 rgba(0,0,0,.35)' : s.effect === 'engrave' ? '1px 1px 0 #fff, -1px -1px 0 rgba(0,0,0,.35)' : undefined,
    WebkitTextStroke: s.effect === 'outline' ? '0.7px currentColor' : undefined,
    verticalAlign: s.script === 'super' ? 'super' : s.script === 'sub' ? 'sub' : undefined,
  }
  const sample = editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, ' ').slice(0, 40) || 'The quick brown fox'

  return (
    <Modal title="Font" onClose={onClose} wide>
      <Tabs tabs={[['font', 'Font'], ['advanced', 'Advanced']]} value={tab} onChange={setTab} />
      {tab === 'font' ? (
        <div className="fd-grid">
          <Row label="Font">
            <input list="fd-fonts" value={fontLabel(s.font)} placeholder="Default (Calibri)" onChange={(e) => { const f = fonts.find((x) => x.label === e.target.value); set('font', f ? f.value : e.target.value ? (/\s/.test(e.target.value) ? `"${e.target.value}"` : e.target.value) : '') }} />
            <datalist id="fd-fonts">{fonts.map((f) => <option key={f.label} value={f.label} />)}</datalist>
          </Row>
          <Row label="Size">
            <input list="fd-sizes" value={s.size} placeholder="11" onChange={(e) => set('size', e.target.value.replace(/[^\d.]/g, ''))} />
            <datalist id="fd-sizes">{[8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 60, 72, 96].map((n) => <option key={n} value={n} />)}</datalist>
          </Row>
          <Row label="Style">
            <select value={`${s.bold ? 'b' : ''}${s.italic ? 'i' : ''}`} onChange={(e) => setS((p) => ({ ...p, bold: e.target.value.includes('b'), italic: e.target.value.includes('i') }))}>
              <option value="">Regular</option><option value="i">Italic</option><option value="b">Bold</option><option value="bi">Bold Italic</option>
            </select>
          </Row>
          <Row label="Font colour"><ColorButton title="Font colour" icon={<b>A</b>} value={s.color} onPick={(c) => set('color', c)} /></Row>
          <Row label="Underline">
            <select value={s.underline} onChange={(e) => set('underline', e.target.value as FontState['underline'])}>
              <option value="none">(none)</option><option value="single">Single</option><option value="double">Double</option><option value="thick">Thick</option>
              <option value="dotted">Dotted</option><option value="dashed">Dashed</option><option value="wavy">Wave</option>
            </select>
          </Row>
          <Row label="Underline colour"><ColorButton title="Underline colour" icon={<u>U</u>} value={s.underlineColor} onPick={(c) => set('underlineColor', c)} /></Row>
          <Row label="Highlight"><ColorButton title="Highlight" icon={<span>ab</span>} highlight noneLabel="No highlight" value={s.highlight} onPick={(c) => set('highlight', c)} /></Row>
          <Row label="Shading"><ColorButton title="Shading" icon={<span>▒</span>} noneLabel="No colour" value={s.shading} onPick={(c) => set('shading', c)} /></Row>
          <fieldset className="fd-effects">
            <legend>Effects</legend>
            <label><input type="checkbox" checked={s.strike === 'single'} onChange={(e) => set('strike', e.target.checked ? 'single' : 'none')} /> Strikethrough</label>
            <label><input type="checkbox" checked={s.strike === 'double'} onChange={(e) => set('strike', e.target.checked ? 'double' : 'none')} /> Double strikethrough</label>
            <label><input type="checkbox" checked={s.script === 'super'} onChange={(e) => set('script', e.target.checked ? 'super' : 'none')} /> Superscript</label>
            <label><input type="checkbox" checked={s.script === 'sub'} onChange={(e) => set('script', e.target.checked ? 'sub' : 'none')} /> Subscript</label>
            <label><input type="checkbox" checked={s.smallCaps} onChange={(e) => set('smallCaps', e.target.checked)} /> Small caps</label>
            <label><input type="checkbox" checked={s.allCaps} onChange={(e) => set('allCaps', e.target.checked)} /> All caps</label>
            <label><input type="checkbox" checked={s.hidden} onChange={(e) => set('hidden', e.target.checked)} /> Hidden</label>
            <label>Text effect
              <select value={s.effect} onChange={(e) => set('effect', e.target.value as TextEffect | '')}>
                <option value="">None</option><option value="shadow">Shadow</option><option value="outline">Outline</option><option value="emboss">Emboss</option><option value="engrave">Engrave</option><option value="glow">Glow</option>
              </select>
            </label>
          </fieldset>
        </div>
      ) : (
        <div className="fd-grid">
          <Row label="Scale"><Num value={s.textScale ?? 100} onChange={(v) => set('textScale', v)} step={10} min={33} max={300} unit="%" /></Row>
          <Row label="Spacing (expanded / condensed)"><Num value={s.letterSpacing} onChange={(v) => set('letterSpacing', v)} step={0.5} unit="pt" /></Row>
          <Row label="Position (raised / lowered)"><Num value={s.baselineShift} onChange={(v) => set('baselineShift', v)} step={1} unit="pt" /></Row>
          <p className="muted small">Negative spacing condenses the letters; a negative position lowers the text.</p>
        </div>
      )}
      <div className="fd-preview"><span style={preview}>{sample}</span></div>
      <Actions onClose={onClose} onOk={apply} />
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Paragraph dialog

export function ParagraphDialog({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const a = editor.state.selection.$from.parent.attrs as Record<string, unknown>
  const [tab, setTab] = useState<'indents' | 'breaks' | 'borders'>('indents')
  const [align, setAlign] = useState((a.textAlign as string) || 'left')
  const [indent, setIndent] = useState<number | null>((a.indent as number) || 0)
  const [right, setRight] = useState<number | null>((a.rightIndent as number) || 0)
  const fl = (a.firstLine as number) || 0
  const [special, setSpecial] = useState<'none' | 'first' | 'hanging'>(fl > 0 ? 'first' : fl < 0 ? 'hanging' : 'none')
  const [by, setBy] = useState<number | null>(Math.abs(fl) || 1.27)
  const [before, setBefore] = useState<number | null>((a.spaceBefore as number) ?? null)
  const [after, setAfter] = useState<number | null>((a.spaceAfter as number) ?? null)
  const [line, setLine] = useState((a.lineHeight as string) || '')
  const [keepNext, setKeepNext] = useState(!!a.keepNext)
  const [keepLines, setKeepLines] = useState(!!a.keepLines)
  const [breakBefore, setBreakBefore] = useState(!!a.pageBreakBefore)
  const [border, setBorder] = useState((a.border as string) || '')
  const [bStyle, setBStyle] = useState((a.borderStyle as string) || 'solid')
  const [bWidth, setBWidth] = useState<number | null>((a.borderWidth as number) || 1)
  const [bColor, setBColor] = useState<string | null>((a.borderColor as string) || null)
  const [shading, setShading] = useState<string | null>((a.shading as string) || null)

  const apply = () => {
    editor.chain().focus().setParagraphFormat({
      indent: indent || 0, rightIndent: right || null,
      firstLine: special === 'none' ? 0 : special === 'first' ? by || 0 : -(by || 0),
      spaceBefore: before ?? undefined, spaceAfter: after ?? undefined, lineHeight: line || undefined,
      keepNext: keepNext || null, keepLines: keepLines || null, pageBreakBefore: breakBefore || null,
      border: border || null, borderStyle: border ? bStyle : null, borderWidth: border ? bWidth : null, borderColor: border ? bColor : null,
      shading,
    }).setTextAlign(align).run()
    onClose()
  }

  return (
    <Modal title="Paragraph" onClose={onClose} wide>
      <Tabs tabs={[['indents', 'Indents and spacing'], ['breaks', 'Line and page breaks'], ['borders', 'Borders and shading']]} value={tab} onChange={setTab} />
      {tab === 'indents' && (
        <div className="fd-grid">
          <Row label="Alignment">
            <select value={align} onChange={(e) => setAlign(e.target.value)}>
              <option value="left">Left</option><option value="center">Centered</option><option value="right">Right</option><option value="justify">Justified</option>
            </select>
          </Row>
          <span />
          <Row label="Indent left"><Num value={indent} onChange={setIndent} step={0.25} unit="cm" /></Row>
          <Row label="Indent right"><Num value={right} onChange={setRight} step={0.25} unit="cm" /></Row>
          <Row label="Special">
            <select value={special} onChange={(e) => setSpecial(e.target.value as typeof special)}>
              <option value="none">(none)</option><option value="first">First line</option><option value="hanging">Hanging</option>
            </select>
          </Row>
          <Row label="By"><Num value={special === 'none' ? null : by} onChange={setBy} step={0.25} unit="cm" /></Row>
          <Row label="Spacing before"><Num value={before} onChange={setBefore} step={6} min={0} unit="pt" /></Row>
          <Row label="Spacing after"><Num value={after} onChange={setAfter} step={6} min={0} unit="pt" /></Row>
          <Row label="Line spacing">
            <select value={line} onChange={(e) => setLine(e.target.value)}>
              <option value="">Default</option><option value="1">Single</option><option value="1.15">1.15</option><option value="1.5">1.5 lines</option>
              <option value="2">Double</option><option value="2.5">2.5</option><option value="3">Triple</option>
            </select>
          </Row>
          <Row label="Or a multiple"><Num value={line ? +line : null} onChange={(v) => setLine(v ? String(v) : '')} step={0.05} min={0.5} /></Row>
        </div>
      )}
      {tab === 'breaks' && (
        <div className="fd-checks">
          <label><input type="checkbox" checked={keepNext} onChange={(e) => setKeepNext(e.target.checked)} /> Keep with next</label>
          <label><input type="checkbox" checked={keepLines} onChange={(e) => setKeepLines(e.target.checked)} /> Keep lines together</label>
          <label><input type="checkbox" checked={breakBefore} onChange={(e) => setBreakBefore(e.target.checked)} /> Page break before</label>
          <p className="muted small">These apply when printing, exporting to PDF and in Word.</p>
        </div>
      )}
      {tab === 'borders' && (
        <div className="fd-grid">
          <Row label="Border">
            <select value={border} onChange={(e) => setBorder(e.target.value)}>
              <option value="">None</option><option value="box">Box</option><option value="top">Top</option><option value="bottom">Bottom</option>
              <option value="left">Left</option><option value="right">Right</option><option value="topbottom">Top and bottom</option>
            </select>
          </Row>
          <Row label="Style">
            <select value={bStyle} onChange={(e) => setBStyle(e.target.value)}>
              <option value="solid">Solid</option><option value="double">Double</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option>
            </select>
          </Row>
          <Row label="Width"><Num value={bWidth} onChange={setBWidth} step={0.5} min={0.5} max={8} unit="px" /></Row>
          <Row label="Colour"><ColorButton title="Border colour" icon={<span>▭</span>} value={bColor} onPick={setBColor} /></Row>
          <Row label="Shading"><ColorButton title="Shading" icon={<span>▒</span>} noneLabel="No colour" value={shading} onPick={setShading} /></Row>
        </div>
      )}
      <div className="fd-preview para">
        <p style={{
          textAlign: align as React.CSSProperties['textAlign'], marginLeft: `${indent || 0}cm`, marginRight: `${right || 0}cm`,
          textIndent: special === 'none' ? 0 : `${special === 'first' ? by : -(by || 0)}cm`, lineHeight: line || undefined, background: shading || undefined,
          ...(border ? Object.fromEntries((border === 'box' ? ['Top', 'Right', 'Bottom', 'Left'] : border === 'topbottom' ? ['Top', 'Bottom'] : [border[0].toUpperCase() + border.slice(1)]).map((x) => [`border${x}`, `${bWidth || 1}px ${bStyle} ${bColor || '#7f7f7f'}`])) : {}),
          padding: border || shading ? '2pt 4pt' : 0,
        }}>A sample paragraph shows how your settings will look. Indents, spacing, alignment, borders and shading all appear here before you apply them.</p>
      </div>
      <Actions onClose={onClose} onOk={apply} />
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Styles: apply, create from selection, modify, manage

export function applyStyle(editor: Editor, s: StyleDef) {
  const c = editor.chain().focus()
  const custom = !(s.builtIn && (s.id === 'normal' || /^h[1-4]$/.test(s.id)))
  if (s.block === 'paragraph') c.setParagraph()
  else c.setHeading({ level: +s.block[1] as 1 | 2 | 3 | 4 })
  c.setParagraphFormat({ styleId: custom ? s.id : null }).run()
}

/** A style seeded from the formatting at the cursor. */
export function styleFromSelection(editor: Editor, name: string): StyleDef {
  const ts = editor.getAttributes('textStyle')
  const p = editor.state.selection.$from.parent
  const a = p.attrs as Record<string, unknown>
  const s: StyleDef = { id: newStyleId(name), name, block: p.type.name === 'heading' ? (`h${a.level}` as StyleDef['block']) : 'paragraph' }
  if (ts.fontFamily) s.font = ts.fontFamily as string
  if (ts.fontSize) s.size = parseFloat(ts.fontSize as string)
  if (ts.color) s.color = ts.color as string
  if (editor.isActive('bold')) s.bold = true
  if (editor.isActive('italic')) s.italic = true
  if (editor.isActive('underline')) s.underline = true
  if (ts.allCaps) s.allCaps = true
  if (ts.smallCaps) s.smallCaps = true
  if (ts.letterSpacing) s.letterSpacing = ts.letterSpacing as number
  if (a.textAlign && a.textAlign !== 'left') s.align = a.textAlign as StyleDef['align']
  if (a.spaceBefore != null) s.spaceBefore = a.spaceBefore as number
  if (a.spaceAfter != null) s.spaceAfter = a.spaceAfter as number
  if (a.lineHeight) s.lineHeight = +(a.lineHeight as string)
  if (a.indent) s.indent = a.indent as number
  if (a.firstLine) s.firstLine = a.firstLine as number
  if (a.shading) s.shading = a.shading as string
  if (a.border) { s.border = a.border as StyleDef['border']; s.borderColor = (a.borderColor as string) || undefined }
  return s
}

export function StyleDialog({ initial, isNew, onSave, onClose, fonts }: {
  initial: StyleDef; isNew: boolean; fonts: { label: string; value: string }[]
  onSave: (s: StyleDef, everywhere: boolean) => void; onClose: () => void
}) {
  const [s, setS] = useState<StyleDef>(initial)
  const [everywhere, setEverywhere] = useState(isNew || loadMyStyles().some((m) => m.id === initial.id))
  const set = <K extends keyof StyleDef>(k: K, v: StyleDef[K] | null | undefined) => setS((p) => { const n = { ...p }; if (v == null || v === '' || (v as unknown) === false) delete n[k]; else n[k] = v as StyleDef[K]; return n })
  return (
    <Modal title={isNew ? 'Create a style' : `Modify style: ${initial.name}`} onClose={onClose} wide>
      <div className="fd-grid">
        <Row label="Name"><input value={s.name} disabled={s.builtIn} onChange={(e) => setS({ ...s, name: e.target.value })} autoFocus /></Row>
        <Row label="Style type">
          <select value={s.block} disabled={s.builtIn} onChange={(e) => setS({ ...s, block: e.target.value as StyleDef['block'] })}>
            <option value="paragraph">Paragraph</option><option value="h1">Heading 1 (in the outline)</option><option value="h2">Heading 2</option><option value="h3">Heading 3</option><option value="h4">Heading 4</option>
          </select>
        </Row>
        <Row label="Font">
          <select value={s.font || ''} onChange={(e) => set('font', e.target.value)}>
            <option value="">(inherit)</option>
            {fonts.map((f) => <option key={f.label} value={f.value}>{f.label}</option>)}
          </select>
        </Row>
        <Row label="Size"><Num value={s.size} onChange={(v) => set('size', v)} step={1} min={4} unit="pt" /></Row>
        <Row label="Colour"><ColorButton title="Text colour" icon={<b>A</b>} value={s.color} onPick={(c) => set('color', c)} /></Row>
        <Row label="Highlight"><ColorButton title="Highlight" icon={<span>ab</span>} highlight noneLabel="No highlight" value={s.highlight} onPick={(c) => set('highlight', c)} /></Row>
        <div className="fd-toggles">
          <button type="button" className={s.bold ? 'on' : ''} onClick={() => set('bold', !s.bold)}><b>B</b></button>
          <button type="button" className={s.italic ? 'on' : ''} onClick={() => set('italic', !s.italic)}><i>I</i></button>
          <button type="button" className={s.underline ? 'on' : ''} onClick={() => set('underline', !s.underline)}><u>U</u></button>
          <button type="button" className={s.smallCaps ? 'on' : ''} onClick={() => set('smallCaps', !s.smallCaps)} title="Small caps">Sᴍᴀʟʟ</button>
          <button type="button" className={s.allCaps ? 'on' : ''} onClick={() => set('allCaps', !s.allCaps)} title="All caps">AA</button>
        </div>
        <Row label="Letter spacing"><Num value={s.letterSpacing} onChange={(v) => set('letterSpacing', v)} step={0.5} unit="pt" /></Row>
        <Row label="Alignment">
          <select value={s.align || ''} onChange={(e) => set('align', e.target.value as StyleDef['align'])}>
            <option value="">(inherit)</option><option value="left">Left</option><option value="center">Centered</option><option value="right">Right</option><option value="justify">Justified</option>
          </select>
        </Row>
        <Row label="Line spacing"><Num value={s.lineHeight} onChange={(v) => set('lineHeight', v)} step={0.05} min={0.5} /></Row>
        <Row label="Space before"><Num value={s.spaceBefore} onChange={(v) => set('spaceBefore', v)} step={2} min={0} unit="pt" /></Row>
        <Row label="Space after"><Num value={s.spaceAfter} onChange={(v) => set('spaceAfter', v)} step={2} min={0} unit="pt" /></Row>
        <Row label="Left indent"><Num value={s.indent} onChange={(v) => set('indent', v)} step={0.25} unit="cm" /></Row>
        <Row label="First line"><Num value={s.firstLine} onChange={(v) => set('firstLine', v)} step={0.25} unit="cm" /></Row>
        <Row label="Border">
          <select value={s.border || ''} onChange={(e) => set('border', e.target.value as StyleDef['border'])}>
            <option value="">None</option><option value="box">Box</option><option value="top">Top</option><option value="bottom">Bottom</option><option value="left">Left bar</option><option value="topbottom">Top and bottom</option>
          </select>
        </Row>
        <Row label="Border colour"><ColorButton title="Border colour" icon={<span>▭</span>} value={s.borderColor} onPick={(c) => set('borderColor', c)} /></Row>
        <Row label="Shading"><ColorButton title="Shading" icon={<span>▒</span>} noneLabel="No colour" value={s.shading} onPick={(c) => set('shading', c)} /></Row>
      </div>
      <div className="fd-preview para"><p style={cssToStyle(styleCss(s))}>{s.name || 'Style'}: a sample of text in this style.</p></div>
      {!s.builtIn && <label className="fd-check"><input type="checkbox" checked={everywhere} onChange={(e) => setEverywhere(e.target.checked)} /> Add to My styles, so it's available in every document</label>}
      <Actions onClose={onClose} onOk={() => { if (s.name.trim()) onSave({ ...s, name: s.name.trim() }, everywhere) }} okLabel={isNew ? 'Create' : 'Save'} />
    </Modal>
  )
}

function cssToStyle(css: string): React.CSSProperties {
  const out: Record<string, string> = {}
  for (const decl of css.split(';')) {
    const i = decl.indexOf(':')
    if (i < 0) continue
    const k = decl.slice(0, i).trim().replace(/-([a-z])/g, (_, c) => c.toUpperCase())
    out[k] = decl.slice(i + 1).trim()
  }
  return out as React.CSSProperties
}
export { cssToStyle }

export function ManageStylesDialog({ docStyles, onChange, onEdit, onApply, onClose }: {
  docStyles: StyleSheet; onChange: (s: StyleSheet) => void; onEdit: (s: StyleDef) => void; onApply: (s: StyleDef) => void; onClose: () => void
}) {
  const [, force] = useState(0)
  const list = allStyles(docStyles)
  const mine = new Set(loadMyStyles().map((s) => s.id))
  const changed = (s: StyleDef) => s.builtIn && !!docStyles[s.id]
  const remove = (s: StyleDef) => {
    if (mine.has(s.id)) saveMyStyles(loadMyStyles().filter((m) => m.id !== s.id))
    const next = { ...docStyles }
    delete next[s.id]
    onChange(next)
    force((n) => n + 1)
  }
  return (
    <Modal title="Manage styles" onClose={onClose} wide>
      <div className="style-list">
        {list.map((s) => (
          <div key={s.id} className="style-item">
            <span className="style-sample" style={cssToStyle(styleCss({ ...s, spaceBefore: undefined, spaceAfter: undefined, indent: undefined, firstLine: undefined, align: undefined }))}>{s.name}</span>
            <span className="muted small">{s.builtIn ? (changed(s) ? 'Built-in, changed' : 'Built-in') : mine.has(s.id) ? 'My style' : 'This document'}</span>
            <span className="spacer" />
            <button onClick={() => onApply(s)}>Apply</button>
            <button onClick={() => onEdit(s)}>Modify</button>
            {s.builtIn ? changed(s) && <button onClick={() => remove(s)}>Reset</button> : <button onClick={() => remove(s)}>Delete</button>}
          </div>
        ))}
      </div>
      <div className="dialog-actions"><span className="spacer" /><button className="primary" onClick={onClose}>Done</button></div>
    </Modal>
  )
}

/** Save a style: built-in changes and document styles go in the document; "My styles" also go on this computer. */
export function saveStyle(docStyles: StyleSheet, s: StyleDef, everywhere: boolean): StyleSheet {
  if (!s.builtIn) {
    const mine = loadMyStyles().filter((m) => m.id !== s.id)
    saveMyStyles(everywhere ? [...mine, s] : mine)
  }
  if (s.builtIn) {
    const base = BUILT_IN_STYLES.find((b) => b.id === s.id)!
    const diff: StyleDef = { ...s }
    if (JSON.stringify({ ...base }) === JSON.stringify(diff)) { const n = { ...docStyles }; delete n[s.id]; return n }
  }
  return { ...docStyles, [s.id]: s }
}

// ---------------------------------------------------------------------------
// Page setup

export function PageSetupDialog({ page, onSave, onClose, initialTab = 'margins' }: { page: PageSetup; onSave: (p: PageSetup) => void; onClose: () => void; initialTab?: 'margins' | 'paper' | 'layout' | 'background' }) {
  const [p, setP] = useState<PageSetup>(page)
  const [m, setM] = useState(marginsOf(page))
  const [tab, setTab] = useState(initialTab)
  const cust = p.customSize || (p.size === 'Custom' ? { w: 210, h: 297 } : PAGE_MM[p.size as Exclude<PaperSize, 'Custom'>])
  const wm = p.watermark || null
  const save = () => {
    const uniform = m.top === m.right && m.top === m.bottom && m.top === m.left
    onSave({ ...p, marginCm: uniform ? m.top : p.marginCm, margins: uniform ? undefined : m })
    onClose()
  }
  return (
    <Modal title="Page setup" onClose={onClose} wide>
      <Tabs tabs={[['margins', 'Margins'], ['paper', 'Paper'], ['layout', 'Header and footer'], ['background', 'Page background']]} value={tab} onChange={setTab} />
      {tab === 'margins' && (
        <>
          <div className="preset-row">
            {MARGIN_PRESETS.map((x) => <button key={x.name} type="button" onClick={() => setM(x.m)} className={JSON.stringify(x.m) === JSON.stringify(m) ? 'on' : ''}>{x.name}</button>)}
          </div>
          <div className="fd-grid">
            <Row label="Top"><Num value={m.top} onChange={(v) => setM({ ...m, top: v ?? 0 })} step={0.1} min={0} unit="cm" /></Row>
            <Row label="Bottom"><Num value={m.bottom} onChange={(v) => setM({ ...m, bottom: v ?? 0 })} step={0.1} min={0} unit="cm" /></Row>
            <Row label="Left"><Num value={m.left} onChange={(v) => setM({ ...m, left: v ?? 0 })} step={0.1} min={0} unit="cm" /></Row>
            <Row label="Right"><Num value={m.right} onChange={(v) => setM({ ...m, right: v ?? 0 })} step={0.1} min={0} unit="cm" /></Row>
            <Row label="Orientation">
              <select value={p.landscape ? 'l' : 'p'} onChange={(e) => setP({ ...p, landscape: e.target.value === 'l' })}><option value="p">Portrait</option><option value="l">Landscape</option></select>
            </Row>
          </div>
        </>
      )}
      {tab === 'paper' && (
        <div className="fd-grid">
          <Row label="Paper size">
            <select value={p.size} onChange={(e) => { const size = e.target.value as PaperSize; setP({ ...p, size, customSize: size === 'Custom' ? cust : p.customSize }) }}>
              {Object.entries(PAGE_MM).map(([k, d]) => <option key={k} value={k}>{k} ({d.w} × {d.h} mm)</option>)}
              <option value="Custom">Custom size…</option>
            </select>
          </Row>
          <span />
          <Row label="Width"><Num value={cust.w} onChange={(v) => setP({ ...p, size: 'Custom', customSize: { w: Math.max(50, v || 50), h: cust.h } })} step={1} min={50} max={1200} unit="mm" /></Row>
          <Row label="Height"><Num value={cust.h} onChange={(v) => setP({ ...p, size: 'Custom', customSize: { w: cust.w, h: Math.max(50, v || 50) } })} step={1} min={50} max={1200} unit="mm" /></Row>
          <p className="muted small">Type a width or height to use your own paper size (for example 100 × 150 mm for a postcard).</p>
        </div>
      )}
      {tab === 'layout' && (
        <div className="fd-grid one">
          {(['header', 'footer'] as const).map((k) => (
            <Row key={k} label={k === 'header' ? 'Header' : 'Footer'}>
              <span className="hf-edit">
                <input value={p[k].text} placeholder="{title}, {page}, {pages}, {date}" onChange={(e) => setP({ ...p, [k]: { ...p[k], text: e.target.value } })} />
                <select value={p[k].align} onChange={(e) => setP({ ...p, [k]: { ...p[k], align: e.target.value as HFAlign } })}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select>
              </span>
            </Row>
          ))}
          <label className="fd-check"><input type="checkbox" checked={p.differentFirst} onChange={(e) => setP({ ...p, differentFirst: e.target.checked })} /> Different first page (no header or footer on the cover)</label>
          <p className="muted small">Use {'{page}'} for the page number, {'{pages}'} for the page count, {'{title}'} for the document name and {'{date}'} for today.</p>
        </div>
      )}
      {tab === 'background' && (
        <div className="fd-grid">
          <Row label="Page colour"><ColorButton title="Page colour" icon={<span>▢</span>} noneLabel="No colour" value={p.pageColor} onPick={(c) => setP({ ...p, pageColor: c })} /></Row>
          <span />
          <Row label="Watermark text"><input value={wm?.text || ''} placeholder="e.g. DRAFT" onChange={(e) => setP({ ...p, watermark: e.target.value ? { color: '#c0c0c0', opacity: 0.45, diagonal: true, ...wm, text: e.target.value } : null })} /></Row>
          <Row label="Watermark colour"><ColorButton title="Watermark colour" icon={<span>W</span>} value={wm?.color} onPick={(c) => wm && setP({ ...p, watermark: { ...wm, color: c || '#c0c0c0' } })} /></Row>
          <Row label="Transparency"><input type="range" min={0.05} max={1} step={0.05} value={wm?.opacity ?? 0.45} onChange={(e) => wm && setP({ ...p, watermark: { ...wm, opacity: +e.target.value } })} /></Row>
          <Row label="Layout"><select value={wm?.diagonal === false ? 'h' : 'd'} onChange={(e) => wm && setP({ ...p, watermark: { ...wm, diagonal: e.target.value === 'd' } })}><option value="d">Diagonal</option><option value="h">Horizontal</option></select></Row>
          <Row label="Page border">
            <select value={p.pageBorder?.style || ''} onChange={(e) => setP({ ...p, pageBorder: e.target.value ? { color: '#404040', width: 1.5, ...p.pageBorder, style: e.target.value as 'solid' } : null })}>
              <option value="">None</option><option value="solid">Box</option><option value="double">Double</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option>
            </select>
          </Row>
          <Row label="Border colour"><ColorButton title="Border colour" icon={<span>▭</span>} value={p.pageBorder?.color} onPick={(c) => p.pageBorder && setP({ ...p, pageBorder: { ...p.pageBorder, color: c || '#404040' } })} /></Row>
          <Row label="Border width"><Num value={p.pageBorder?.width ?? null} onChange={(v) => p.pageBorder && setP({ ...p, pageBorder: { ...p.pageBorder, width: v || 1 } })} step={0.5} min={0.5} max={12} unit="pt" /></Row>
        </div>
      )}
      <Actions onClose={onClose} onOk={save} />
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Video and audio

export function MediaDialog({ kind: initialKind, onInsert, onClose }: { kind: 'video' | 'audio'; onInsert: (a: MediaAttrs) => void; onClose: () => void }) {
  const [kind, setKind] = useState(initialKind)
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [width, setWidth] = useState(560)
  const [err, setErr] = useState('')
  const fromFile = () => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = kind === 'audio' ? 'audio/*' : 'video/*'
    input.onchange = () => {
      const f = input.files?.[0]
      if (!f) return
      if (f.size > 200 * 1024 * 1024) { setErr('That file is over 200 MB. Link to it instead, or use a shorter clip.'); return }
      const r = new FileReader()
      r.onload = () => { onInsert({ kind, src: r.result as string, title: title || f.name, width }); onClose() }
      r.readAsDataURL(f)
    }
    input.click()
  }
  const fromUrl = () => {
    const u = url.trim()
    if (!u) return
    const emb = embedUrl(u)
    if (emb) onInsert({ kind: 'embed', src: emb, title: title || u, width })
    else onInsert({ kind, src: /^(https?:|file:|data:)/.test(u) ? u : `https://${u}`, title: title || u, width })
    onClose()
  }
  return (
    <Modal title={kind === 'audio' ? 'Insert audio' : 'Insert video'} onClose={onClose}>
      <Tabs tabs={[['video', 'Video'], ['audio', 'Audio']]} value={kind} onChange={setKind} />
      <label className="field stacked"><span>{kind === 'video' ? 'YouTube, Vimeo or video link' : 'Audio link'}</span>
        <input autoFocus value={url} placeholder={kind === 'video' ? 'https://www.youtube.com/watch?v=…' : 'https://…/clip.mp3'} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') fromUrl() }} />
      </label>
      <label className="field stacked"><span>Title (shown when printed)</span><input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      {kind === 'video' && <label className="field"><span>Width</span><Num value={width} onChange={(v) => setWidth(v || 560)} step={20} min={120} max={1200} unit="px" /></label>}
      {err && <p className="error small">{err}</p>}
      <p className="muted small">A file from this computer is stored inside the document, so it plays anywhere offline. Online videos need an internet connection to play. Printouts and PDFs show the title and link.</p>
      <div className="dialog-actions">
        <button type="button" onClick={fromFile}>From this computer…</button>
        <span className="spacer" />
        <button type="button" onClick={onClose}>Cancel</button>
        <button type="button" className="primary" disabled={!url.trim()} onClick={fromUrl}>Insert link</button>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Bookmarks and cross-references

export function BookmarkDialog({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const existing = useMemo(() => referenceTargets(editor.state.doc).filter((t) => t.kind === 'bookmark'), [editor])
  const sel = editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, ' ')
  const [name, setName] = useState(sel.replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40))
  const clean = name.replace(/[^\w-]/g, '_')
  return (
    <Modal title="Bookmark" onClose={onClose}>
      <label className="field stacked"><span>Bookmark name</span><input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && clean) { editor.chain().focus().insertBookmark(clean).run(); onClose() } }} /></label>
      {existing.length > 0 && (
        <div className="bm-list">
          {existing.map((b) => <button key={b.id} type="button" onClick={() => { document.getElementById(b.id)?.scrollIntoView({ block: 'center' }); onClose() }}>Go to “{b.label}”</button>)}
        </div>
      )}
      <Actions onClose={onClose} okLabel="Add" onOk={() => { if (clean) { editor.chain().focus().insertBookmark(clean).run(); onClose() } }} />
    </Modal>
  )
}

export function CrossRefDialog({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const targets = useMemo(() => referenceTargets(editor.state.doc), [editor])
  const [pick, setPick] = useState(targets[0]?.id || '')
  const [form, setForm] = useState<'text' | 'see'>('text')
  const t = targets.find((x) => x.id === pick)
  const insert = () => {
    if (!t) return
    editor.chain().focus().insertCrossRef(t.id, form === 'see' ? `see “${t.label}”` : t.label).run()
    onClose()
  }
  return (
    <Modal title="Cross-reference" onClose={onClose}>
      {targets.length === 0 ? <p className="muted">Add a heading or a bookmark first, then refer to it from anywhere.</p> : (
        <>
          <label className="field stacked"><span>Refer to</span>
            <select value={pick} onChange={(e) => setPick(e.target.value)} size={Math.min(10, targets.length + 1)}>
              {targets.map((x) => <option key={x.id} value={x.id}>{x.kind === 'heading' ? '§ ' : '🔖 '}{x.label || '(empty heading)'}</option>)}
            </select>
          </label>
          <label className="field"><span>Insert as</span>
            <select value={form} onChange={(e) => setForm(e.target.value as 'text')}><option value="text">Its text</option><option value="see">see “…”</option></select>
          </label>
        </>
      )}
      <Actions onClose={onClose} okLabel="Insert" onOk={insert} />
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Simple ask / show dialogs (used by add-on scripts)

export function AskDialog({ question, initial, onDone }: { question: string; initial?: string; onDone: (v: string | null) => void }) {
  const [v, setV] = useState(initial || '')
  return (
    <Modal title="Add-on" onClose={() => onDone(null)}>
      <label className="field stacked"><span>{question}</span><input autoFocus value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') onDone(v) }} /></label>
      <Actions onClose={() => onDone(null)} onOk={() => onDone(v)} />
    </Modal>
  )
}

export function ShowDialog({ title, text, onClose }: { title: string; text: string; onClose: () => void }) {
  return (
    <Modal title={title} onClose={onClose} wide>
      <pre className="show-text">{text}</pre>
      <div className="dialog-actions">
        <button onClick={() => void navigator.clipboard?.writeText(text)}>Copy</button>
        <span className="spacer" /><button className="primary" onClick={onClose}>Close</button>
      </div>
    </Modal>
  )
}
