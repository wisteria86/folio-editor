// The presentation ribbon, in the same one-row style as the document ribbon: Home, Insert, Design,
// Transitions, Animations, Slide Show and View, plus Shape, Picture, Table and Chart tabs that
// appear when one is selected.
import { useEffect, useRef, useState } from 'react'
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, ALargeSmall, ArrowDownToLine, ArrowUpToLine, Baseline, Bold, BringToFront, ChartArea, ChartBar, ChartColumn,
  ChartLine, ChartPie, ChartScatter, ChevronDown, ChevronUp, ClipboardPaste, Copy, CopyPlus, Crop, Eraser, Eye, EyeOff, FlipHorizontal2, FlipVertical2,
  Grid3x3, Highlighter, Image, IndentDecrease, IndentIncrease, Italic, LayoutTemplate, Link, List, ListOrdered, Minus, MonitorPlay, Moon, Palette, PaintBucket,
  PanelLeft, PanelRight, Play, Plus, Presentation, RotateCcw, RotateCw, Rows3, Columns3, Scissors, SendToBack, Shapes, Sparkles, SquareDashed, StickyNote, Strikethrough,
  Subscript, Superscript, Table, TableCellsMerge, TableCellsSplit, Timer, Trash2, Type, Underline, Wand2, Hash, Maximize2, Layers, Captions,
  AlignStartVertical, AlignCenterVertical, AlignEndVertical, AlignStartHorizontal, AlignCenterHorizontal, AlignEndHorizontal, AlignHorizontalDistributeCenter,
  AlignVerticalDistributeCenter, AlignVerticalJustifyCenter, LayoutGrid, Settings2, Repeat, Droplet, Square, TextCursorInput, Search, Sun,
} from 'lucide-react'
import { B, G, Item, Menu, MenuLabel, MenuSep, NumField, TableGrid } from '../components/Ribbon'
import { ColorButton, ColorPanel } from '../components/ColorPicker'
import { modKey } from '../lib/platform'
import type { SlidesApi, TextCmd } from './api'
import type { AnimClass, AnimEffect, ChartData, ChartKind, Dir, El, Fill, ImageEl, Line, ShapeEl, TableEl, TextProps, TransitionType } from './model'
import { FONT_PAIRS, LAYOUTS, PALETTES, SLIDE_SIZES, THEMES, clone, layoutDef, newSlide, resizeDeck, resolveColor } from './model'
import { SHAPE_LIST, shapeIconPath } from './shapes'
import { FONT_SIZES } from './richtext'
import { SlideThumb } from './render'

type Tab = 'home' | 'insert' | 'design' | 'transitions' | 'animations' | 'show' | 'view' | 'shape' | 'picture' | 'table' | 'chart'

export function SlideRibbon({ api }: { api: SlidesApi }) {
  const [tab, setTab] = useState<Tab>(() => (localStorage.getItem('folio-slides-tab') as Tab) || 'home')
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('folio-ribbon') === 'collapsed')
  useEffect(() => { localStorage.setItem('folio-ribbon', collapsed ? 'collapsed' : 'open') }, [collapsed])
  useEffect(() => { if (['home', 'insert', 'design', 'transitions', 'animations', 'show', 'view'].includes(tab)) localStorage.setItem('folio-slides-tab', tab) }, [tab])
  const one = api.selected.length === 1 ? api.selected[0] : null
  const ctx = {
    shape: api.selected.some((e) => e.type === 'shape'),
    picture: !!one && one.type === 'image',
    table: !!one && one.type === 'table',
    chart: !!one && one.type === 'chart',
  }
  const prev = useRef({ ...ctx, id: one?.id })
  useEffect(() => {
    const p = prev.current
    if (ctx.picture && !p.picture) setTab('picture')
    if (ctx.chart && !p.chart) setTab('chart')
    if (ctx.table && !p.table && api.editing) setTab('table')
    if ((tab === 'shape' && !ctx.shape) || (tab === 'picture' && !ctx.picture) || (tab === 'table' && !ctx.table) || (tab === 'chart' && !ctx.chart)) setTab('home')
    prev.current = { ...ctx, id: one?.id }
  })
  const tabs: [Tab, string, boolean?][] = [['home', 'Home'], ['insert', 'Insert'], ['design', 'Design'], ['transitions', 'Transitions'], ['animations', 'Animations'], ['show', 'Slide Show'], ['view', 'View']]
  if (ctx.shape) tabs.push(['shape', 'Shape', true])
  if (ctx.picture) tabs.push(['picture', 'Picture', true])
  if (ctx.table) tabs.push(['table', 'Table', true])
  if (ctx.chart) tabs.push(['chart', 'Chart', true])
  return (
    <div className={`ribbon ${collapsed ? 'collapsed' : ''}`} onMouseDown={(e) => {
      const t = e.target as HTMLElement
      if (!['SELECT', 'INPUT', 'OPTION', 'TEXTAREA', 'LABEL'].includes(t.tagName) && !t.closest('label')) e.preventDefault()
    }}>
      <div className="rb-tabs" role="tablist">
        {tabs.map(([id, label, contextual]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={`rb-tab ${tab === id ? 'on' : ''} ${contextual ? 'contextual' : ''}`}
            onClick={() => { setTab(id); setCollapsed(false) }} onDoubleClick={() => setCollapsed((c) => !c)}>{label}</button>
        ))}
        <span className="spacer" />
        <button className="rb-collapse" title={collapsed ? 'Show the ribbon' : 'Hide the ribbon (double-click a tab also works)'} aria-label={collapsed ? 'Show the ribbon' : 'Hide the ribbon'}
          onClick={() => setCollapsed((c) => !c)}>{collapsed ? <ChevronDown /> : <ChevronUp />}</button>
      </div>
      {!collapsed && (
        <div className="rb-body" role="toolbar" aria-label={`${tab} tools`}>
          {tab === 'home' && <HomeTab api={api} />}
          {tab === 'insert' && <InsertTab api={api} />}
          {tab === 'design' && <DesignTab api={api} />}
          {tab === 'transitions' && <TransitionsTab api={api} />}
          {tab === 'animations' && <AnimationsTab api={api} />}
          {tab === 'show' && <ShowTab api={api} />}
          {tab === 'view' && <ViewTab api={api} />}
          {tab === 'shape' && <ShapeTab api={api} />}
          {tab === 'picture' && <PictureTab api={api} />}
          {tab === 'table' && <TableTab api={api} />}
          {tab === 'chart' && <ChartTab api={api} />}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Shared pieces

function LayoutMenu({ api, onPick, label, icon, title, current }: { api: SlidesApi; onPick: (id: typeof LAYOUTS[number]['id']) => void; label?: string; icon: React.ReactNode; title: string; current?: string }) {
  return (
    <Menu title={title} label={label} icon={icon} width={460}>
      {(close) => (
        <div className="layout-grid">
          {LAYOUTS.map((l) => (
            <button key={l.id} className={`layout-tile ${current === l.id ? 'on' : ''}`} onClick={() => { onPick(l.id); close() }} title={l.name}>
              <SlideThumb deck={api.deck} slide={previewSlide(api, l.id)} width={128} />
              <span>{l.name}</span>
            </button>
          ))}
        </div>
      )}
    </Menu>
  )
}

const previewCache = new Map<string, ReturnType<typeof newSlide>>()
function previewSlide(api: SlidesApi, id: typeof LAYOUTS[number]['id']) {
  const key = `${id}:${api.deck.w}x${api.deck.h}`
  if (!previewCache.has(key)) {
    const s = newSlide(id, api.deck)
    s.elements = s.elements.map((e) => e.type === 'shape' && e.ph ? { ...e, html: e.ph.type === 'pic' ? '' : `<p>${layoutDef(id).ph.find((p) => p.type === e.ph!.type && (p.idx ?? 0) === (e.ph!.idx ?? 0))?.prompt.replace('Click to add ', '').replace(/^./, (c) => c.toUpperCase()) || ''}</p>` } : e)
    previewCache.set(key, s)
  }
  return previewCache.get(key)!
}

function ShapeGallery({ onPick }: { onPick: (geom: string) => void }) {
  const groups = [...new Set(SHAPE_LIST.map((s) => s.group))]
  return (
    <div className="shape-gallery">
      {groups.map((g) => (
        <div key={g}>
          <div className="rb-menu-label">{g}</div>
          <div className="shape-row">
            {SHAPE_LIST.filter((s) => s.group === g).map((s) => (
              <button key={s.id} className="shape-btn" title={s.name} onClick={() => onPick(s.id)}>
                <svg width="22" height="22" viewBox="-1 -1 22 22"><path d={shapeIconPath(s.id)} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" markerEnd={s.id === 'arrowLine' ? 'url(#mk-arrow)' : undefined} /></svg>
              </button>
            ))}
          </div>
        </div>
      ))}
      <svg width="0" height="0" style={{ position: 'absolute' }}><defs><marker id="mk-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0,0L10,5L0,10Z" fill="currentColor" /></marker></defs></svg>
    </div>
  )
}

function textOf(api: SlidesApi): TextProps | null {
  const e = api.selected.find((x) => x.type === 'shape' || x.type === 'table' || x.type === 'chart')
  if (!e) return null
  return e.type === 'shape' ? e.text : e.type === 'table' ? e.table.text : e.chart.text || { size: 12 }
}

function FontGroup({ api }: { api: SlidesApi }) {
  const t = textOf(api)
  const ts = api.textState
  const theme = api.deck.theme
  const fam = ts?.family || (t?.family === '+mj' ? theme.fonts.major : t?.family === '+mn' || !t?.family ? theme.fonts.minor : t.family)
  const size = ts?.size ?? t?.size ?? 18
  const [sizeText, setSizeText] = useState(String(size))
  useEffect(() => setSizeText(String(size)), [size])
  const cmd = (c: TextCmd) => api.textCmd(c)
  const disabled = !t && !api.editing
  const fonts = api.fonts.some((f) => f.label === fam) ? api.fonts : [{ label: fam, value: fam }, ...api.fonts]
  return (
    <>
      <G label="Font">
        <select className="rb-select font" value={fam} title="Font" aria-label="Font" disabled={disabled} style={{ fontFamily: fam }} onChange={(e) => cmd({ k: 'family', v: e.target.value })}>
          <optgroup label="Theme fonts">
            <option value={`+mj:${theme.fonts.major}`}>{theme.fonts.major} (Headings)</option>
            <option value={`+mn:${theme.fonts.minor}`}>{theme.fonts.minor} (Body)</option>
          </optgroup>
          <optgroup label="All fonts">{fonts.map((f) => <option key={f.label} value={f.label} style={{ fontFamily: f.value }}>{f.label}</option>)}</optgroup>
        </select>
        <input className="rb-select size" list="sl-sizes" value={sizeText} title="Font size" aria-label="Font size" disabled={disabled}
          onChange={(e) => { setSizeText(e.target.value); if (FONT_SIZES.includes(+e.target.value)) cmd({ k: 'size', v: +e.target.value }) }}
          onKeyDown={(e) => { if (e.key === 'Enter') { const n = parseFloat(sizeText); if (n > 0 && n < 4000) cmd({ k: 'size', v: n }) } }} />
        <datalist id="sl-sizes">{FONT_SIZES.map((n) => <option key={n} value={n} />)}</datalist>
        <B title="Increase font size (Ctrl+])" onClick={() => cmd({ k: 'grow' })} icon={<span className="grow-ico">A<sup>+</sup></span>} disabled={disabled} />
        <B title="Decrease font size (Ctrl+[)" onClick={() => cmd({ k: 'shrink' })} icon={<span className="grow-ico small">A<sup>−</sup></span>} disabled={disabled} />
      </G>
      <G label="Text">
        <B title={`Bold (${modKey}+B)`} on={ts ? ts.bold : !!t?.bold} onClick={() => cmd({ k: 'bold' })} icon={<Bold />} disabled={disabled} />
        <B title={`Italic (${modKey}+I)`} on={ts ? ts.italic : !!t?.italic} onClick={() => cmd({ k: 'italic' })} icon={<Italic />} disabled={disabled} />
        <B title={`Underline (${modKey}+U)`} on={!!ts?.underline} onClick={() => cmd({ k: 'underline' })} icon={<Underline />} disabled={disabled} />
        <B title="Strikethrough" on={!!ts?.strike} onClick={() => cmd({ k: 'strike' })} icon={<Strikethrough />} disabled={disabled} />
        <Menu title="More text formatting: case, superscript, subscript, clear" icon={<ALargeSmall />} width={230}>
          {(close) => (
            <>
              <Item icon={<Superscript />} on={!!ts?.sup} onClick={() => { cmd({ k: 'sup' }); close() }}>Superscript</Item>
              <Item icon={<Subscript />} on={!!ts?.sub} onClick={() => { cmd({ k: 'sub' }); close() }}>Subscript</Item>
              <MenuSep />
              <MenuLabel>Change case</MenuLabel>
              {(['sentence', 'lower', 'upper', 'title', 'toggle'] as const).map((m) => (
                <Item key={m} onClick={() => { cmd({ k: 'case', v: m }); close() }}>{{ sentence: 'Sentence case.', lower: 'lowercase', upper: 'UPPERCASE', title: 'Capitalize Each Word', toggle: 'tOGGLE cASE' }[m]}</Item>
              ))}
              <MenuSep />
              <Item icon={<Eraser />} onClick={() => { cmd({ k: 'clear' }); close() }}>Clear formatting</Item>
            </>
          )}
        </Menu>
        <ColorButton title="Font colour" icon={<Baseline />} value={null} onPick={(c) => cmd({ k: 'color', v: c })} />
        <ColorButton title="Highlight" icon={<Highlighter />} value={null} highlight noneLabel="No highlight" onPick={(c) => cmd({ k: 'highlight', v: c })} />
      </G>
    </>
  )
}

function ParagraphGroup({ api }: { api: SlidesApi }) {
  const t = textOf(api)
  const ts = api.textState
  const cmd = (c: TextCmd) => api.textCmd(c)
  const align = (ts?.align === 'start' ? 'left' : ts?.align) || t?.align || 'left'
  const ALIGN_ICONS: Record<string, React.ReactNode> = { left: <AlignLeft />, center: <AlignCenter />, right: <AlignRight />, justify: <AlignJustify /> }
  const one = api.selected.length === 1 && api.selected[0].type === 'shape' ? api.selected[0] as ShapeEl : null
  return (
    <G label="Paragraph">
      <B title="Bullets" on={!!ts?.ul} onClick={() => cmd({ k: 'ul' })} icon={<List />} />
      <Menu title="Numbering" icon={<ListOrdered />} on={!!ts?.ol} split={() => cmd({ k: 'ol' })} width={200}>
        {(close) => (
          <>
            {[['1', '1. 2. 3.'], ['a', 'a. b. c.'], ['A', 'A. B. C.'], ['i', 'i. ii. iii.'], ['I', 'I. II. III.']].map(([v, l]) => (
              <Item key={v} onClick={() => { cmd({ k: 'olType', v }); close() }}>{l}</Item>
            ))}
          </>
        )}
      </Menu>
      <B title="Decrease list level (Shift+Tab)" onClick={() => cmd({ k: 'outdent' })} icon={<IndentDecrease />} />
      <B title="Increase list level (Tab)" onClick={() => cmd({ k: 'indent' })} icon={<IndentIncrease />} />
      <Menu title="Align text" icon={ALIGN_ICONS[align] || <AlignLeft />} width={200}>
        {(close) => (
          <>
            {(['left', 'center', 'right', 'justify'] as const).map((a) => (
              <Item key={a} icon={ALIGN_ICONS[a]} on={align === a} hint={`${modKey}+${{ left: 'L', center: 'E', right: 'R', justify: 'J' }[a]}`} onClick={() => { cmd({ k: 'align', v: a }); close() }}>{a[0].toUpperCase() + a.slice(1)}</Item>
            ))}
            {one && (
              <>
                <MenuSep />
                <MenuLabel>Vertical position</MenuLabel>
                {(['t', 'ctr', 'b'] as const).map((v) => (
                  <Item key={v} on={(one.text.anchor || 't') === v} onClick={() => { api.changeSel((e) => e.type === 'shape' ? { ...e, text: { ...e.text, anchor: v } } : e); close() }}>{{ t: 'Top', ctr: 'Middle', b: 'Bottom' }[v]}</Item>
                ))}
              </>
            )}
          </>
        )}
      </Menu>
      <Menu title="Line spacing" icon={<LineSpacingIco />} width={160}>
        {(close) => (
          <>{[1, 1.15, 1.5, 2, 2.5, 3].map((v) => <Item key={v} on={(t?.lineSpacing || 1) === v} onClick={() => { cmd({ k: 'lineSpacing', v }); close() }}>{v.toFixed(v % 1 ? 2 : 1).replace(/0$/, '')}</Item>)}</>
        )}
      </Menu>
      {one && (
        <Menu title="Text direction and fitting" icon={<Settings2 />} width={240}>
          {(close) => (
            <>
              <MenuLabel>Text direction</MenuLabel>
              {(['horz', 'vert', 'vert270'] as const).map((v) => <Item key={v} on={(one.text.vert || 'horz') === v} onClick={() => { api.changeSel((e) => e.type === 'shape' ? { ...e, text: { ...e.text, vert: v === 'horz' ? undefined : v } } : e); close() }}>{{ horz: 'Horizontal', vert: 'Rotate all text 90°', vert270: 'Rotate all text 270°' }[v]}</Item>)}
              <MenuSep />
              <MenuLabel>When text doesn't fit</MenuLabel>
              {(['none', 'shrink', 'resize'] as const).map((v) => <Item key={v} on={(one.text.autofit || 'none') === v} onClick={() => { api.changeSel((e) => e.type === 'shape' ? { ...e, text: { ...e.text, autofit: v } } : e); close() }}>{{ none: 'Do not autofit', shrink: 'Shrink text on overflow', resize: 'Resize shape to fit text' }[v]}</Item>)}
              <MenuSep />
              <Item on={one.text.wrap !== false} onClick={() => { api.changeSel((e) => e.type === 'shape' ? { ...e, text: { ...e.text, wrap: e.text.wrap === false ? undefined : false } } : e); close() }}>Wrap text in shape</Item>
            </>
          )}
        </Menu>
      )}
    </G>
  )
}

function LineSpacingIco() {
  return <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round"><path d="M11 6h10M11 12h10M11 18h10M4 8l2-3 2 3M4 16l2 3 2-3M6 5v14" /></svg>
}

function ArrangeMenu({ api }: { api: SlidesApi }) {
  const has = api.selected.length > 0
  return (
    <Menu title="Arrange: order, align, rotate" label="Arrange" icon={<Layers />} width={250}>
      {(close) => (
        <>
          <MenuLabel>Order objects</MenuLabel>
          <Item icon={<BringToFront />} onClick={() => { api.arrange('front'); close() }} hint={`${modKey}+Shift+]`}>Bring to front</Item>
          <Item icon={<ArrowUpToLine />} onClick={() => { api.arrange('forward'); close() }} hint={`${modKey}+]`}>Bring forward</Item>
          <Item icon={<ArrowDownToLine />} onClick={() => { api.arrange('backward'); close() }} hint={`${modKey}+[`}>Send backward</Item>
          <Item icon={<SendToBack />} onClick={() => { api.arrange('back'); close() }} hint={`${modKey}+Shift+[`}>Send to back</Item>
          <MenuSep />
          <MenuLabel>{api.selected.length > 1 ? 'Align to each other' : 'Align to slide'}</MenuLabel>
          <div className="align-grid">
            <button title="Align left" onClick={() => api.align('left')} disabled={!has}><AlignStartVertical /></button>
            <button title="Align centre" onClick={() => api.align('center')} disabled={!has}><AlignCenterVertical /></button>
            <button title="Align right" onClick={() => api.align('right')} disabled={!has}><AlignEndVertical /></button>
            <button title="Align top" onClick={() => api.align('top')} disabled={!has}><AlignStartHorizontal /></button>
            <button title="Align middle" onClick={() => api.align('middle')} disabled={!has}><AlignCenterHorizontal /></button>
            <button title="Align bottom" onClick={() => api.align('bottom')} disabled={!has}><AlignEndHorizontal /></button>
            <button title="Distribute horizontally" onClick={() => api.align('hdist')} disabled={api.selected.length < 3}><AlignHorizontalDistributeCenter /></button>
            <button title="Distribute vertically" onClick={() => api.align('vdist')} disabled={api.selected.length < 3}><AlignVerticalDistributeCenter /></button>
          </div>
          <MenuSep />
          <MenuLabel>Rotate</MenuLabel>
          <Item icon={<RotateCw />} onClick={() => { api.changeSel((e) => ({ ...e, rot: (((e.rot || 0) + 90) % 360) || undefined })); close() }}>Rotate right 90°</Item>
          <Item icon={<RotateCcw />} onClick={() => { api.changeSel((e) => ({ ...e, rot: (((e.rot || 0) + 270) % 360) || undefined })); close() }}>Rotate left 90°</Item>
          <Item icon={<FlipHorizontal2 />} onClick={() => { api.changeSel((e) => ({ ...e, flipH: !e.flipH || undefined })); close() }}>Flip horizontal</Item>
          <Item icon={<FlipVertical2 />} onClick={() => { api.changeSel((e) => ({ ...e, flipV: !e.flipV || undefined })); close() }}>Flip vertical</Item>
          <MenuSep />
          <Item icon={api.selected.every((e) => e.hidden) && has ? <Eye /> : <EyeOff />} onClick={() => { const hide = !api.selected.every((e) => e.hidden); api.changeSel((e) => ({ ...e, hidden: hide || undefined })); close() }}>{api.selected.every((e) => e.hidden) && has ? 'Show on slide' : 'Hide on slide'}</Item>
        </>
      )}
    </Menu>
  )
}

function FillMenu({ api, label = true }: { api: SlidesApi; label?: boolean }) {
  const theme = api.deck.theme
  const s = api.selected.find((e) => e.type === 'shape') as ShapeEl | undefined
  const cur = s?.fill.type === 'solid' ? resolveColor(s.fill.color, theme) : null
  const set = (f: Fill) => api.changeSel((e) => e.type === 'shape' && !e.connector ? { ...e, fill: f } : e, 'fill')
  return (
    <Menu title="Shape fill" label={label ? 'Fill' : undefined} icon={<span className="color-icon"><PaintBucket /><span className="color-bar" style={{ background: cur || 'transparent' }} /></span>} width={250}>
      {(close) => (
        <>
          <ColorPanel value={cur} noneLabel="No fill" onPick={(c) => { set(c ? { type: 'solid', color: c } : { type: 'none' }); close() }} />
          <MenuSep />
          <MenuLabel>Gradient</MenuLabel>
          <div className="grad-row">
            {['accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'].map((a) => (
              <button key={a} className="grad-sw" style={{ background: `linear-gradient(180deg, ${resolveColor(a + '/lm60/lo40', theme)}, ${resolveColor(a + '/sh75', theme)})` }}
                onClick={() => { set({ type: 'gradient', angle: 90, stops: [{ pos: 0, color: a + '/lm60/lo40' }, { pos: 1, color: a + '/sh75' }] }); close() }} title={`Gradient from ${a}`} />
            ))}
          </div>
          <Item icon={<Image />} onClick={() => { close(); pickImage((src) => set({ type: 'image', src })) }}>Picture…</Item>
        </>
      )}
    </Menu>
  )
}

function OutlineMenu({ api }: { api: SlidesApi }) {
  const theme = api.deck.theme
  const s = api.selected.find((e) => e.type === 'shape' || e.type === 'image') as ShapeEl | ImageEl | undefined
  const line = s?.line
  const set = (fn: (l: Line | null) => Line | null) => api.changeSel((e) => (e.type === 'shape' || e.type === 'image') ? { ...e, line: fn(e.line) } as El : e, 'line')
  const isConn = s?.type === 'shape' && s.connector
  return (
    <Menu title="Outline: colour, weight, dashes, arrows" label="Outline" icon={<span className="color-icon"><SquareDashed /><span className="color-bar" style={{ background: line ? resolveColor(line.color, theme) : 'transparent' }} /></span>} width={250}>
      {(close) => (
        <>
          <ColorPanel value={line ? resolveColor(line.color, theme) : null} noneLabel="No outline" onPick={(c) => { set((l) => c ? { ...(l || { width: 1 }), color: c } as Line : null); close() }} />
          <MenuSep />
          <MenuLabel>Weight</MenuLabel>
          <div className="chip-row">{[0.5, 1, 1.5, 2.25, 3, 4.5, 6].map((w) => <button key={w} className={`chip ${line?.width === w ? 'on' : ''}`} onClick={() => set((l) => ({ ...(l || { color: 'tx1' }), width: w } as Line))}>{w} pt</button>)}</div>
          <MenuLabel>Dashes</MenuLabel>
          <div className="chip-row">{(['solid', 'dash', 'dot', 'dashDot', 'lgDash'] as const).map((d) => <button key={d} className={`chip ${(line?.dash || 'solid') === d ? 'on' : ''}`} onClick={() => set((l) => ({ ...(l || { color: 'tx1', width: 1 }), dash: d } as Line))}><svg width="34" height="6"><line x1="0" y1="3" x2="34" y2="3" stroke="currentColor" strokeWidth="2" strokeDasharray={d === 'dash' ? '6 4' : d === 'dot' ? '2 3' : d === 'dashDot' ? '6 3 2 3' : d === 'lgDash' ? '10 4' : undefined} /></svg></button>)}</div>
          {isConn && (
            <>
              <MenuLabel>Arrows</MenuLabel>
              <div className="chip-row">
                {([['none', 'none', '—'], ['none', 'triangle', '→'], ['triangle', 'none', '←'], ['triangle', 'triangle', '↔'], ['none', 'oval', '—●']] as const).map(([h, t, l]) => (
                  <button key={l} className={`chip ${(line?.head || 'none') === h && (line?.tail || 'none') === t ? 'on' : ''}`} onClick={() => set((ln) => ({ ...(ln || { color: 'tx1', width: 1 }), head: h, tail: t } as Line))}>{l}</button>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </Menu>
  )
}

function pickImage(cb: (src: string) => void) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/*'
  input.onchange = () => { const f = input.files?.[0]; if (f) { const r = new FileReader(); r.onload = () => cb(r.result as string); r.readAsDataURL(f) } }
  input.click()
}

// ---------------------------------------------------------------------------
// Home

function HomeTab({ api }: { api: SlidesApi }) {
  return (
    <>
      <G label="Clipboard">
        <Menu title="Clipboard: paste, cut, copy and duplicate" icon={<ClipboardPaste />} width={220}>
          {(close) => (
            <>
              <Item icon={<ClipboardPaste />} hint={`${modKey}+V`} onClick={() => { close(); api.clipboard('paste') }}>Paste</Item>
              <Item icon={<Scissors />} hint={`${modKey}+X`} onClick={() => { close(); api.clipboard('cut') }}>Cut</Item>
              <Item icon={<Copy />} hint={`${modKey}+C`} onClick={() => { close(); api.clipboard('copy') }}>Copy</Item>
              <Item icon={<CopyPlus />} hint={`${modKey}+D`} onClick={() => { close(); api.duplicateSel() }}>Duplicate</Item>
              <MenuSep />
              <Item icon={<TextCursorInput />} hint={`${modKey}+A`} onClick={() => { close(); api.selectAll() }}>Select all</Item>
            </>
          )}
        </Menu>
      </G>
      <G label="Slides">
        <NewSlideButton api={api} />
        <LayoutMenu api={api} title="Slide layout" label="Layout" icon={<LayoutTemplate />} current={api.slide.layout} onPick={(id) => api.setLayout(id)} />
        <B title="Reset: put the placeholders back where the layout has them" onClick={api.resetSlide} icon={<RotateCcw />} />
      </G>
      <FontGroup api={api} />
      <ParagraphGroup api={api} />
      <G label="Drawing">
        <Menu title="Shapes" label="Shapes" icon={<Shapes />} width={300}>
          {(close) => <ShapeGallery onPick={(g) => { close(); api.setDraw({ kind: 'shape', geom: g }) }} />}
        </Menu>
        <ArrangeMenu api={api} />
        {api.selected.some((e) => e.type === 'shape') && <FillMenu api={api} label={false} />}
      </G>
    </>
  )
}

function NewSlideButton({ api, label = 'New slide' }: { api: SlidesApi; label?: string }) {
  return (
    <span className="rb-split-labeled">
      <B title={`New slide (${modKey}+M)`} label={label} onClick={() => api.newSlide()} icon={<Plus />} />
      <LayoutMenu api={api} title="New slide with a layout" icon={<span />} onPick={(id) => api.newSlide(id)} />
    </span>
  )
}

// ---------------------------------------------------------------------------
// Insert

const CHARTS: [ChartKind, string, React.ReactNode][] = [
  ['column', 'Column', <ChartColumn key="c" />], ['bar', 'Bar', <ChartBar key="b" />], ['line', 'Line', <ChartLine key="l" />],
  ['area', 'Area', <ChartArea key="a" />], ['pie', 'Pie', <ChartPie key="p" />], ['doughnut', 'Doughnut', <ChartPie key="d" />], ['scatter', 'Scatter', <ChartScatter key="s" />],
]

function InsertTab({ api }: { api: SlidesApi }) {
  return (
    <>
      <G label="Slides"><NewSlideButton api={api} /></G>
      <G label="Tables">
        <Menu title="Table" label="Table" icon={<Table />} width={250}>
          {(close) => <TableGrid onPick={(r, c) => { close(); api.insertTable(r, c) }} />}
        </Menu>
      </G>
      <G label="Images">
        <Menu title="Picture" label="Picture" icon={<Image />} width={220}>
          {(close) => (
            <>
              <Item icon={<Image />} onClick={() => { close(); api.insertImage() }}>From this computer…</Item>
              <Item icon={<Link />} onClick={() => { close(); api.openDialog('imageUrl') }}>From a link…</Item>
            </>
          )}
        </Menu>
      </G>
      <G label="Illustrations">
        <Menu title="Shapes" label="Shapes" icon={<Shapes />} width={300}>
          {(close) => <ShapeGallery onPick={(g) => { close(); api.setDraw({ kind: 'shape', geom: g }) }} />}
        </Menu>
        <Menu title="Chart" label="Chart" icon={<ChartColumn />} width={200}>
          {(close) => <>{CHARTS.map(([k, l, ic]) => <Item key={k} icon={ic} onClick={() => { close(); api.insertChart(k) }}>{l}</Item>)}</>}
        </Menu>
      </G>
      <G label="Text">
        <B title="Text box: click or drag on the slide" label="Text box" on={api.draw?.kind === 'text'} onClick={() => api.setDraw(api.draw?.kind === 'text' ? null : { kind: 'text' })} icon={<Type />} />
        <B title="Header and footer: slide numbers, date, footer text" label="Header & footer" onClick={() => api.openDialog('headerFooter')} icon={<Captions />} />
        <B title={`Link (${modKey}+K in text)`} label="Link" onClick={() => api.openDialog('link')} icon={<Link />} disabled={!api.selected.length && !api.editing} />
      </G>
      <G label="Numbers">
        <B title="Slide number on every slide" label="Slide number" on={!!api.deck.footer?.number} onClick={() => api.update((d) => ({ ...d, footer: { text: '', date: false, hideOnTitle: true, ...d.footer, number: !d.footer?.number } }))} icon={<Hash />} />
      </G>
    </>
  )
}

// ---------------------------------------------------------------------------
// Design

function DesignTab({ api }: { api: SlidesApi }) {
  const { deck } = api
  const theme = deck.theme
  const bg = api.slide.background || theme.background
  return (
    <>
      <G label="Themes">
        <Menu title="Themes" label={`Theme: ${theme.name}`} icon={<Palette />} width={520}>
          {(close) => (
            <div className="theme-grid">
              {THEMES.map((t) => (
                <button key={t.id} className={`theme-tile ${theme.id === t.id ? 'on' : ''}`} onClick={() => { api.applyTheme(clone(t)); close() }}>
                  <SlideThumb deck={{ ...deck, theme: t }} slide={themeSample(deck)} width={150} />
                  <span>{t.name}</span>
                </button>
              ))}
            </div>
          )}
        </Menu>
        <Menu title="Colours" label="Colours" icon={<Droplet />} width={280}>
          {(close) => (
            <>
              {PALETTES.map((p) => (
                <button key={p.name} className="palette-row" onClick={() => { const dark = theme.colors.lt1 !== '#ffffff' && parseInt(theme.colors.lt1.slice(1, 3), 16) < 90; api.applyTheme({ ...theme, colors: dark ? { ...p.colors, dk1: theme.colors.dk1, lt1: theme.colors.lt1, dk2: theme.colors.dk2, lt2: theme.colors.lt2 } : clone(p.colors) }, true); close() }}>
                  <span className="pal-swatches">{['dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'].map((k) => <i key={k} style={{ background: (p.colors as unknown as Record<string, string>)[k] }} />)}</span>
                  <span>{p.name}</span>
                </button>
              ))}
            </>
          )}
        </Menu>
        <Menu title="Fonts" label="Fonts" icon={<Type />} width={280}>
          {(close) => (
            <>
              {FONT_PAIRS.map((f) => (
                <button key={f.name} className={`font-pair ${theme.fonts.major === f.major && theme.fonts.minor === f.minor ? 'on' : ''}`} onClick={() => { api.applyTheme({ ...theme, fonts: { major: f.major, minor: f.minor } }, true); close() }}>
                  <span style={{ fontFamily: f.major, fontSize: 16 }}>{f.major}</span>
                  <span style={{ fontFamily: f.minor }} className="muted">{f.minor}</span>
                </button>
              ))}
            </>
          )}
        </Menu>
      </G>
      <G label="Customize">
        <Menu title="Slide size" label="Slide size" icon={<Maximize2 />} width={250}>
          {(close) => (
            <>
              {SLIDE_SIZES.map((s) => (
                <Item key={s.id} on={deck.w === s.w && deck.h === s.h} onClick={() => { close(); if (deck.w !== s.w || deck.h !== s.h) api.update((d) => resizeDeck(d, s.w, s.h)) }}>{s.name}</Item>
              ))}
              <MenuSep />
              <Item onClick={() => { close(); api.openDialog('slideSize') }}>Custom size…</Item>
            </>
          )}
        </Menu>
        <Menu title="Format background" label="Background" icon={<span className="color-icon"><PaintBucket /><span className="color-bar" style={{ background: bg.type === 'solid' ? resolveColor(bg.color, theme) : '#999' }} /></span>} width={260}>
          {(close) => (
            <>
              <MenuLabel>This slide</MenuLabel>
              <ColorPanel value={bg.type === 'solid' ? resolveColor(bg.color, theme) : null} noneLabel="Theme background" onPick={(c) => { api.setBackground(c ? { type: 'solid', color: c } : null); close() }} />
              <MenuSep />
              <MenuLabel>Gradient</MenuLabel>
              <div className="grad-row">
                {['accent1', 'accent2', 'accent5', 'tx2', 'bg2'].map((a) => (
                  <button key={a} className="grad-sw" style={{ background: `linear-gradient(135deg, ${resolveColor(a + '/lm40/lo60', theme)}, ${resolveColor(a, theme)})` }}
                    onClick={() => { api.setBackground({ type: 'gradient', angle: 45, stops: [{ pos: 0, color: a + '/lm40/lo60' }, { pos: 1, color: a }] }); close() }} />
                ))}
              </div>
              <Item icon={<Image />} onClick={() => { close(); pickImage((src) => api.setBackground({ type: 'image', src })) }}>Picture…</Item>
              <MenuSep />
              <Item icon={<Repeat />} onClick={() => { api.setBackground(api.slide.background || null, true); close() }}>Apply to all slides</Item>
              <Item icon={<RotateCcw />} onClick={() => { api.setBackground(null); close() }}>Reset to theme background</Item>
            </>
          )}
        </Menu>
        <B title="Format pane: background, position and size" label="Format pane" on={api.view.side === 'format'} onClick={() => api.setView({ side: api.view.side === 'format' ? null : 'format' })} icon={<PanelRight />} />
      </G>
    </>
  )
}

function themeSample(deck: { w: number; h: number }) {
  const key = `theme:${deck.w}x${deck.h}`
  if (!previewCache.has(key)) {
    const s = newSlide('title', deck)
    s.elements = s.elements.map((e, i) => e.type === 'shape' ? { ...e, html: i === 0 ? '<p>Aa</p>' : '<p>Title and subtitle</p>' } : e)
    previewCache.set(key, s)
  }
  return previewCache.get(key)!
}

// ---------------------------------------------------------------------------
// Transitions

const TRANSITIONS: [TransitionType, string][] = [['none', 'None'], ['cut', 'Cut'], ['fade', 'Fade'], ['push', 'Push'], ['wipe', 'Wipe'], ['split', 'Split'], ['cover', 'Cover'], ['uncover', 'Uncover'], ['zoom', 'Zoom'], ['circle', 'Circle'], ['dissolve', 'Dissolve'], ['flip', 'Flip']]
const DIRS: [Dir, string][] = [['l', 'From right'], ['r', 'From left'], ['u', 'From bottom'], ['d', 'From top']]

function TransitionsTab({ api }: { api: SlidesApi }) {
  const t = api.slide.transition || { type: 'none' as TransitionType, duration: 700, advanceOnClick: true, advanceAfter: null }
  const set = (p: Partial<typeof t>) => api.changeSlide((s) => ({ ...s, transition: { type: 'none', duration: 700, ...s.transition, ...p } }), 'transition')
  const hasDir = ['push', 'wipe', 'cover', 'uncover', 'flip'].includes(t.type)
  return (
    <>
      <G label="Preview">
        <B title="Preview the transition" label="Preview" onClick={() => api.preview('transition')} icon={<Play />} disabled={t.type === 'none'} />
      </G>
      <G label="Transition">
        <div className="tr-chips">
          {TRANSITIONS.map(([id, label]) => (
            <button key={id} className={`tr-chip ${t.type === id ? 'on' : ''}`} onClick={() => { set({ type: id }); if (id !== 'none') setTimeout(() => api.preview('transition'), 50) }}>{label}</button>
          ))}
        </div>
        {hasDir && (
          <Menu title="Effect options" label="Effect options" icon={<Wand2 />} width={180}>
            {(close) => <>{DIRS.map(([d, l]) => <Item key={d} on={(t.dir || 'l') === d} onClick={() => { set({ dir: d }); close() }}>{l}</Item>)}</>}
          </Menu>
        )}
      </G>
      <G label="Timing">
        <NumField label="Duration" icon={<Timer />} value={+(t.duration / 1000).toFixed(2)} step={0.25} unit="s" width={52} onCommit={(v) => set({ duration: Math.max(0, (v ?? 0.7) * 1000) })} />
        <label className="rb-check"><input type="checkbox" checked={t.advanceOnClick !== false} onChange={(e) => set({ advanceOnClick: e.target.checked })} />On click</label>
        <label className="rb-check"><input type="checkbox" checked={t.advanceAfter != null} onChange={(e) => set({ advanceAfter: e.target.checked ? 5000 : null })} />After</label>
        {t.advanceAfter != null && <NumField label="Advance after" value={+(t.advanceAfter / 1000).toFixed(2)} step={0.5} unit="s" width={52} onCommit={(v) => set({ advanceAfter: Math.max(0, (v ?? 5) * 1000) })} />}
        <B title="Use this transition and timing on every slide" label="Apply to all" onClick={() => { api.update((d) => ({ ...d, slides: d.slides.map((s) => ({ ...s, transition: { ...t } })) })); api.toast('Applied to every slide.') }} icon={<Repeat />} />
      </G>
    </>
  )
}

// ---------------------------------------------------------------------------
// Animations

export const EFFECTS: Record<AnimClass, [AnimEffect, string][]> = {
  entr: [['appear', 'Appear'], ['fade', 'Fade'], ['fly', 'Fly in'], ['float', 'Float in'], ['wipe', 'Wipe'], ['split', 'Split'], ['zoom', 'Zoom'], ['wheel', 'Wheel']],
  emph: [['pulse', 'Pulse'], ['spin', 'Spin'], ['grow', 'Grow/Shrink'], ['transparency', 'Transparency']],
  exit: [['appear', 'Disappear'], ['fade', 'Fade'], ['fly', 'Fly out'], ['float', 'Float out'], ['wipe', 'Wipe'], ['split', 'Split'], ['zoom', 'Zoom'], ['wheel', 'Wheel']],
}
export const effectName = (cls: AnimClass, e: AnimEffect) => EFFECTS[cls].find((x) => x[0] === e)?.[1] || e

function AnimationsTab({ api }: { api: SlidesApi }) {
  const ids = new Set(api.sel)
  const mine = api.slide.anims.filter((a) => ids.has(a.el))
  const last = mine[mine.length - 1]
  const setAnim = (p: Partial<typeof last>) => api.changeSlide((s) => ({ ...s, anims: s.anims.map((a) => ids.has(a.el) && (a.id === last?.id || api.sel.length > 1) ? { ...a, ...p } : a) }), 'anim')
  const has = api.selected.length > 0
  return (
    <>
      <G label="Preview">
        <B title="Preview this slide's animations" label="Preview" onClick={() => api.preview('anims')} icon={<Play />} disabled={!api.slide.anims.length} />
      </G>
      <G label="Animation">
        <Menu title="Add an animation to the selected objects" label="Add animation" icon={<Sparkles />} width={300}>
          {(close) => (
            <>
              {!has && <p className="rb-note muted">Select something on the slide first.</p>}
              {(['entr', 'emph', 'exit'] as AnimClass[]).map((cls) => (
                <div key={cls}>
                  <MenuLabel>{{ entr: 'Entrance', emph: 'Emphasis', exit: 'Exit' }[cls]}</MenuLabel>
                  <div className={`anim-grid cls-${cls}`}>
                    {EFFECTS[cls].map(([e, l]) => <button key={e} disabled={!has} onClick={() => { api.addAnim(cls, e); close() }}><Star cls={cls} />{l}</button>)}
                  </div>
                </div>
              ))}
            </>
          )}
        </Menu>
        {last && (last.effect === 'fly' || last.effect === 'wipe') && (
          <Menu title="Effect options" label="Direction" icon={<Wand2 />} width={180}>
            {(close) => <>{([['d', 'From bottom'], ['l', 'From left'], ['r', 'From right'], ['u', 'From top']] as [Dir, string][]).map(([d, l]) => <Item key={d} on={(last.dir || 'd') === d} onClick={() => { setAnim({ dir: d }); close() }}>{l}</Item>)}</>}
          </Menu>
        )}
        <B title="Animation pane: see, reorder and change every animation on this slide" label="Animation pane" on={api.view.side === 'anims'} onClick={() => api.setView({ side: api.view.side === 'anims' ? null : 'anims' })} icon={<PanelRight />} />
      </G>
      {last && (
        <G label="Timing">
          <label className="rb-field"><span className="rb-field-label">Start</span>
            <select className="rb-select" value={last.start} onChange={(e) => setAnim({ start: e.target.value as typeof last.start })}>
              <option value="click">On click</option><option value="with">With previous</option><option value="after">After previous</option>
            </select>
          </label>
          <NumField label="Duration" icon={<Timer />} value={+(last.dur / 1000).toFixed(2)} step={0.25} unit="s" width={52} onCommit={(v) => setAnim({ dur: Math.max(10, (v ?? 0.5) * 1000) })} />
          <NumField label="Delay" value={+(last.delay / 1000).toFixed(2)} step={0.25} unit="s" width={52} onCommit={(v) => setAnim({ delay: Math.max(0, (v ?? 0) * 1000) })} />
          <B title="Remove the animations of the selected objects" onClick={() => api.changeSlide((s) => ({ ...s, anims: s.anims.filter((a) => !ids.has(a.el)) }))} icon={<Trash2 />} />
        </G>
      )}
    </>
  )
}

export function Star({ cls }: { cls: AnimClass }) {
  return <svg className={`anim-star ${cls}`} viewBox="0 0 24 24" width="16" height="16"><path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7-6.2-3.7-6.2 3.7 1.6-7L2 9.2l7.1-.6z" fill="currentColor" /></svg>
}

// ---------------------------------------------------------------------------
// Slide Show

function ShowTab({ api }: { api: SlidesApi }) {
  const [loop, setLoop] = useState(() => localStorage.getItem('folio-show-loop') === 'on')
  const [presenter, setPresenter] = useState(() => localStorage.getItem('folio-presenter') !== 'off')
  useEffect(() => { localStorage.setItem('folio-show-loop', loop ? 'on' : 'off') }, [loop])
  useEffect(() => { localStorage.setItem('folio-presenter', presenter ? 'on' : 'off') }, [presenter])
  return (
    <>
      <G label="Start slide show">
        <B title="From beginning (F5)" label="From beginning" onClick={() => api.startShow('start')} icon={<Play />} />
        <B title="From current slide (Shift+F5)" label="From current slide" onClick={() => api.startShow('current')} icon={<MonitorPlay />} />
        <B title="Presenter view: your notes, the next slide and a timer (Alt+F5)" label="Presenter view" onClick={() => api.startShow('current', true)} icon={<Presentation />} />
      </G>
      <G label="Set up">
        <B title={api.slide.hidden ? 'Show this slide in the slide show' : 'Hide this slide in the slide show'} label={api.slide.hidden ? 'Unhide slide' : 'Hide slide'} on={!!api.slide.hidden} onClick={api.toggleHidden} icon={<EyeOff />} />
        <label className="rb-check" title="Start over after the last slide; Esc ends the show"><input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} />Loop until Esc</label>
        <label className="rb-check" title="With a second screen, show your notes on this screen and the slides on the other"><input type="checkbox" checked={presenter} onChange={(e) => setPresenter(e.target.checked)} />Use presenter view on a second screen</label>
      </G>
    </>
  )
}

// ---------------------------------------------------------------------------
// View

function ViewTab({ api }: { api: SlidesApi }) {
  const v = api.view
  return (
    <>
      <G label="Views">
        <B title="Normal view" label="Normal" on={!v.sorter} onClick={() => api.setView({ sorter: false })} icon={<Square />} />
        <B title="Slide sorter: every slide at a glance, drag to reorder" label="Slide sorter" on={v.sorter} onClick={() => api.setView({ sorter: !v.sorter })} icon={<LayoutGrid />} />
      </G>
      <G label="Show">
        <B title="Slide thumbnails pane" label="Thumbnails" on={v.thumbs} onClick={() => api.setView({ thumbs: !v.thumbs })} icon={<PanelLeft />} />
        <B title="Speaker notes" label="Notes" on={v.notes} onClick={() => api.setView({ notes: !v.notes })} icon={<StickyNote />} />
        <B title="Gridlines" label="Gridlines" on={v.grid} onClick={() => api.setView({ grid: !v.grid })} icon={<Grid3x3 />} />
      </G>
      <G label="Zoom">
        <B title="Zoom out" onClick={() => api.setZoom(Math.max(0.1, +(v.zoom - 0.1).toFixed(2)))} icon={<Minus />} />
        <button className="rb-btn zoom-pct" title="Fit slide to window" onClick={() => api.setZoom('fit')}>{v.fit ? 'Fit' : `${Math.round(v.zoom * 100)}%`}</button>
        <B title="Zoom in" onClick={() => api.setZoom(Math.min(4, +(v.zoom + 0.1).toFixed(2)))} icon={<Plus />} />
      </G>
      <G label="Theme">
        <B title={v.dark ? 'Light app theme' : 'Dark app theme'} label={v.dark ? 'Light' : 'Dark'} onClick={() => api.setView({ dark: !v.dark })} icon={v.dark ? <Sun /> : <Moon />} />
      </G>
      <G label="Find">
        <B title={`Find and replace (${modKey}+H)`} label="Replace" onClick={() => api.openDialog('replace')} icon={<Search />} />
      </G>
    </>
  )
}

// ---------------------------------------------------------------------------
// Contextual tabs

function SizeGroup({ api }: { api: SlidesApi }) {
  const e = api.selected[0]
  if (!e || api.selected.length !== 1) return null
  const set = (p: Partial<El>) => api.changeSel((x) => {
    const n = { ...x, ...p } as El
    if (n.type === 'image' && x.type === 'image' && api.view && (p.w || p.h) && !(p.w && p.h)) {
      const ar = x.w / x.h
      if (p.w) n.h = Math.round(p.w / ar); else if (p.h) n.w = Math.round(p.h * ar)
    }
    return n
  }, 'size')
  const cm = (px: number) => +(px / 37.795).toFixed(2)
  return (
    <G label="Size">
      <NumField label="Height" value={cm(e.h)} step={0.1} unit="cm" width={56} onCommit={(v) => v != null && set({ h: Math.max(1, v * 37.795) })} />
      <NumField label="Width" value={cm(e.w)} step={0.1} unit="cm" width={56} onCommit={(v) => v != null && set({ w: Math.max(1, v * 37.795) })} />
      <NumField label="Rotation" icon={<RotateCw />} value={e.rot || 0} step={1} unit="°" width={48} onCommit={(v) => set({ rot: ((((v || 0) % 360) + 360) % 360) || undefined })} />
    </G>
  )
}

function ShapeTab({ api }: { api: SlidesApi }) {
  const s = api.selected.find((e) => e.type === 'shape') as ShapeEl | undefined
  const theme = api.deck.theme
  return (
    <>
      <G label="Insert shapes">
        <Menu title="Change shape" label="Change shape" icon={<Shapes />} width={300}>
          {(close) => <ShapeGallery onPick={(g) => { close(); if (g === 'line' || g === 'arrowLine') return; api.changeSel((e) => e.type === 'shape' && !e.connector ? { ...e, geom: g, adj: undefined, custom: undefined } : e) }} />}
        </Menu>
      </G>
      <G label="Shape styles">
        <div className="style-swatches">
          {['accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'].map((a) => (
            <button key={a} title="Filled" style={{ background: resolveColor(a, theme), color: resolveColor('lt1', theme) }} onClick={() => api.changeSel((e) => e.type === 'shape' && !e.connector ? { ...e, fill: { type: 'solid', color: a }, line: { color: `${a}/sh50`, width: 1 }, text: { ...e.text, color: 'lt1' } } : e)}>Abc</button>
          ))}
          {['accent1', 'accent2'].map((a) => (
            <button key={`o${a}`} title="Outline" style={{ background: resolveColor('lt1', theme), color: resolveColor(a, theme), boxShadow: `inset 0 0 0 2px ${resolveColor(a, theme)}` }} onClick={() => api.changeSel((e) => e.type === 'shape' && !e.connector ? { ...e, fill: { type: 'solid', color: 'lt1' }, line: { color: a, width: 2 }, text: { ...e.text, color: a } } : e)}>Abc</button>
          ))}
        </div>
        <FillMenu api={api} />
        <OutlineMenu api={api} />
        <B title="Shadow" label="Shadow" on={!!s?.shadow} onClick={() => api.changeSel((e) => e.type === 'shape' ? { ...e, shadow: !e.shadow || undefined } : e)} icon={<Layers />} />
        <Menu title="Transparency" icon={<Droplet />} width={180}>
          {(close) => <>{[0, 15, 30, 50, 70].map((v) => <Item key={v} on={Math.round((1 - (s?.opacity ?? 1)) * 100) === v} onClick={() => { api.changeSel((e) => ({ ...e, opacity: v ? 1 - v / 100 : undefined })); close() }}>{v}% transparent</Item>)}</>}
        </Menu>
      </G>
      <G label="Arrange"><ArrangeMenu api={api} /></G>
      <SizeGroup api={api} />
    </>
  )
}

function PictureTab({ api }: { api: SlidesApi }) {
  const p = api.selected[0] as ImageEl
  if (!p || p.type !== 'image') return null
  const shapes: [string | undefined, string][] = [[undefined, 'Rectangle'], ['roundRect', 'Rounded'], ['ellipse', 'Oval'], ['hexagon', 'Hexagon'], ['triangle', 'Triangle'], ['diamond', 'Diamond'], ['star5', 'Star']]
  return (
    <>
      <G label="Adjust">
        <B title="Change picture" label="Change" onClick={() => pickImage((src) => api.changeSel((e) => e.type === 'image' ? { ...e, src } : e))} icon={<Image />} />
        <Menu title="Transparency" label="Transparency" icon={<Droplet />} width={180}>
          {(close) => <>{[0, 15, 30, 50, 70].map((v) => <Item key={v} on={Math.round((1 - (p.opacity ?? 1)) * 100) === v} onClick={() => { api.changeSel((e) => ({ ...e, opacity: v ? 1 - v / 100 : undefined })); close() }}>{v}%</Item>)}</>}
        </Menu>
      </G>
      <G label="Picture styles">
        <OutlineMenu api={api} />
        <B title="Shadow" label="Shadow" on={!!p.shadow} onClick={() => api.changeSel((e) => e.type === 'image' ? { ...e, shadow: !e.shadow || undefined } : e)} icon={<Layers />} />
        <Menu title="Crop to shape" label="Shape" icon={<Shapes />} width={180}>
          {(close) => <>{shapes.map(([g, l]) => <Item key={l} on={p.geom === g} onClick={() => { api.changeSel((e) => e.type === 'image' ? { ...e, geom: g } : e); close() }}>{l}</Item>)}</>}
        </Menu>
        <B title="Alt text: describe the picture for screen readers" label="Alt text" onClick={() => api.openDialog('alt')} icon={<Captions />} />
      </G>
      <G label="Crop">
        <B title="Crop" label="Crop" onClick={() => api.openDialog('crop')} icon={<Crop />} />
        <B title="Reset picture size and crop" onClick={() => {
          const img = new window.Image()
          img.onload = () => api.changeSel((e) => e.type === 'image' ? { ...e, crop: undefined, h: Math.round(e.w * img.naturalHeight / img.naturalWidth) } : e)
          img.src = p.src
        }} icon={<RotateCcw />} />
      </G>
      <G label="Arrange"><ArrangeMenu api={api} /></G>
      <SizeGroup api={api} />
    </>
  )
}

function TableTab({ api }: { api: SlidesApi }) {
  const t = api.selected[0] as TableEl
  if (!t || t.type !== 'table') return null
  const tb = t.table
  const setT = (p: Partial<typeof tb>) => api.changeSel((e) => e.type === 'table' ? { ...e, table: { ...e.table, ...p } } : e)
  const theme = api.deck.theme
  const editing = api.editing?.id === t.id && api.editing.cell
  return (
    <>
      <G label="Table style options">
        <label className="rb-check"><input type="checkbox" checked={tb.header} onChange={(e) => setT({ header: e.target.checked })} />Header row</label>
        <label className="rb-check"><input type="checkbox" checked={tb.banded} onChange={(e) => setT({ banded: e.target.checked })} />Banded rows</label>
        <label className="rb-check"><input type="checkbox" checked={tb.firstCol} onChange={(e) => setT({ firstCol: e.target.checked })} />First column</label>
        <label className="rb-check"><input type="checkbox" checked={!!tb.lastRow} onChange={(e) => setT({ lastRow: e.target.checked })} />Total row</label>
      </G>
      <G label="Table styles">
        <Menu title="Table style" label="Style" icon={<Table />} width={300}>
          {(close) => (
            <div className="tstyle-grid">
              {(['medium', 'light', 'grid', 'plain'] as const).map((look) => ['accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'].map((acc) => (
                <button key={look + acc} className={`tstyle ${tb.look === look && tb.accent === acc ? 'on' : ''}`} onClick={() => { setT({ look, accent: acc }); close() }} title={`${look} ${acc}`}>
                  {[0, 1, 2, 3].map((r) => <i key={r} style={{ background: look === 'medium' ? (r === 0 ? resolveColor(acc, theme) : resolveColor(`${acc}/lm${r % 2 ? 20 : 10}/lo${r % 2 ? 80 : 90}`, theme)) : look === 'light' ? (r % 2 && r ? resolveColor(`${acc}/lm20/lo80`, theme) : 'transparent') : look === 'grid' ? (r === 0 ? resolveColor(`${acc}/lm20/lo80`, theme) : 'transparent') : 'transparent', borderBottom: look === 'grid' || look === 'light' ? `1px solid ${resolveColor(look === 'light' ? acc : 'tx1/lm50/lo50', theme)}` : undefined }} />)}
                </button>
              )))}
            </div>
          )}
        </Menu>
        <ColorButton title="Cell shading" icon={<PaintBucket />} value={null} noneLabel="No colour (use the style)" onPick={(c) => {
          const cells = api.tableSel || (editing ? [editing[0], editing[1], editing[0], editing[1]] : null)
          setT({ rows: tb.rows.map((r, ri) => ({ ...r, cells: r.cells.map((cell, ci) => !cells || (ri >= cells[0] && ri <= cells[2] && ci >= cells[1] && ci <= cells[3]) ? { ...cell, fill: c || undefined } : cell) })) })
        }} />
      </G>
      <G label="Rows and columns">
        <Menu title="Insert rows and columns" label="Insert" icon={<Rows3 />} width={200}>
          {(close) => (
            <>
              <Item onClick={() => { api.tableOp('rowAbove'); close() }}>Insert row above</Item>
              <Item onClick={() => { api.tableOp('rowBelow'); close() }}>Insert row below</Item>
              <Item onClick={() => { api.tableOp('colLeft'); close() }}>Insert column left</Item>
              <Item onClick={() => { api.tableOp('colRight'); close() }}>Insert column right</Item>
            </>
          )}
        </Menu>
        <Menu title="Delete rows, columns or the table" label="Delete" icon={<Trash2 />} width={200}>
          {(close) => (
            <>
              <Item onClick={() => { api.tableOp('delRow'); close() }}>Delete row</Item>
              <Item onClick={() => { api.tableOp('delCol'); close() }}>Delete column</Item>
              <Item onClick={() => { api.deleteSel(); close() }}>Delete table</Item>
            </>
          )}
        </Menu>
        <B title="Merge the selected cells (Shift+click to select cells)" onClick={() => api.tableOp('merge')} icon={<TableCellsMerge />} disabled={!api.tableSel} />
        <B title="Split merged cells" onClick={() => api.tableOp('split')} icon={<TableCellsSplit />} />
        <B title="Make all columns the same width" onClick={() => api.tableOp('distCols')} icon={<Columns3 />} />
        <B title="Make all rows the same height" onClick={() => api.tableOp('distRows')} icon={<AlignVerticalJustifyCenter />} />
      </G>
      <FontGroup api={api} />
      <SizeGroup api={api} />
    </>
  )
}

function ChartTab({ api }: { api: SlidesApi }) {
  const c = api.selected[0]
  if (!c || c.type !== 'chart') return null
  const ch = c.chart
  const set = (p: Partial<ChartData>) => api.changeSel((e) => e.type === 'chart' ? { ...e, chart: { ...e.chart, ...p } } : e)
  return (
    <>
      <G label="Type">
        <Menu title="Change chart type" label="Chart type" icon={CHARTS.find((x) => x[0] === ch.kind)?.[2] || <ChartColumn />} width={200}>
          {(close) => <>{CHARTS.map(([k, l, ic]) => <Item key={k} icon={ic} on={ch.kind === k} onClick={() => { set({ kind: k }); close() }}>{l}</Item>)}</>}
        </Menu>
        {ch.kind !== 'pie' && ch.kind !== 'doughnut' && ch.kind !== 'scatter' && (
          <Menu title="Grouping" label={{ clustered: 'Side by side', stacked: 'Stacked', percent: '100% stacked' }[ch.grouping]} icon={<Layers />} width={190}>
            {(close) => <>{(['clustered', 'stacked', 'percent'] as const).map((g) => <Item key={g} on={ch.grouping === g} onClick={() => { set({ grouping: g }); close() }}>{{ clustered: 'Side by side', stacked: 'Stacked', percent: '100% stacked' }[g]}</Item>)}</>}
          </Menu>
        )}
      </G>
      <G label="Data">
        <B title="Edit the chart's data" label="Edit data" onClick={() => api.openDialog('chartData')} icon={<Table />} />
      </G>
      <G label="Chart elements">
        <label className="rb-check"><input type="checkbox" checked={!!ch.title} onChange={(e) => set({ title: e.target.checked ? 'Chart title' : undefined })} />Title</label>
        {ch.title != null && <label className="rb-field wide"><input value={ch.title} onChange={(e) => set({ title: e.target.value })} aria-label="Chart title" /></label>}
        <Menu title="Legend" label="Legend" icon={<List />} width={160}>
          {(close) => <>{(['none', 'bottom', 'right', 'top'] as const).map((l) => <Item key={l} on={ch.legend === l} onClick={() => { set({ legend: l }); close() }}>{{ none: 'None', bottom: 'Bottom', right: 'Right', top: 'Top' }[l]}</Item>)}</>}
        </Menu>
        <label className="rb-check"><input type="checkbox" checked={!!ch.labels} onChange={(e) => set({ labels: e.target.checked })} />Data labels</label>
        {ch.kind !== 'pie' && ch.kind !== 'doughnut' && <label className="rb-check"><input type="checkbox" checked={ch.gridlines !== false} onChange={(e) => set({ gridlines: e.target.checked })} />Gridlines</label>}
        {(ch.kind === 'line') && <label className="rb-check"><input type="checkbox" checked={!!ch.markers} onChange={(e) => set({ markers: e.target.checked })} />Markers</label>}
      </G>
      <G label="Text">
        <NumField label="Text size" icon={<Type />} value={ch.text?.size || 12} step={1} unit="pt" width={46} onCommit={(v) => set({ text: { ...ch.text, size: v || 12 } })} />
      </G>
      <G label="Arrange"><ArrangeMenu api={api} /></G>
      <SizeGroup api={api} />
    </>
  )
}
