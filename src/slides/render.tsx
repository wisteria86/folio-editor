// Draws slides: background, theme decoration, footer and every element. The same view is used
// for the editing canvas, thumbnails, the slide show and printing; `mode` decides what shows.
import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react'
import type { Deck, El, ImageEl, Line, ShapeEl, Slide, TableEl, TextProps, Theme, Cell } from './model'
import { fillCss, fontCss, phBullets, promptFor, resolveColor } from './model'
import { isLineGeom, shapePath } from './shapes'
import { ChartSvg } from './charts'

export type ViewMode = 'edit' | 'thumb' | 'show' | 'print'

export const DEFAULT_INSET: [number, number, number, number] = [9.6, 4.8, 9.6, 4.8]

export function textStyle(t: TextProps, theme: Theme): CSSProperties {
  return {
    fontFamily: fontCss(t.family, theme),
    fontSize: `${t.size || 18}pt`,
    color: resolveColor(t.color || 'tx1', theme),
    fontWeight: t.bold ? 700 : undefined,
    fontStyle: t.italic ? 'italic' : undefined,
    textAlign: t.align || 'left',
    lineHeight: (t.lineSpacing || 1) * 1.2,
    textTransform: t.caps ? 'uppercase' : undefined,
    whiteSpace: t.wrap === false ? 'nowrap' : undefined,
  }
}

export function themeVars(theme: Theme): CSSProperties {
  const v: Record<string, string> = {}
  for (const [k, c] of Object.entries(theme.colors)) v[`--t-${k}`] = c
  v['--t-tx1'] = theme.colors.dk1; v['--t-bg1'] = theme.colors.lt1; v['--t-tx2'] = theme.colors.dk2; v['--t-bg2'] = theme.colors.lt2
  v['--t-major'] = fontCss('+mj', theme); v['--t-minor'] = fontCss('+mn', theme)
  return v as CSSProperties
}

const dashArray = (l: Line) => {
  const w = l.width * 1.333
  return l.dash === 'dash' ? `${w * 4} ${w * 3}` : l.dash === 'dot' ? `${w} ${w * 1.5}` : l.dash === 'dashDot' ? `${w * 4} ${w * 2} ${w} ${w * 2}` : l.dash === 'lgDash' ? `${w * 8} ${w * 3}` : undefined
}

function markers(id: string, l: Line, color: string) {
  const mk = (end: 'head' | 'tail') => {
    const kind = l[end]
    if (!kind || kind === 'none') return null
    const s = 3.2
    const shape = kind === 'oval' ? <circle cx="5" cy="5" r="4" fill={color} /> : kind === 'arrow' ? <path d="M0,0L10,5L0,10" fill="none" stroke={color} strokeWidth="1.5" /> : <path d="M0,0L10,5L0,10Z" fill={color} />
    return <marker id={`${id}-${end}`} viewBox="0 0 10 10" refX={kind === 'oval' ? 5 : 8} refY="5" markerWidth={s} markerHeight={s} orient={end === 'head' ? 'auto-start-reverse' : 'auto'}>{shape}</marker>
  }
  return <defs>{mk('head')}{mk('tail')}</defs>
}

/** Rich text in a shape. While `editing`, the DOM is left alone so the caret stays put. */
export function TextBody({ el, theme, editing, mode, onInput, onHeight, prompt, bodyRef, bullets }: {
  el: ShapeEl; theme: Theme; editing?: boolean; mode: ViewMode; onInput?: (html: string) => void; onHeight?: (h: number) => void; prompt?: string; bullets?: boolean
  bodyRef?: (n: HTMLDivElement | null) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const t = el.text
  const inset = t.inset || DEFAULT_INSET
  const empty = !el.html
  useLayoutEffect(() => {
    const n = ref.current
    if (!n) return
    if (!editing || n.innerHTML === '') n.innerHTML = el.html || (editing ? (bullets ? '<ul><li><br></li></ul>' : '<p><br></p>') : '')
  }, [el.html, editing])
  // Shrink text that would overflow, like PowerPoint's "shrink text on overflow".
  useLayoutEffect(() => {
    const n = ref.current, box = boxRef.current
    if (!n || !box) return
    const fit = () => {
      n.style.zoom = ''
      n.style.width = ''
      if (t.autofit === 'resize' && onHeight) {
        const need = Math.ceil(n.scrollHeight + inset[1] + inset[3])
        if (Math.abs(need - el.h) > 1) onHeight(need)
        return
      }
      if (t.autofit !== 'shrink') return
      const avail = el.h - inset[1] - inset[3]
      let z = 1
      for (let i = 0; i < 4; i++) {
        const hh = n.scrollHeight * z
        if (hh <= avail + 1) break
        z = Math.max(0.3, z * (avail / hh) * 0.98)
        n.style.zoom = String(z)
        n.style.width = `${100 / z}%`
      }
    }
    fit()
    if (!editing) return
    const mo = new MutationObserver(fit)
    mo.observe(n, { childList: true, subtree: true, characterData: true, attributes: true })
    return () => mo.disconnect()
  })
  return (
    <div ref={boxRef} className={`txt anchor-${t.anchor || 't'} ${t.vert && t.vert !== 'horz' ? `vert-${t.vert}` : ''}`}
      style={{ padding: `${inset[1]}px ${inset[2]}px ${inset[3]}px ${inset[0]}px` }}>
      <div
        ref={(n) => { ref.current = n; bodyRef?.(n) }}
        className={`txt-body ${el.ph && el.ph.type !== 'title' && el.ph.type !== 'ctrTitle' ? 'ph-body' : ''}`}
        style={textStyle(t, theme)}
        contentEditable={editing || undefined}
        suppressContentEditableWarning
        spellCheck={editing}
        data-el={el.id}
        onInput={editing && onInput ? (e) => onInput((e.target as HTMLDivElement).innerHTML) : undefined}
      />
      {empty && !editing && prompt && mode === 'edit' && <div className="txt-prompt" style={{ ...textStyle(t, theme), color: undefined, padding: `${inset[1]}px ${inset[2]}px ${inset[3]}px ${inset[0]}px` }}>{prompt}</div>}
    </div>
  )
}

function ShapeView({ el, theme, mode, editing, onInput, onHeight, layout, bodyRef }: ElProps & { el: ShapeEl }) {
  const line = el.line
  const lineCol = line ? resolveColor(line.color, theme) : 'none'
  const isLine = el.connector || isLineGeom(el.geom)
  // Lines keep their true size: a flat line has a height of 0 and must stay flat.
  const d = el.custom ? el.custom.d : isLine ? shapePath(el.geom, el.w, el.h, el.adj) : shapePath(el.geom, Math.max(1, el.w), Math.max(1, el.h), el.adj)
  const sw = line ? Math.max(0.75, line.width * 1.333) : 0
  const flip = `${el.flipH ? 'scaleX(-1)' : ''} ${el.flipV ? 'scaleY(-1)' : ''}`.trim()
  const plainRect = (el.geom === 'rect' || el.geom === 'flowChartProcess') && !el.custom
  const fill = fillCss(el.fill, theme)
  const isPicPh = el.ph?.type === 'pic'
  return (
    <>
      {!isLine && el.fill.type !== 'none' && (
        <div className="geom-fill" style={{
          background: fill, clipPath: plainRect ? undefined : `path(evenodd, '${el.custom ? scalePath(el.custom.d, el.w / (el.custom.pw || el.w), el.h / (el.custom.ph || el.h)) : d}')`,
          transform: flip || undefined,
        }} />
      )}
      {line && (
        <svg className="geom-line" width={Math.max(1, el.w)} height={Math.max(1, el.h)} viewBox={`0 0 ${Math.max(1, el.w)} ${Math.max(1, el.h)}`} style={{ transform: flip || undefined }} overflow="visible">
          {isLine && markers(el.id, line, lineCol)}
          <path d={el.custom ? scalePath(el.custom.d, el.w / (el.custom.pw || el.w), el.h / (el.custom.ph || el.h)) : d} fill="none" stroke={lineCol} strokeWidth={sw} strokeDasharray={dashArray(line)} strokeLinejoin="round" vectorEffect="non-scaling-stroke"
            markerStart={isLine && line.head && line.head !== 'none' ? `url(#${el.id}-head)` : undefined}
            markerEnd={isLine && line.tail && line.tail !== 'none' ? `url(#${el.id}-tail)` : undefined} />
        </svg>
      )}
      {isPicPh && !el.html && mode === 'edit' && <div className="pic-prompt">Picture placeholder: use Insert › Picture to add one</div>}
      {!isLine && !isPicPh && (el.html || editing || el.ph) && (
        <TextBody el={el} theme={theme} editing={editing} mode={mode} onInput={onInput} onHeight={onHeight} prompt={el.ph ? promptFor(el, layout) : undefined} bodyRef={bodyRef} bullets={phBullets(el, layout)} />
      )}
    </>
  )
}

const scalePath = (d: string, sx: number, sy: number) => {
  if (Math.abs(sx - 1) < 1e-6 && Math.abs(sy - 1) < 1e-6) return d
  let i = 0
  return d.replace(/(-?\d*\.?\d+(?:e-?\d+)?)/g, (m) => { const v = parseFloat(m); return String(+(v * (i++ % 2 ? sy : sx)).toFixed(2)) })
}

function ImageView({ el, theme }: { el: ImageEl; theme: Theme }) {
  const c = el.crop || { l: 0, t: 0, r: 0, b: 0 }
  const iw = el.w / Math.max(0.01, 1 - c.l - c.r), ih = el.h / Math.max(0.01, 1 - c.t - c.b)
  const clip = el.geom && el.geom !== 'rect' ? `path('${shapePath(el.geom, el.w, el.h)}')` : undefined
  const flip = `${el.flipH ? 'scaleX(-1)' : ''} ${el.flipV ? 'scaleY(-1)' : ''}`.trim()
  const filter = [el.gray ? 'grayscale(1)' : '', el.bright ? `brightness(${1 + el.bright})` : '', el.contrast ? `contrast(${1 + el.contrast})` : ''].filter(Boolean).join(' ')
  return (
    <>
      <div className="img-clip" style={{ clipPath: clip, transform: flip || undefined, filter: filter || undefined }}>
        <img src={el.src} alt={el.alt || ''} draggable={false} style={{ width: iw, height: ih, left: -c.l * iw, top: -c.t * ih }} />
      </div>
      {el.line && <div className="img-line" style={{ border: `${Math.max(0.75, el.line.width * 1.333)}px ${el.line.dash && el.line.dash !== 'solid' ? 'dashed' : 'solid'} ${resolveColor(el.line.color, theme)}`, borderRadius: el.geom === 'ellipse' ? '50%' : undefined }} />}
    </>
  )
}

export function tableCellFill(t: TableEl['table'], r: number, c: number, cell: Cell, theme: Theme): { bg: string; color?: string; bold?: boolean } {
  if (cell.fill) return { bg: resolveColor(cell.fill, theme) }
  const acc = t.accent || 'accent1'
  const head = t.header && r === 0
  const last = t.lastRow && r === t.rows.length - 1
  const first = t.firstCol && c === 0
  if (t.look === 'plain') return { bg: 'transparent', bold: head || first || last }
  if (t.look === 'grid') return { bg: head ? resolveColor(`${acc}/lm20/lo80`, theme) : 'transparent', bold: head || first }
  if (t.look === 'light') {
    const band = t.banded && (r - (t.header ? 1 : 0)) % 2 === 0 && !head
    return { bg: band ? resolveColor(`${acc}/lm20/lo80`, theme) : 'transparent', bold: head || first || last, color: head ? resolveColor(acc, theme) : undefined }
  }
  if (head) return { bg: resolveColor(acc, theme), color: resolveColor('lt1', theme), bold: true }
  if (last) return { bg: resolveColor(acc, theme), color: resolveColor('lt1', theme), bold: true }
  if (first) return { bg: resolveColor(acc, theme), color: resolveColor('lt1', theme), bold: true }
  const band = t.banded && (r - (t.header ? 1 : 0)) % 2 === 0
  return { bg: resolveColor(band ? `${acc}/lm20/lo80` : `${acc}/lm10/lo90`, theme) }
}

export function TableView({ el, theme, editing, active, sel, onCellInput, onCellDown }: {
  el: TableEl; theme: Theme; editing?: boolean; active?: [number, number] | null; sel?: [number, number, number, number] | null
  onCellInput?: (r: number, c: number, html: string) => void; onCellDown?: (r: number, c: number, e: React.MouseEvent) => void
}) {
  const t = el.table
  const border = resolveColor(t.borderColor || (t.look === 'grid' || t.look === 'plain' ? 'tx1/lm50/lo50' : 'bg1'), theme)
  const totalW = t.cols.reduce((a, b) => a + b, 0) || el.w
  const sx = el.w / totalW
  return (
    <table className={`slide-table look-${t.look}`} style={{ ...textStyle(t.text, theme), width: el.w }}>
      <colgroup>{t.cols.map((w, i) => <col key={i} style={{ width: w * sx }} />)}</colgroup>
      <tbody>
        {t.rows.map((row, r) => (
          <tr key={r} style={{ height: row.h }}>
            {row.cells.map((cell, c) => {
              if (cell.merged) return null
              const f = tableCellFill(t, r, c, cell, theme)
              const isActive = !!editing && active?.[0] === r && active?.[1] === c
              const inSel = sel && r >= sel[0] && r <= sel[2] && c >= sel[1] && c <= sel[3]
              return (
                <td key={c} colSpan={cell.colSpan || undefined} rowSpan={cell.rowSpan || undefined}
                  className={`${inSel ? 'cell-sel' : ''} ${isActive ? 'cell-active' : ''}`}
                  style={{ background: f.bg, color: f.color, fontWeight: f.bold ? 700 : undefined, borderColor: border, verticalAlign: cell.anchor === 'b' ? 'bottom' : cell.anchor === 't' ? 'top' : 'middle' }}
                  onMouseDown={onCellDown ? (e) => onCellDown(r, c, e) : undefined}>
                  <CellBody html={cell.html} editing={isActive} onInput={onCellInput ? (h) => onCellInput(r, c, h) : undefined} id={`${el.id}:${r}:${c}`} />
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function CellBody({ html, editing, onInput, id }: { html: string; editing: boolean; onInput?: (h: string) => void; id: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { if (ref.current && (!editing || ref.current.innerHTML === '')) ref.current.innerHTML = html || (editing ? '<p><br></p>' : '') }, [html, editing])
  useEffect(() => {
    if (!editing || !ref.current) return
    const n = ref.current
    n.focus()
    const r = document.createRange(); r.selectNodeContents(n); r.collapse(false)
    const s = window.getSelection(); s?.removeAllRanges(); s?.addRange(r)
  }, [editing])
  return <div ref={ref} className="cell-body" data-cell={id} contentEditable={editing || undefined} suppressContentEditableWarning onInput={editing && onInput ? (e) => onInput((e.target as HTMLDivElement).innerHTML) : undefined} />
}

interface ElProps {
  el: El; theme: Theme; mode: ViewMode; layout: Slide['layout']; editing?: boolean
  onInput?: (html: string) => void; onHeight?: (h: number) => void
  bodyRef?: (n: HTMLDivElement | null) => void
}

export function elBoxStyle(el: El): CSSProperties {
  return {
    left: el.x, top: el.y, width: Math.max(1, el.w), height: Math.max(1, el.h),
    transform: el.rot ? `rotate(${el.rot}deg)` : undefined,
    opacity: el.opacity != null && el.opacity < 1 ? el.opacity : undefined,
  }
}

export function ElementView(p: ElProps & {
  table?: { active: [number, number] | null; sel: [number, number, number, number] | null; onCellInput: (r: number, c: number, h: string) => void; onCellDown: (r: number, c: number, e: React.MouseEvent) => void }
  style?: CSSProperties; className?: string
}) {
  const { el, theme } = p
  if (el.hidden && p.mode !== 'edit') return null
  const shadow = (el.type === 'shape' || el.type === 'image') && el.shadow
  return (
    <div className={`sl-el sl-${el.type} ${shadow ? 'has-shadow' : ''} ${el.hidden ? 'is-hidden' : ''} ${p.className || ''}`} data-id={el.id} style={{ ...elBoxStyle(el), ...p.style }}>
      {el.type === 'shape' && <ShapeView {...p} el={el} />}
      {el.type === 'image' && <ImageView el={el} theme={theme} />}
      {el.type === 'table' && <TableView el={el} theme={theme} editing={p.editing} active={p.table?.active} sel={p.table?.sel} onCellInput={p.table?.onCellInput} onCellDown={p.table?.onCellDown} />}
      {el.type === 'chart' && <ChartSvg chart={el.chart} w={el.w} h={el.h} theme={theme} />}
    </div>
  )
}

/** Theme decoration, drawn behind content. Title slides get a bolder version. */
export function Decor({ theme, w, h, titleSlide }: { theme: Theme; w: number; h: number; titleSlide: boolean }) {
  const a1 = resolveColor('accent1', theme), a2 = resolveColor('accent2', theme)
  switch (theme.decor) {
    case 'bar-left': return <div className="decor" style={{ left: 0, top: 0, bottom: 0, width: titleSlide ? w * 0.035 : w * 0.012, background: a1 }} />
    case 'band-bottom': return <><div className="decor" style={{ left: 0, right: 0, bottom: 0, height: titleSlide ? h * 0.12 : h * 0.03, background: a1 }} /><div className="decor" style={{ left: 0, right: 0, bottom: titleSlide ? h * 0.12 : h * 0.03, height: h * 0.008, background: a2 }} /></>
    case 'corner': return <div className="decor" style={{ right: 0, top: 0, width: titleSlide ? w * 0.3 : w * 0.12, height: titleSlide ? h * 0.3 : h * 0.12, background: a1, clipPath: 'polygon(0 0, 100% 0, 100% 100%)' }} />
    case 'frame': return <div className="decor" style={{ inset: Math.round(Math.min(w, h) * 0.025), border: `${titleSlide ? 3 : 1.5}px solid ${a1}` }} />
    case 'stripe-top': return <div className="decor" style={{ left: 0, right: 0, top: 0, height: titleSlide ? h * 0.02 : h * 0.01, background: a1 }} />
    default: return null
  }
}

export function SlideView({ deck, slide, mode, index, renderEl, children, style, className }: {
  deck: Deck; slide: Slide; mode: ViewMode; index?: number
  renderEl?: (el: El) => React.ReactNode
  children?: React.ReactNode; style?: CSSProperties; className?: string
}) {
  const theme = deck.theme
  const bg = fillCss(slide.background || theme.background, theme)
  const ft = deck.footer
  const showFooter = ft && (ft.text || ft.number || ft.date) && !(ft.hideOnTitle && slide.layout === 'title')
  const footStyle: CSSProperties = { ...textStyle({ family: '+mn', size: 12, color: 'tx1/lm65/lo35' }, theme), bottom: deck.h * 0.03 }
  return (
    <div className={`slide-view mode-${mode} ${className || ''}`} style={{ width: deck.w, height: deck.h, background: bg, ...themeVars(theme), ...style }}>
      <Decor theme={theme} w={deck.w} h={deck.h} titleSlide={slide.layout === 'title' || slide.layout === 'section'} />
      {slide.elements.map((el) => renderEl ? renderEl(el) : <ElementView key={el.id} el={el} theme={theme} mode={mode} layout={slide.layout} />)}
      {showFooter && (
        <>
          {ft!.date && <div className="sl-footer" style={{ ...footStyle, left: deck.w * 0.07 }}>{new Date().toLocaleDateString()}</div>}
          {ft!.text && <div className="sl-footer" style={{ ...footStyle, left: 0, right: 0, textAlign: 'center' }}>{ft!.text}</div>}
          {ft!.number && <div className="sl-footer" style={{ ...footStyle, right: deck.w * 0.07 }}>{(index ?? 0) + 1}</div>}
        </>
      )}
      {children}
    </div>
  )
}

/** A slide scaled to fit `width` pixels, for thumbnails and previews. */
export function SlideThumb({ deck, slide, width, index }: { deck: Deck; slide: Slide; width: number; index?: number }) {
  const s = width / deck.w
  return (
    <div className="slide-thumb" style={{ width, height: deck.h * s }}>
      <SlideView deck={deck} slide={slide} mode="thumb" index={index} style={{ transform: `scale(${s})`, transformOrigin: '0 0' }} />
    </div>
  )
}
