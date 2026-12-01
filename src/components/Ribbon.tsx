// A Word-style ribbon: Home, Insert, Layout, References, Review, View and Add-ons, plus
// Table, Picture, Shape and Text box tabs that appear when one is selected.
import { useEffect, useRef, useState } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import { isTracking } from '../lib/track'
import { modKey } from '../lib/platform'
import type { AppActions } from '../lib/commands'
import { ColorButton, ColorPanel } from './ColorPicker'
import { fontLabel, cssToStyle } from './FormatDialogs'
import { allStyles, styleCss, type StyleDef, type StyleSheet } from '../lib/styles'
import { MARGIN_PRESETS, PAGE_MM, marginsOf, type PageSetup, type PaperSize } from '../lib/page'
import { SHAPES, TABLE_STYLES, shapeSvg, type ShapeKind } from '../lib/blocks'
import { BULLET_SYMBOLS, NUMBER_FORMATS, type NumberFormat } from '../lib/lists'
import type { Addon } from '../lib/addons'
import type { UnderlineVariant, TextEffect } from '../lib/textfx'
import { loadAppThemes, loadDocThemes, type AppTheme, type DocTheme } from '../lib/themes'

export type DialogReq =
  | { kind: 'font' } | { kind: 'paragraph' } | { kind: 'manageStyles' } | { kind: 'bookmark' } | { kind: 'crossref' }
  | { kind: 'style'; style: StyleDef; isNew: boolean }
  | { kind: 'pageSetup'; tab?: 'margins' | 'paper' | 'layout' | 'background' }
  | { kind: 'media'; mediaKind: 'video' | 'audio' }
  | { kind: 'addons'; editId?: string }
  | { kind: 'show'; title: string; text: string }
  | { kind: 'themes'; tab?: 'app' | 'doc' }

export interface RibbonProps {
  editor: Editor
  app: AppActions
  painter: boolean
  page: PageSetup
  setPage: (p: PageSetup) => void
  docStyles: StyleSheet
  fonts: { label: string; value: string }[]
  addons: Addon[]
  runAddon: (a: Addon) => void
  openDialog: (d: DialogReq) => void
  newStyleFromSelection: () => void
  applyStyle: (s: StyleDef) => void
  view: { outline: boolean; side: boolean; focus: boolean; dark: boolean; marks: boolean; zoom: number; fit: boolean }
  setView: (k: 'outline' | 'side' | 'focus' | 'dark' | 'marks') => void
  setZoom: (z: number | 'fit') => void
  toast: (m: string) => void
  applyDocTheme: (t: DocTheme) => void
  appThemeId: string
  useAppTheme: (t: AppTheme) => void
}

type Tab = 'home' | 'insert' | 'design' | 'layout' | 'references' | 'review' | 'view' | 'addons' | 'table' | 'picture' | 'shape' | 'textbox'

export function Ribbon(props: RibbonProps) {
  const { editor } = props
  const [tab, setTab] = useState<Tab>(() => (localStorage.getItem('folio-ribbon-tab') as Tab) || 'home')
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('folio-ribbon') === 'collapsed')
  useEffect(() => { localStorage.setItem('folio-ribbon', collapsed ? 'collapsed' : 'open') }, [collapsed])
  useEffect(() => { if (!['table', 'picture', 'shape', 'textbox'].includes(tab)) localStorage.setItem('folio-ribbon-tab', tab) }, [tab])

  const ctx = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      table: e.isActive('table'), picture: e.isActive('image'), shape: e.isActive('shape'), textbox: e.isActive('textBox'),
    }),
  })
  // Leave a contextual tab when its object is no longer selected; open the Picture tab on selecting a picture.
  const prev = useRef(ctx)
  useEffect(() => {
    if (ctx.picture && !prev.current.picture) setTab('picture')
    if (ctx.shape && !prev.current.shape) setTab('shape')
    if ((tab === 'table' && !ctx.table) || (tab === 'picture' && !ctx.picture) || (tab === 'shape' && !ctx.shape) || (tab === 'textbox' && !ctx.textbox)) setTab('home')
    prev.current = ctx
  }, [ctx, tab])

  const tabs: [Tab, string, boolean?][] = [
    ['home', 'Home'], ['insert', 'Insert'], ['design', 'Design'], ['layout', 'Layout'], ['references', 'References'], ['review', 'Review'], ['view', 'View'], ['addons', 'Add-ons'],
  ]
  if (ctx.table) tabs.push(['table', 'Table', true])
  if (ctx.picture) tabs.push(['picture', 'Picture', true])
  if (ctx.shape) tabs.push(['shape', 'Shape', true])
  if (ctx.textbox) tabs.push(['textbox', 'Text box', true])

  return (
    <div className={`ribbon ${collapsed ? 'collapsed' : ''}`} onMouseDown={(e) => {
      const t = e.target as HTMLElement
      if (!['SELECT', 'INPUT', 'OPTION', 'TEXTAREA', 'LABEL'].includes(t.tagName) && !t.closest('label')) e.preventDefault()
    }}>
      <div className="rb-tabs" role="tablist">
        {tabs.map(([id, label, contextual]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={`rb-tab ${tab === id ? 'on' : ''} ${contextual ? 'contextual' : ''}`}
            onClick={() => { if (tab === id && !contextual) setCollapsed((c) => !c); else { setTab(id); setCollapsed(false) } }}
            onDoubleClick={() => setCollapsed((c) => !c)}>{label}</button>
        ))}
        <span className="spacer" />
        <button className="rb-tab collapse" title={collapsed ? 'Show the ribbon' : 'Collapse the ribbon'} onClick={() => setCollapsed((c) => !c)}>{collapsed ? '▾' : '▴'}</button>
      </div>
      {!collapsed && (
        <div className="rb-body" role="toolbar" aria-label={`${tab} tools`}>
          {tab === 'home' && <HomeTab {...props} />}
          {tab === 'insert' && <InsertTab {...props} />}
          {tab === 'design' && <DesignTab {...props} />}
          {tab === 'layout' && <LayoutTab {...props} />}
          {tab === 'references' && <ReferencesTab {...props} />}
          {tab === 'review' && <ReviewTab {...props} />}
          {tab === 'view' && <ViewTab {...props} />}
          {tab === 'addons' && <AddonsTab {...props} />}
          {tab === 'table' && <TableTab {...props} />}
          {tab === 'picture' && <PictureTab {...props} />}
          {tab === 'shape' && <ShapeTab {...props} />}
          {tab === 'textbox' && <TextBoxTab {...props} />}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Building blocks

function B({ title, on, disabled, onClick, children, big, label, wide }: {
  title: string; on?: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode; big?: boolean; label?: string; wide?: boolean
}) {
  return (
    <button className={`rb-btn ${big ? 'big' : 'sm'} ${on ? 'on' : ''} ${wide ? 'wide' : ''}`} title={title} aria-label={title} aria-pressed={on} disabled={disabled} onClick={onClick}>
      <span className="rb-ico">{children}</span>{label && <span className="rb-label">{label}</span>}
    </button>
  )
}

function Group({ label, children, launcher, launcherTitle }: { label: string; children: React.ReactNode; launcher?: () => void; launcherTitle?: string }) {
  return (
    <div className="rb-group" role="group" aria-label={label}>
      <div className="rb-group-body">{children}</div>
      <div className="rb-group-label">{label}{launcher && <button className="rb-launch" title={launcherTitle || `More ${label.toLowerCase()} options`} onClick={launcher}>⤡</button>}</div>
    </div>
  )
}

const Col = ({ children }: { children: React.ReactNode }) => <div className="rb-col">{children}</div>
const Row = ({ children }: { children: React.ReactNode }) => <div className="rb-row">{children}</div>

/** A button that opens a dropdown. `children` gets a close function. */
function Menu({ title, label, icon, big, children, split, on, wide }: {
  title: string; label?: string; icon: React.ReactNode; big?: boolean; on?: boolean; wide?: boolean
  children: (close: () => void) => React.ReactNode; split?: () => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('mousedown', h)
    return () => window.removeEventListener('mousedown', h)
  }, [open])
  const close = () => setOpen(false)
  return (
    <span className={`rb-menu ${big ? 'big' : ''}`} ref={ref}>
      {split ? (
        <>
          <button className={`rb-btn sm ${on ? 'on' : ''}`} title={title} aria-label={title} onClick={split}><span className="rb-ico">{icon}</span></button>
          <button className="rb-btn sm caret-btn" title={`${title} options`} aria-label={`${title} options`} aria-expanded={open} onClick={() => setOpen((v) => !v)}>▾</button>
        </>
      ) : (
        <button className={`rb-btn ${big ? 'big' : 'sm'} ${on ? 'on' : ''} ${wide ? 'wide' : ''}`} title={title} aria-label={title} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <span className="rb-ico">{icon}</span>{label && <span className="rb-label">{label}{big ? ' ▾' : ''}</span>}{!big && <span className="caret">▾</span>}
        </button>
      )}
      {open && <div className="rb-pop" role="menu">{children(close)}</div>}
    </span>
  )
}

function Item({ onClick, children, on, title }: { onClick: () => void; children: React.ReactNode; on?: boolean; title?: string }) {
  return <button className={`rb-item ${on ? 'on' : ''}`} role="menuitem" title={title} onClick={onClick}>{children}</button>
}
const MenuSep = () => <div className="rb-menu-sep" />
const MenuLabel = ({ children }: { children: React.ReactNode }) => <div className="rb-menu-label">{children}</div>

function NumField({ label, value, onCommit, step = 1, unit, width = 52 }: { label: string; value: number | null | undefined; onCommit: (v: number | null) => void; step?: number; unit?: string; width?: number }) {
  const [v, setV] = useState(value == null ? '' : String(value))
  useEffect(() => { setV(value == null ? '' : String(value)) }, [value])
  const commit = () => { const n = v === '' ? null : parseFloat(v); if (n !== value && (n == null || !Number.isNaN(n))) onCommit(n) }
  return (
    <label className="rb-field" title={label}>
      <span>{label}</span>
      <input type="number" step={step} value={v} style={{ width }} onChange={(e) => setV(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') { commit(); (e.target as HTMLInputElement).blur() } }} />
      {unit && <em>{unit}</em>}
    </label>
  )
}

// ---------------------------------------------------------------------------
// Home

const SIZES = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72]

function HomeTab({ editor, app, painter, fonts, docStyles, openDialog, newStyleFromSelection, applyStyle, view, setView }: RibbonProps) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const ts = e.getAttributes('textStyle')
      const p = e.state.selection.$from.parent
      const level = p.type.name === 'heading' ? p.attrs.level : 0
      return {
        font: (ts.fontFamily as string) || '', size: ((ts.fontSize as string) || '').replace('pt', ''),
        color: (ts.color as string) || null, hl: (e.getAttributes('highlight').color as string) || null, shading: (ts.shading as string) || null,
        bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), strike: e.isActive('strike'),
        ulVariant: (e.getAttributes('underline').variant as string) || 'single',
        sup: e.isActive('superscript'), sub: e.isActive('subscript'), effect: (ts.effect as string) || '', smallCaps: !!ts.smallCaps, allCaps: !!ts.allCaps,
        align: (['left', 'center', 'right', 'justify'] as const).find((a) => e.isActive({ textAlign: a })) || 'left',
        ul: e.isActive('bulletList'), ol: e.isActive('orderedList'), task: e.isActive('taskList'),
        styleId: (p.attrs.styleId as string) || (level ? `h${level}` : 'normal'),
        paraShading: (p.attrs.shading as string) || null, border: (p.attrs.border as string) || '', borderColor: (p.attrs.borderColor as string) || null,
        lineHeight: (p.attrs.lineHeight as string) || '',
        canUndo: e.can().undo(), canRedo: e.can().redo(),
      }
    },
  })
  const c = () => editor.chain().focus()
  const [sizeText, setSizeText] = useState(s.size)
  useEffect(() => setSizeText(s.size), [s.size])
  const setSize = (v: string) => { const n = parseFloat(v); if (n > 0 && n < 1000) c().setFontSize(`${n}pt`).run(); else if (!v) c().unsetFontSize().run() }
  const step = (dir: 1 | -1) => {
    const now = s.size ? parseFloat(s.size) : 11
    const next = dir > 0 ? SIZES.find((p) => p > now) ?? now + 12 : [...SIZES].reverse().find((p) => p < now) ?? Math.max(1, now - 1)
    c().setFontSize(`${next}pt`).run()
  }
  const styles = allStyles(docStyles)
  const fontKnown = !s.font || fonts.some((f) => f.value === s.font)
  const setBorder = (border: string | null) => c().setParagraphFormat({ border, borderColor: border ? s.borderColor || '#7f7f7f' : null }).run()
  const curStyle = styles.find((x) => x.id === s.styleId) || styles[0]

  return (
    <>
      <Group label="Clipboard">
        <B big title={`Paste (${modKey}+V)`} label="Paste" onClick={() => { editor.commands.focus(); if (!document.execCommand('paste')) props_toast(editor, `Press ${modKey}+V to paste.`) }}>📋</B>
        <Col>
          <B title={`Cut (${modKey}+X)`} label="Cut" wide onClick={() => { editor.commands.focus(); document.execCommand('cut') }}>✂</B>
          <B title={`Copy (${modKey}+C)`} label="Copy" wide onClick={() => { editor.commands.focus(); document.execCommand('copy') }}>⧉</B>
          <B title="Format painter: copy formatting, then select text to apply it" label="Painter" wide on={painter} onClick={app.formatPainter}>🖌</B>
        </Col>
      </Group>

      <Group label="Font" launcher={() => openDialog({ kind: 'font' })} launcherTitle="Font dialog (all character formatting)">
        <Col>
          <Row>
            <select className="rb-select font" value={s.font} title="Font" style={{ fontFamily: s.font || undefined }}
              onChange={(e) => (e.target.value ? c().setFontFamily(e.target.value).run() : c().unsetFontFamily().run())}>
              <option value="">Calibri (Body)</option>
              {!fontKnown && <option value={s.font}>{fontLabel(s.font)}</option>}
              {fonts.map((f) => <option key={f.label} value={f.value} style={{ fontFamily: f.value }}>{f.label}</option>)}
            </select>
            <input className="rb-select size" list="rb-sizes" value={sizeText} placeholder="11" title="Font size" aria-label="Font size"
              onChange={(e) => { setSizeText(e.target.value); if (SIZES.includes(+e.target.value)) setSize(e.target.value) }}
              onKeyDown={(e) => { if (e.key === 'Enter') { setSize(sizeText); editor.commands.focus() } }} onBlur={() => { if (sizeText !== s.size) setSize(sizeText) }} />
            <datalist id="rb-sizes">{SIZES.map((n) => <option key={n} value={n} />)}</datalist>
            <B title="Grow font" onClick={() => step(1)}>A<sup>▲</sup></B>
            <B title="Shrink font" onClick={() => step(-1)}>A<sub>▼</sub></B>
            <Menu title="Change case" icon="Aa">
              {(close) => (['sentence', 'lower', 'upper', 'title', 'toggle'] as const).map((m) => (
                <Item key={m} onClick={() => { c().changeCase(m).run(); close() }}>{{ sentence: 'Sentence case.', lower: 'lowercase', upper: 'UPPERCASE', title: 'Capitalize Each Word', toggle: 'tOGGLE cASE' }[m]}</Item>
              ))}
            </Menu>
            <B title={`Clear all formatting (${modKey}+\\)`} onClick={() => c().unsetAllMarks().setParagraphFormat({ styleId: null, shading: null, border: null }).run()}>A<span className="eraser">⌫</span></B>
          </Row>
          <Row>
            <B title={`Bold (${modKey}+B)`} on={s.bold} onClick={() => c().toggleBold().run()}><b>B</b></B>
            <B title={`Italic (${modKey}+I)`} on={s.italic} onClick={() => c().toggleItalic().run()}><i>I</i></B>
            <Menu title={`Underline (${modKey}+U)`} icon={<u>U</u>} on={s.underline} split={() => c().toggleUnderline().run()}>
              {(close) => (
                <>
                  {(['single', 'double', 'thick', 'dotted', 'dashed', 'wavy'] as UnderlineVariant[]).map((v) => (
                    <Item key={v} on={s.underline && s.ulVariant === v} onClick={() => { c().setUnderlineStyle(v).run(); close() }}>
                      <span className="ul-sample" style={{ textDecorationStyle: v === 'thick' || v === 'single' ? 'solid' : v, textDecorationThickness: v === 'thick' ? 3 : undefined }}>{v[0].toUpperCase() + v.slice(1)} underline</span>
                    </Item>
                  ))}
                  <MenuSep />
                  <MenuLabel>Underline colour</MenuLabel>
                  <ColorPanel noneLabel="Automatic" onPick={(col) => { c().setUnderlineStyle((s.ulVariant as UnderlineVariant) || 'single', col).run(); close() }} />
                </>
              )}
            </Menu>
            <B title="Strikethrough" on={s.strike} onClick={() => c().toggleStrike().run()}><s>ab</s></B>
            <B title="Subscript" on={s.sub} onClick={() => c().toggleSubscript().run()}>x<sub>2</sub></B>
            <B title="Superscript" on={s.sup} onClick={() => c().toggleSuperscript().run()}>x<sup>2</sup></B>
            <Menu title="Text effects and typography" icon={<span className="fx-ico">A</span>} on={!!s.effect || s.smallCaps || s.allCaps}>
              {(close) => (
                <>
                  <MenuLabel>Text effects</MenuLabel>
                  <div className="fx-grid">
                    {(['shadow', 'outline', 'emboss', 'engrave', 'glow'] as TextEffect[]).map((fx) => (
                      <button key={fx} className={`fx-btn fx-${fx} ${s.effect === fx ? 'on' : ''}`} onClick={() => { c().setTextAttr('effect', s.effect === fx ? null : fx).run(); close() }}>{fx[0].toUpperCase() + fx.slice(1)}</button>
                    ))}
                  </div>
                  <MenuSep />
                  <Item on={s.smallCaps} onClick={() => { c().setTextAttr('smallCaps', s.smallCaps ? null : 'true').run(); close() }}><span style={{ fontVariant: 'small-caps' }}>Small Caps</span></Item>
                  <Item on={s.allCaps} onClick={() => { c().setTextAttr('allCaps', s.allCaps ? null : 'true').run(); close() }}>ALL CAPS</Item>
                  <Item onClick={() => { c().setMark('strike', { double: true }).run(); close() }}><span style={{ textDecoration: 'line-through double' }}>Double strikethrough</span></Item>
                  <Item onClick={() => { c().setTextAttr('hidden', 'true').run(); close() }}>Hidden text</Item>
                  <MenuSep />
                  <MenuLabel>Character spacing</MenuLabel>
                  {[['Very tight', -1.5], ['Condensed', -0.75], ['Normal', null], ['Expanded', 1], ['Very loose', 3]].map(([l, v]) => (
                    <Item key={l as string} onClick={() => { c().setTextAttr('letterSpacing', v as number | null).run(); close() }}>{l as string}</Item>
                  ))}
                  <MenuSep />
                  <Item onClick={() => { c().setTextAttr('effect', null).setTextAttr('smallCaps', null).setTextAttr('allCaps', null).setTextAttr('letterSpacing', null).setTextAttr('hidden', null).run(); close() }}>Clear effects</Item>
                  <Item onClick={() => { close(); openDialog({ kind: 'font' }) }}>More in the Font dialog…</Item>
                </>
              )}
            </Menu>
            <ColorButton title="Highlight" icon={<span className="hl-ico">ab</span>} highlight noneLabel="No highlight" value={s.hl}
              onPick={(v) => (v ? c().setHighlight({ color: v }).run() : c().unsetHighlight().run())} />
            <ColorButton title="Font colour" icon={<b className="a-ico">A</b>} value={s.color}
              onPick={(v) => (v ? c().setColor(v).run() : c().unsetColor().run())} />
            <ColorButton title="Text shading (background)" icon={<span className="a-ico shade">A</span>} noneLabel="No colour" value={s.shading}
              onPick={(v) => c().setTextAttr('shading', v).run()} />
          </Row>
        </Col>
      </Group>

      <Group label="Paragraph" launcher={() => openDialog({ kind: 'paragraph' })} launcherTitle="Paragraph dialog (indents, spacing, borders)">
        <Col>
          <Row>
            <Menu title="Bullets" icon={<ListIco kind="bullet" />} on={s.ul} split={() => c().toggleBulletList().run()}>
              {(close) => (
                <>
                  <MenuLabel>Bullet library</MenuLabel>
                  <div className="bullet-grid">
                    {BULLET_SYMBOLS.map((b) => <button key={b.value} className="bullet-btn" onClick={() => { c().setBulletSymbol(b.value).run(); close() }}>{b.label}</button>)}
                  </div>
                  <MenuSep />
                  <CustomBullet onPick={(sym) => { c().setBulletSymbol(`"${sym}  "`).run(); close() }} />
                </>
              )}
            </Menu>
            <Menu title="Numbering" icon={<ListIco kind="number" />} on={s.ol} split={() => c().toggleOrderedList().run()}>
              {(close) => (
                <>
                  <MenuLabel>Numbering library</MenuLabel>
                  {NUMBER_FORMATS.map((f) => <Item key={f.id} onClick={() => { c().setNumberFormat(f.id as NumberFormat).run(); close() }}>{f.label}</Item>)}
                  <MenuSep />
                  <NumField label="Start at" value={null} onCommit={(n) => { if (n) { if (!editor.isActive('orderedList')) c().toggleOrderedList().run(); c().updateAttributes('orderedList', { start: n }).run() } close() }} />
                </>
              )}
            </Menu>
            <B title="Checklist" on={s.task} onClick={() => c().toggleTaskList().run()}>☑</B>
            <B title={`Decrease indent (${modKey}+Shift+M)`} onClick={() => c().outdentParagraph().run()}>⇤</B>
            <B title={`Increase indent (${modKey}+M)`} onClick={() => c().indentParagraph().run()}>⇥</B>
            <B title="Show formatting marks (¶)" on={view.marks} onClick={() => setView('marks')}>¶</B>
          </Row>
          <Row>
            {(['left', 'center', 'right', 'justify'] as const).map((a) => (
              <B key={a} title={`Align ${a}`} on={s.align === a} onClick={() => c().setTextAlign(a).run()}><AlignIcon kind={a} /></B>
            ))}
            <Menu title="Line and paragraph spacing" icon="↕">
              {(close) => (
                <>
                  {['1', '1.15', '1.5', '2', '2.5', '3'].map((v) => <Item key={v} on={s.lineHeight === v} onClick={() => { c().setParagraphFormat({ lineHeight: v }).run(); close() }}>{v === '1' ? '1.0' : v}</Item>)}
                  <MenuSep />
                  <Item onClick={() => { c().setParagraphFormat({ spaceBefore: 12 }).run(); close() }}>Add space before paragraph</Item>
                  <Item onClick={() => { c().setParagraphFormat({ spaceAfter: 0 }).run(); close() }}>Remove space after paragraph</Item>
                  <Item onClick={() => { close(); openDialog({ kind: 'paragraph' }) }}>Line spacing options…</Item>
                </>
              )}
            </Menu>
            <ColorButton title="Paragraph shading" icon={<span className="pail">▧</span>} noneLabel="No colour" value={s.paraShading}
              onPick={(v) => c().setParagraphFormat({ shading: v }).run()} />
            <Menu title="Borders" icon={<span className="border-ico">⊞</span>} on={!!s.border}>
              {(close) => (
                <>
                  {[['bottom', 'Bottom border'], ['top', 'Top border'], ['left', 'Left border'], ['right', 'Right border'], ['topbottom', 'Top and bottom'], ['box', 'Outside borders']].map(([v, l]) => (
                    <Item key={v} on={s.border === v} onClick={() => { setBorder(v); close() }}>{l}</Item>
                  ))}
                  <Item onClick={() => { setBorder(null); close() }}>No border</Item>
                  <Item onClick={() => { c().insertContent({ type: 'horizontalRule' }).run(); close() }}>Horizontal line</Item>
                  <MenuSep />
                  <MenuLabel>Border colour</MenuLabel>
                  <ColorPanel noneLabel="Automatic" value={s.borderColor} onPick={(col) => { c().setParagraphFormat({ border: s.border || 'bottom', borderColor: col }).run(); close() }} />
                  <Item onClick={() => { close(); openDialog({ kind: 'paragraph' }) }}>Borders and shading…</Item>
                </>
              )}
            </Menu>
          </Row>
        </Col>
      </Group>

      <Group label="Styles" launcher={() => openDialog({ kind: 'manageStyles' })} launcherTitle="Manage styles">
        <div className="style-gallery">
          {styles.slice(0, 40).map((st) => (
            <button key={st.id} className={`style-card ${s.styleId === st.id ? 'on' : ''}`} title={st.name} onClick={() => applyStyle(st)}
              onContextMenu={(e) => { e.preventDefault(); openDialog({ kind: 'style', style: st, isNew: false }) }}>
              <span style={cssToStyle(styleCss({ ...st, spaceBefore: undefined, spaceAfter: undefined, indent: undefined, firstLine: undefined, align: undefined, lineHeight: undefined, size: st.size ? Math.min(st.size, 15) : /^h[1-4]$/.test(st.id) ? [0, 15, 13, 12, 11][+st.id[1]] : undefined }))}
                className={/^h[1-4]$/.test(st.id) && !docStyles[st.id] ? `style-h${st.id[1]}` : ''}>{st.name}</span>
            </button>
          ))}
        </div>
        <Menu title="More styles" icon="⋯">
          {(close) => (
            <>
              <Item onClick={() => { close(); newStyleFromSelection() }}>Create a style from this text…</Item>
              <Item onClick={() => { close(); openDialog({ kind: 'style', style: curStyle, isNew: false }) }}>Modify “{curStyle.name}”…</Item>
              <Item onClick={() => { close(); openDialog({ kind: 'manageStyles' }) }}>Manage styles…</Item>
              <MenuSep />
              <Item onClick={() => { c().unsetAllMarks().setParagraph().setParagraphFormat({ styleId: null, shading: null, border: null }).run(); close() }}>Clear formatting</Item>
            </>
          )}
        </Menu>
      </Group>

      <Group label="Editing">
        <Col>
          <B title={`Find (${modKey}+F)`} label="Find" wide onClick={app.openFind}>🔍</B>
          <B title="Replace" label="Replace" wide onClick={app.openFind}>⇄</B>
          <B title={`Select all (${modKey}+A)`} label="Select all" wide onClick={() => c().selectAll().run()}>⬚</B>
        </Col>
        <Col>
          <B title={`Undo (${modKey}+Z)`} label="Undo" wide disabled={!s.canUndo} onClick={() => c().undo().run()}>↶</B>
          <B title={`Redo (${modKey}+Shift+Z)`} label="Redo" wide disabled={!s.canRedo} onClick={() => c().redo().run()}>↷</B>
        </Col>
      </Group>
    </>
  )
}

function props_toast(_e: Editor, msg: string) { window.dispatchEvent(new CustomEvent('folio:toast', { detail: msg })) }

function CustomBullet({ onPick }: { onPick: (s: string) => void }) {
  const [v, setV] = useState('')
  return (
    <div className="custom-bullet">
      <input value={v} placeholder="Any symbol or emoji" maxLength={3} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && v) onPick(v) }} />
      <button disabled={!v} onClick={() => onPick(v)}>Use</button>
    </div>
  )
}

function ListIco({ kind }: { kind: 'bullet' | 'number' }) {
  return (
    <svg width="18" height="16" viewBox="0 0 18 16" aria-hidden>
      {[2, 8, 14].map((y, i) => (
        <g key={y}>
          {kind === 'bullet' ? <circle cx="2.5" cy={y} r="1.6" fill="currentColor" /> : <text x="0" y={y + 2.5} fontSize="6" fill="currentColor">{i + 1}</text>}
          <rect x="6" y={y - 0.8} width="11" height="1.6" rx=".8" fill="currentColor" />
        </g>
      ))}
    </svg>
  )
}

function AlignIcon({ kind }: { kind: 'left' | 'center' | 'right' | 'justify' }) {
  const w = [14, 10, 14, 8]
  return (
    <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden>
      {w.map((len, i) => {
        const l = kind === 'justify' ? 14 : len
        const x = kind === 'left' || kind === 'justify' ? 1 : kind === 'right' ? 15 - l : (16 - l) / 2
        return <rect key={i} x={x} y={1 + i * 3.4} width={l} height="1.6" rx=".8" fill="currentColor" />
      })}
    </svg>
  )
}

// ---------------------------------------------------------------------------
// Insert

function TableGrid({ onPick }: { onPick: (r: number, c: number) => void }) {
  const [h, setH] = useState({ r: 0, c: 0 })
  return (
    <div className="rb-grid" onMouseLeave={() => setH({ r: 0, c: 0 })}>
      <div className="rb-menu-label">{h.r ? `${h.c} × ${h.r} table` : 'Insert table'}</div>
      {Array.from({ length: 8 }, (_, r) => (
        <div key={r} className="rb-grid-row">
          {Array.from({ length: 10 }, (_, c) => (
            <button key={c} className={`rb-grid-cell ${r < h.r && c < h.c ? 'on' : ''}`} aria-label={`${c + 1} by ${r + 1}`}
              onMouseEnter={() => setH({ r: r + 1, c: c + 1 })} onClick={() => onPick(r + 1, c + 1)} />
          ))}
        </div>
      ))}
    </div>
  )
}

function InsertTab({ editor, app, openDialog, page, setPage }: RibbonProps) {
  const c = () => editor.chain().focus()
  const today = new Date()
  const dates = [
    today.toLocaleDateString(), today.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }),
    today.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    today.toISOString().slice(0, 10), today.toLocaleString(), today.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }),
  ]
  const imageFromUrl = () => window.dispatchEvent(new CustomEvent('folio:image-url'))
  return (
    <>
      <Group label="Pages">
        <Col>
          <B title="Cover page: a title page followed by a page break" label="Cover page" wide onClick={() => c().insertContentAt(0, '<p data-style="title">Document title</p><p data-style="subtitle">Subtitle or author</p><div data-page-break></div>').run()}>📕</B>
          <B title="Blank page" label="Blank page" wide onClick={() => c().setPageBreak().setPageBreak().run()}>🗋</B>
          <B title={`Page break (${modKey}+Enter)`} label="Page break" wide onClick={() => c().setPageBreak().run()}>⤓</B>
        </Col>
      </Group>
      <Group label="Tables">
        <Menu big title="Table" label="Table" icon={<span className="big-ico">▦</span>}>
          {(close) => (
            <>
              <TableGrid onPick={(r, col) => { c().insertTable({ rows: r, cols: col, withHeaderRow: true }).run(); close() }} />
              <MenuSep />
              <Item onClick={() => { close(); app.insertTable() }}>Insert table…</Item>
              <MenuLabel>Quick tables</MenuLabel>
              {TABLE_STYLES.slice(1, 5).map((t) => (
                <Item key={t.id} onClick={() => { c().insertTable({ rows: 4, cols: 3, withHeaderRow: true }).setTableAttr('tableStyle', t.id).setTableAttr('banded', true).run(); close() }}>
                  <span className="ts-swatch" style={{ background: t.header }} /> {t.name} table
                </Item>
              ))}
            </>
          )}
        </Menu>
      </Group>
      <Group label="Illustrations">
        <Menu big title="Pictures" label="Pictures" icon={<span className="big-ico">🖼</span>}>
          {(close) => (
            <>
              <Item onClick={() => { close(); app.insertImage() }}>This computer…</Item>
              <Item onClick={() => { close(); imageFromUrl() }}>From a web address…</Item>
            </>
          )}
        </Menu>
        <Menu big title="Shapes" label="Shapes" icon={<span className="big-ico">◆</span>}>
          {(close) => (
            <div className="shape-grid">
              {SHAPES.map((sh) => (
                <button key={sh.kind} title={sh.label} className="shape-btn" onClick={() => { c().insertShape(sh.kind as ShapeKind).run(); close() }}
                  dangerouslySetInnerHTML={{ __html: shapeSvg({ shape: sh.kind, width: 28, height: sh.kind === 'line' ? 10 : 22, fill: '#4472c4', stroke: '#2f528f', strokeWidth: 1.5, text: '', textColor: '#fff' }) }} />
              ))}
            </div>
          )}
        </Menu>
        <Col>
          <B title="Text box" label="Text box" wide onClick={() => c().insertTextBox({}).run()}>▭</B>
          <B title="Drop cap: a large first letter" label="Drop cap" wide onClick={() => c().setDropCap(!editor.getAttributes('paragraph').dropCap).run()}>Ꭺ</B>
          <B title="Horizontal line" label="Line" wide onClick={() => c().setHorizontalRule().run()}>―</B>
        </Col>
      </Group>
      <Group label="Media">
        <B big title="Video from a file, YouTube or Vimeo" label="Video" onClick={() => openDialog({ kind: 'media', mediaKind: 'video' })}><span className="big-ico">🎬</span></B>
        <B big title="Audio from a file or a link" label="Audio" onClick={() => openDialog({ kind: 'media', mediaKind: 'audio' })}><span className="big-ico">🔊</span></B>
      </Group>
      <Group label="Links">
        <Col>
          <B title={`Link (${modKey}+L)`} label="Link" wide onClick={app.insertLink}>🔗</B>
          <B title="Bookmark" label="Bookmark" wide onClick={() => openDialog({ kind: 'bookmark' })}>🔖</B>
          <B title="Cross-reference" label="Cross-ref" wide onClick={() => openDialog({ kind: 'crossref' })}>↪</B>
        </Col>
      </Group>
      <Group label="Comments">
        <B big title={`New comment (${modKey}+Alt+M)`} label="Comment" onClick={app.addComment}><span className="big-ico">💬</span></B>
      </Group>
      <Group label="Header & footer">
        <Col>
          <B title="Header" label="Header" wide onClick={() => openDialog({ kind: 'pageSetup', tab: 'layout' })}>▔</B>
          <B title="Footer" label="Footer" wide onClick={() => openDialog({ kind: 'pageSetup', tab: 'layout' })}>▁</B>
          <Menu title="Page number" label="Page number" wide icon="#">
            {(close) => (
              <>
                {[['Page {page} of {pages}', 'center', 'Bottom, “Page 1 of 3”'], ['{page}', 'center', 'Bottom centre'], ['{page}', 'right', 'Bottom right']].map(([t, a, l]) => (
                  <Item key={l} onClick={() => { setPage({ ...page, footer: { text: t, align: a as 'center' } }); close() }}>{l}</Item>
                ))}
                <Item onClick={() => { setPage({ ...page, header: { text: '{page}', align: 'right' } }); close() }}>Top right</Item>
                <Item onClick={() => { setPage({ ...page, footer: { ...page.footer, text: '' } }); close() }}>Remove page numbers</Item>
              </>
            )}
          </Menu>
        </Col>
      </Group>
      <Group label="Text">
        <Col>
          <Menu title="Date and time" label="Date & time" wide icon="📅">
            {(close) => dates.map((d) => <Item key={d} onClick={() => { c().insertContent(d).run(); close() }}>{d}</Item>)}
          </Menu>
          <B title="Footnote" label="Footnote" wide onClick={() => c().insertFootnote('').run()}>¹</B>
          <B title="Table of contents" label="Contents" wide onClick={() => c().insertTableOfContents().run()}>☰</B>
        </Col>
      </Group>
      <Group label="Symbols">
        <B big title="Equation (Alt+=)" label="Equation" onClick={() => app.insertEquation(false)}><span className="big-ico">π</span></B>
        <B big title="Symbol" label="Symbol" onClick={app.insertSymbol}><span className="big-ico">Ω</span></B>
      </Group>
    </>
  )
}

// ---------------------------------------------------------------------------
// Design: document themes and page background

function DesignTab(props: RibbonProps) {
  const { applyDocTheme, openDialog, docStyles, page, setPage } = props
  const themes = loadDocThemes()
  const cur = docStyles.h1?.font
  return (
    <>
      <Group label="Document themes" launcher={() => openDialog({ kind: 'themes', tab: 'doc' })} launcherTitle="Create and manage document themes">
        <div className="doc-theme-row">
          {themes.map((t) => (
            <button key={t.id} className={`doc-theme-chip ${cur === t.headingFont && docStyles.h1?.color === t.heading ? 'on' : ''}`} title={`${t.name}: apply to this document`} onClick={() => applyDocTheme(t)}>
              <span className="dt-h" style={{ fontFamily: t.headingFont, color: t.heading }}>Aa</span>
              <span className="dt-colors">{[t.heading, t.accent, t.text].map((c, i) => <i key={i} style={{ background: c }} />)}</span>
              <em>{t.name}</em>
            </button>
          ))}
        </div>
        <Col>
          <B title="Save this document's look as a theme" label="Save theme" wide onClick={() => openDialog({ kind: 'themes', tab: 'doc' })}>💾</B>
          <B title="Styles" label="Styles" wide onClick={() => openDialog({ kind: 'manageStyles' })}>¶</B>
        </Col>
      </Group>
      <Group label="Page background">
        <div className="rb-colorbig">
          <ColorButton title="Page colour" icon={<span className="big-ico">🎨</span>} noneLabel="No colour" value={page.pageColor} onPick={(v) => setPage({ ...page, pageColor: v })} />
          <span className="rb-label">Page colour</span>
        </div>
        <B big title="Watermark and page borders" label="Watermark" onClick={() => openDialog({ kind: 'pageSetup', tab: 'background' })}><span className="big-ico wm">W</span></B>
      </Group>
    </>
  )
}

// ---------------------------------------------------------------------------
// Layout

const WATERMARKS = ['CONFIDENTIAL', 'DRAFT', 'DO NOT COPY', 'SAMPLE', 'URGENT', 'ASAP']

function LayoutTab({ editor, page, setPage, openDialog }: RibbonProps) {
  const c = () => editor.chain().focus()
  const m = marginsOf(page)
  const p = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const a = e.state.selection.$from.parent.attrs
      let cols = 1
      let rule = false
      const $f = e.state.selection.$from
      for (let d = $f.depth; d > 0; d--) if ($f.node(d).type.name === 'columns') { cols = $f.node(d).attrs.count; rule = $f.node(d).attrs.rule; break }
      return { indent: (a.indent as number) || 0, right: (a.rightIndent as number) || 0, before: (a.spaceBefore as number) ?? null, after: (a.spaceAfter as number) ?? null, cols, rule }
    },
  })
  return (
    <>
      <Group label="Page setup" launcher={() => openDialog({ kind: 'pageSetup' })} launcherTitle="Page setup dialog">
        <Menu big title="Margins" label="Margins" icon={<span className="big-ico">⬚</span>}>
          {(close) => (
            <>
              {MARGIN_PRESETS.map((x) => (
                <Item key={x.name} on={JSON.stringify(x.m) === JSON.stringify(m)} onClick={() => { setPage({ ...page, margins: x.m }); close() }}>
                  <b>{x.name}</b> <span className="muted small">T {x.m.top} · B {x.m.bottom} · L {x.m.left} · R {x.m.right} cm</span>
                </Item>
              ))}
              <MenuSep />
              <Item onClick={() => { close(); openDialog({ kind: 'pageSetup', tab: 'margins' }) }}>Custom margins…</Item>
            </>
          )}
        </Menu>
        <Menu big title="Orientation" label="Orientation" icon={<span className="big-ico">{page.landscape ? '▭' : '▯'}</span>}>
          {(close) => (
            <>
              <Item on={!page.landscape} onClick={() => { setPage({ ...page, landscape: false }); close() }}>▯ Portrait</Item>
              <Item on={page.landscape} onClick={() => { setPage({ ...page, landscape: true }); close() }}>▭ Landscape</Item>
            </>
          )}
        </Menu>
        <Menu big title="Size" label="Size" icon={<span className="big-ico">🗎</span>}>
          {(close) => (
            <>
              {Object.entries(PAGE_MM).map(([k, d]) => (
                <Item key={k} on={page.size === k} onClick={() => { setPage({ ...page, size: k as PaperSize }); close() }}><b>{k}</b> <span className="muted small">{d.w} × {d.h} mm</span></Item>
              ))}
              <MenuSep />
              <Item onClick={() => { close(); openDialog({ kind: 'pageSetup', tab: 'paper' }) }}>Custom paper size…</Item>
            </>
          )}
        </Menu>
        <Menu big title="Columns" label="Columns" icon={<span className="big-ico">▥</span>}>
          {(close) => (
            <>
              {[1, 2, 3, 4].map((n) => <Item key={n} on={p.cols === n} onClick={() => { c().setColumns(n).run(); close() }}>{['One', 'Two', 'Three', 'Four'][n - 1]}</Item>)}
              <MenuSep />
              <Item on={p.rule} onClick={() => { if (p.cols > 1) c().updateAttributes('columns', { rule: !p.rule }).run(); close() }}>Line between columns</Item>
              <p className="muted small rb-note">Select paragraphs first to put only those in columns.</p>
            </>
          )}
        </Menu>
        <Menu big title="Breaks" label="Breaks" icon={<span className="big-ico">⤓</span>}>
          {(close) => (
            <>
              <Item onClick={() => { c().setPageBreak().run(); close() }}>Page break <span className="muted small">{modKey}+Enter</span></Item>
              <Item onClick={() => { c().setParagraphFormat({ pageBreakBefore: true }).run(); close() }}>Start this paragraph on a new page</Item>
              <Item onClick={() => { c().setParagraphFormat({ keepNext: true }).run(); close() }}>Keep with next</Item>
              <Item onClick={() => { c().insertContent('<p></p>').setTextAttr('hidden', null).run(); close() }}>Paragraph break</Item>
            </>
          )}
        </Menu>
      </Group>
      <Group label="Paragraph" launcher={() => openDialog({ kind: 'paragraph' })}>
        <Col>
          <div className="rb-mini-label">Indent</div>
          <NumField label="Left" value={p.indent} unit="cm" step={0.25} onCommit={(v) => c().setParagraphFormat({ indent: v || 0 }).run()} />
          <NumField label="Right" value={p.right} unit="cm" step={0.25} onCommit={(v) => c().setParagraphFormat({ rightIndent: v || null }).run()} />
        </Col>
        <Col>
          <div className="rb-mini-label">Spacing</div>
          <NumField label="Before" value={p.before} unit="pt" step={6} onCommit={(v) => c().setParagraphFormat({ spaceBefore: v ?? undefined }).run()} />
          <NumField label="After" value={p.after} unit="pt" step={6} onCommit={(v) => c().setParagraphFormat({ spaceAfter: v ?? undefined }).run()} />
        </Col>
      </Group>
      <Group label="Page background">
        <Menu big title="Watermark" label="Watermark" icon={<span className="big-ico wm">W</span>}>
          {(close) => (
            <>
              {WATERMARKS.map((w) => (
                <Item key={w} on={page.watermark?.text === w} onClick={() => { setPage({ ...page, watermark: { text: w, color: '#c0c0c0', opacity: 0.45, diagonal: true } }); close() }}>{w}</Item>
              ))}
              <MenuSep />
              <Item onClick={() => { close(); openDialog({ kind: 'pageSetup', tab: 'background' }) }}>Custom watermark…</Item>
              <Item onClick={() => { setPage({ ...page, watermark: null }); close() }}>Remove watermark</Item>
            </>
          )}
        </Menu>
        <div className="rb-colorbig">
          <ColorButton title="Page colour" icon={<span className="big-ico">🎨</span>} noneLabel="No colour" value={page.pageColor} onPick={(v) => setPage({ ...page, pageColor: v })} />
          <span className="rb-label">Page colour</span>
        </div>
        <Menu big title="Page borders" label="Page borders" icon={<span className="big-ico">⧠</span>}>
          {(close) => (
            <>
              {(['solid', 'double', 'dashed', 'dotted'] as const).map((st) => (
                <Item key={st} on={page.pageBorder?.style === st} onClick={() => { setPage({ ...page, pageBorder: { color: '#404040', width: st === 'double' ? 3 : 1.5, ...page.pageBorder, style: st } }); close() }}>
                  <span className="pb-sample" style={{ borderStyle: st }} /> {st[0].toUpperCase() + st.slice(1)}
                </Item>
              ))}
              <Item onClick={() => { setPage({ ...page, pageBorder: null }); close() }}>None</Item>
              <MenuSep />
              <MenuLabel>Border colour</MenuLabel>
              <ColorPanel noneLabel="Automatic" value={page.pageBorder?.color} onPick={(col) => { setPage({ ...page, pageBorder: { style: 'solid', width: 1.5, ...page.pageBorder, color: col || '#404040' } }); close() }} />
            </>
          )}
        </Menu>
      </Group>
    </>
  )
}

// ---------------------------------------------------------------------------
// References

function ReferencesTab({ editor, openDialog }: RibbonProps) {
  const c = () => editor.chain().focus()
  const caption = (kind: 'Figure' | 'Table' | 'Equation') => {
    let n = 1
    editor.state.doc.descendants((node) => { if (node.type.name === 'paragraph' && node.attrs.styleId === 'caption' && node.textContent.startsWith(kind)) n++ })
    const { $to } = editor.state.selection
    const pos = $to.depth ? $to.after(1) : $to.pos
    c().insertContentAt(pos, { type: 'paragraph', attrs: { styleId: 'caption' }, content: [{ type: 'text', text: `${kind} ${n}: ` }] }).run()
  }
  return (
    <>
      <Group label="Table of contents">
        <B big title="Table of contents (updates by itself)" label="Contents" onClick={() => c().insertTableOfContents().run()}><span className="big-ico">☰</span></B>
      </Group>
      <Group label="Footnotes">
        <B big title="Insert footnote" label="Footnote" onClick={() => c().insertFootnote('').run()}><span className="big-ico">¹</span></B>
      </Group>
      <Group label="Captions">
        <Menu big title="Insert caption" label="Caption" icon={<span className="big-ico">🏷</span>}>
          {(close) => (['Figure', 'Table', 'Equation'] as const).map((k) => <Item key={k} onClick={() => { caption(k); close() }}>{k} caption</Item>)}
        </Menu>
      </Group>
      <Group label="Links">
        <B big title="Bookmark" label="Bookmark" onClick={() => openDialog({ kind: 'bookmark' })}><span className="big-ico">🔖</span></B>
        <B big title="Cross-reference" label="Cross-ref" onClick={() => openDialog({ kind: 'crossref' })}><span className="big-ico">↪</span></B>
      </Group>
    </>
  )
}

// ---------------------------------------------------------------------------
// Review

function ReviewTab({ editor, app, openDialog }: RibbonProps) {
  const t = useEditorState({ editor, selector: ({ editor: e }) => ({ tracking: isTracking(e.state) }) })
  const [spell, setSpell] = useState(() => editor.view.dom.getAttribute('spellcheck') !== 'false')
  const count = () => {
    const text = editor.getText({ blockSeparator: '\n\n' })
    const words = editor.storage.characterCount.words() as number
    const chars = editor.storage.characterCount.characters() as number
    const paras = text.split(/\n\n+/).filter((x) => x.trim()).length
    const sel = editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, ' ')
    openDialog({ kind: 'show', title: 'Word count', text: [
      `Words: ${words.toLocaleString()}`, `Characters (with spaces): ${chars.toLocaleString()}`,
      `Characters (no spaces): ${text.replace(/\s/g, '').length.toLocaleString()}`, `Paragraphs: ${paras.toLocaleString()}`,
      `Reading time: about ${Math.max(1, Math.round(words / 230))} min`,
      ...(sel ? ['', `Selection: ${(sel.match(/\S+/g) || []).length} words, ${sel.length} characters`] : []),
    ].join('\n') })
  }
  return (
    <>
      <Group label="Proofing">
        <B big title="Spelling: underline misspelled words" label="Spelling" on={spell} onClick={() => { editor.view.dom.setAttribute('spellcheck', String(!spell)); setSpell(!spell) }}><span className="big-ico">ab✓</span></B>
        <B big title="Word count" label="Word count" onClick={count}><span className="big-ico">123</span></B>
      </Group>
      <Group label="Comments">
        <B big title="New comment" label="New" onClick={app.addComment}><span className="big-ico">💬</span></B>
        <B big title="Show comments" label="Show all" onClick={app.showComments}><span className="big-ico">🗨</span></B>
      </Group>
      <Group label="Tracking">
        <B big title={`Track changes (${modKey}+Shift+E)`} label="Track changes" on={t.tracking} onClick={() => { editor.chain().focus().setTrackChanges(!t.tracking).run(); if (!t.tracking) app.showChanges() }}><span className="big-ico">✎</span></B>
        <Col>
          <B title="Accept all changes" label="Accept all" wide onClick={() => editor.chain().focus().acceptAllChanges().run()}>✓</B>
          <B title="Reject all changes" label="Reject all" wide onClick={() => editor.chain().focus().rejectAllChanges().run()}>✕</B>
          <B title="Changes panel" label="Review pane" wide onClick={app.showChanges}>☰</B>
        </Col>
      </Group>
      <Group label="History">
        <B big title="Version history" label="Versions" onClick={app.showHistory}><span className="big-ico">🕘</span></B>
      </Group>
    </>
  )
}

// ---------------------------------------------------------------------------
// View

function ViewTab({ view, setView, setZoom, appThemeId, useAppTheme, openDialog }: RibbonProps) {
  const themes = loadAppThemes()
  return (
    <>
      <Group label="App theme" launcher={() => openDialog({ kind: 'themes', tab: 'app' })} launcherTitle="Create and manage app themes">
        <div className="app-theme-row">
          {themes.map((t) => (
            <button key={t.id} className={`app-theme-chip ${appThemeId === t.id ? 'on' : ''}`} title={t.name} onClick={() => useAppTheme(t)}>
              <span style={{ background: t.colors.bg }}><i style={{ background: t.colors.page }} /><b style={{ background: t.colors.accent }} /></span>
              <em>{t.name}</em>
            </button>
          ))}
        </div>
        <B big title="Create your own app theme" label="Customize" onClick={() => openDialog({ kind: 'themes', tab: 'app' })}><span className="big-ico">🎨</span></B>
      </Group>
      <Group label="Show">
        <Col>
          <label className="rb-check"><input type="checkbox" checked={view.outline} onChange={() => setView('outline')} /> Navigation pane</label>
          <label className="rb-check"><input type="checkbox" checked={view.side} onChange={() => setView('side')} /> Format pane</label>
          <label className="rb-check"><input type="checkbox" checked={view.marks} onChange={() => setView('marks')} /> Formatting marks</label>
        </Col>
      </Group>
      <Group label="Mode">
        <B big title={`Focus mode (${modKey}+Shift+F)`} label="Focus" on={view.focus} onClick={() => setView('focus')}><span className="big-ico">◎</span></B>
      </Group>
      <Group label="Zoom">
        <B big title="Zoom out" label="Out" onClick={() => setZoom(Math.max(0.3, +(view.zoom - 0.1).toFixed(1)))}><span className="big-ico">−</span></B>
        <B big title="100%" label="100%" on={!view.fit && view.zoom === 1} onClick={() => setZoom(1)}><span className="big-ico">1:1</span></B>
        <B big title="Fit page width" label="Page width" on={view.fit} onClick={() => setZoom('fit')}><span className="big-ico">↔</span></B>
        <B big title="Zoom in" label="In" onClick={() => setZoom(Math.min(3, +(view.zoom + 0.1).toFixed(1)))}><span className="big-ico">+</span></B>
      </Group>
    </>
  )
}

// ---------------------------------------------------------------------------
// Add-ons

function AddonsTab({ addons, runAddon, openDialog }: RibbonProps) {
  const on = addons.filter((a) => a.enabled)
  return (
    <>
      <Group label="My add-ons">
        {on.length === 0 && <span className="muted small rb-note">No add-ons turned on.</span>}
        <div className="addon-buttons">
          {on.map((a) => (
            <button key={a.id} className="rb-btn big addon" title={`${a.name}${a.description ? `: ${a.description}` : ''}${a.shortcut ? ` (${a.shortcut})` : ''}`} onClick={() => runAddon(a)}
              onContextMenu={(e) => { e.preventDefault(); openDialog({ kind: 'addons', editId: a.id }) }}>
              <span className="rb-ico"><span className="big-ico">{a.icon || '★'}</span></span><span className="rb-label">{a.name}</span>
            </button>
          ))}
        </div>
      </Group>
      <Group label="Customize">
        <B big title="Create an add-on" label="New add-on" onClick={() => openDialog({ kind: 'addons', editId: 'new' })}><span className="big-ico">＋</span></B>
        <B big title="Manage, import and share add-ons" label="Manage" onClick={() => openDialog({ kind: 'addons' })}><span className="big-ico">⚙</span></B>
      </Group>
    </>
  )
}

// ---------------------------------------------------------------------------
// Table (contextual)

function TableTab({ editor }: RibbonProps) {
  const c = () => editor.chain().focus()
  const t = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const a = e.getAttributes('table')
      const cell = e.isActive('tableHeader') ? e.getAttributes('tableHeader') : e.getAttributes('tableCell')
      const $f = e.state.selection.$from
      let col = 0
      for (let d = $f.depth; d > 0; d--) if (['tableCell', 'tableHeader'].includes($f.node(d).type.name)) { col = $f.index(d - 1); break }
      let header = false
      for (let d = $f.depth; d > 0; d--) if ($f.node(d).type.name === 'table') { header = $f.node(d).firstChild?.firstChild?.type.name === 'tableHeader'; break }
      return { style: (a.tableStyle as string) || '', banded: !!a.banded, borders: (a.borders as string) || 'all', borderColor: (a.borderColor as string) || null, align: (a.tableAlign as string) || 'left', cellBg: (cell.background as string) || null, valign: (cell.verticalAlign as string) || 'top', col, header }
    },
  })
  return (
    <>
      <Group label="Table styles">
        <div className="ts-gallery">
          <button className={`ts-card ${!t.style ? 'on' : ''}`} title="No style" onClick={() => c().setTableAttr('tableStyle', null).run()}><TsPreview /></button>
          {TABLE_STYLES.map((s) => (
            <button key={s.id} className={`ts-card ${t.style === s.id ? 'on' : ''}`} title={s.name} onClick={() => c().setTableAttr('tableStyle', s.id).run()}><TsPreview s={s} /></button>
          ))}
        </div>
        <Col>
          <label className="rb-check"><input type="checkbox" checked={t.header} onChange={() => c().toggleHeaderRow().run()} /> Header row</label>
          <label className="rb-check"><input type="checkbox" checked={t.banded} onChange={() => c().setTableAttr('banded', t.banded ? null : true).run()} /> Banded rows</label>
          <label className="rb-check"><input type="checkbox" checked={t.borders !== 'none'} onChange={() => c().setTableAttr('borders', t.borders === 'none' ? 'all' : 'none').run()} /> Borders</label>
        </Col>
      </Group>
      <Group label="Borders and shading">
        <Col>
          <ColorButton title="Cell shading" icon={<span className="pail">▧</span>} noneLabel="No colour" value={t.cellBg} onPick={(v) => c().setCellAttribute2('background', v).run()} />
          <ColorButton title="Border colour" icon={<span>▦</span>} value={t.borderColor} onPick={(v) => c().setTableAttr('borderColor', v).run()} />
        </Col>
        <Menu title="Borders" icon="⊞" label="Borders" wide>
          {(close) => [['all', 'All borders'], ['outer', 'Outside borders'], ['horizontal', 'Horizontal lines only'], ['none', 'No borders']].map(([v, l]) => (
            <Item key={v} on={t.borders === v} onClick={() => { c().setTableAttr('borders', v).run(); close() }}>{l}</Item>
          ))}
        </Menu>
      </Group>
      <Group label="Rows and columns">
        <Col>
          <B title="Insert row above" label="Row above" wide onClick={() => c().addRowBefore().run()}>⬆</B>
          <B title="Insert row below" label="Row below" wide onClick={() => c().addRowAfter().run()}>⬇</B>
          <B title="Delete row" label="Delete row" wide onClick={() => c().deleteRow().run()}>⊖</B>
        </Col>
        <Col>
          <B title="Insert column left" label="Column left" wide onClick={() => c().addColumnBefore().run()}>⬅</B>
          <B title="Insert column right" label="Column right" wide onClick={() => c().addColumnAfter().run()}>➡</B>
          <B title="Delete column" label="Delete column" wide onClick={() => c().deleteColumn().run()}>⊖</B>
        </Col>
        <B big title="Delete table" label="Delete table" onClick={() => c().deleteTable().run()}><span className="big-ico">🗑</span></B>
      </Group>
      <Group label="Merge">
        <Col>
          <B title="Merge cells" label="Merge" wide onClick={() => c().mergeCells().run()}>⊟</B>
          <B title="Split cell" label="Split" wide onClick={() => c().splitCell().run()}>⊞</B>
        </Col>
      </Group>
      <Group label="Alignment">
        <Col>
          <Row>
            {(['top', 'middle', 'bottom'] as const).map((v) => <B key={v} title={`Align cell ${v}`} on={t.valign === v} onClick={() => c().setCellAttribute2('verticalAlign', v).run()}>{v === 'top' ? '⤒' : v === 'middle' ? '↕' : '⤓'}</B>)}
          </Row>
          <Row>
            {(['left', 'center', 'right'] as const).map((v) => <B key={v} title={`Table ${v}`} on={t.align === v} onClick={() => c().setTableAttr('tableAlign', v === 'left' ? null : v).run()}><AlignIcon kind={v} /></B>)}
          </Row>
        </Col>
      </Group>
      <Group label="Data">
        <B big title="Sort A to Z by this column" label="Sort A→Z" onClick={() => c().sortTable(t.col, false).run()}><span className="big-ico">⇣</span></B>
        <B big title="Sort Z to A by this column" label="Sort Z→A" onClick={() => c().sortTable(t.col, true).run()}><span className="big-ico">⇡</span></B>
      </Group>
    </>
  )
}

function TsPreview({ s }: { s?: (typeof TABLE_STYLES)[number] }) {
  return (
    <svg width="44" height="32" viewBox="0 0 44 32" aria-hidden>
      {[0, 1, 2, 3].map((r) => [0, 1, 2].map((col) => (
        <rect key={`${r}${col}`} x={col * 14 + 1} y={r * 7.5 + 1} width="14" height="7.5"
          fill={!s ? '#fff' : r === 0 ? s.header : s.band && r % 2 === 0 ? s.band : '#fff'} stroke={s ? s.border : '#999'} strokeWidth=".6" />
      )))}
    </svg>
  )
}

// ---------------------------------------------------------------------------
// Picture (contextual)

function PictureTab({ editor }: RibbonProps) {
  const a = useEditorState({ editor, selector: ({ editor: e }) => ({ ...e.getAttributes('image') }) }) as Record<string, unknown>
  const set = (attrs: Record<string, unknown>) => editor.chain().focus().updateAttributes('image', attrs).run()
  const rotate = ((a.rotate as number) || 0)
  const caption = () => {
    const { to } = editor.state.selection
    let n = 1
    editor.state.doc.descendants((node) => { if (node.attrs?.styleId === 'caption' && node.textContent.startsWith('Figure')) n++ })
    const $to = editor.state.doc.resolve(to)
    const pos = $to.depth ? $to.after(1) : to
    editor.chain().focus().insertContentAt(pos, { type: 'paragraph', attrs: { styleId: 'caption', textAlign: (a.align as string) || null }, content: [{ type: 'text', text: `Figure ${n}: ` }] }).run()
  }
  return (
    <>
      <Group label="Picture styles">
        <Col>
          <ColorButton title="Picture border" icon={<span>▭</span>} noneLabel="No border" value={a.border as string} onPick={(v) => set({ border: v })} />
          <label className="rb-check"><input type="checkbox" checked={!!a.shadow} onChange={() => set({ shadow: a.shadow ? null : true })} /> Shadow</label>
          <label className="rb-check"><input type="checkbox" checked={!!a.radius} onChange={() => set({ radius: a.radius ? null : 12 })} /> Rounded</label>
        </Col>
        <Menu big title="Colour" label="Colour" icon={<span className="big-ico">🎨</span>}>
          {(close) => [['', 'Original'], ['gray', 'Greyscale'], ['sepia', 'Sepia'], ['bright', 'Brighter'], ['faded', 'Washout']].map(([v, l]) => (
            <Item key={l} on={(a.filter || '') === v} onClick={() => { set({ filter: v || null }); close() }}>{l}</Item>
          ))}
        </Menu>
      </Group>
      <Group label="Arrange">
        <Menu big title="Wrap text" label="Wrap text" icon={<span className="big-ico">⧉</span>}>
          {(close) => [['', 'In line with text'], ['left', 'Square, picture on the left'], ['right', 'Square, picture on the right']].map(([v, l]) => (
            <Item key={l} on={(a.wrap || '') === v} onClick={() => { set({ wrap: v || null }); close() }}>{l}</Item>
          ))}
        </Menu>
        <Col>
          <Row>
            {(['left', 'center', 'right'] as const).map((v) => <B key={v} title={`Align ${v}`} on={a.align === v} onClick={() => set({ align: v, wrap: null })}><AlignIcon kind={v} /></B>)}
          </Row>
          <Row>
            <B title="Rotate right 90°" onClick={() => set({ rotate: (rotate + 90) % 360 || null, flip: null })}>↻</B>
            <B title="Rotate left 90°" onClick={() => set({ rotate: (rotate + 270) % 360 || null, flip: null })}>↺</B>
            <B title="Flip horizontal" on={a.flip === 'h'} onClick={() => set({ flip: a.flip === 'h' ? null : 'h', rotate: null })}>⇋</B>
            <B title="Flip vertical" on={a.flip === 'v'} onClick={() => set({ flip: a.flip === 'v' ? null : 'v', rotate: null })}>⇵</B>
          </Row>
        </Col>
      </Group>
      <Group label="Size">
        <Col>
          <NumField label="Width" value={a.width ? Math.round(+(a.width as number)) : null} unit="px" step={10} onCommit={(v) => set({ width: v || null, height: null })} />
          <B title="Reset picture" label="Reset" wide onClick={() => set({ width: null, height: null, border: null, shadow: null, radius: null, rotate: null, flip: null, filter: null, wrap: null })}>⟲</B>
        </Col>
      </Group>
      <Group label="Caption">
        <B big title="Add a caption below" label="Caption" onClick={caption}><span className="big-ico">🏷</span></B>
        <Col>
          <label className="rb-field wide"><span>Alt text</span><input defaultValue={(a.alt as string) || ''} onBlur={(e) => set({ alt: e.target.value || null })} placeholder="Describe the picture" /></label>
        </Col>
      </Group>
    </>
  )
}

// ---------------------------------------------------------------------------
// Shape (contextual)

function ShapeTab({ editor }: RibbonProps) {
  const a = useEditorState({ editor, selector: ({ editor: e }) => ({ ...e.getAttributes('shape') }) }) as Record<string, unknown>
  const set = (attrs: Record<string, unknown>) => editor.chain().focus().updateAttributes('shape', attrs).run()
  return (
    <>
      <Group label="Shape styles">
        <Col>
          <ColorButton title="Shape fill" icon={<span className="pail">▧</span>} noneLabel="No fill" value={a.fill as string} onPick={(v) => set({ fill: v || 'none' })} />
          <ColorButton title="Shape outline" icon={<span>▭</span>} noneLabel="No outline" value={a.stroke as string} onPick={(v) => set({ stroke: v || 'none' })} />
          <ColorButton title="Text colour" icon={<b>A</b>} value={a.textColor as string} onPick={(v) => set({ textColor: v || '#000000' })} />
        </Col>
        <Col>
          <NumField label="Outline" value={a.strokeWidth as number} unit="px" step={1} onCommit={(v) => set({ strokeWidth: v ?? 0 })} />
        </Col>
      </Group>
      <Group label="Change shape">
        <div className="shape-grid inline">
          {SHAPES.map((sh) => (
            <button key={sh.kind} title={sh.label} className={`shape-btn ${a.shape === sh.kind ? 'on' : ''}`} onClick={() => set({ shape: sh.kind })}
              dangerouslySetInnerHTML={{ __html: shapeSvg({ shape: sh.kind, width: 22, height: sh.kind === 'line' ? 8 : 18, fill: '#4472c4', stroke: '#2f528f', strokeWidth: 1.2, text: '', textColor: '#fff' }) }} />
          ))}
        </div>
      </Group>
      <Group label="Text">
        <label className="rb-field wide"><span>Text</span><input defaultValue={(a.text as string) || ''} key={String(a.text)} onBlur={(e) => set({ text: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') set({ text: (e.target as HTMLInputElement).value }) }} placeholder="Text inside the shape" /></label>
      </Group>
      <Group label="Size and position">
        <Col>
          <NumField label="Width" value={a.width as number} unit="px" step={10} onCommit={(v) => set({ width: Math.max(10, v || 10) })} />
          <NumField label="Height" value={a.height as number} unit="px" step={10} onCommit={(v) => set({ height: Math.max(6, v || 6) })} />
        </Col>
        <Menu title="Wrap text" label="Wrap" wide icon="⧉">
          {(close) => [['none', 'In line with text'], ['left', 'Float left'], ['right', 'Float right']].map(([v, l]) => (
            <Item key={v} on={a.float === v} onClick={() => { set({ float: v }); close() }}>{l}</Item>
          ))}
        </Menu>
      </Group>
    </>
  )
}

// ---------------------------------------------------------------------------
// Text box (contextual)

function TextBoxTab({ editor }: RibbonProps) {
  const a = useEditorState({ editor, selector: ({ editor: e }) => ({ ...e.getAttributes('textBox') }) }) as Record<string, unknown>
  const set = (attrs: Record<string, unknown>) => editor.chain().focus().updateAttributes('textBox', attrs).run()
  return (
    <>
      <Group label="Text box styles">
        <Col>
          <ColorButton title="Fill" icon={<span className="pail">▧</span>} noneLabel="No fill" value={a.fill as string} onPick={(v) => set({ fill: v || 'transparent' })} />
          <ColorButton title="Border" icon={<span>▭</span>} noneLabel="No border" value={a.border as string} onPick={(v) => set({ border: v || 'transparent' })} />
        </Col>
        <Col>
          <label className="rb-check"><input type="checkbox" checked={!!a.radius} onChange={() => set({ radius: a.radius ? 0 : 10 })} /> Rounded corners</label>
        </Col>
      </Group>
      <Group label="Arrange">
        {(['left', 'center', 'right', 'none'] as const).map((v) => (
          <B key={v} big title={v === 'none' ? 'Full width, in line' : `Float ${v}`} label={v === 'none' ? 'In line' : v[0].toUpperCase() + v.slice(1)} on={a.float === v} onClick={() => set({ float: v })}>
            <span className="big-ico">{v === 'left' ? '◧' : v === 'right' ? '◨' : v === 'center' ? '◫' : '▬'}</span>
          </B>
        ))}
      </Group>
      <Group label="Size">
        <NumField label="Width" value={a.width as number} unit="px" step={20} onCommit={(v) => set({ width: Math.max(60, v || 60) })} />
      </Group>
    </>
  )
}
