// Writes the slide model as a PowerPoint file (.pptx): theme, master and layouts, slides with
// shapes, pictures, tables, charts (with their data as an embedded workbook), speaker notes,
// transitions and animations. Text formatting is written explicitly on every run so the file
// looks the same in PowerPoint, Keynote, Google Slides and LibreOffice.
import JSZip from 'jszip'
import type { Anim, Cell, ChartData, Color, Deck, El, Fill, ImageEl, Line, ShapeEl, Slide, TableEl, TextProps, Theme } from './model'
import { EMU, LAYOUTS, hexToRgb, layoutDef, resolveColor, rgbToHex } from './model'
import { DEFAULT_INSET, tableCellFill } from './render'

const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const NS_P = 'http://schemas.openxmlformats.org/presentationml/2006/main'
const NS = `xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}"`
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'

const emu = (v: number) => Math.round(v * EMU)
const x = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
const guid = () => '{' + 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16) }).toUpperCase() + '}'

/** Relationships of one part. */
class Rels {
  list: { id: string; type: string; target: string; external?: boolean }[] = []
  add(type: string, target: string, external = false) {
    const found = this.list.find((r) => r.type === type && r.target === target)
    if (found) return found.id
    const id = `rId${this.list.length + 1}`
    this.list.push({ id, type, target, external })
    return id
  }
  xml() {
    return HEAD + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${this.list.map((r) => `<Relationship Id="${r.id}" Type="${REL}/${r.type}" Target="${x(r.target)}"${r.external ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`
  }
}

interface Out {
  zip: JSZip
  media: Map<string, string> // data URL -> media file name
  overrides: { part: string; type: string }[]
  defaults: Set<string>
  charts: number
  theme: Theme
}

// ---------------------------------------------------------------------------
// Colours, fills and lines

const SCHEME: Record<string, string> = { dk1: 'tx1', lt1: 'bg1', dk2: 'tx2', lt2: 'bg2', tx1: 'tx1', bg1: 'bg1', tx2: 'tx2', bg2: 'bg2' }
const MOD: Record<string, string> = { lm: 'lumMod', lo: 'lumOff', sh: 'shade', ti: 'tint', a: 'alpha' }

/** A model colour (hex, rgb() or theme name with modifiers) as a DrawingML colour element. */
export function clr(c: Color | null | undefined, alpha?: number): string {
  if (!c) c = '#000000'
  const al = alpha != null && alpha < 1 ? `<a:alpha val="${Math.round(alpha * 100000)}"/>` : ''
  const rgb = /^rgba?\(([^)]+)\)/.exec(c)
  if (rgb) {
    const p = rgb[1].split(',').map((v) => parseFloat(v))
    const a = p[3] != null && p[3] < 1 ? `<a:alpha val="${Math.round(p[3] * 100000)}"/>` : al
    return `<a:srgbClr val="${rgbToHex(p[0], p[1], p[2]).slice(1).toUpperCase()}">${a}</a:srgbClr>`.replace('"></a:srgbClr>', '"/>')
  }
  const v = /^var\(--t-(\w+)\)/.exec(c)
  if (v) c = v[1]
  if (c.startsWith('#')) {
    const h = c.length === 4 ? c.slice(1).split('').map((ch) => ch + ch).join('') : c.slice(1, 7)
    return al ? `<a:srgbClr val="${h.toUpperCase()}">${al}</a:srgbClr>` : `<a:srgbClr val="${h.toUpperCase()}"/>`
  }
  const [name, ...mods] = c.split('/')
  const val = SCHEME[name] || name
  const inner = mods.map((m) => { const k = m.replace(/[\d.]+$/, ''); const n = parseFloat(m.slice(k.length)); return MOD[k] ? `<a:${MOD[k]} val="${Math.round(n * 1000)}"/>` : '' }).join('') + al
  return inner ? `<a:schemeClr val="${val}">${inner}</a:schemeClr>` : `<a:schemeClr val="${val}"/>`
}

function addMedia(o: Out, src: string): string {
  if (o.media.has(src)) return o.media.get(src)!
  const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(src)
  const mime = m?.[1] || 'image/png'
  const ext = mime === 'image/jpeg' ? 'jpeg' : mime === 'image/svg+xml' ? 'svg' : mime.split('/')[1]?.replace('x-', '') || 'png'
  const name = `image${o.media.size + 1}.${ext}`
  if (m) o.zip.file(`ppt/media/${name}`, m[3], { base64: !!m[2] })
  o.defaults.add(ext)
  o.media.set(src, name)
  return name
}

function fillXml(f: Fill | null | undefined, o: Out, rels: Rels, alpha?: number): string {
  if (!f || f.type === 'none') return '<a:noFill/>'
  if (f.type === 'solid') return `<a:solidFill>${clr(f.color, alpha)}</a:solidFill>`
  if (f.type === 'gradient') {
    const stops = f.stops.map((s) => `<a:gs pos="${Math.round(s.pos * 100000)}">${clr(s.color, alpha)}</a:gs>`).join('')
    return `<a:gradFill rotWithShape="1"><a:gsLst>${stops}</a:gsLst>${f.radial ? '<a:path path="circle"><a:fillToRect l="50000" t="50000" r="50000" b="50000"/></a:path>' : `<a:lin ang="${Math.round(((f.angle % 360) + 360) % 360 * 60000)}" scaled="0"/>`}</a:gradFill>`
  }
  if (!f.src.startsWith('data:')) return '<a:noFill/>'
  const id = rels.add('image', `../media/${addMedia(o, f.src)}`)
  return `<a:blipFill dpi="0" rotWithShape="1"><a:blip r:embed="${id}"/><a:srcRect/>${f.tile ? '<a:tile tx="0" ty="0" sx="100000" sy="100000" flip="none" algn="tl"/>' : '<a:stretch><a:fillRect/></a:stretch>'}</a:blipFill>`
}

function lineXml(l: Line | null | undefined): string {
  if (!l) return '<a:ln><a:noFill/></a:ln>'
  const dash = l.dash && l.dash !== 'solid' ? `<a:prstDash val="${l.dash === 'dot' ? 'sysDot' : l.dash}"/>` : ''
  const end = (n: 'headEnd' | 'tailEnd', k?: string) => k && k !== 'none' ? `<a:${n} type="${k}"/>` : ''
  return `<a:ln w="${Math.round(l.width * 12700)}"><a:solidFill>${clr(l.color)}</a:solidFill>${dash}${end('headEnd', l.head)}${end('tailEnd', l.tail)}</a:ln>`
}

const SHADOW = '<a:effectLst><a:outerShdw blurRad="76200" dist="38100" dir="2700000" algn="tl" rotWithShape="0"><a:prstClr val="black"><a:alpha val="35000"/></a:prstClr></a:outerShdw></a:effectLst>'

function xfrmXml(el: { x: number; y: number; w: number; h: number; rot?: number; flipH?: boolean; flipV?: boolean }, tag = 'a:xfrm') {
  const attrs = `${el.rot ? ` rot="${Math.round((((el.rot % 360) + 360) % 360) * 60000)}"` : ''}${el.flipH ? ' flipH="1"' : ''}${el.flipV ? ' flipV="1"' : ''}`
  return `<${tag}${attrs}><a:off x="${emu(el.x)}" y="${emu(el.y)}"/><a:ext cx="${emu(Math.max(0, el.w))}" cy="${emu(Math.max(0, el.h))}"/></${tag}>`
}

// ---------------------------------------------------------------------------
// Text: HTML from the editor to DrawingML paragraphs

interface RunStyle { b?: boolean; i?: boolean; u?: boolean; s?: boolean; color?: string; size?: number; font?: string; sup?: boolean; sub?: boolean; href?: string; hl?: string; caps?: boolean; smallCaps?: boolean }
interface PPara { runs: ({ text: string; st: RunStyle } | { br: true; st: RunStyle })[]; align?: string; list?: 'ul' | 'ol'; lvl: number; olType?: string; start?: number; lineHeight?: number; spaceBefore?: number }

function cssFont(v: string): string | undefined {
  if (!v) return undefined
  if (v.includes('--t-major')) return '+mj'
  if (v.includes('--t-minor')) return '+mn'
  return v.split(',')[0].replace(/["']/g, '').trim() || undefined
}
function cssSize(v: string, parent?: number): number | undefined {
  const m = /^([\d.]+)(pt|px|em|%)?$/.exec(v.trim())
  if (!m) return { 'x-small': 10, small: 13, medium: 16, large: 18, 'x-large': 24, 'xx-large': 32, 'xxx-large': 48 }[v.trim()] as number | undefined
  const n = parseFloat(m[1])
  return m[2] === 'px' ? Math.round(n * 0.75 * 2) / 2 : m[2] === 'em' ? (parent || 18) * n : m[2] === '%' ? (parent || 18) * n / 100 : n
}

function styleOf(n: HTMLElement, base: RunStyle): RunStyle {
  const st = { ...base }
  const tag = n.tagName
  if (tag === 'B' || tag === 'STRONG') st.b = true
  if (tag === 'I' || tag === 'EM') st.i = true
  if (tag === 'U' || tag === 'INS') st.u = true
  if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') st.s = true
  if (tag === 'SUP') st.sup = true
  if (tag === 'SUB') st.sub = true
  if (tag === 'A' && n.getAttribute('href')) st.href = n.getAttribute('href')!
  if (tag === 'FONT') { const c = n.getAttribute('color'); if (c) st.color = c; const f = n.getAttribute('face'); if (f) st.font = cssFont(f) }
  const s = n.style
  if (s.fontWeight) st.b = s.fontWeight === 'bold' || parseInt(s.fontWeight) >= 600
  if (s.fontStyle) st.i = s.fontStyle === 'italic'
  const deco = s.textDecorationLine || s.textDecoration
  if (deco) { if (deco.includes('underline')) st.u = true; if (deco.includes('line-through')) st.s = true; if (deco === 'none') { st.u = false; st.s = false } }
  if (s.color) st.color = s.color
  if (s.fontSize) st.size = cssSize(s.fontSize, st.size) ?? st.size
  if (s.fontFamily) st.font = cssFont(s.fontFamily)
  if (s.verticalAlign === 'super') st.sup = true
  if (s.verticalAlign === 'sub') st.sub = true
  if (s.backgroundColor && s.backgroundColor !== 'transparent') st.hl = s.backgroundColor
  if (s.textTransform === 'uppercase') st.caps = true
  if (s.fontVariant === 'small-caps') st.smallCaps = true
  return st
}

const BLOCK = new Set(['P', 'DIV', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'UL', 'OL', 'PRE'])

export function htmlToParas(html: string): PPara[] {
  const root = document.createElement('div')
  root.innerHTML = html
  const paras: PPara[] = []
  let cur: PPara | null = null
  const open = (p: Partial<PPara>) => { cur = { runs: [], lvl: 0, ...p }; paras.push(cur); return cur }
  const blockProps = (n: HTMLElement, inherit: Partial<PPara>): Partial<PPara> => {
    const p: Partial<PPara> = { ...inherit }
    if (n.style.textAlign) p.align = n.style.textAlign
    const lh = n.style.lineHeight
    if (lh) { const v = parseFloat(lh); if (v) p.lineHeight = lh.endsWith('%') ? v / 100 / 1.2 : lh.endsWith('px') || lh.endsWith('pt') ? undefined : v / 1.2 }
    if (n.style.marginTop) p.spaceBefore = cssSize(n.style.marginTop)
    return p
  }
  const inline = (n: Node, st: RunStyle, para: Partial<PPara>) => {
    if (n.nodeType === 3) {
      const t = (n as Text).data.replace(/\n/g, ' ')
      if (!t) return
      if (!cur) open(para)
      cur!.runs.push({ text: t, st })
      return
    }
    if (n.nodeType !== 1) return
    const e = n as HTMLElement
    if (e.tagName === 'BR') {
      if (!cur) open(para)
      // A trailing <br> in an otherwise-ended paragraph is just the editor's placeholder.
      if (e.nextSibling || e.parentElement === root) cur!.runs.push({ br: true, st })
      return
    }
    if (BLOCK.has(e.tagName)) { block(e, st, para, 0); return }
    const next = styleOf(e, st)
    e.childNodes.forEach((c) => inline(c, next, para))
  }
  const block = (e: HTMLElement, st: RunStyle, inherit: Partial<PPara>, depth: number) => {
    const tag = e.tagName
    if (tag === 'UL' || tag === 'OL') {
      cur = null
      const lvl = depth
      Array.from(e.children).forEach((li) => {
        if (li.tagName !== 'LI') { block(li as HTMLElement, st, inherit, li.tagName === 'UL' || li.tagName === 'OL' ? depth + 1 : depth); return }
        const props = blockProps(li as HTMLElement, { ...inherit, list: tag === 'OL' ? 'ol' : 'ul', lvl, olType: e.getAttribute('type') || undefined, start: e.getAttribute('start') ? +e.getAttribute('start')! : undefined })
        open(props)
        const lst = styleOf(li as HTMLElement, st)
        li.childNodes.forEach((c) => {
          if (c.nodeType === 1 && ((c as HTMLElement).tagName === 'UL' || (c as HTMLElement).tagName === 'OL')) { block(c as HTMLElement, lst, inherit, depth + 1); cur = null }
          else if (c.nodeType === 1 && (c as HTMLElement).tagName === 'P') { (c as HTMLElement).childNodes.forEach((cc) => inline(cc, styleOf(c as HTMLElement, lst), props)) }
          else inline(c, lst, props)
        })
        cur = null
      })
      cur = null
      return
    }
    const props = blockProps(e, inherit)
    const hasBlocks = Array.from(e.children).some((c) => BLOCK.has(c.tagName))
    const nst = styleOf(e, st)
    if (tag === 'H1' || tag === 'H2' || tag === 'H3') nst.b = true
    if (hasBlocks) {
      cur = null
      e.childNodes.forEach((c) => { if (c.nodeType === 1 && BLOCK.has((c as HTMLElement).tagName)) block(c as HTMLElement, nst, props, depth); else { if (!cur) open(props); inline(c, nst, props) } })
      cur = null
      return
    }
    open(props)
    e.childNodes.forEach((c) => inline(c, nst, props))
    cur = null
  }
  root.childNodes.forEach((c) => {
    if (c.nodeType === 1 && BLOCK.has((c as HTMLElement).tagName)) { cur = null; block(c as HTMLElement, {}, {}, 0) }
    else inline(c, {}, {})
  })
  return paras
}

function colorFromCss(c: string): string {
  if (c.startsWith('var(')) return c
  if (c.startsWith('#') || c.startsWith('rgb')) return c
  const d = document.createElement('span'); d.style.color = c; document.body.appendChild(d)
  const v = getComputedStyle(d).color; d.remove(); return v
}

function rPr(st: RunStyle, base: TextProps, rels: Rels, tag = 'a:rPr', override?: { color?: string; bold?: boolean }): string {
  const size = st.size || base.size || 18
  const b = st.b ?? override?.bold ?? !!base.bold
  const i = st.i ?? !!base.italic
  const attrs = [`lang="en-US"`, `sz="${Math.round(size * 100)}"`, `b="${b ? 1 : 0}"`, `i="${i ? 1 : 0}"`]
  if (st.u) attrs.push('u="sng"')
  if (st.s) attrs.push('strike="sngStrike"')
  if (st.sup) attrs.push('baseline="30000"')
  if (st.sub) attrs.push('baseline="-25000"')
  if (st.caps || base.caps) attrs.push('cap="all"')
  else if (st.smallCaps) attrs.push('cap="small"')
  attrs.push('dirty="0"')
  const color = st.color ? colorFromCss(st.color) : override?.color || base.color || 'tx1'
  const font = st.font || base.family || '+mn'
  const fontXml = font === '+mj' || font === '+mn' ? `<a:latin typeface="${font}-lt"/><a:ea typeface="${font}-ea"/><a:cs typeface="${font}-cs"/>` : `<a:latin typeface="${x(font)}"/><a:cs typeface="${x(font)}"/>`
  const hl = st.hl ? `<a:highlight>${clr(colorFromCss(st.hl))}</a:highlight>` : ''
  const link = st.href && /^(https?:|mailto:)/i.test(st.href) ? `<a:hlinkClick r:id="${rels.add('hyperlink', st.href, true)}"/>` : ''
  return `<${tag} ${attrs.join(' ')}><a:solidFill>${clr(color)}</a:solidFill>${hl}${fontXml}${link}</${tag}>`
}

const OL_TYPES: Record<string, string> = { a: 'alphaLcPeriod', A: 'alphaUcPeriod', i: 'romanLcPeriod', I: 'romanUcPeriod', '1': 'arabicPeriod' }

function parasXml(paras: PPara[], base: TextProps, rels: Rels, override?: { color?: string; bold?: boolean }): string {
  if (!paras.length) return `<a:p><a:pPr marL="0" indent="0"><a:buNone/></a:pPr>${rPr({}, base, rels, 'a:endParaRPr', override)}</a:p>`
  return paras.map((p) => {
    const al = p.align || base.align
    const algn = al === 'center' ? 'ctr' : al === 'right' ? 'r' : al === 'justify' ? 'just' : 'l'
    const ls = p.lineHeight || base.lineSpacing
    const lnSpc = ls && Math.abs(ls - 1) > 0.01 ? `<a:lnSpc><a:spcPct val="${Math.round(ls * 100000)}"/></a:lnSpc>` : ''
    const spcBef = p.spaceBefore ? `<a:spcBef><a:spcPts val="${Math.round(p.spaceBefore * 100)}"/></a:spcBef>` : ''
    let bullet = '<a:buNone/>'
    let mar = 'marL="0" indent="0"'
    if (p.list) {
      const marL = 342900 + p.lvl * 457200
      mar = `marL="${marL}" lvl="${Math.min(8, p.lvl)}" indent="-342900"`
      bullet = p.list === 'ol'
        ? `<a:buFont typeface="+mj-lt"/><a:buAutoNum type="${OL_TYPES[p.olType || '1'] || 'arabicPeriod'}"${p.start && p.start !== 1 ? ` startAt="${p.start}"` : ''}/>`
        : `<a:buFont typeface="Arial" panose="020B0604020202020204" pitchFamily="34" charset="0"/><a:buChar char="${['•', '–', '•', '–', '»'][p.lvl % 5]}"/>`
    }
    const runs = p.runs.map((r) => 'br' in r ? `<a:br>${rPr(r.st, base, rels, 'a:rPr', override)}</a:br>` : `<a:r>${rPr(r.st, base, rels, 'a:rPr', override)}<a:t>${x(r.text)}</a:t></a:r>`).join('')
    const lastSt = p.runs.length ? p.runs[p.runs.length - 1].st : {}
    return `<a:p><a:pPr ${mar} algn="${algn}">${lnSpc}${spcBef}${bullet}</a:pPr>${runs}${rPr({ size: lastSt.size }, base, rels, 'a:endParaRPr', override)}</a:p>`
  }).join('')
}

function bodyPrXml(t: TextProps, forTable = false): string {
  const ins = t.inset || DEFAULT_INSET
  const anchor = t.anchor === 'ctr' ? 'ctr' : t.anchor === 'b' ? 'b' : 't'
  const fit = t.autofit === 'shrink' ? '<a:normAutofit/>' : t.autofit === 'resize' ? '<a:spAutoFit/>' : '<a:noAutofit/>'
  const vert = t.vert && t.vert !== 'horz' ? ` vert="${t.vert}"` : ''
  if (forTable) return '<a:bodyPr/>'
  return `<a:bodyPr wrap="${t.wrap === false ? 'none' : 'square'}" lIns="${emu(ins[0])}" tIns="${emu(ins[1])}" rIns="${emu(ins[2])}" bIns="${emu(ins[3])}" rtlCol="0" anchor="${anchor}"${vert}>${fit}</a:bodyPr>`
}

function txBodyXml(html: string, t: TextProps, rels: Rels, tag = 'p:txBody'): string {
  return `<${tag}>${bodyPrXml(t)}<a:lstStyle/>${parasXml(htmlToParas(html), t, rels)}</${tag}>`
}

// ---------------------------------------------------------------------------
// Elements

interface IdGen { n: number }

function phXml(el: ShapeEl | ImageEl): string {
  if (!el.ph) return ''
  const t = el.ph.type
  if (t === 'title' || t === 'ctrTitle') return `<p:ph type="${t}"/>`
  if (t === 'subTitle') return `<p:ph type="subTitle" idx="${el.ph.idx ?? 1}"/>`
  if (t === 'pic') return `<p:ph type="pic" idx="${el.ph.idx ?? 1}"/>`
  return `<p:ph idx="${el.ph.idx ?? 1}"/>`
}

function shapeXml(el: ShapeEl, id: number, o: Out, rels: Rels): string {
  const link = el.link ? `<a:hlinkClick r:id="${rels.add('hyperlink', el.link, true)}"/>` : ''
  const cNvPr = `<p:cNvPr id="${id}" name="${x(el.name || `Shape ${id}`)}"${el.hidden ? ' hidden="1"' : ''}>${link}</p:cNvPr>`
  const alpha = el.opacity != null && el.opacity < 1 ? el.opacity : undefined
  const geom = el.custom?.xml ? el.custom.xml.replace(/<(\/?)(\w+:)?/g, (_m, sl, _p) => `<${sl}a:`).replace(/xmlns(:\w+)?="[^"]*"/g, '') : `<a:prstGeom prst="${el.connector || el.geom === 'arrowLine' ? 'line' : el.geom}"><a:avLst>${(el.adj || []).map((v, i) => `<a:gd name="adj${el.adj!.length > 1 ? i + 1 : ''}" fmla="val ${Math.round(v)}"/>`).join('')}</a:avLst></a:prstGeom>`
  const spPr = `<p:spPr>${xfrmXml(el)}${geom}${el.connector ? '' : fillXml(el.fill, o, rels, alpha)}${lineXml(el.line)}${el.shadow ? SHADOW : ''}</p:spPr>`
  if (el.connector) return `<p:cxnSp><p:nvCxnSpPr>${cNvPr}<p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr>${spPr}</p:cxnSp>`
  const nv = `<p:nvSpPr>${cNvPr}<p:cNvSpPr${el.txBox ? ' txBox="1"' : ''}>${el.ph ? '<a:spLocks noGrp="1"/>' : ''}</p:cNvSpPr><p:nvPr>${phXml(el)}</p:nvPr></p:nvSpPr>`
  return `<p:sp>${nv}${spPr}${el.ph?.type === 'pic' && !el.html ? '' : txBodyXml(el.html, el.text, rels)}</p:sp>`
}

function picXml(el: ImageEl, id: number, o: Out, rels: Rels): string {
  if (!el.src.startsWith('data:')) return ''
  const rid = rels.add('image', `../media/${addMedia(o, el.src)}`)
  const c = el.crop
  const src = c ? `<a:srcRect${c.l ? ` l="${Math.round(c.l * 100000)}"` : ''}${c.t ? ` t="${Math.round(c.t * 100000)}"` : ''}${c.r ? ` r="${Math.round(c.r * 100000)}"` : ''}${c.b ? ` b="${Math.round(c.b * 100000)}"` : ''}/>` : ''
  const alpha = el.opacity != null && el.opacity < 1 ? `<a:alphaModFix amt="${Math.round(el.opacity * 100000)}"/>` : ''
  return `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${x(el.name || `Picture ${id}`)}" descr="${x(el.alt || '')}"${el.hidden ? ' hidden="1"' : ''}/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr>${el.ph ? phXml(el) : ''}</p:nvPr></p:nvPicPr>` +
    `<p:blipFill><a:blip r:embed="${rid}">${alpha}${el.gray ? '<a:grayscl/>' : ''}${el.bright || el.contrast ? `<a:lum bright="${Math.round((el.bright || 0) * 100000)}" contrast="${Math.round((el.contrast || 0) * 100000)}"/>` : ''}</a:blip>${src}<a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
    `<p:spPr>${xfrmXml(el)}<a:prstGeom prst="${el.geom || 'rect'}"><a:avLst/></a:prstGeom>${el.line ? lineXml(el.line) : ''}${el.shadow ? SHADOW : ''}</p:spPr></p:pic>`
}

function tableXml(el: TableEl, id: number, o: Out, rels: Rels): string {
  const t = el.table
  const totalW = t.cols.reduce((a, b) => a + b, 0) || el.w
  const cols = t.cols.map((c) => emu((c * el.w) / totalW))
  // Which hidden cells are covered from the left (hMerge) or from above (vMerge).
  const cover: ('h' | 'v' | null)[][] = t.rows.map((r) => r.cells.map(() => null))
  t.rows.forEach((r, ri) => r.cells.forEach((c, ci) => {
    if (c.merged) return
    const cs = c.colSpan || 1, rs = c.rowSpan || 1
    for (let dr = 0; dr < rs; dr++) for (let dc = 0; dc < cs; dc++) {
      if (!dr && !dc) continue
      if (cover[ri + dr]?.[ci + dc] !== undefined) cover[ri + dr][ci + dc] = dr ? 'v' : 'h'
    }
  }))
  const border = t.borderColor || (t.look === 'grid' || t.look === 'plain' ? 'tx1/lm50/lo50' : 'bg1')
  const bw = t.look === 'plain' ? 0 : 12700
  const ln = (n: string) => bw ? `<a:${n} w="${bw}" cap="flat" cmpd="sng" algn="ctr"><a:solidFill>${clr(border)}</a:solidFill><a:prstDash val="solid"/></a:${n}>` : `<a:${n} w="12700"><a:noFill/></a:${n}>`
  const rows = t.rows.map((r, ri) => `<a:tr h="${emu(r.h)}">${r.cells.map((c: Cell, ci) => {
    const f = tableCellFill(t, ri, ci, c, o.theme)
    const fillCol = c.fill ? clr(c.fill) : f.bg === 'transparent' ? null : clr(f.bg)
    const span = `${c.colSpan && c.colSpan > 1 ? ` gridSpan="${c.colSpan}"` : ''}${c.rowSpan && c.rowSpan > 1 ? ` rowSpan="${c.rowSpan}"` : ''}${c.merged ? (cover[ri][ci] === 'v' ? ' vMerge="1"' : ' hMerge="1"') : ''}`
    const anchor = c.anchor === 'b' ? 'b' : c.anchor === 't' ? 't' : t.text.anchor === 'ctr' || !c.anchor ? 'ctr' : 't'
    const body = `<a:txBody><a:bodyPr/><a:lstStyle/>${parasXml(htmlToParas(c.html), t.text, rels, { color: f.color, bold: f.bold })}</a:txBody>`
    return `<a:tc${span}>${body}<a:tcPr marL="91440" marR="91440" marT="45720" marB="45720" anchor="${anchor}">${ln('lnL')}${ln('lnR')}${ln('lnT')}${ln('lnB')}${fillCol ? `<a:solidFill>${fillCol}</a:solidFill>` : '<a:noFill/>'}</a:tcPr></a:tc>`
  }).join('')}</a:tr>`).join('')
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="${x(el.name || `Table ${id}`)}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>` +
    xfrmXml(el, 'p:xfrm') +
    `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr${t.header ? ' firstRow="1"' : ''}${t.banded ? ' bandRow="1"' : ''}${t.firstCol ? ' firstCol="1"' : ''}${t.lastRow ? ' lastRow="1"' : ''}><a:tableStyleId>{2D5ABB26-0587-4C30-8999-92F81FD0307C}</a:tableStyleId></a:tblPr>` +
    `<a:tblGrid>${cols.map((w) => `<a:gridCol w="${w}"/>`).join('')}</a:tblGrid>${rows}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
}

// ---- Charts ----

const colName = (i: number) => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26) } return s }

async function chartWorkbook(c: ChartData): Promise<Uint8Array> {
  const z = new JSZip()
  z.file('[Content_Types].xml', HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>')
  z.file('_rels/.rels', HEAD + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`)
  z.file('xl/workbook.xml', HEAD + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${NS_R}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`)
  z.file('xl/_rels/workbook.xml.rels', HEAD + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`)
  const str = (ref: string, v: string) => `<c r="${ref}" t="inlineStr"><is><t>${x(v)}</t></is></c>`
  const rows: string[] = []
  rows.push(`<row r="1">${str('A1', '')}${c.series.map((s, i) => str(`${colName(i + 1)}1`, s.name)).join('')}</row>`)
  c.categories.forEach((cat, ci) => {
    rows.push(`<row r="${ci + 2}">${str(`A${ci + 2}`, cat)}${c.series.map((s, i) => `<c r="${colName(i + 1)}${ci + 2}"><v>${+(s.values[ci] || 0)}</v></c>`).join('')}</row>`)
  })
  z.file('xl/worksheets/sheet1.xml', HEAD + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.join('')}</sheetData></worksheet>`)
  return z.generateAsync({ type: 'uint8array' })
}

const ACC = ['accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6']

function chartXml(c: ChartData): string {
  const n = c.categories.length
  const pie = c.kind === 'pie' || c.kind === 'doughnut'
  const cats = `<c:strRef><c:f>Sheet1!$A$2:$A$${n + 1}</c:f><c:strCache><c:ptCount val="${n}"/>${c.categories.map((v, i) => `<c:pt idx="${i}"><c:v>${x(v)}</c:v></c:pt>`).join('')}</c:strCache></c:strRef>`
  const vals = (s: ChartData['series'][number], si: number) => `<c:numRef><c:f>Sheet1!$${colName(si + 1)}$2:$${colName(si + 1)}$${n + 1}</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${n}"/>${Array.from({ length: n }, (_, i) => `<c:pt idx="${i}"><c:v>${+(s.values[i] || 0)}</c:v></c:pt>`).join('')}</c:numCache></c:numRef>`
  const tx = (s: ChartData['series'][number], si: number) => `<c:tx><c:strRef><c:f>Sheet1!$${colName(si + 1)}$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>${x(s.name)}</c:v></c:pt></c:strCache></c:strRef></c:tx>`
  const col = (si: number) => clr(c.series[si]?.color || ACC[si % 6])
  const dl = (pct: boolean) => c.labels ? `<c:dLbls><c:showLegendKey val="0"/><c:showVal val="${pct ? 0 : 1}"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="${pct ? 1 : 0}"/><c:showBubbleSize val="0"/>${pct ? '<c:showLeaderLines val="1"/>' : ''}</c:dLbls>` : ''
  const grp = c.grouping === 'stacked' ? 'stacked' : c.grouping === 'percent' ? 'percentStacked' : null
  const axIds = '<c:axId val="500000001"/><c:axId val="500000002"/>'
  let plot = ''
  if (c.kind === 'column' || c.kind === 'bar') {
    plot = `<c:barChart><c:barDir val="${c.kind === 'bar' ? 'bar' : 'col'}"/><c:grouping val="${grp || 'clustered'}"/><c:varyColors val="0"/>${c.series.map((s, i) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx(s, i)}<c:spPr><a:solidFill>${col(i)}</a:solidFill></c:spPr><c:invertIfNegative val="0"/>${dl(false)}<c:cat>${cats}</c:cat><c:val>${vals(s, i)}</c:val></c:ser>`).join('')}<c:gapWidth val="${grp ? 80 : 150}"/>${grp ? '<c:overlap val="100"/>' : ''}${axIds}</c:barChart>`
  } else if (c.kind === 'line') {
    plot = `<c:lineChart><c:grouping val="${grp || 'standard'}"/><c:varyColors val="0"/>${c.series.map((s, i) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx(s, i)}<c:spPr><a:ln w="28575" cap="rnd"><a:solidFill>${col(i)}</a:solidFill><a:round/></a:ln></c:spPr><c:marker>${c.markers ? `<c:symbol val="circle"/><c:size val="6"/><c:spPr><a:solidFill>${col(i)}</a:solidFill></c:spPr>` : '<c:symbol val="none"/>'}</c:marker>${dl(false)}<c:cat>${cats}</c:cat><c:val>${vals(s, i)}</c:val><c:smooth val="${c.smooth ? 1 : 0}"/></c:ser>`).join('')}<c:marker val="1"/>${axIds}</c:lineChart>`
  } else if (c.kind === 'area') {
    plot = `<c:areaChart><c:grouping val="${grp || 'standard'}"/><c:varyColors val="0"/>${c.series.map((s, i) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx(s, i)}<c:spPr><a:solidFill>${col(i)}</a:solidFill></c:spPr>${dl(false)}<c:cat>${cats}</c:cat><c:val>${vals(s, i)}</c:val></c:ser>`).join('')}${axIds}</c:areaChart>`
  } else if (c.kind === 'scatter') {
    plot = `<c:scatterChart><c:scatterStyle val="lineMarker"/><c:varyColors val="0"/>${c.series.map((s, i) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx(s, i)}<c:spPr><a:ln w="19050"><a:noFill/></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="7"/><c:spPr><a:solidFill>${col(i)}</a:solidFill></c:spPr></c:marker>${dl(false)}<c:xVal>${cats}</c:xVal><c:yVal>${vals(s, i)}</c:yVal><c:smooth val="0"/></c:ser>`).join('')}${axIds}</c:scatterChart>`
  } else {
    const s = c.series[0] || { name: 'Series 1', values: [] }
    const pts = c.categories.map((_, i) => `<c:dPt><c:idx val="${i}"/><c:bubble3D val="0"/><c:spPr><a:solidFill>${clr(ACC[i % 6] + (i >= 6 ? '/lm60' : ''))}</a:solidFill><a:ln w="19050"><a:solidFill><a:schemeClr val="bg1"/></a:solidFill></a:ln></c:spPr></c:dPt>`).join('')
    const tag = c.kind === 'doughnut' ? 'c:doughnutChart' : 'c:pieChart'
    plot = `<${tag}><c:varyColors val="1"/><c:ser><c:idx val="0"/><c:order val="0"/>${tx(s, 0)}${pts}${dl(true)}<c:cat>${cats}</c:cat><c:val>${vals(s, 0)}</c:val></c:ser><c:firstSliceAng val="0"/>${c.kind === 'doughnut' ? '<c:holeSize val="55"/>' : ''}</${tag}>`
  }
  const txt = (sz: number) => `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${sz}"><a:solidFill>${clr(c.text?.color || 'tx1/lm65/lo35')}</a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`
  const sz = Math.round((c.text?.size || 12) * 100)
  const gridLn = '<c:spPr><a:ln w="9525"><a:solidFill><a:schemeClr val="tx1"><a:lumMod val="15000"/><a:lumOff val="85000"/></a:schemeClr></a:solidFill></a:ln></c:spPr>'
  const axLine = '<c:spPr><a:ln w="9525"><a:solidFill><a:schemeClr val="tx1"><a:lumMod val="25000"/><a:lumOff val="75000"/></a:schemeClr></a:solidFill></a:ln></c:spPr>'
  const horizontal = c.kind === 'bar'
  const axes = pie ? '' : c.kind === 'scatter'
    ? `<c:valAx><c:axId val="500000001"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>${axLine}${txt(sz)}<c:crossAx val="500000002"/><c:crosses val="autoZero"/><c:crossBetween val="midCat"/></c:valAx>` +
      `<c:valAx><c:axId val="500000002"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/>${c.gridlines !== false ? `<c:majorGridlines>${gridLn}</c:majorGridlines>` : ''}<c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${txt(sz)}<c:crossAx val="500000001"/><c:crosses val="autoZero"/><c:crossBetween val="midCat"/></c:valAx>`
    : `<c:catAx><c:axId val="500000001"/><c:scaling><c:orientation val="${horizontal ? 'maxMin' : 'minMax'}"/></c:scaling><c:delete val="0"/><c:axPos val="${horizontal ? 'l' : 'b'}"/><c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>${axLine}${txt(sz)}<c:crossAx val="500000002"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>` +
      `<c:valAx><c:axId val="500000002"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${horizontal ? 't' : 'l'}"/>${c.gridlines !== false ? `<c:majorGridlines>${gridLn}</c:majorGridlines>` : ''}<c:numFmt formatCode="${c.grouping === 'percent' ? '0%' : 'General'}" sourceLinked="1"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${txt(sz)}<c:crossAx val="500000001"/><c:crosses val="${horizontal ? 'max' : 'autoZero'}"/><c:crossBetween val="between"/></c:valAx>`
  const title = c.title
    ? `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${Math.round(sz * 1.4)}" b="0"><a:solidFill>${clr(c.text?.color || 'tx1/lm65/lo35')}</a:solidFill></a:defRPr></a:pPr><a:r><a:rPr lang="en-US" sz="${Math.round(sz * 1.4)}" b="0"/><a:t>${x(c.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/>`
    : '<c:autoTitleDeleted val="1"/>'
  const legend = c.legend === 'none' ? '' : `<c:legend><c:legendPos val="${c.legend === 'right' ? 'r' : c.legend === 'top' ? 't' : 'b'}"/><c:overlay val="0"/>${txt(sz)}</c:legend>`
  return HEAD + `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="${NS_A}" xmlns:r="${NS_R}"><c:date1904 val="0"/><c:lang val="en-US"/><c:roundedCorners val="0"/>` +
    `<c:chart>${title}<c:plotArea><c:layout/>${plot}${axes}<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr></c:plotArea>${legend}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>` +
    `<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${txt(sz)}<c:externalData r:id="rId1"><c:autoUpdate val="0"/></c:externalData></c:chartSpace>`
}

async function chartFrame(el: { id: string; name?: string; x: number; y: number; w: number; h: number; chart: ChartData }, id: number, o: Out, rels: Rels): Promise<string> {
  const n = ++o.charts
  o.zip.file(`ppt/charts/chart${n}.xml`, chartXml(el.chart))
  o.zip.file(`ppt/embeddings/Microsoft_Excel_Worksheet${n}.xlsx`, await chartWorkbook(el.chart))
  const cr = new Rels()
  cr.add('package', `../embeddings/Microsoft_Excel_Worksheet${n}.xlsx`)
  o.zip.file(`ppt/charts/_rels/chart${n}.xml.rels`, cr.xml())
  o.overrides.push({ part: `/ppt/charts/chart${n}.xml`, type: 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml' })
  o.defaults.add('xlsx')
  const rid = rels.add('chart', `../charts/chart${n}.xml`)
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="${x(el.name || `Chart ${id}`)}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>${xfrmXml(el, 'p:xfrm')}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="${rid}"/></a:graphicData></a:graphic></p:graphicFrame>`
}

async function elementXml(el: El, ids: IdGen, o: Out, rels: Rels, spids: Map<string, number>): Promise<string> {
  const id = ++ids.n
  spids.set(el.id, id)
  if (el.type === 'shape') return shapeXml(el, id, o, rels)
  if (el.type === 'image') return picXml(el, id, o, rels)
  if (el.type === 'table') return tableXml(el, id, o, rels)
  return chartFrame(el, id, o, rels)
}

const TREE_START = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'

// ---------------------------------------------------------------------------
// Transitions and animations

function transitionXml(t: Slide['transition']): string {
  if (!t || (t.type === 'none' && !t.advanceAfter && t.advanceOnClick !== false)) return ''
  const spd = t.duration <= 500 ? 'fast' : t.duration <= 900 ? 'med' : 'slow'
  const d = t.dir || 'l'
  const body: Record<string, string> = {
    none: '', fade: '<p:fade/>', push: `<p:push dir="${d}"/>`, wipe: `<p:wipe dir="${d}"/>`, split: `<p:split orient="${d === 'u' || d === 'd' ? 'horz' : 'vert'}" dir="out"/>`,
    cover: `<p:cover dir="${d}"/>`, uncover: `<p:pull dir="${d}"/>`, zoom: '<p:zoom/>', dissolve: '<p:dissolve/>', cut: '<p:cut/>', randomBar: '<p:randomBar dir="vert"/>', circle: '<p:circle/>', flip: '<p:fade/>',
  }
  return `<p:transition spd="${spd}"${t.advanceOnClick === false ? ' advClick="0"' : ''}${t.advanceAfter != null ? ` advTm="${Math.round(t.advanceAfter)}"` : ''}>${body[t.type] ?? ''}</p:transition>`
}

const PRESET_ID: Record<string, number> = { appear: 1, fly: 2, fade: 10, split: 16, wheel: 21, wipe: 22, zoom: 53, float: 42, bounce: 42, pulse: 26, spin: 8, grow: 6, teeter: 26, transparency: 9 }
const SUBTYPE: Record<string, number> = { u: 1, r: 2, d: 4, l: 8 }

function timingXml(anims: Anim[], spids: Map<string, number>, textEls: Set<string>): string {
  const list = anims.filter((a) => spids.has(a.el))
  if (!list.length) return ''
  let n = 0
  const next = () => ++n
  const tgt = (spid: number) => `<p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl>`
  const vis = (spid: number, val: 'visible' | 'hidden', delay: number) => `<p:set><p:cBhvr><p:cTn id="${next()}" dur="1" fill="hold"><p:stCondLst><p:cond delay="${delay}"/></p:stCondLst></p:cTn>${tgt(spid)}<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="${val}"/></p:to></p:set>`
  const fx = (spid: number, tr: 'in' | 'out', filter: string, dur: number) => `<p:animEffect transition="${tr}" filter="${filter}"><p:cBhvr><p:cTn id="${next()}" dur="${dur}"/>${tgt(spid)}</p:cBhvr></p:animEffect>`
  const prop = (spid: number, attr: string, from: string, to: string, dur: number) => `<p:anim calcmode="lin" valueType="num"><p:cBhvr additive="base"><p:cTn id="${next()}" dur="${dur}" fill="hold"/>${tgt(spid)}<p:attrNameLst><p:attrName>${attr}</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst><p:tav tm="0"><p:val><p:strVal val="${from}"/></p:val></p:tav><p:tav tm="100000"><p:val><p:strVal val="${to}"/></p:val></p:tav></p:tavLst></p:anim>`
  const flyFrom: Record<string, [string, string]> = { d: ['#ppt_x', '1+#ppt_h/2'], u: ['#ppt_x', '0-#ppt_h/2'], l: ['0-#ppt_w/2', '#ppt_y'], r: ['1+#ppt_w/2', '#ppt_y'] }
  const wipeFilter: Record<string, string> = { d: 'wipe(up)', u: 'wipe(down)', l: 'wipe(right)', r: 'wipe(left)' }

  const grpIds = new Map<string, number>()
  const builds: { spid: number; grp: number; text: boolean }[] = []
  const grpOf = (a: Anim, spid: number) => {
    const key = `${a.el}:${a.cls}`
    if (!grpIds.has(key)) {
      const g = [...grpIds.keys()].filter((k) => k.startsWith(a.el + ':')).length
      grpIds.set(key, g)
      builds.push({ spid, grp: g, text: textEls.has(a.el) })
    }
    return grpIds.get(key)!
  }

  const effectXml = (a: Anim, nodeType: string): string => {
    const spid = spids.get(a.el)!
    const g = grpOf(a, spid)
    const cls = a.cls
    const dir = a.dir || 'd'
    const pid = PRESET_ID[a.effect] ?? 10
    const sub = a.effect === 'fly' || a.effect === 'wipe' ? SUBTYPE[dir] : a.effect === 'zoom' ? 16 : a.effect === 'wheel' ? 1 : 0
    const id = next()
    const d = Math.max(1, Math.round(a.dur))
    let kids = ''
    if (cls === 'entr') {
      kids += vis(spid, 'visible', 0)
      if (a.effect === 'fade') kids += fx(spid, 'in', 'fade', d)
      else if (a.effect === 'fly') { const [fx0, fy0] = flyFrom[dir]; kids += prop(spid, 'ppt_x', fx0, '#ppt_x', d) + prop(spid, 'ppt_y', fy0, '#ppt_y', d) }
      else if (a.effect === 'wipe') kids += fx(spid, 'in', wipeFilter[dir], d)
      else if (a.effect === 'split') kids += fx(spid, 'in', 'barn(inVertical)', d)
      else if (a.effect === 'wheel') kids += fx(spid, 'in', 'wheel(1)', d)
      else if (a.effect === 'zoom') kids += prop(spid, 'ppt_w', '0', '#ppt_w', d) + prop(spid, 'ppt_h', '0', '#ppt_h', d) + fx(spid, 'in', 'fade', d)
      else if (a.effect === 'float' || a.effect === 'bounce') kids += fx(spid, 'in', 'fade', d) + prop(spid, 'ppt_x', '#ppt_x', '#ppt_x', d) + prop(spid, 'ppt_y', '#ppt_y+.1', '#ppt_y', d)
    } else if (cls === 'exit') {
      if (a.effect === 'fade') kids += fx(spid, 'out', 'fade', d)
      else if (a.effect === 'fly') { const [fx0, fy0] = flyFrom[dir]; kids += prop(spid, 'ppt_x', '#ppt_x', fx0, d) + prop(spid, 'ppt_y', '#ppt_y', fy0, d) }
      else if (a.effect === 'wipe') kids += fx(spid, 'out', wipeFilter[dir], d)
      else if (a.effect === 'split') kids += fx(spid, 'out', 'barn(outVertical)', d)
      else if (a.effect === 'wheel') kids += fx(spid, 'out', 'wheel(1)', d)
      else if (a.effect === 'zoom') kids += prop(spid, 'ppt_w', '#ppt_w', '0', d) + prop(spid, 'ppt_h', '#ppt_h', '0', d) + fx(spid, 'out', 'fade', d)
      else if (a.effect === 'float' || a.effect === 'bounce') kids += fx(spid, 'out', 'fade', d) + prop(spid, 'ppt_x', '#ppt_x', '#ppt_x', d) + prop(spid, 'ppt_y', '#ppt_y', '#ppt_y+.1', d)
      kids += vis(spid, 'hidden', a.effect === 'appear' ? 0 : d - 1)
    } else {
      if (a.effect === 'spin') kids += `<p:animRot by="21600000"><p:cBhvr><p:cTn id="${next()}" dur="${d}" fill="hold"/>${tgt(spid)}<p:attrNameLst><p:attrName>r</p:attrName></p:attrNameLst></p:cBhvr></p:animRot>`
      else if (a.effect === 'grow') kids += `<p:animScale><p:cBhvr><p:cTn id="${next()}" dur="${d}" fill="hold"/>${tgt(spid)}</p:cBhvr><p:by x="150000" y="150000"/></p:animScale>`
      else if (a.effect === 'transparency') kids += `<p:set><p:cBhvr><p:cTn id="${next()}" dur="${d}" fill="hold"/>${tgt(spid)}<p:attrNameLst><p:attrName>style.opacity</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="0.5"/></p:to></p:set>`
      else kids += `<p:animScale><p:cBhvr><p:cTn id="${next()}" dur="${Math.round(d / 2)}" autoRev="1" fill="hold"/>${tgt(spid)}</p:cBhvr><p:by x="105000" y="105000"/></p:animScale>`
    }
    return `<p:par><p:cTn id="${id}" presetID="${pid}" presetClass="${cls}" presetSubtype="${sub}" fill="hold" grpId="${g}" nodeType="${nodeType}"><p:stCondLst><p:cond delay="${Math.round(a.delay)}"/></p:stCondLst><p:childTnLst>${kids}</p:childTnLst></p:cTn></p:par>`
  }

  // Group: clicks, then "after previous" steps within a click.
  const clicks: Anim[][][] = []
  list.forEach((a, i) => {
    if (a.start === 'click' || i === 0) clicks.push([[a]])
    else if (a.start === 'after') clicks[clicks.length - 1].push([a])
    else clicks[clicks.length - 1][clicks[clicks.length - 1].length - 1].push(a)
  })
  const autoFirst = list[0].start !== 'click'
  next(); next() // ids 1 and 2: root and main sequence
  const clickXml = clicks.map((steps, ci) => {
    const cid = next()
    let offset = 0
    const stepsXml = steps.map((step, si) => {
      const sid = next()
      const inner = step.map((a, ai) => effectXml(a, si === 0 && ai === 0 ? (ci === 0 && autoFirst ? (a.start === 'after' ? 'afterEffect' : 'withEffect') : 'clickEffect') : ai === 0 ? 'afterEffect' : 'withEffect')).join('')
      const xml = `<p:par><p:cTn id="${sid}" fill="hold"><p:stCondLst><p:cond delay="${offset}"/></p:stCondLst><p:childTnLst>${inner}</p:childTnLst></p:cTn></p:par>`
      offset += Math.max(...step.map((a) => a.delay + a.dur))
      return xml
    }).join('')
    const cond = ci === 0 && autoFirst ? '<p:cond delay="indefinite"/><p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond>' : '<p:cond delay="indefinite"/>'
    return `<p:par><p:cTn id="${cid}" fill="hold"><p:stCondLst>${cond}</p:stCondLst><p:childTnLst>${stepsXml}</p:childTnLst></p:cTn></p:par>`
  }).join('')
  const bld = builds.filter((b) => b.text).map((b) => `<p:bldP spid="${b.spid}" grpId="${b.grp}" animBg="1"/>`).join('')
  return `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>${clickXml}</p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst>${bld ? `<p:bldLst>${bld}</p:bldLst>` : ''}</p:timing>`
}

// ---------------------------------------------------------------------------
// Theme, master, layouts

function themeXml(t: Theme, name = t.name): string {
  const c = t.colors
  const sc = (k: keyof typeof c, tag: string) => `<a:${tag}><a:srgbClr val="${c[k].replace('#', '').toUpperCase()}"/></a:${tag}>`
  const fontBlock = (f: string) => `<a:latin typeface="${x(f)}" panose="020F0302020204030204"/><a:ea typeface=""/><a:cs typeface=""/>`
  return HEAD + `<a:theme xmlns:a="${NS_A}" name="${x(name)}"><a:themeElements><a:clrScheme name="${x(name)}">${sc('dk1', 'dk1')}${sc('lt1', 'lt1')}${sc('dk2', 'dk2')}${sc('lt2', 'lt2')}${sc('accent1', 'accent1')}${sc('accent2', 'accent2')}${sc('accent3', 'accent3')}${sc('accent4', 'accent4')}${sc('accent5', 'accent5')}${sc('accent6', 'accent6')}${sc('hlink', 'hlink')}${sc('folHlink', 'folHlink')}</a:clrScheme>` +
    `<a:fontScheme name="${x(name)}"><a:majorFont>${fontBlock(t.fonts.major)}</a:majorFont><a:minorFont>${fontBlock(t.fonts.minor)}</a:minorFont></a:fontScheme>` +
    `<a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:schemeClr val="phClr"><a:lumMod val="110000"/><a:satMod val="105000"/><a:tint val="67000"/></a:schemeClr></a:gs><a:gs pos="50000"><a:schemeClr val="phClr"><a:lumMod val="105000"/><a:satMod val="103000"/><a:tint val="73000"/></a:schemeClr></a:gs><a:gs pos="100000"><a:schemeClr val="phClr"><a:lumMod val="105000"/><a:satMod val="109000"/><a:tint val="81000"/></a:schemeClr></a:gs></a:gsLst><a:lin ang="5400000" scaled="0"/></a:gradFill><a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:schemeClr val="phClr"><a:satMod val="103000"/><a:lumMod val="102000"/><a:tint val="94000"/></a:schemeClr></a:gs><a:gs pos="50000"><a:schemeClr val="phClr"><a:satMod val="110000"/><a:lumMod val="100000"/><a:shade val="100000"/></a:schemeClr></a:gs><a:gs pos="100000"><a:schemeClr val="phClr"><a:lumMod val="99000"/><a:satMod val="120000"/><a:shade val="78000"/></a:schemeClr></a:gs></a:gsLst><a:lin ang="5400000" scaled="0"/></a:gradFill></a:fillStyleLst>` +
    `<a:lnStyleLst><a:ln w="6350" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/><a:miter lim="800000"/></a:ln><a:ln w="12700" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/><a:miter lim="800000"/></a:ln><a:ln w="19050" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/><a:miter lim="800000"/></a:ln></a:lnStyleLst>` +
    `<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst><a:outerShdw blurRad="57150" dist="19050" dir="5400000" algn="ctr" rotWithShape="0"><a:srgbClr val="000000"><a:alpha val="63000"/></a:srgbClr></a:outerShdw></a:effectLst></a:effectStyle></a:effectStyleLst>` +
    `<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"><a:tint val="95000"/><a:satMod val="170000"/></a:schemeClr></a:solidFill><a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:schemeClr val="phClr"><a:tint val="93000"/><a:satMod val="150000"/><a:shade val="98000"/><a:lumMod val="102000"/></a:schemeClr></a:gs><a:gs pos="50000"><a:schemeClr val="phClr"><a:tint val="98000"/><a:satMod val="130000"/><a:shade val="90000"/><a:lumMod val="103000"/></a:schemeClr></a:gs><a:gs pos="100000"><a:schemeClr val="phClr"><a:shade val="63000"/><a:satMod val="120000"/></a:schemeClr></a:gs></a:gsLst><a:lin ang="5400000" scaled="0"/></a:gradFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`
}

function lvlPr(i: number, sz: number, extra = '', bullets = true) {
  const marL = 228600 + i * 457200
  return `<a:lvl${i + 1}pPr marL="${bullets ? marL : 0}" indent="${bullets ? -228600 : 0}" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:spcBef><a:spcPts val="${i ? 500 : 1000}"/></a:spcBef>${bullets ? '<a:buFont typeface="Arial" panose="020B0604020202020204" pitchFamily="34" charset="0"/><a:buChar char="•"/>' : '<a:buNone/>'}<a:defRPr sz="${sz}" kern="1200"${extra}><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl${i + 1}pPr>`
}

function decorShapes(t: Theme, W: number, H: number, title: boolean, startId: number): string {
  const rect = (id: number, xx: number, yy: number, w: number, h: number, color: string, geom = 'rect', line?: string) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Decoration ${id}"/><p:cNvSpPr/><p:nvPr userDrawn="1"/></p:nvSpPr><p:spPr>${xfrmXml({ x: xx, y: yy, w, h })}<a:prstGeom prst="${geom}"><a:avLst/></a:prstGeom>${line ? '<a:noFill/>' : `<a:solidFill>${clr(color)}</a:solidFill>`}${line || '<a:ln><a:noFill/></a:ln>'}</p:spPr><p:txBody><a:bodyPr rtlCol="0" anchor="ctr"/><a:lstStyle/><a:p><a:endParaRPr lang="en-US"/></a:p></p:txBody></p:sp>`
  switch (t.decor) {
    case 'bar-left': return rect(startId, 0, 0, title ? W * 0.035 : W * 0.012, H, 'accent1')
    case 'band-bottom': { const bh = title ? H * 0.12 : H * 0.03; return rect(startId, 0, H - bh, W, bh, 'accent1') + rect(startId + 1, 0, H - bh - H * 0.008, W, H * 0.008, 'accent2') }
    case 'corner': return rect(startId, W - (title ? W * 0.3 : W * 0.12), 0, title ? W * 0.3 : W * 0.12, title ? H * 0.3 : H * 0.12, 'accent1', 'rtTriangle').replace('<a:xfrm>', '<a:xfrm flipH="1" flipV="1">')
    case 'frame': { const m = Math.round(Math.min(W, H) * 0.025); return rect(startId, m, m, W - 2 * m, H - 2 * m, 'accent1', 'rect', `<a:ln w="${title ? 38100 : 19050}"><a:solidFill>${clr('accent1')}</a:solidFill></a:ln>`) }
    case 'stripe-top': return rect(startId, 0, 0, W, title ? H * 0.02 : H * 0.01, 'accent1')
    default: return ''
  }
}

function bgXml(f: Fill, o: Out, rels: Rels) {
  return `<p:bg><p:bgPr>${fillXml(f, o, rels)}<a:effectLst/></p:bgPr></p:bg>`
}

function footerPh(W: number, H: number, id: number, kind: 'dt' | 'ftr' | 'sldNum', content: string) {
  const w = kind === 'ftr' ? W * 0.4 : W * 0.2
  const xx = kind === 'dt' ? W * 0.07 : kind === 'ftr' ? (W - w) / 2 : W * 0.93 - w
  const algn = kind === 'dt' ? 'l' : kind === 'ftr' ? 'ctr' : 'r'
  const idx = kind === 'dt' ? 10 : kind === 'ftr' ? 11 : 12
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${kind === 'dt' ? 'Date Placeholder' : kind === 'ftr' ? 'Footer Placeholder' : 'Slide Number Placeholder'} ${id}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="${kind}" sz="${kind === 'ftr' ? 'quarter' : 'half'}" idx="${idx}"/></p:nvPr></p:nvSpPr>` +
    `<p:spPr>${xfrmXml({ x: xx, y: H * 0.92, w, h: H * 0.055 })}</p:spPr><p:txBody><a:bodyPr anchor="ctr"/><a:lstStyle><a:lvl1pPr algn="${algn}"><a:defRPr sz="1200"><a:solidFill><a:schemeClr val="tx1"><a:tint val="75000"/></a:schemeClr></a:solidFill></a:defRPr></a:lvl1pPr></a:lstStyle><a:p><a:pPr algn="${algn}"/>${content}<a:endParaRPr lang="en-US" sz="1200"/></a:p></p:txBody></p:sp>`
}

function phShape(id: number, name: string, ph: string, box: { x: number; y: number; w: number; h: number }, t: TextProps, prompt: string, isTitle: boolean) {
  const algn = t.align === 'center' ? 'ctr' : t.align === 'right' ? 'r' : 'l'
  const lst = `<a:lstStyle><a:lvl1pPr${isTitle ? '' : ''} algn="${algn}">${isTitle ? '' : ''}<a:defRPr sz="${Math.round((t.size || 24) * 100)}"${t.bold ? ' b="1"' : ''}${t.italic ? ' i="1"' : ''}>${t.color && t.color !== 'tx1' ? `<a:solidFill>${clr(t.color)}</a:solidFill>` : ''}</a:defRPr></a:lvl1pPr></a:lstStyle>`
  const anchor = t.anchor === 'ctr' ? 'ctr' : t.anchor === 'b' ? 'b' : 't'
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${x(name)}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr>${xfrmXml(box)}</p:spPr>` +
    `<p:txBody><a:bodyPr anchor="${anchor}"><a:normAutofit/></a:bodyPr>${lst}<a:p><a:r><a:rPr lang="en-US"/><a:t>${x(prompt)}</a:t></a:r><a:endParaRPr lang="en-US"/></a:p></p:txBody></p:sp>`
}

function masterXml(deck: Deck, o: Out, rels: Rels, layoutIds: string[]): string {
  const { w: W, h: H, theme: t } = deck
  const title = phShape(2, 'Title Placeholder 1', '<p:ph type="title"/>', { x: W * 0.07, y: H * 0.055, w: W * 0.86, h: H * 0.19 }, { size: 40, anchor: 'ctr' }, 'Click to edit Master title style', true)
  const body = `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Text Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr>${xfrmXml({ x: W * 0.07, y: H * 0.27, w: W * 0.86, h: H * 0.64 })}</p:spPr><p:txBody><a:bodyPr vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0"><a:normAutofit/></a:bodyPr><a:lstStyle/>${['Click to edit Master text styles', 'Second level', 'Third level', 'Fourth level', 'Fifth level'].map((s, i) => `<a:p><a:pPr lvl="${i}"/><a:r><a:rPr lang="en-US"/><a:t>${s}</a:t></a:r></a:p>`).join('')}</p:txBody></p:sp>`
  const fld = (type: string, text: string) => `<a:fld id="${guid()}" type="${type}"><a:rPr lang="en-US"/><a:t>${text}</a:t></a:fld>`
  const footers = footerPh(W, H, 4, 'dt', fld('datetimeFigureOut', new Date().toLocaleDateString('en-US'))) + footerPh(W, H, 5, 'ftr', '') + footerPh(W, H, 6, 'sldNum', fld('slidenum', '‹#›'))
  const titleColor = t.titleColor ? `<a:solidFill>${clr(t.titleColor)}</a:solidFill>` : '<a:solidFill><a:schemeClr val="tx1"/></a:solidFill>'
  const txStyles = `<p:txStyles><p:titleStyle><a:lvl1pPr algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:spcBef><a:spcPct val="0"/></a:spcBef><a:buNone/><a:defRPr sz="4000" kern="1200">${titleColor}<a:latin typeface="+mj-lt"/><a:ea typeface="+mj-ea"/><a:cs typeface="+mj-cs"/></a:defRPr></a:lvl1pPr></p:titleStyle>` +
    `<p:bodyStyle>${[2400, 2000, 1800, 1600, 1600, 1600, 1600, 1600, 1600].map((s, i) => lvlPr(i, s)).join('')}</p:bodyStyle>` +
    `<p:otherStyle><a:defPPr><a:defRPr lang="en-US"/></a:defPPr>${[1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1800].map((s, i) => lvlPr(i, s, '', false).replace(/<a:lnSpc>.*?<\/a:spcBef>/, '')).join('')}</p:otherStyle></p:txStyles>`
  return HEAD + `<p:sldMaster ${NS}><p:cSld>${bgXml(t.background, o, rels)}<p:spTree>${TREE_START}${decorShapes(t, W, H, false, 20)}${title}${body}${footers}</p:spTree></p:cSld>` +
    `<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>` +
    `<p:sldLayoutIdLst>${layoutIds.map((rid, i) => `<p:sldLayoutId id="${2147483649 + i}" r:id="${rid}"/>`).join('')}</p:sldLayoutIdLst>${txStyles}</p:sldMaster>`
}

const LAYOUT_TYPE: Record<string, string> = { quote: 'cust', bigNumber: 'cust', agenda: 'cust' }

function layoutXml(deck: Deck, li: number): string {
  const def = LAYOUTS[li]
  const { w: W, h: H, theme } = deck
  const titleLike = def.id === 'title' || def.id === 'section'
  let id = 1
  const shapes = def.ph.map((p) => {
    const box = { x: p.x * W, y: p.y * H, w: p.w * W, h: p.h * H }
    const ph = p.type === 'ctrTitle' || p.type === 'title' ? `<p:ph type="${p.type}"/>` : p.type === 'subTitle' ? `<p:ph type="subTitle" idx="${p.idx ?? 1}"/>` : p.type === 'pic' ? `<p:ph type="pic" idx="${p.idx ?? 1}"/>` : def.id === 'section' ? `<p:ph type="body" idx="${p.idx ?? 1}"/>` : `<p:ph idx="${p.idx ?? 1}"/>`
    return phShape(++id + 1, `${p.type} ${id}`, ph, box, p.text, p.prompt, p.type === 'title' || p.type === 'ctrTitle')
  }).join('')
  const type = LAYOUT_TYPE[def.id] || def.ooxml
  const decor = titleLike && theme.decor && theme.decor !== 'none' ? decorShapes(theme, W, H, true, 30) : ''
  return HEAD + `<p:sldLayout ${NS} type="${type}" preserve="1"${titleLike && decor ? ' showMasterSp="0"' : ''}><p:cSld name="${x(def.name)}"><p:spTree>${TREE_START}${decor}${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`
}

function notesMasterXml(): string {
  const W = 6858000, H = 9144000
  const sp = (id: number, name: string, ph: string, xx: number, yy: number, w: number, h: number, body = '') => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"${ph.includes('sldImg') ? ' noRot="1" noChangeAspect="1"' : ''}/></p:cNvSpPr><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="${xx}" y="${yy}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${ph.includes('sldImg') ? '<a:noFill/><a:ln w="12700"><a:solidFill><a:prstClr val="black"/></a:solidFill></a:ln>' : ''}</p:spPr>${body}</p:sp>`
  const text = '<p:txBody><a:bodyPr vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0"/><a:lstStyle/><a:p><a:pPr lvl="0"/><a:r><a:rPr lang="en-US"/><a:t>Click to edit Master text styles</a:t></a:r></a:p></p:txBody>'
  const lvl = (i: number) => `<a:lvl${i + 1}pPr marL="${i * 457200}" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:defRPr sz="1200" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl${i + 1}pPr>`
  return HEAD + `<p:notesMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${TREE_START}` +
    sp(2, 'Slide Image Placeholder 1', '<p:ph type="sldImg" idx="2"/>', 685800, 1143000, 5486400, 3086100) +
    sp(3, 'Notes Placeholder 2', '<p:ph type="body" sz="quarter" idx="3"/>', 685800, 4400550, 5486400, 3600450, text) +
    `</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:notesStyle>${Array.from({ length: 9 }, (_, i) => lvl(i)).join('')}</p:notesStyle></p:notesMaster>`.replace(`${W}`, `${W}`).replace(`${H}`, `${H}`)
}

function notesXml(text: string): string {
  const paras = text.split('\n').map((l) => l ? `<a:p><a:r><a:rPr lang="en-US" dirty="0"/><a:t>${x(l)}</a:t></a:r></a:p>` : '<a:p><a:endParaRPr lang="en-US" dirty="0"/></a:p>').join('')
  return HEAD + `<p:notes ${NS}><p:cSld><p:spTree>${TREE_START}` +
    `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>` +
    `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${paras}</p:txBody></p:sp>` +
    `</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`
}

// ---------------------------------------------------------------------------

export async function exportPptx(deck: Deck): Promise<Uint8Array> {
  const zip = new JSZip()
  const o: Out = { zip, media: new Map(), overrides: [], defaults: new Set(), charts: 0, theme: deck.theme }
  const { w: W, h: H } = deck
  const ct = 'application/vnd.openxmlformats-officedocument.presentationml'

  // Theme, layouts, master
  zip.file('ppt/theme/theme1.xml', themeXml(deck.theme))
  zip.file('ppt/theme/theme2.xml', themeXml(deck.theme, 'Notes theme'))
  o.overrides.push({ part: '/ppt/theme/theme1.xml', type: 'application/vnd.openxmlformats-officedocument.theme+xml' }, { part: '/ppt/theme/theme2.xml', type: 'application/vnd.openxmlformats-officedocument.theme+xml' })
  const masterRels = new Rels()
  const layoutRids: string[] = []
  LAYOUTS.forEach((_, i) => {
    zip.file(`ppt/slideLayouts/slideLayout${i + 1}.xml`, layoutXml(deck, i))
    const lr = new Rels(); lr.add('slideMaster', '../slideMasters/slideMaster1.xml')
    zip.file(`ppt/slideLayouts/_rels/slideLayout${i + 1}.xml.rels`, lr.xml())
    layoutRids.push(masterRels.add('slideLayout', `../slideLayouts/slideLayout${i + 1}.xml`))
    o.overrides.push({ part: `/ppt/slideLayouts/slideLayout${i + 1}.xml`, type: `${ct}.slideLayout+xml` })
  })
  masterRels.add('theme', '../theme/theme1.xml')
  zip.file('ppt/slideMasters/slideMaster1.xml', masterXml(deck, o, masterRels, layoutRids))
  zip.file('ppt/slideMasters/_rels/slideMaster1.xml.rels', masterRels.xml())
  o.overrides.push({ part: '/ppt/slideMasters/slideMaster1.xml', type: `${ct}.slideMaster+xml` })

  // Notes master
  zip.file('ppt/notesMasters/notesMaster1.xml', notesMasterXml())
  const nmr = new Rels(); nmr.add('theme', '../theme/theme2.xml')
  zip.file('ppt/notesMasters/_rels/notesMaster1.xml.rels', nmr.xml())
  o.overrides.push({ part: '/ppt/notesMasters/notesMaster1.xml', type: `${ct}.notesMaster+xml` })

  // Slides
  const presRels = new Rels()
  const masterRid = presRels.add('slideMaster', 'slideMasters/slideMaster1.xml')
  const slideRids: string[] = []
  const ft = deck.footer
  for (let i = 0; i < deck.slides.length; i++) {
    const s = deck.slides[i]
    const rels = new Rels()
    const li = Math.max(0, LAYOUTS.findIndex((l) => l.id === layoutDef(s.layout).id))
    rels.add('slideLayout', `../slideLayouts/slideLayout${li + 1}.xml`)
    const ids: IdGen = { n: 1 }
    const spids = new Map<string, number>()
    const parts: string[] = []
    for (const el of s.elements) parts.push(await elementXml(el, ids, o, rels, spids))
    if (ft && !(ft.hideOnTitle && s.layout === 'title')) {
      const fld = (type: string, text: string) => `<a:fld id="${guid()}" type="${type}"><a:rPr lang="en-US"/><a:t>${x(text)}</a:t></a:fld>`
      if (ft.date) parts.push(footerPh(W, H, ++ids.n, 'dt', fld('datetime1', new Date().toLocaleDateString('en-US'))))
      if (ft.text) parts.push(footerPh(W, H, ++ids.n, 'ftr', `<a:r><a:rPr lang="en-US"/><a:t>${x(ft.text)}</a:t></a:r>`))
      if (ft.number) parts.push(footerPh(W, H, ++ids.n, 'sldNum', fld('slidenum', String(i + 1))))
    }
    const textEls = new Set(s.elements.filter((e) => e.type === 'shape' && !e.connector).map((e) => e.id))
    const bg = s.background ? bgXml(s.background, o, rels) : ''
    const xml = HEAD + `<p:sld ${NS}${s.hidden ? ' show="0"' : ''}><p:cSld>${bg}<p:spTree>${TREE_START}${parts.join('')}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>${transitionXml(s.transition)}${timingXml(s.anims, spids, textEls)}</p:sld>`
    // Notes
    zip.file(`ppt/notesSlides/notesSlide${i + 1}.xml`, notesXml(s.notes || ''))
    const nr = new Rels(); nr.add('notesMaster', '../notesMasters/notesMaster1.xml'); nr.add('slide', `../slides/slide${i + 1}.xml`)
    zip.file(`ppt/notesSlides/_rels/notesSlide${i + 1}.xml.rels`, nr.xml())
    o.overrides.push({ part: `/ppt/notesSlides/notesSlide${i + 1}.xml`, type: `${ct}.notesSlide+xml` })
    rels.add('notesSlide', `../notesSlides/notesSlide${i + 1}.xml`)
    zip.file(`ppt/slides/slide${i + 1}.xml`, xml)
    zip.file(`ppt/slides/_rels/slide${i + 1}.xml.rels`, rels.xml())
    o.overrides.push({ part: `/ppt/slides/slide${i + 1}.xml`, type: `${ct}.slide+xml` })
    slideRids.push(presRels.add('slide', `slides/slide${i + 1}.xml`))
  }
  const notesRid = presRels.add('notesMaster', 'notesMasters/notesMaster1.xml')
  presRels.add('presProps', 'presProps.xml')
  presRels.add('viewProps', 'viewProps.xml')
  presRels.add('theme', 'theme/theme1.xml')
  presRels.add('tableStyles', 'tableStyles.xml')

  // Embedded fonts go back out as they came in.
  const fontList = (deck.fonts || []).reduce((m, f) => { (m[f.family] ||= []).push(f); return m }, {} as Record<string, NonNullable<Deck['fonts']>>)
  let fontN = 0
  const embedded = Object.entries(fontList).map(([family, list]) => `<p:embeddedFont><p:font typeface="${x(family)}"/>${['regular', 'bold', 'italic', 'boldItalic'].map((k) => {
    const f = list.find((v) => v.kind === k)
    if (!f) return ''
    const path = `fonts/font${++fontN}.fntdata`
    zip.file('ppt/' + path, f.data, { base64: true })
    return `<p:${k} r:id="${presRels.add('font', path)}"/>`
  }).join('')}</p:embeddedFont>`).join('')
  if (fontN) o.defaults.add('fntdata')
  const defText = `<p:defaultTextStyle><a:defPPr><a:defRPr lang="en-US"/></a:defPPr>${Array.from({ length: 9 }, (_, i) => `<a:lvl${i + 1}pPr marL="${i * 457200}" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:defRPr sz="1800" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl${i + 1}pPr>`).join('')}</p:defaultTextStyle>`
  const sizeType = W === 1280 && H === 720 ? '' : W === 960 && H === 720 ? ' type="screen4x3"' : ' type="custom"'
  zip.file('ppt/presentation.xml', HEAD + `<p:presentation ${NS} saveSubsetFonts="1"${fontN ? ' embedTrueTypeFonts="1"' : ''}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${masterRid}"/></p:sldMasterIdLst><p:notesMasterIdLst><p:notesMasterId r:id="${notesRid}"/></p:notesMasterIdLst>` +
    `<p:sldIdLst>${slideRids.map((r, i) => `<p:sldId id="${256 + i}" r:id="${r}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${emu(W)}" cy="${emu(H)}"${sizeType}/><p:notesSz cx="6858000" cy="9144000"/>${embedded ? `<p:embeddedFontLst>${embedded}</p:embeddedFontLst>` : ''}${defText}</p:presentation>`)
  zip.file('ppt/_rels/presentation.xml.rels', presRels.xml())
  zip.file('ppt/presProps.xml', HEAD + `<p:presentationPr ${NS}/>`)
  zip.file('ppt/viewProps.xml', HEAD + `<p:viewPr ${NS}><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>`)
  zip.file('ppt/tableStyles.xml', HEAD + `<a:tblStyleLst xmlns:a="${NS_A}" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`)

  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
  zip.file('docProps/core.xml', HEAD + `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${x(deck.title || '')}</dc:title><dc:creator>${x(deck.author || '')}</dc:creator><cp:lastModifiedBy>${x(deck.author || '')}</cp:lastModifiedBy><cp:revision>1</cp:revision><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`)
  zip.file('docProps/app.xml', HEAD + `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><TotalTime>0</TotalTime><Words>0</Words><Application>Folio</Application><PresentationFormat>On-screen Show</PresentationFormat><Paragraphs>0</Paragraphs><Slides>${deck.slides.length}</Slides><Notes>${deck.slides.filter((s) => s.notes).length}</Notes><HiddenSlides>${deck.slides.filter((s) => s.hidden).length}</HiddenSlides><MMClips>0</MMClips><ScaleCrop>false</ScaleCrop><LinksUpToDate>false</LinksUpToDate><SharedDoc>false</SharedDoc><HyperlinksChanged>false</HyperlinksChanged><AppVersion>16.0000</AppVersion></Properties>`)
  const root = new Rels()
  root.add('officeDocument', 'ppt/presentation.xml')
  root.list.push({ id: 'rId2', type: 'metadata/core-properties', target: 'docProps/core.xml' })
  root.add('extended-properties', 'docProps/app.xml')
  zip.file('_rels/.rels', root.xml().replace(`${REL}/metadata/core-properties`, 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties'))

  const MIME: Record<string, string> = { png: 'image/png', jpeg: 'image/jpeg', jpg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp', tiff: 'image/tiff', emf: 'image/x-emf', wmf: 'image/x-wmf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', fntdata: 'application/x-fontdata' }
  const defaults = [...o.defaults].filter((e) => MIME[e]).map((e) => `<Default Extension="${e}" ContentType="${MIME[e]}"/>`).join('')
  zip.file('[Content_Types].xml', HEAD + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${defaults}` +
    `<Override PartName="/ppt/presentation.xml" ContentType="${ct}.presentation.main+xml"/>` +
    o.overrides.map((v) => `<Override PartName="${v.part}" ContentType="${v.type}"/>`).join('') +
    `<Override PartName="/ppt/presProps.xml" ContentType="${ct}.presProps+xml"/><Override PartName="/ppt/viewProps.xml" ContentType="${ct}.viewProps+xml"/><Override PartName="/ppt/tableStyles.xml" ContentType="${ct}.tableStyles+xml"/>` +
    `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`)
  void hexToRgb; void resolveColor
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } })
}
