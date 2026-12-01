// A compact, single-row ribbon: Home, Insert, Design, Layout, References, Review, View and
// Add-ons, plus Table, Picture, Shape and Text box tabs that appear when one is selected.
// The everyday commands sit in the row; everything else lives one click away in a menu.
import { fieldsIn } from '../lib/merge'
import { useEffect, useRef, useState } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, ArrowDownAZ, ArrowUpAZ, Baseline, Bold, Bookmark, BookOpen, Captions,
  Check, ChevronDown, ChevronUp, ClipboardPaste, Columns2, Copy, Ellipsis, Eraser, FileClock, FileDiff, FilePlus2, Film,
  FlipHorizontal2, Focus, Frame, Grid2x2, Hash, Highlighter, Image, IndentDecrease, IndentIncrease, Italic, Link,
  List, ListChecks, ListOrdered, ListTree, Maximize2, MessageSquarePlus, MessagesSquare, Minus, Omega, PaintBucket,
  Paintbrush, Palette, PanelLeft, PanelRight, PanelsTopLeft, Pilcrow, Plus, Puzzle, RectangleHorizontal, RotateCw,
  Ruler, Scissors, Search, Settings2, Shapes, Sigma, SpellCheck, Square, SquareDashed, Stamp, Strikethrough, Subscript,
  Superscript, Table, Tag, TextCursorInput, Trash2, Type, Underline, Undo2, WrapText, X, ZoomIn, ZoomOut, ArrowDownToLine,
  Redo2, Rows3, Columns3, TableCellsMerge, TableCellsSplit, AlignVerticalJustifyCenter, BetweenHorizontalStart, MoveHorizontal,
  SquareRoundCorner, Sparkles, Wand2, Volume2, LetterText, Link2, Text, ALargeSmall, Droplet,
  Braces, Sheet,
} from 'lucide-react'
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
import { usePopover } from './usePopover'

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
  // Leave a contextual tab when its object is no longer selected; open the Picture or Shape tab on selecting one.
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
            onClick={() => { setTab(id); setCollapsed(false) }}
            onDoubleClick={() => setCollapsed((c) => !c)}>{label}</button>
        ))}
        <span className="spacer" />
        <button className="rb-collapse" title={collapsed ? 'Show the ribbon' : 'Hide the ribbon (double-click a tab also works)'} aria-label={collapsed ? 'Show the ribbon' : 'Hide the ribbon'}
          onClick={() => setCollapsed((c) => !c)}>{collapsed ? <ChevronDown /> : <ChevronUp />}</button>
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

/** A toolbar button: an icon, and a text label when `label` is given. */
export function B({ title, on, disabled, onClick, icon, label }: {
  title: string; on?: boolean; disabled?: boolean; onClick: () => void; icon: React.ReactNode; label?: string
}) {
  return (
    <button className={`rb-btn ${label ? 'labeled' : ''} ${on ? 'on' : ''}`} title={title} aria-label={label ? undefined : title} aria-pressed={on} disabled={disabled} onClick={onClick}>
      {icon}{label && <span className="rb-label">{label}</span>}
    </button>
  )
}

/** A set of related buttons. Groups are separated by a thin line. */
export const G = ({ children, label }: { children: React.ReactNode; label?: string }) => <div className="rb-group" role="group" aria-label={label}>{children}</div>

/** A button that opens a dropdown. `children` gets a close function. With `split`, the main part runs `split` directly. */
export function Menu({ title, label, icon, children, split, on, width = 240 }: {
  title: string; label?: string; icon: React.ReactNode; on?: boolean; width?: number
  children: (close: () => void) => React.ReactNode; split?: () => void
}) {
  const { open, setOpen, ref, style } = usePopover(width)
  const close = () => setOpen(false)
  return (
    <span className={`rb-menu ${open ? 'open' : ''}`} ref={ref}>
      {split ? (
        <>
          <button className={`rb-btn ${on ? 'on' : ''}`} title={title} aria-label={title} aria-pressed={on} onClick={split}>{icon}</button>
          <button className="rb-btn caret-btn" title={`${title} options`} aria-label={`${title} options`} aria-expanded={open} onClick={() => setOpen((v) => !v)}><ChevronDown /></button>
        </>
      ) : (
        <button className={`rb-btn ${label ? 'labeled' : ''} ${on ? 'on' : ''}`} title={title} aria-label={label ? undefined : title} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {icon}{label && <span className="rb-label">{label}</span>}<ChevronDown className="caret" />
        </button>
      )}
      {open && <div className="rb-pop" role="menu" style={{ ...style, minWidth: Math.min(width, 260) }}>{children(close)}</div>}
    </span>
  )
}

export function Item({ onClick, children, on, title, icon, hint }: { onClick: () => void; children: React.ReactNode; on?: boolean; title?: string; icon?: React.ReactNode; hint?: string }) {
  return (
    <button className={`rb-item ${on ? 'on' : ''}`} role="menuitem" title={title} onClick={onClick}>
      <span className="rb-item-ico">{icon ?? (on ? <Check /> : null)}</span>
      <span className="rb-item-text">{children}</span>
      {hint && <span className="rb-item-hint">{hint}</span>}
    </button>
  )
}
export const MenuSep = () => <div className="rb-menu-sep" />
export const MenuLabel = ({ children }: { children: React.ReactNode }) => <div className="rb-menu-label">{children}</div>

export function NumField({ label, value, onCommit, step = 1, unit, width = 54, icon }: { label: string; value: number | null | undefined; onCommit: (v: number | null) => void; step?: number; unit?: string; width?: number; icon?: React.ReactNode }) {
  const [v, setV] = useState(value == null ? '' : String(value))
  useEffect(() => { setV(value == null ? '' : String(value)) }, [value])
  const commit = () => { const n = v === '' ? null : parseFloat(v); if (n !== value && (n == null || !Number.isNaN(n))) onCommit(n) }
  return (
    <label className="rb-field" title={`${label}${unit ? ` (${unit})` : ''}`}>
      {icon ? <span className="rb-field-ico">{icon}</span> : <span className="rb-field-label">{label}</span>}
      <input type="number" step={step} value={v} placeholder="auto" aria-label={label} style={{ width }} onChange={(e) => setV(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') { commit(); (e.target as HTMLInputElement).blur() } }} />
      {unit && <em>{unit}</em>}
    </label>
  )
}

const ALIGN_ICONS = { left: <AlignLeft />, center: <AlignCenter />, right: <AlignRight />, justify: <AlignJustify /> }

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
        font: (ts.fontFamily as string) || '', size: ((ts.fontSize as string) || '').replace('pt', '').replace(/\.0+$/, ''),
        color: (ts.color as string) || null, hl: (e.getAttributes('highlight').color as string) || null, shading: (ts.shading as string) || null,
        bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), strike: e.isActive('strike'),
        ulVariant: (e.getAttributes('underline').variant as string) || 'single',
        sup: e.isActive('superscript'), sub: e.isActive('subscript'), effect: (ts.effect as string) || '', smallCaps: !!ts.smallCaps, allCaps: !!ts.allCaps,
        align: (['left', 'center', 'right', 'justify'] as const).find((a) => e.isActive({ textAlign: a })) || 'left',
        ul: e.isActive('bulletList'), ol: e.isActive('orderedList'), task: e.isActive('taskList'),
        styleId: (p.attrs.styleId as string) || (level ? `h${level}` : 'normal'),
        paraShading: (p.attrs.shading as string) || null, border: (p.attrs.border as string) || '', borderColor: (p.attrs.borderColor as string) || null,
        lineHeight: (p.attrs.lineHeight as string) || '',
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
  const clearFormatting = () => c().unsetAllMarks().setParagraphFormat({ styleId: null, shading: null, border: null }).run()

  return (
    <>
      <G label="Clipboard">
        <Menu title="Clipboard: paste, cut and copy" icon={<ClipboardPaste />} width={220}>
          {(close) => (
            <>
              <Item icon={<ClipboardPaste />} hint={`${modKey}+V`} onClick={() => { close(); editor.commands.focus(); if (!document.execCommand('paste')) toastMsg(`Press ${modKey}+V to paste.`) }}>Paste</Item>
              <Item icon={<Scissors />} hint={`${modKey}+X`} onClick={() => { close(); editor.commands.focus(); document.execCommand('cut') }}>Cut</Item>
              <Item icon={<Copy />} hint={`${modKey}+C`} onClick={() => { close(); editor.commands.focus(); document.execCommand('copy') }}>Copy</Item>
              <MenuSep />
              <Item icon={<TextCursorInput />} hint={`${modKey}+A`} onClick={() => { close(); c().selectAll().run() }}>Select all</Item>
            </>
          )}
        </Menu>
        <B title="Format painter: copy formatting, then select text to apply it" on={painter} onClick={app.formatPainter} icon={<Paintbrush />} />
      </G>

      <G label="Style">
        <Menu title="Paragraph style" label={curStyle.name} icon={<Type />} width={260}>
          {(close) => (
            <>
              <div className="style-list">
                {styles.slice(0, 40).map((st) => (
                  <button key={st.id} className={`style-row ${s.styleId === st.id ? 'on' : ''}`} title={`${st.name} (right-click to modify)`} onClick={() => { applyStyle(st); close() }}
                    onContextMenu={(e) => { e.preventDefault(); close(); openDialog({ kind: 'style', style: st, isNew: false }) }}>
                    <span style={cssToStyle(styleCss({ ...st, spaceBefore: undefined, spaceAfter: undefined, indent: undefined, firstLine: undefined, align: undefined, lineHeight: undefined, size: st.size ? Math.min(st.size, 16) : /^h[1-4]$/.test(st.id) ? [0, 16, 14, 13, 12][+st.id[1]] : undefined }))}
                      className={/^h[1-4]$/.test(st.id) && !docStyles[st.id] ? `style-h${st.id[1]}` : ''}>{st.name}</span>
                  </button>
                ))}
              </div>
              <MenuSep />
              <Item icon={<Plus />} onClick={() => { close(); newStyleFromSelection() }}>Create a style from this text…</Item>
              <Item icon={<Settings2 />} onClick={() => { close(); openDialog({ kind: 'style', style: curStyle, isNew: false }) }}>Modify “{curStyle.name}”…</Item>
              <Item icon={<ListTree />} onClick={() => { close(); openDialog({ kind: 'manageStyles' }) }}>Manage styles…</Item>
            </>
          )}
        </Menu>
      </G>

      <G label="Font">
        <select className="rb-select font" value={s.font} title="Font" aria-label="Font" style={{ fontFamily: s.font || undefined }}
          onChange={(e) => (e.target.value ? c().setFontFamily(e.target.value).run() : c().unsetFontFamily().run())}>
          <option value="">Calibri (Body)</option>
          {!fontKnown && <option value={s.font}>{fontLabel(s.font)}</option>}
          {fonts.map((f) => <option key={f.label} value={f.value} style={{ fontFamily: f.value }}>{f.label}</option>)}
        </select>
        <input className="rb-select size" list="rb-sizes" value={sizeText} placeholder="11" title="Font size" aria-label="Font size"
          onChange={(e) => { setSizeText(e.target.value); if (SIZES.includes(+e.target.value)) setSize(e.target.value) }}
          onKeyDown={(e) => { if (e.key === 'Enter') { setSize(sizeText); editor.commands.focus() } }} onBlur={() => { if (sizeText !== s.size) setSize(sizeText) }} />
        <datalist id="rb-sizes">{SIZES.map((n) => <option key={n} value={n} />)}</datalist>
      </G>

      <G label="Text">
        <B title={`Bold (${modKey}+B)`} on={s.bold} onClick={() => c().toggleBold().run()} icon={<Bold />} />
        <B title={`Italic (${modKey}+I)`} on={s.italic} onClick={() => c().toggleItalic().run()} icon={<Italic />} />
        <Menu title={`Underline (${modKey}+U)`} icon={<Underline />} on={s.underline} split={() => c().toggleUnderline().run()} width={250}>
          {(close) => (
            <>
              {(['single', 'double', 'thick', 'dotted', 'dashed', 'wavy'] as UnderlineVariant[]).map((v) => (
                <Item key={v} on={s.underline && s.ulVariant === v} onClick={() => { c().setUnderlineStyle(v).run(); close() }}>
                  <span className="ul-sample" style={{ textDecorationStyle: v === 'thick' || v === 'single' ? 'solid' : v, textDecorationThickness: v === 'thick' ? 3 : undefined }}>{v[0].toUpperCase() + v.slice(1)}</span>
                </Item>
              ))}
              <MenuSep />
              <MenuLabel>Underline colour</MenuLabel>
              <ColorPanel noneLabel="Automatic" onPick={(col) => { c().setUnderlineStyle((s.ulVariant as UnderlineVariant) || 'single', col).run(); close() }} />
            </>
          )}
        </Menu>
        <B title="Strikethrough" on={s.strike} onClick={() => c().toggleStrike().run()} icon={<Strikethrough />} />
        <B title="Subscript" on={s.sub} onClick={() => c().toggleSubscript().run()} icon={<Subscript />} />
        <B title="Superscript" on={s.sup} onClick={() => c().toggleSuperscript().run()} icon={<Superscript />} />
        <Menu title="More text formatting: size, case, effects and spacing" icon={<ALargeSmall />} on={!!s.effect || s.smallCaps || s.allCaps} width={250}>
          {(close) => (
            <>
              <Item icon={<Plus />} onClick={() => step(1)}>Grow font</Item>
              <Item icon={<Minus />} onClick={() => step(-1)}>Shrink font</Item>
              <MenuSep />
              <MenuLabel>Change case</MenuLabel>
              {(['sentence', 'lower', 'upper', 'title', 'toggle'] as const).map((m) => (
                <Item key={m} onClick={() => { c().changeCase(m).run(); close() }}>{{ sentence: 'Sentence case.', lower: 'lowercase', upper: 'UPPERCASE', title: 'Capitalize Each Word', toggle: 'tOGGLE cASE' }[m]}</Item>
              ))}
              <MenuSep />
              <MenuLabel>Text effects</MenuLabel>
              <div className="fx-grid">
                {(['shadow', 'outline', 'emboss', 'engrave', 'glow'] as TextEffect[]).map((fx) => (
                  <button key={fx} className={`fx-btn fx-${fx} ${s.effect === fx ? 'on' : ''}`} onClick={() => { c().setTextAttr('effect', s.effect === fx ? null : fx).run(); close() }}>{fx[0].toUpperCase() + fx.slice(1)}</button>
                ))}
              </div>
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
              <Item icon={<Eraser />} onClick={() => { c().setTextAttr('effect', null).setTextAttr('smallCaps', null).setTextAttr('allCaps', null).setTextAttr('letterSpacing', null).setTextAttr('hidden', null).run(); close() }}>Clear effects</Item>
              <Item icon={<Settings2 />} onClick={() => { close(); openDialog({ kind: 'font' }) }}>Font dialog: shading, scale and more…</Item>
            </>
          )}
        </Menu>
      </G>

      <G label="Colour">
        <ColorButton title="Font colour" icon={<Baseline />} value={s.color} onPick={(v) => (v ? c().setColor(v).run() : c().unsetColor().run())} />
        <ColorButton title="Highlight" icon={<Highlighter />} highlight noneLabel="No highlight" value={s.hl}
          onPick={(v) => (v ? c().setHighlight({ color: v }).run() : c().unsetHighlight().run())} />
      </G>

      <G label="Lists">
        <Menu title="Bullets" icon={<List />} on={s.ul} split={() => c().toggleBulletList().run()} width={250}>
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
        <Menu title="Numbering" icon={<ListOrdered />} on={s.ol} split={() => c().toggleOrderedList().run()}>
          {(close) => (
            <>
              <MenuLabel>Numbering library</MenuLabel>
              {NUMBER_FORMATS.map((f) => <Item key={f.id} onClick={() => { c().setNumberFormat(f.id as NumberFormat).run(); close() }}>{f.label}</Item>)}
              <MenuSep />
              <div className="rb-menu-field"><NumField label="Start at" value={null} onCommit={(n) => { if (n) { if (!editor.isActive('orderedList')) c().toggleOrderedList().run(); c().updateAttributes('orderedList', { start: n }).run() } close() }} /></div>
            </>
          )}
        </Menu>
        <B title="Checklist" on={s.task} onClick={() => c().toggleTaskList().run()} icon={<ListChecks />} />
        <B title={`Decrease indent (${modKey}+Shift+M)`} onClick={() => c().outdentParagraph().run()} icon={<IndentDecrease />} />
        <B title={`Increase indent (${modKey}+M)`} onClick={() => c().indentParagraph().run()} icon={<IndentIncrease />} />
      </G>

      <G label="Paragraph">
        {(['left', 'center', 'right', 'justify'] as const).map((a) => (
          <B key={a} title={a === 'justify' ? 'Justify' : `Align ${a}`} on={s.align === a} onClick={() => c().setTextAlign(a).run()} icon={ALIGN_ICONS[a]} />
        ))}
        <Menu title="Line and paragraph spacing" icon={<LineSpacingIcon />} width={240}>
          {(close) => (
            <>
              {['1', '1.15', '1.5', '2', '2.5', '3'].map((v) => <Item key={v} on={s.lineHeight === v} onClick={() => { c().setParagraphFormat({ lineHeight: v }).run(); close() }}>{v === '1' ? '1.0' : v}</Item>)}
              <MenuSep />
              <Item onClick={() => { c().setParagraphFormat({ spaceBefore: 12 }).run(); close() }}>Add space before paragraph</Item>
              <Item onClick={() => { c().setParagraphFormat({ spaceAfter: 0 }).run(); close() }}>Remove space after paragraph</Item>
              <Item icon={<Settings2 />} onClick={() => { close(); openDialog({ kind: 'paragraph' }) }}>Paragraph settings…</Item>
            </>
          )}
        </Menu>
        <Menu title="Borders and shading" icon={<BordersIcon />} on={!!s.border || !!s.paraShading} width={250}>
          {(close) => (
            <>
              {[['bottom', 'Bottom border'], ['top', 'Top border'], ['left', 'Left border'], ['right', 'Right border'], ['topbottom', 'Top and bottom'], ['box', 'Box']].map(([v, l]) => (
                <Item key={v} on={s.border === v} onClick={() => { setBorder(v); close() }}>{l}</Item>
              ))}
              <Item onClick={() => { setBorder(null); close() }}>No border</Item>
              <Item icon={<Minus />} onClick={() => { c().insertContent({ type: 'horizontalRule' }).run(); close() }}>Horizontal line</Item>
              <MenuSep />
              <MenuLabel>Border colour</MenuLabel>
              <ColorPanel noneLabel="Automatic" value={s.borderColor} onPick={(col) => { c().setParagraphFormat({ border: s.border || 'bottom', borderColor: col }).run(); close() }} />
              <MenuSep />
              <MenuLabel>Paragraph shading</MenuLabel>
              <ColorPanel noneLabel="No colour" value={s.paraShading} onPick={(col) => { c().setParagraphFormat({ shading: col }).run(); close() }} />
              <Item icon={<Settings2 />} onClick={() => { close(); openDialog({ kind: 'paragraph' }) }}>Borders and shading…</Item>
            </>
          )}
        </Menu>
        <B title="Show formatting marks" on={view.marks} onClick={() => setView('marks')} icon={<Pilcrow />} />
      </G>

      <G label="Editing">
        <B title={`Clear formatting (${modKey}+\\)`} onClick={clearFormatting} icon={<Eraser />} />
        <B title={`Find and replace (${modKey}+F)`} onClick={app.openFind} icon={<Search />} />
      </G>
    </>
  )
}

function toastMsg(msg: string) { window.dispatchEvent(new CustomEvent('folio:toast', { detail: msg })) }

function BordersIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 4h.01M8 4h.01M12 4h.01M16 4h.01M20 4h.01M4 8h.01M20 8h.01M4 12h.01M12 12h.01M20 12h.01M4 16h.01M20 16h.01M12 8h.01M12 16h.01M8 12h.01M16 12h.01" />
      <path d="M3 20h18" strokeWidth="2.4" />
    </svg>
  )
}

function LineSpacingIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M11 5h10M11 12h10M11 19h10" /><path d="m3 8 3-3 3 3" /><path d="m3 16 3 3 3-3" /><path d="M6 5v14" />
    </svg>
  )
}

function CustomBullet({ onPick }: { onPick: (s: string) => void }) {
  const [v, setV] = useState('')
  return (
    <div className="custom-bullet">
      <input value={v} placeholder="Any symbol or emoji" maxLength={3} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && v) onPick(v) }} />
      <button disabled={!v} onClick={() => onPick(v)}>Use</button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Insert

export function TableGrid({ onPick }: { onPick: (r: number, c: number) => void }) {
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
      <G label="Tables and pictures">
        <Menu title="Table" label="Table" icon={<Table />} width={230}>
          {(close) => (
            <>
              <TableGrid onPick={(r, col) => { c().insertTable({ rows: r, cols: col, withHeaderRow: true }).run(); close() }} />
              <MenuSep />
              <Item icon={<Settings2 />} onClick={() => { close(); app.insertTable() }}>Insert table…</Item>
              <MenuLabel>Quick tables</MenuLabel>
              {TABLE_STYLES.slice(1, 5).map((t) => (
                <Item key={t.id} icon={<span className="ts-swatch" style={{ background: t.header }} />} onClick={() => { c().insertTable({ rows: 4, cols: 3, withHeaderRow: true }).setTableAttr('tableStyle', t.id).setTableAttr('banded', true).run(); close() }}>
                  {t.name}
                </Item>
              ))}
            </>
          )}
        </Menu>
        <Menu title="Picture" label="Picture" icon={<Image />} width={220}>
          {(close) => (
            <>
              <Item icon={<FilePlus2 />} onClick={() => { close(); app.insertImage() }}>From this computer…</Item>
              <Item icon={<Link2 />} onClick={() => { close(); imageFromUrl() }}>From a web address…</Item>
            </>
          )}
        </Menu>
        <Menu title="Shapes" label="Shapes" icon={<Shapes />} width={200}>
          {(close) => (
            <div className="shape-grid">
              {SHAPES.map((sh) => (
                <button key={sh.kind} title={sh.label} className="shape-btn" onClick={() => { c().insertShape(sh.kind as ShapeKind).run(); close() }}
                  dangerouslySetInnerHTML={{ __html: shapeSvg({ shape: sh.kind, width: 28, height: sh.kind === 'line' ? 10 : 22, fill: '#4472c4', stroke: '#2f528f', strokeWidth: 1.5, text: '', textColor: '#fff' }) }} />
              ))}
            </div>
          )}
        </Menu>
        <B title="Text box" label="Text box" onClick={() => c().insertTextBox({}).run()} icon={<SquareDashed />} />
        <Menu title="Video or audio" label="Media" icon={<Film />} width={230}>
          {(close) => (
            <>
              <Item icon={<Film />} onClick={() => { close(); openDialog({ kind: 'media', mediaKind: 'video' }) }}>Video (file, YouTube or Vimeo)…</Item>
              <Item icon={<MusicIcon />} onClick={() => { close(); openDialog({ kind: 'media', mediaKind: 'audio' }) }}>Audio…</Item>
            </>
          )}
        </Menu>
      </G>
      <G label="Links and comments">
        <B title={`Link (${modKey}+L)`} label="Link" onClick={app.insertLink} icon={<Link />} />
        <B title={`New comment (${modKey}+Alt+M)`} label="Comment" onClick={app.addComment} icon={<MessageSquarePlus />} />
      </G>
      <G label="Header and footer">
        <Menu title="Header, footer and page numbers" label="Header & footer" icon={<PanelsTopLeft />} width={240}>
          {(close) => (
            <>
              <Item onClick={() => { close(); openDialog({ kind: 'pageSetup', tab: 'layout' }) }}>Edit header and footer…</Item>
              <MenuSep />
              <MenuLabel>Page numbers</MenuLabel>
              {[['Page {page} of {pages}', 'center', 'Bottom, “Page 1 of 3”'], ['{page}', 'center', 'Bottom centre'], ['{page}', 'right', 'Bottom right']].map(([t, a, l]) => (
                <Item key={l} icon={<Hash />} onClick={() => { setPage({ ...page, footer: { text: t, align: a as 'center' } }); close() }}>{l}</Item>
              ))}
              <Item icon={<Hash />} onClick={() => { setPage({ ...page, header: { text: '{page}', align: 'right' } }); close() }}>Top right</Item>
              <Item icon={<X />} onClick={() => { setPage({ ...page, footer: { ...page.footer, text: '' } }); close() }}>Remove page numbers</Item>
            </>
          )}
        </Menu>
      </G>
      <G label="Fields">
        <Menu title="Fill-in fields and mail merge. Tip: type {{Name}} to make a field." label="Fields" icon={<Braces />} width={250}>
          {(close) => {
            const names = fieldsIn(editor.state.doc)
            return (
              <>
                {names.length > 0 && <MenuLabel>Insert a field</MenuLabel>}
                {names.slice(0, 8).map((n) => <Item key={n} icon={<Braces />} onClick={() => { c().insertField(n).run(); close() }}>«{n}»</Item>)}
                {names.length > 0 && <MenuSep />}
                <Item icon={<TextCursorInput />} onClick={() => { close(); app.fillFields() }}>New field or fill in…</Item>
                <Item icon={<Sheet />} onClick={() => { close(); app.mailMerge() }}>Mail merge from a spreadsheet…</Item>
              </>
            )
          }}
        </Menu>
      </G>
      <G label="Symbols">
        <B title="Equation (Alt+=)" label="Equation" onClick={() => app.insertEquation(false)} icon={<Sigma />} />
        <B title="Symbol" label="Symbol" onClick={app.insertSymbol} icon={<Omega />} />
      </G>
      <G label="More">
        <Menu title="More things to insert" label="More" icon={<Ellipsis />} width={250}>
          {(close) => (
            <>
              <Item icon={<ArrowDownToLine />} hint={`${modKey}+Enter`} onClick={() => { c().setPageBreak().run(); close() }}>Page break</Item>
              <Item icon={<FilePlus2 />} onClick={() => { c().setPageBreak().setPageBreak().run(); close() }}>Blank page</Item>
              <Item icon={<BookOpen />} onClick={() => { c().insertContentAt(0, '<p data-style="title">Document title</p><p data-style="subtitle">Subtitle or author</p><div data-page-break></div>').run(); close() }}>Cover page</Item>
              <MenuSep />
              <Item icon={<ListTree />} onClick={() => { c().insertTableOfContents().run(); close() }}>Table of contents</Item>
              <Item icon={<Superscript />} onClick={() => { c().insertFootnote('').run(); close() }}>Footnote</Item>
              <Item icon={<Bookmark />} onClick={() => { close(); openDialog({ kind: 'bookmark' }) }}>Bookmark…</Item>
              <Item icon={<Link2 />} onClick={() => { close(); openDialog({ kind: 'crossref' }) }}>Cross-reference…</Item>
              <MenuSep />
              <Item icon={<LetterText />} onClick={() => { c().setDropCap(!editor.getAttributes('paragraph').dropCap).run(); close() }}>Drop cap</Item>
              <Item icon={<Minus />} onClick={() => { c().setHorizontalRule().run(); close() }}>Horizontal line</Item>
              <MenuSep />
              <MenuLabel>Date and time</MenuLabel>
              {dates.map((d) => <Item key={d} onClick={() => { c().insertContent(d).run(); close() }}>{d}</Item>)}
            </>
          )}
        </Menu>
      </G>
    </>
  )
}

function MusicIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></svg>
}

// ---------------------------------------------------------------------------
// Design: document themes and page background

const WATERMARKS = ['CONFIDENTIAL', 'DRAFT', 'DO NOT COPY', 'SAMPLE', 'URGENT', 'ASAP']

function PageBackground({ page, setPage, openDialog }: Pick<RibbonProps, 'page' | 'setPage' | 'openDialog'>) {
  return (
    <G label="Page background">
      <ColorButton title="Page colour" icon={<PaintBucket />} noneLabel="No colour" value={page.pageColor} onPick={(v) => setPage({ ...page, pageColor: v })} />
      <Menu title="Watermark" label="Watermark" icon={<Stamp />} on={!!page.watermark?.text} width={220}>
        {(close) => (
          <>
            {WATERMARKS.map((w) => (
              <Item key={w} on={page.watermark?.text === w} onClick={() => { setPage({ ...page, watermark: { text: w, color: '#c0c0c0', opacity: 0.45, diagonal: true } }); close() }}>{w}</Item>
            ))}
            <MenuSep />
            <Item icon={<Settings2 />} onClick={() => { close(); openDialog({ kind: 'pageSetup', tab: 'background' }) }}>Custom watermark…</Item>
            <Item icon={<X />} onClick={() => { setPage({ ...page, watermark: null }); close() }}>Remove watermark</Item>
          </>
        )}
      </Menu>
      <Menu title="Page borders" label="Borders" icon={<Square />} on={!!page.pageBorder} width={250}>
        {(close) => (
          <>
            {(['solid', 'double', 'dashed', 'dotted'] as const).map((st) => (
              <Item key={st} on={page.pageBorder?.style === st} onClick={() => { setPage({ ...page, pageBorder: { color: '#404040', width: st === 'double' ? 3 : 1.5, ...page.pageBorder, style: st } }); close() }}>
                <span className="pb-sample" style={{ borderStyle: st }} /> {st[0].toUpperCase() + st.slice(1)}
              </Item>
            ))}
            <Item icon={<X />} onClick={() => { setPage({ ...page, pageBorder: null }); close() }}>No border</Item>
            <MenuSep />
            <MenuLabel>Border colour</MenuLabel>
            <ColorPanel noneLabel="Automatic" value={page.pageBorder?.color} onPick={(col) => { setPage({ ...page, pageBorder: { style: 'solid', width: 1.5, ...page.pageBorder, color: col || '#404040' } }); close() }} />
          </>
        )}
      </Menu>
    </G>
  )
}

function DesignTab(props: RibbonProps) {
  const { applyDocTheme, openDialog, docStyles } = props
  const themes = loadDocThemes()
  return (
    <>
      <G label="Document themes">
        <div className="doc-theme-row">
          {themes.map((t) => (
            <button key={t.id} className={`doc-theme-chip ${docStyles.h1?.font === t.headingFont && docStyles.h1?.color === t.heading ? 'on' : ''}`} title={`Apply the ${t.name} theme to this document`} onClick={() => applyDocTheme(t)}>
              <span className="dt-h" style={{ fontFamily: t.headingFont, color: t.heading }}>Aa</span>
              <em>{t.name}</em>
            </button>
          ))}
        </div>
        <B title="Create, save and manage document themes" label="Themes" onClick={() => openDialog({ kind: 'themes', tab: 'doc' })} icon={<Palette />} />
        <B title="Manage styles" label="Styles" onClick={() => openDialog({ kind: 'manageStyles' })} icon={<Type />} />
      </G>
      <PageBackground {...props} />
    </>
  )
}

// ---------------------------------------------------------------------------
// Layout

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
      <G label="Page setup">
        <Menu title="Margins" label="Margins" icon={<Ruler />} width={280}>
          {(close) => (
            <>
              {MARGIN_PRESETS.map((x) => (
                <Item key={x.name} on={JSON.stringify(x.m) === JSON.stringify(m)} onClick={() => { setPage({ ...page, margins: x.m }); close() }} hint={`${x.m.top} · ${x.m.bottom} · ${x.m.left} · ${x.m.right} cm`}>
                  {x.name}
                </Item>
              ))}
              <MenuSep />
              <Item icon={<Settings2 />} onClick={() => { close(); openDialog({ kind: 'pageSetup', tab: 'margins' }) }}>Custom margins…</Item>
            </>
          )}
        </Menu>
        <Menu title="Orientation" label={page.landscape ? 'Landscape' : 'Portrait'} icon={<RectangleHorizontal style={{ transform: page.landscape ? undefined : 'rotate(90deg)' }} />} width={180}>
          {(close) => (
            <>
              <Item on={!page.landscape} onClick={() => { setPage({ ...page, landscape: false }); close() }}>Portrait</Item>
              <Item on={page.landscape} onClick={() => { setPage({ ...page, landscape: true }); close() }}>Landscape</Item>
            </>
          )}
        </Menu>
        <Menu title="Paper size" label={page.size} icon={<Maximize2 />} width={240}>
          {(close) => (
            <>
              {Object.entries(PAGE_MM).map(([k, d]) => (
                <Item key={k} on={page.size === k} onClick={() => { setPage({ ...page, size: k as PaperSize }); close() }} hint={`${d.w} × ${d.h} mm`}>{k}</Item>
              ))}
              <MenuSep />
              <Item icon={<Settings2 />} onClick={() => { close(); openDialog({ kind: 'pageSetup', tab: 'paper' }) }}>Custom paper size…</Item>
            </>
          )}
        </Menu>
        <Menu title="Columns" label="Columns" icon={<Columns2 />} width={230}>
          {(close) => (
            <>
              {[1, 2, 3, 4].map((n) => <Item key={n} on={p.cols === n} onClick={() => { c().setColumns(n).run(); close() }}>{['One', 'Two', 'Three', 'Four'][n - 1]}</Item>)}
              <MenuSep />
              <Item on={p.rule} onClick={() => { if (p.cols > 1) c().updateAttributes('columns', { rule: !p.rule }).run(); close() }}>Line between columns</Item>
              <p className="muted small rb-note">Select paragraphs first to put only those in columns.</p>
            </>
          )}
        </Menu>
        <Menu title="Breaks" label="Breaks" icon={<ArrowDownToLine />} width={260}>
          {(close) => (
            <>
              <Item hint={`${modKey}+Enter`} onClick={() => { c().setPageBreak().run(); close() }}>Page break</Item>
              <Item onClick={() => { c().setParagraphFormat({ pageBreakBefore: true }).run(); close() }}>Start this paragraph on a new page</Item>
              <Item onClick={() => { c().setParagraphFormat({ keepNext: true }).run(); close() }}>Keep with next</Item>
            </>
          )}
        </Menu>
        <B title="Page setup: margins, paper, header and footer, background" label="Page setup" onClick={() => openDialog({ kind: 'pageSetup' })} icon={<Settings2 />} />
      </G>
      <G label="Indent">
        <span className="rb-caption">Indent</span>
        <NumField label="Left indent" icon={<IndentIncrease />} value={p.indent} unit="cm" step={0.25} onCommit={(v) => c().setParagraphFormat({ indent: v || 0 }).run()} />
        <NumField label="Right indent" icon={<IndentDecrease />} value={p.right} unit="cm" step={0.25} onCommit={(v) => c().setParagraphFormat({ rightIndent: v || null }).run()} />
      </G>
      <G label="Spacing">
        <span className="rb-caption">Spacing</span>
        <NumField label="Space before" icon={<BetweenHorizontalStart style={{ transform: 'scaleY(-1)' }} />} value={p.before} unit="pt" step={6} onCommit={(v) => c().setParagraphFormat({ spaceBefore: v ?? undefined }).run()} />
        <NumField label="Space after" icon={<BetweenHorizontalStart />} value={p.after} unit="pt" step={6} onCommit={(v) => c().setParagraphFormat({ spaceAfter: v ?? undefined }).run()} />
        <B title="Paragraph settings" onClick={() => openDialog({ kind: 'paragraph' })} icon={<Settings2 />} />
      </G>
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
      <G label="Contents and notes">
        <B title="Table of contents (updates by itself)" label="Contents" onClick={() => c().insertTableOfContents().run()} icon={<ListTree />} />
        <B title={`Insert footnote (${modKey}+Alt+F)`} label="Footnote" onClick={() => c().insertFootnote('').run()} icon={<Superscript />} />
        <Menu title="Insert caption" label="Caption" icon={<Captions />} width={200}>
          {(close) => (['Figure', 'Table', 'Equation'] as const).map((k) => <Item key={k} onClick={() => { caption(k); close() }}>{k} caption</Item>)}
        </Menu>
      </G>
      <G label="Links">
        <B title="Bookmark" label="Bookmark" onClick={() => openDialog({ kind: 'bookmark' })} icon={<Bookmark />} />
        <B title="Cross-reference" label="Cross-reference" onClick={() => openDialog({ kind: 'crossref' })} icon={<Link2 />} />
      </G>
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
      <G label="Proofing">
        <B title="Underline misspelled words" label="Spelling" on={spell} onClick={() => { editor.view.dom.setAttribute('spellcheck', String(!spell)); setSpell(!spell) }} icon={<SpellCheck />} />
        <B title="Word count" label="Word count" onClick={count} icon={<Text />} />
        <B title="Check the document for messy formatting and small mistakes" label="Check document" onClick={app.showCheck} icon={<Wand2 />} />
        <B title="Read aloud from the cursor, with your computer's voices" label="Read aloud" onClick={app.readAloud} icon={<Volume2 />} />
      </G>
      <G label="Comments">
        <B title={`New comment (${modKey}+Alt+M)`} label="New comment" onClick={app.addComment} icon={<MessageSquarePlus />} />
        <B title="Show comments" label="Comments" onClick={app.showComments} icon={<MessagesSquare />} />
      </G>
      <G label="Tracking">
        <B title={`Track changes (${modKey}+Shift+E)`} label="Track changes" on={t.tracking} onClick={() => { editor.chain().focus().setTrackChanges(!t.tracking).run(); if (!t.tracking) app.showChanges() }} icon={<FileDiff />} />
        <B title="Accept all changes" label="Accept all" onClick={() => editor.chain().focus().acceptAllChanges().run()} icon={<Check />} />
        <B title="Reject all changes" label="Reject all" onClick={() => editor.chain().focus().rejectAllChanges().run()} icon={<X />} />
        <B title="Show the changes panel" label="Changes" onClick={app.showChanges} icon={<PanelRight />} />
      </G>
      <G label="History">
        <B title="Version history" label="Versions" onClick={app.showHistory} icon={<FileClock />} />
      </G>
    </>
  )
}

// ---------------------------------------------------------------------------
// View

function ViewTab({ view, setView, setZoom, appThemeId, useAppTheme, openDialog }: RibbonProps) {
  const themes = loadAppThemes()
  const cur = themes.find((t) => t.id === appThemeId) || themes[0]
  return (
    <>
      <G label="App theme">
        <Menu title="Folio's colours" label={cur.name} icon={<span className="theme-dot" style={{ background: cur.colors.bg, borderColor: cur.colors.line }}><i style={{ background: cur.colors.accent }} /></span>} width={240}>
          {(close) => (
            <>
              <MenuLabel>App theme</MenuLabel>
              {themes.map((t) => (
                <Item key={t.id} on={appThemeId === t.id} icon={<span className="theme-dot" style={{ background: t.colors.bg, borderColor: t.colors.line }}><i style={{ background: t.colors.accent }} /></span>} onClick={() => { useAppTheme(t); close() }}>{t.name}</Item>
              ))}
              <MenuSep />
              <Item icon={<Palette />} onClick={() => { close(); openDialog({ kind: 'themes', tab: 'app' }) }}>Create your own theme…</Item>
            </>
          )}
        </Menu>
      </G>
      <G label="Show">
        <B title="Navigation pane (outline)" label="Outline" on={view.outline} onClick={() => setView('outline')} icon={<PanelLeft />} />
        <B title="Side pane: format, comments and changes" label="Side pane" on={view.side} onClick={() => setView('side')} icon={<PanelRight />} />
        <B title="Formatting marks" label="Marks" on={view.marks} onClick={() => setView('marks')} icon={<Pilcrow />} />
        <B title={`Focus mode (${modKey}+Shift+F)`} label="Focus" on={view.focus} onClick={() => setView('focus')} icon={<Focus />} />
      </G>
      <G label="Zoom">
        <B title="Zoom out" onClick={() => setZoom(Math.max(0.3, +(view.zoom - 0.1).toFixed(1)))} icon={<ZoomOut />} />
        <button className={`rb-btn labeled zoom-pct ${!view.fit && view.zoom === 1 ? 'on' : ''}`} title="Zoom to 100%" onClick={() => setZoom(1)}>{Math.round(view.zoom * 100)}%</button>
        <B title="Zoom in" onClick={() => setZoom(Math.min(3, +(view.zoom + 0.1).toFixed(1)))} icon={<ZoomIn />} />
        <B title="Fit the page to the window" label="Page width" on={view.fit} onClick={() => setZoom('fit')} icon={<MoveHorizontal />} />
      </G>
    </>
  )
}

// ---------------------------------------------------------------------------
// Add-ons

function AddonsTab({ addons, runAddon, openDialog }: RibbonProps) {
  const on = addons.filter((a) => a.enabled)
  return (
    <>
      <G label="My add-ons">
        {on.length === 0 && <span className="muted small rb-note">No add-ons turned on.</span>}
        {on.map((a) => (
          <button key={a.id} className="rb-btn labeled addon" title={`${a.name}${a.description ? `: ${a.description}` : ''}${a.shortcut ? ` (${a.shortcut})` : ''}`} onClick={() => runAddon(a)}
            onContextMenu={(e) => { e.preventDefault(); openDialog({ kind: 'addons', editId: a.id }) }}>
            <span className="addon-ico">{a.icon || '★'}</span><span className="rb-label">{a.name}</span>
          </button>
        ))}
      </G>
      <G label="Customize">
        <B title="Create an add-on" label="New add-on" onClick={() => openDialog({ kind: 'addons', editId: 'new' })} icon={<Plus />} />
        <B title="Manage, import and share add-ons" label="Manage" onClick={() => openDialog({ kind: 'addons' })} icon={<Puzzle />} />
      </G>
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
      return { style: (a.tableStyle as string) || '', banded: !!a.banded, borders: (a.borders as string) || 'all', borderColor: (a.borderColor as string) || null, align: (a.tableAlign as string) || 'left', cellBg: (cell.background as string) || null, valign: (cell.verticalAlign as string) || 'top', col, header, formula: (cell.formula as string) || '' }
    },
  })
  const cur = TABLE_STYLES.find((s) => s.id === t.style)
  return (
    <>
      <G label="Table style">
        <Menu title="Table style" label="Style" icon={<TsPreview s={cur} small />} width={250}>
          {(close) => (
            <>
              <MenuLabel>Table styles</MenuLabel>
              <div className="ts-gallery">
                <button className={`ts-card ${!t.style ? 'on' : ''}`} title="No style" onClick={() => { c().setTableAttr('tableStyle', null).run(); close() }}><TsPreview /></button>
                {TABLE_STYLES.map((s) => (
                  <button key={s.id} className={`ts-card ${t.style === s.id ? 'on' : ''}`} title={s.name} onClick={() => { c().setTableAttr('tableStyle', s.id).run(); close() }}><TsPreview s={s} /></button>
                ))}
              </div>
            </>
          )}
        </Menu>
        <B title="Header row" label="Header row" on={t.header} onClick={() => c().toggleHeaderRow().run()} icon={<PanelsTopLeft />} />
        <B title="Banded rows" label="Banded" on={t.banded} onClick={() => c().setTableAttr('banded', t.banded ? null : true).run()} icon={<Rows3 />} />
      </G>
      <G label="Borders and shading">
        <ColorButton title="Cell shading" icon={<PaintBucket />} noneLabel="No colour" value={t.cellBg} onPick={(v) => c().setCellAttribute2('background', v).run()} />
        <Menu title="Table borders" icon={<Grid2x2 />} width={250}>
          {(close) => (
            <>
              {[['all', 'All borders'], ['outer', 'Outside borders'], ['horizontal', 'Horizontal lines only'], ['none', 'No borders']].map(([v, l]) => (
                <Item key={v} on={t.borders === v} onClick={() => { c().setTableAttr('borders', v).run(); close() }}>{l}</Item>
              ))}
              <MenuSep />
              <MenuLabel>Border colour</MenuLabel>
              <ColorPanel noneLabel="Automatic" value={t.borderColor} onPick={(v) => { c().setTableAttr('borderColor', v).run(); close() }} />
            </>
          )}
        </Menu>
      </G>
      <G label="Rows and columns">
        <Menu title="Insert rows and columns" label="Insert" icon={<Plus />} width={210}>
          {(close) => (
            <>
              <Item icon={<Rows3 />} onClick={() => { c().addRowBefore().run(); close() }}>Row above</Item>
              <Item icon={<Rows3 />} onClick={() => { c().addRowAfter().run(); close() }}>Row below</Item>
              <Item icon={<Columns3 />} onClick={() => { c().addColumnBefore().run(); close() }}>Column left</Item>
              <Item icon={<Columns3 />} onClick={() => { c().addColumnAfter().run(); close() }}>Column right</Item>
            </>
          )}
        </Menu>
        <Menu title="Delete rows, columns or the table" label="Delete" icon={<Trash2 />} width={210}>
          {(close) => (
            <>
              <Item onClick={() => { c().deleteRow().run(); close() }}>Delete row</Item>
              <Item onClick={() => { c().deleteColumn().run(); close() }}>Delete column</Item>
              <MenuSep />
              <Item icon={<Trash2 />} onClick={() => { c().deleteTable().run(); close() }}>Delete table</Item>
            </>
          )}
        </Menu>
        <B title="Merge cells" onClick={() => c().mergeCells().run()} icon={<TableCellsMerge />} />
        <B title="Split cell" onClick={() => c().splitCell().run()} icon={<TableCellsSplit />} />
      </G>
      <G label="Alignment">
        <Menu title="Cell and table alignment" label="Align" icon={<AlignVerticalJustifyCenter />} width={220}>
          {(close) => (
            <>
              <MenuLabel>Text in cell</MenuLabel>
              {(['top', 'middle', 'bottom'] as const).map((v) => <Item key={v} on={t.valign === v} onClick={() => { c().setCellAttribute2('verticalAlign', v).run(); close() }}>{v[0].toUpperCase() + v.slice(1)}</Item>)}
              <MenuSep />
              <MenuLabel>Table on the page</MenuLabel>
              {(['left', 'center', 'right'] as const).map((v) => <Item key={v} on={t.align === v} icon={ALIGN_ICONS[v]} onClick={() => { c().setTableAttr('tableAlign', v === 'left' ? null : v).run(); close() }}>{v === 'center' ? 'Centre' : v[0].toUpperCase() + v.slice(1)}</Item>)}
            </>
          )}
        </Menu>
        <Menu title="Formula: sums, averages and more, kept up to date" label="Formula" icon={<Sigma />} on={!!t.formula} width={260}>
          {(close) => (
            <>
              <MenuLabel>Insert a live formula in this cell</MenuLabel>
              {[['SUM(ABOVE)', 'Sum of the cells above'], ['SUM(LEFT)', 'Sum of the cells to the left'], ['AVERAGE(ABOVE)', 'Average of the cells above'], ['COUNT(ABOVE)', 'Count the numbers above'], ['MIN(ABOVE)', 'Smallest above'], ['MAX(ABOVE)', 'Largest above']].map(([f, l]) => (
                <Item key={f} on={t.formula === f} hint={f} onClick={() => { c().setCellFormula(f).run(); close() }}>{l}</Item>
              ))}
              <MenuSep />
              <FormulaField initial={t.formula || ''} onApply={(f) => { c().setCellFormula(f || null).run(); close() }} />
              {t.formula && <Item icon={<X />} onClick={() => { c().setCellFormula(null).run(); close() }}>Remove formula (keep the number)</Item>}
            </>
          )}
        </Menu>
        <B title="Sort A to Z by this column" onClick={() => c().sortTable(t.col, false).run()} icon={<ArrowDownAZ />} />
        <B title="Sort Z to A by this column" onClick={() => c().sortTable(t.col, true).run()} icon={<ArrowUpAZ />} />
      </G>
    </>
  )
}

function FormulaField({ initial, onApply }: { initial: string; onApply: (f: string) => void }) {
  const [v, setV] = useState(initial)
  return (
    <div className="formula-field">
      <span>=</span>
      <input value={v} placeholder="e.g. B2*C2 or SUM(B2:B6)*1.2" onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') onApply(v) }} aria-label="Custom formula" />
      <button onClick={() => onApply(v)}>Apply</button>
      <p className="muted small">Columns are A, B, C…, rows 1, 2, 3…. Functions: SUM, AVERAGE, COUNT, MIN, MAX, PRODUCT, ROUND. Use ABOVE, LEFT, BELOW or RIGHT for whole runs of cells.</p>
    </div>
  )
}

function TsPreview({ s, small }: { s?: (typeof TABLE_STYLES)[number]; small?: boolean }) {
  return (
    <svg width={small ? 18 : 44} height={small ? 14 : 32} viewBox="0 0 44 32" aria-hidden className="ts-preview">
      {[0, 1, 2, 3].map((r) => [0, 1, 2].map((col) => (
        <rect key={`${r}${col}`} x={col * 14 + 1} y={r * 7.5 + 1} width="14" height="7.5"
          fill={!s ? 'transparent' : r === 0 ? s.header : s.band && r % 2 === 0 ? s.band : '#fff'} stroke={s ? s.border : 'currentColor'} strokeWidth={small ? 1.6 : 0.6} />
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
      <G label="Picture style">
        <ColorButton title="Picture border" icon={<Square />} noneLabel="No border" value={a.border as string} onPick={(v) => set({ border: v })} />
        <B title="Shadow" label="Shadow" on={!!a.shadow} onClick={() => set({ shadow: a.shadow ? null : true })} icon={<Sparkles />} />
        <B title="Rounded corners" label="Rounded" on={!!a.radius} onClick={() => set({ radius: a.radius ? null : 12 })} icon={<SquareRoundCorner />} />
        <Menu title="Colour" label="Colour" icon={<Droplet />} width={180}>
          {(close) => [['', 'Original'], ['gray', 'Greyscale'], ['sepia', 'Sepia'], ['bright', 'Brighter'], ['faded', 'Washout']].map(([v, l]) => (
            <Item key={l} on={(a.filter || '') === v} onClick={() => { set({ filter: v || null }); close() }}>{l}</Item>
          ))}
        </Menu>
      </G>
      <G label="Arrange">
        <Menu title="Wrap text" label="Wrap" icon={<WrapText />} width={250}>
          {(close) => [['', 'In line with text'], ['left', 'Square, picture on the left'], ['right', 'Square, picture on the right']].map(([v, l]) => (
            <Item key={l} on={(a.wrap || '') === v} onClick={() => { set({ wrap: v || null }); close() }}>{l}</Item>
          ))}
        </Menu>
        {(['left', 'center', 'right'] as const).map((v) => <B key={v} title={`Align ${v}`} on={a.align === v} onClick={() => set({ align: v, wrap: null })} icon={ALIGN_ICONS[v]} />)}
        <Menu title="Rotate and flip" icon={<RotateCw />} width={200}>
          {(close) => (
            <>
              <Item onClick={() => { set({ rotate: (rotate + 90) % 360 || null, flip: null }); close() }}>Rotate right 90°</Item>
              <Item onClick={() => { set({ rotate: (rotate + 270) % 360 || null, flip: null }); close() }}>Rotate left 90°</Item>
              <Item on={a.flip === 'h'} icon={<FlipHorizontal2 />} onClick={() => { set({ flip: a.flip === 'h' ? null : 'h', rotate: null }); close() }}>Flip horizontal</Item>
              <Item on={a.flip === 'v'} onClick={() => { set({ flip: a.flip === 'v' ? null : 'v', rotate: null }); close() }}>Flip vertical</Item>
            </>
          )}
        </Menu>
      </G>
      <G label="Size">
        <NumField label="Width" value={a.width ? Math.round(+(a.width as number)) : null} unit="px" step={10} width={56} onCommit={(v) => set({ width: v || null, height: null })} />
        <B title="Reset picture" onClick={() => set({ width: null, height: null, border: null, shadow: null, radius: null, rotate: null, flip: null, filter: null, wrap: null })} icon={<Undo2 />} />
      </G>
      <G label="Caption">
        <B title="Add a caption below" label="Caption" onClick={caption} icon={<Tag />} />
        <label className="rb-field wide"><span className="rb-field-label">Alt text</span><input defaultValue={(a.alt as string) || ''} onBlur={(e) => set({ alt: e.target.value || null })} placeholder="Describe the picture" /></label>
      </G>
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
      <G label="Shape style">
        <Menu title="Change shape" label="Shape" icon={<Shapes />} width={200}>
          {(close) => (
            <div className="shape-grid">
              {SHAPES.map((sh) => (
                <button key={sh.kind} title={sh.label} className={`shape-btn ${a.shape === sh.kind ? 'on' : ''}`} onClick={() => { set({ shape: sh.kind }); close() }}
                  dangerouslySetInnerHTML={{ __html: shapeSvg({ shape: sh.kind, width: 28, height: sh.kind === 'line' ? 10 : 22, fill: '#4472c4', stroke: '#2f528f', strokeWidth: 1.5, text: '', textColor: '#fff' }) }} />
              ))}
            </div>
          )}
        </Menu>
        <ColorButton title="Shape fill" icon={<PaintBucket />} noneLabel="No fill" value={a.fill as string} onPick={(v) => set({ fill: v || 'none' })} />
        <ColorButton title="Shape outline" icon={<Square />} noneLabel="No outline" value={a.stroke as string} onPick={(v) => set({ stroke: v || 'none' })} />
        <NumField label="Outline width" icon={<Minus />} value={a.strokeWidth as number} unit="px" step={1} width={40} onCommit={(v) => set({ strokeWidth: v ?? 0 })} />
      </G>
      <G label="Text">
        <ColorButton title="Text colour" icon={<Baseline />} value={a.textColor as string} onPick={(v) => set({ textColor: v || '#000000' })} />
        <label className="rb-field wide"><span className="rb-field-label">Text</span><input defaultValue={(a.text as string) || ''} key={String(a.text)} onBlur={(e) => set({ text: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') set({ text: (e.target as HTMLInputElement).value }) }} placeholder="Text inside the shape" /></label>
      </G>
      <G label="Size and position">
        <NumField label="Width" value={a.width as number} unit="px" step={10} onCommit={(v) => set({ width: Math.max(10, v || 10) })} />
        <NumField label="Height" value={a.height as number} unit="px" step={10} onCommit={(v) => set({ height: Math.max(6, v || 6) })} />
        <Menu title="Wrap text" label="Wrap" icon={<WrapText />} width={200}>
          {(close) => [['none', 'In line with text'], ['left', 'Float left'], ['right', 'Float right']].map(([v, l]) => (
            <Item key={v} on={a.float === v} onClick={() => { set({ float: v }); close() }}>{l}</Item>
          ))}
        </Menu>
      </G>
    </>
  )
}

// ---------------------------------------------------------------------------
// Text box (contextual)

function TextBoxTab({ editor }: RibbonProps) {
  const a = useEditorState({ editor, selector: ({ editor: e }) => ({ ...e.getAttributes('textBox') }) }) as Record<string, unknown>
  const set = (attrs: Record<string, unknown>) => editor.chain().focus().updateAttributes('textBox', attrs).run()
  const pos = (a.float as string) || 'none'
  return (
    <>
      <G label="Text box style">
        <ColorButton title="Fill" icon={<PaintBucket />} noneLabel="No fill" value={a.fill as string} onPick={(v) => set({ fill: v || 'transparent' })} />
        <ColorButton title="Border" icon={<Square />} noneLabel="No border" value={a.border as string} onPick={(v) => set({ border: v || 'transparent' })} />
        <B title="Rounded corners" label="Rounded" on={!!a.radius} onClick={() => set({ radius: a.radius ? 0 : 10 })} icon={<SquareRoundCorner />} />
      </G>
      <G label="Position">
        <Menu title="Position" label={pos === 'none' ? 'In line' : pos === 'center' ? 'Centred' : `Float ${pos}`} icon={<WrapText />} width={200}>
          {(close) => (['none', 'left', 'center', 'right'] as const).map((v) => (
            <Item key={v} on={pos === v} onClick={() => { set({ float: v }); close() }}>{v === 'none' ? 'Full width, in line' : v === 'center' ? 'Centred' : `Float ${v}`}</Item>
          ))}
        </Menu>
        <NumField label="Width" value={a.width as number} unit="px" step={20} onCommit={(v) => set({ width: Math.max(60, v || 60) })} />
      </G>
    </>
  )
}

// ---------------------------------------------------------------------------
// Undo and redo, shown in the top bar next to the document name.

export function UndoRedo({ editor }: { editor: Editor }) {
  const s = useEditorState({ editor, selector: ({ editor: e }) => ({ undo: e.can().undo(), redo: e.can().redo() }) })
  return (
    <span className="undo-redo">
      <button className="icon-btn" title={`Undo (${modKey}+Z)`} aria-label="Undo" disabled={!s.undo} onMouseDown={(e) => e.preventDefault()} onClick={() => editor.chain().focus().undo().run()}><Undo2 /></button>
      <button className="icon-btn" title={`Redo (${modKey}+Shift+Z)`} aria-label="Redo" disabled={!s.redo} onMouseDown={(e) => e.preventDefault()} onClick={() => editor.chain().focus().redo().run()}><Redo2 /></button>
    </span>
  )
}
