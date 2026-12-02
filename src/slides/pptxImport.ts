// Reads PowerPoint files (.pptx, .ppsx, .potx) into the slide model. Placeholder positions and text
// styles are inherited from the slide layout and master the way PowerPoint does it; colours keep
// their theme references so a theme change recolours them.
import JSZip from 'jszip'
import type { Anim, AnimClass, AnimEffect, Cell, ChartData, ChartKind, Color, CustomGeom, Deck, Dir, El, Fill, ImageEl, LayoutId, Line, PhType, ShapeEl, Slide, TableData, TextProps, Theme, ThemeColors, Transition, TransitionType } from './model'
import { EMU, newId, rgbToHex, hexToRgb, resolveColor } from './model'
import { DEFAULT_INSET } from './render'

type X = Element

const kids = (e: X | null | undefined, name?: string): X[] => e ? Array.from(e.children).filter((c) => !name || c.localName === name) : []
const kid = (e: X | null | undefined, name: string): X | null => e ? (Array.from(e.children).find((c) => c.localName === name) || null) : null
const path = (e: X | null | undefined, ...names: string[]): X | null => { let cur: X | null = e || null; for (const n of names) cur = kid(cur, n); return cur }
const desc = (e: X | Document | null | undefined, name: string): X[] => e ? Array.from(e.getElementsByTagNameNS('*', name)) : []
const first = (e: X | Document | null | undefined, name: string): X | null => desc(e, name)[0] || null
const num = (v: string | null | undefined, d = 0) => v == null || v === '' ? d : +v
const attr = (e: X | null | undefined, n: string) => e?.getAttribute(n) ?? null
const rid = (e: X | null | undefined, n: string) => e ? (e.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', n) || e.getAttribute(`r:${n}`)) : null
const px = (emu: string | null | undefined) => Math.round((num(emu) / EMU) * 100) / 100

function parseXml(s: string): Document { return new DOMParser().parseFromString(s, 'application/xml') }

function resolvePath(base: string, target: string) {
  if (target.startsWith('/')) return target.slice(1)
  const parts = base.split('/').slice(0, -1)
  for (const seg of target.split('/')) { if (seg === '..') parts.pop(); else if (seg !== '.') parts.push(seg) }
  return parts.join('/')
}
const relsPath = (p: string) => { const i = p.lastIndexOf('/'); return `${p.slice(0, i)}/_rels/${p.slice(i + 1)}.rels` }

interface Rel { id: string; type: string; target: string; external: boolean }

// ---------------------------------------------------------------------------

interface Ctx {
  zip: JSZip
  theme: Theme
  clrMap: Record<string, string>
  /** Set while reading a second master that has its own theme: scheme colours and fonts resolve to fixed values. */
  alt?: { colors: ThemeColors; fonts: { major: string; minor: string } }
  warnings: Set<string>
  media: Map<string, string>
}

interface PhInfo { xfrm: Xfrm | null; lstStyle: X | null; bodyPr: X | null; spPr: X | null; type: string; idx: string | null }
interface Part { path: string; doc: Document; rels: Map<string, Rel> }
interface Master extends Part { clrMap: Record<string, string>; alt?: Ctx['alt']; ph: PhInfo[]; txStyles: { title: X | null; body: X | null; other: X | null }; bg: Fill | null; deco: El[] }
interface Layout extends Part { ph: PhInfo[]; type: string; name: string; bg: Fill | null; master: Master; deco: El[]; showMasterSp: boolean }

interface Xfrm { x: number; y: number; w: number; h: number; rot: number; flipH: boolean; flipV: boolean }

async function readPart(zip: JSZip, p: string): Promise<Part | null> {
  const f = zip.file(p)
  if (!f) return null
  const doc = parseXml(await f.async('string'))
  const rels = new Map<string, Rel>()
  const rf = zip.file(relsPath(p))
  if (rf) {
    for (const r of desc(parseXml(await rf.async('string')), 'Relationship')) {
      const ext = attr(r, 'TargetMode') === 'External'
      rels.set(attr(r, 'Id')!, { id: attr(r, 'Id')!, type: attr(r, 'Type') || '', target: ext ? attr(r, 'Target')! : resolvePath(p, attr(r, 'Target')!), external: ext })
    }
  }
  return { path: p, doc, rels }
}
const relOfType = (p: Part, t: string) => [...p.rels.values()].find((r) => r.type.endsWith('/' + t))

// ---------------------------------------------------------------------------
// Colours

const MODS: Record<string, string> = { lumMod: 'lm', lumOff: 'lo', shade: 'sh', tint: 'ti', alpha: 'a' }

function applyMods(hex: string, mods: [string, number][]) {
  if (!mods.length) return hex
  const tmp: Theme = { id: 'x', name: 'x', colors: { accent1: hex } as unknown as ThemeColors, fonts: { major: '', minor: '' }, background: { type: 'none' } }
  return resolveColor(['accent1', ...mods.map(([k, v]) => `${MODS[k]}${v}`)].join('/'), tmp)
}

const PRESET: Record<string, string> = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', gray: '#808080', grey: '#808080', orange: '#ffa500', purple: '#800080', darkBlue: '#00008b', darkRed: '#8b0000', lightGray: '#d3d3d3', navy: '#000080', cyan: '#00ffff', magenta: '#ff00ff' }

/** Reads the colour child of a fill-like element (srgbClr, schemeClr, …). */
function readColor(e: X | null, ctx: Ctx, ph?: Color): Color | null {
  if (!e) return null
  const c = kids(e).find((k) => /Clr$/.test(k.localName))
  if (!c) return null
  const mods: [string, number][] = kids(c).filter((m) => MODS[m.localName]).map((m) => [m.localName, num(attr(m, 'val')) / 1000])
  const modStr = mods.map(([k, v]) => `/${MODS[k]}${+v.toFixed(1)}`).join('')
  switch (c.localName) {
    case 'srgbClr': return applyMods('#' + (attr(c, 'val') || '000000').toLowerCase(), mods)
    case 'sysClr': return applyMods('#' + (attr(c, 'lastClr') || (attr(c, 'val') === 'window' ? 'ffffff' : '000000')).toLowerCase(), mods)
    case 'prstClr': return applyMods(PRESET[attr(c, 'val') || ''] || '#000000', mods)
    case 'scrgbClr': return applyMods(rgbToHex(num(attr(c, 'r')) / 100000 * 255, num(attr(c, 'g')) / 100000 * 255, num(attr(c, 'b')) / 100000 * 255), mods)
    case 'schemeClr': {
      let v = attr(c, 'val') || 'tx1'
      if (v === 'phClr') return ph ? ph + modStr : null
      if (ctx.clrMap[v]) v = ctx.clrMap[v]
      const hex = ctx.alt?.colors[v as keyof ThemeColors]
      if (hex) return applyMods(hex, mods)
      return v + modStr
    }
    default: return null
  }
}

function readFill(spPr: X | null, ctx: Ctx, part?: Part): Fill | null {
  if (!spPr) return null
  for (const c of kids(spPr)) {
    if (c.localName === 'noFill') return { type: 'none' }
    if (c.localName === 'solidFill') return { type: 'solid', color: readColor(c, ctx) || '#000000' }
    if (c.localName === 'gradFill') {
      const stops = kids(path(c, 'gsLst'), 'gs').map((g) => ({ pos: num(attr(g, 'pos')) / 100000, color: readColor(g, ctx) || '#ffffff' }))
      const lin = kid(c, 'lin')
      return { type: 'gradient', stops: stops.sort((a, b) => a.pos - b.pos), angle: lin ? num(attr(lin, 'ang')) / 60000 : 90, radial: !!kid(c, 'path') }
    }
    if (c.localName === 'blipFill' && part) {
      const id = rid(kid(c, 'blip'), 'embed')
      const src = id ? ctx.media.get(part.rels.get(id)?.target || '') : null
      if (src) return { type: 'image', src, tile: !!kid(c, 'tile') }
    }
    if (c.localName === 'pattFill') return { type: 'solid', color: readColor(kid(c, 'fgClr'), ctx) || '#808080' }
    if (c.localName === 'grpFill') return null
  }
  return null
}

function readLine(ln: X | null, ctx: Ctx): Line | null | undefined {
  if (!ln) return undefined
  if (kid(ln, 'noFill')) return null
  const col = readColor(kid(ln, 'solidFill'), ctx) || readColor(path(ln, 'gradFill', 'gsLst', 'gs'), ctx)
  const dash = attr(kid(ln, 'prstDash'), 'val') || 'solid'
  const end = (n: string) => { const t = attr(kid(ln, n), 'type'); return t === 'triangle' || t === 'arrow' || t === 'oval' ? t : t === 'stealth' ? 'triangle' : 'none' }
  if (!col && !attr(ln, 'w')) return undefined
  return {
    color: col || 'tx1', width: attr(ln, 'w') ? num(attr(ln, 'w')) / 12700 : 0.75,
    dash: dash === 'dash' || dash === 'sysDash' ? 'dash' : dash === 'dot' || dash === 'sysDot' ? 'dot' : dash === 'dashDot' || dash === 'sysDashDot' ? 'dashDot' : dash === 'lgDash' ? 'lgDash' : 'solid',
    head: end('headEnd') as Line['head'], tail: end('tailEnd') as Line['tail'],
  }
}

function readXfrm(x: X | null): Xfrm | null {
  if (!x) return null
  const off = kid(x, 'off'), ext = kid(x, 'ext')
  if (!off || !ext) return null
  return { x: px(attr(off, 'x')), y: px(attr(off, 'y')), w: px(attr(ext, 'cx')), h: px(attr(ext, 'cy')), rot: num(attr(x, 'rot')) / 60000, flipH: attr(x, 'flipH') === '1', flipV: attr(x, 'flipV') === '1' }
}

// ---------------------------------------------------------------------------
// Text

interface TextCtx { chain: X[]; defaults: { size: number; color: Color; family: string; bold?: boolean; italic?: boolean }; bulletsByDefault: boolean; fontRefColor?: Color | null }

/** Paragraph property lists for one level, most specific first. */
function levelProps(chain: X[], lvl: number): X[] {
  const out: X[] = []
  for (const list of chain) { const l = kid(list, `lvl${lvl + 1}pPr`); if (l) out.push(l) }
  return out
}
const pick = <T,>(list: (X | null)[], fn: (e: X) => T | null | undefined): T | null => { for (const e of list) { if (!e) continue; const v = fn(e); if (v != null) return v } return null }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const SLIDENUM = '\u2063#\u2063'
const fontName = (tf: string | null, ctx?: Ctx) => {
  if (!tf) return null
  const k = tf.startsWith('+mj') ? 'major' : tf.startsWith('+mn') ? 'minor' : null
  if (!k) return tf
  return ctx?.alt ? ctx.alt.fonts[k] : k === 'major' ? '+mj' : '+mn'
}

interface Para { lvl: number; html: string; bullet: 'none' | 'char' | 'num'; numType?: string; startAt?: number; style: string }

function readParagraphs(txBody: X, tctx: TextCtx, ctx: Ctx, part: Part, base: TextProps): Para[] {
  const out: Para[] = []
  for (const p of kids(txBody, 'p')) {
    const pPr = kid(p, 'pPr')
    const lvl = num(attr(pPr, 'lvl'))
    const lp = [pPr, ...levelProps(tctx.chain, lvl)]
    const algn = pick(lp, (e) => attr(e, 'algn'))
    const buNone = pick(lp, (e) => kid(e, 'buNone') ? 'none' : kid(e, 'buChar') ? 'char' : kid(e, 'buAutoNum') ? 'num' : null)
    const bullet = (buNone || (tctx.bulletsByDefault ? 'char' : 'none')) as Para['bullet']
    const autoNum = pick(lp, (e) => kid(e, 'buAutoNum'))
    const lnSpc = pick(lp, (e) => kid(e, 'lnSpc'))
    const lnPct = attr(kid(lnSpc, 'spcPct'), 'val')
    const lnPts = attr(kid(lnSpc, 'spcPts'), 'val')
    const spcBef = pick(lp, (e) => attr(path(e, 'spcBef', 'spcPts'), 'val'))
    const defR = lp.map((e) => e && kid(e, 'defRPr'))
    const styles: string[] = []
    const a = algn === 'ctr' ? 'center' : algn === 'r' ? 'right' : algn === 'just' || algn === 'dist' ? 'justify' : algn === 'l' ? 'left' : null
    if (a && a !== (base.align || 'left')) styles.push(`text-align: ${a}`)
    // Bullet colour: an explicit buClr, or the text colour when every run in the paragraph shares one.
    if (bullet !== 'none') {
      const buClr = pick(lp, (e) => { const c = kid(e, 'buClr'); return c ? readColor(c, ctx) : null })
      const cols = kids(p, 'r').map((r) => { const f = kid(kid(r, 'rPr'), 'solidFill'); return f ? readColor(f, ctx) : null })
      const bc = buClr && cols.every((c) => c === buClr) ? buClr : !buClr && cols.length && cols.every((c) => c && c === cols[0]) ? cols[0] : null
      if (bc && bc !== base.color) styles.push(`color: ${bc.startsWith('#') ? bc : `var(--t-${bc.split('/')[0]})`}`)
    }
    // Unbulleted paragraphs keep their left margin (sub-levels without bullets, quotes, captions).
    const marL = pick(lp, (e) => attr(e, 'marL'))
    if (bullet === 'none' && marL && num(marL) > 0 && a !== 'center') styles.push(`margin-left: ${Math.round(px(marL))}px`)
    if (lnPct && Math.abs(num(lnPct) / 100000 - (base.lineSpacing || 1)) > 0.01) styles.push(`line-height: ${+(num(lnPct) / 100000 * 1.2).toFixed(2)}`)
    if (lnPts) styles.push(`line-height: ${num(lnPts) / 100}pt`)
    if (spcBef && out.length && num(spcBef) > 0) styles.push(`margin-top: ${num(spcBef) / 100}pt`)
    let html = ''
    for (const r of kids(p)) {
      if (r.localName === 'br') { html += '<br>'; continue }
      if (r.localName !== 'r' && r.localName !== 'fld') continue
      // A slide-number field shows the number of the slide it lands on; it is filled in per slide below.
      const slideNum = r.localName === 'fld' && attr(r, 'type') === 'slidenum'
      const text = slideNum ? SLIDENUM : kid(r, 't')?.textContent || ''
      if (!text) continue
      const rPr = kid(r, 'rPr')
      const rp = [rPr, ...defR]
      const css: string[] = []
      const sz = pick(rp, (e) => attr(e, 'sz'))
      if (sz && Math.abs(num(sz) / 100 - (base.size || 18)) > 0.01) css.push(`font-size: ${num(sz) / 100}pt`)
      const b = pick(rp, (e) => attr(e, 'b'))
      if (b != null && (b === '1' || b === 'true') !== !!base.bold) css.push(`font-weight: ${b === '1' || b === 'true' ? 700 : 400}`)
      const it = pick(rp, (e) => attr(e, 'i'))
      if (it != null && (it === '1' || it === 'true') !== !!base.italic) css.push(`font-style: ${it === '1' || it === 'true' ? 'italic' : 'normal'}`)
      const u = pick(rp, (e) => attr(e, 'u'))
      const strike = pick(rp, (e) => attr(e, 'strike'))
      const deco = [u && u !== 'none' ? 'underline' : '', strike && strike !== 'noStrike' ? 'line-through' : ''].filter(Boolean).join(' ')
      if (deco) css.push(`text-decoration: ${deco}`)
      const col = pick(rp, (e) => { const f = kid(e, 'solidFill'); return f ? readColor(f, ctx) : null })
      if (col && col !== base.color) css.push(`color: ${col.startsWith('#') ? col : `var(--t-${col.split('/')[0]})`}`)
      const font = pick(rp, (e) => fontName(attr(kid(e, 'latin'), 'typeface'), ctx))
      // Single quotes: this goes inside a double-quoted style attribute. Fixed-pitch fonts fall back to monospace.
      const mono = font && (pick(rp, (e) => attr(kid(e, 'latin'), 'pitchFamily')) === '49' || /mono|courier|consolas/i.test(font))
      if (font && font !== base.family) css.push(`font-family: ${font === '+mj' ? 'var(--t-major)' : font === '+mn' ? 'var(--t-minor)' : `'${font.replace(/'/g, '')}'${mono ? ', monospace' : ''}`}`)
      const baseline = num(pick(rp, (e) => attr(e, 'baseline')))
      const hl = pick(rp, (e) => { const h = kid(e, 'highlight'); return h ? readColor(h, ctx) : null })
      if (hl) css.push(`background-color: ${resolveColor(hl, ctx.theme)}`)
      const cap = pick(rp, (e) => attr(e, 'cap'))
      if (cap === 'all') css.push('text-transform: uppercase')
      if (cap === 'small') css.push('font-variant: small-caps')
      const spc = num(pick(rp, (e) => attr(e, 'spc')))
      if (spc) css.push(`letter-spacing: ${+(spc / 100).toFixed(2)}pt`)
      // Keep runs of spaces and leading indents (code samples), which HTML would collapse.
      let piece = esc(text).replace(/ {2}/g, ' \u00a0').replace(/\t/g, '\u00a0\u00a0\u00a0\u00a0')
      if (!html && piece.startsWith(' ')) piece = '\u00a0' + piece.slice(1)
      if (css.length) piece = `<span style="${css.join('; ')}">${piece}</span>`
      if (baseline > 0) piece = `<sup>${piece}</sup>`
      else if (baseline < 0) piece = `<sub>${piece}</sub>`
      const link = rid(kid(rPr, 'hlinkClick'), 'id')
      const rel = link ? part.rels.get(link) : null
      if (rel?.external) piece = `<a href="${esc(rel.target)}">${piece}</a>`
      html += piece
    }
    out.push({ lvl, html, bullet: html ? bullet : 'none', numType: attr(autoNum, 'type') || undefined, startAt: autoNum ? num(attr(autoNum, 'startAt'), 1) : undefined, style: styles.join('; ') })
  }
  return out
}

function parasToHtml(paras: Para[]): string {
  let html = ''
  const stack: ('ul' | 'ol')[] = []
  for (const p of paras) {
    const st = p.style ? ` style="${p.style}"` : ''
    if (p.bullet === 'none') {
      while (stack.length) html += `</${stack.pop()}>`
      html += `<p${st}>${p.html || '<br>'}</p>`
      continue
    }
    const tag = p.bullet === 'num' ? 'ol' : 'ul'
    const depth = p.lvl + 1
    while (stack.length > depth) html += `</${stack.pop()}>`
    if (stack.length === depth && stack[depth - 1] !== tag) html += `</${stack.pop()}>`
    while (stack.length < depth) {
      const type = p.numType ? numTypeCss(p.numType) : ''
      html += `<${tag}${tag === 'ol' && type ? ` type="${type}"` : ''}${tag === 'ol' && p.startAt && p.startAt !== 1 ? ` start="${p.startAt}"` : ''}>`
      stack.push(tag)
    }
    html += `<li${st}>${p.html || '<br>'}</li>`
  }
  while (stack.length) html += `</${stack.pop()}>`
  return html
}
const numTypeCss = (t: string) => t.startsWith('alphaLc') ? 'a' : t.startsWith('alphaUc') ? 'A' : t.startsWith('romanLc') ? 'i' : t.startsWith('romanUc') ? 'I' : '1'

function readBodyPr(list: (X | null)[]): Partial<TextProps> {
  const out: Partial<TextProps> = {}
  const anchor = pick(list, (e) => attr(e, 'anchor'))
  if (anchor) out.anchor = anchor === 'ctr' ? 'ctr' : anchor === 'b' ? 'b' : 't'
  const ins = ['lIns', 'tIns', 'rIns', 'bIns'].map((k, i) => { const v = pick(list, (e) => attr(e, k)); return v == null ? DEFAULT_INSET[i] : px(v) }) as [number, number, number, number]
  if (ins.some((v, i) => v !== DEFAULT_INSET[i])) out.inset = ins
  const wrap = pick(list, (e) => attr(e, 'wrap'))
  if (wrap === 'none') out.wrap = false
  const vert = pick(list, (e) => attr(e, 'vert'))
  if (vert === 'vert' || vert === 'eaVert') out.vert = 'vert'
  else if (vert === 'vert270') out.vert = 'vert270'
  const fit = pick(list, (e) => kid(e, 'normAutofit') ? 'shrink' : kid(e, 'spAutoFit') ? 'resize' : kid(e, 'noAutofit') ? 'none' : null)
  out.autofit = (fit || 'none') as TextProps['autofit']
  return out
}

// ---------------------------------------------------------------------------
// Shapes

interface Group { off: Xfrm; chOff: { x: number; y: number }; chExt: { w: number; h: number } }
function mapThroughGroups(xf: Xfrm, groups: Group[]): Xfrm {
  let r = { ...xf }
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i]
    const sx = g.chExt.w ? g.off.w / g.chExt.w : 1, sy = g.chExt.h ? g.off.h / g.chExt.h : 1
    r = { ...r, x: g.off.x + (r.x - g.chOff.x) * sx, y: g.off.y + (r.y - g.chOff.y) * sy, w: r.w * sx, h: r.h * sy, rot: r.rot + g.off.rot }
  }
  return r
}

function phInfo(sp: X): PhInfo | null {
  const ph = first(kid(sp, 'nvSpPr') || kid(sp, 'nvPicPr') || kid(sp, 'nvGraphicFramePr'), 'ph')
  if (!ph) return null
  const spPr = kid(sp, 'spPr')
  return { type: attr(ph, 'type') || 'obj', idx: attr(ph, 'idx'), xfrm: readXfrm(kid(spPr, 'xfrm')), lstStyle: path(sp, 'txBody', 'lstStyle'), bodyPr: path(sp, 'txBody', 'bodyPr'), spPr }
}

function findPh(list: PhInfo[], type: string, idx: string | null): PhInfo | null {
  const norm = (t: string) => (t === 'ctrTitle' ? 'title' : ['subTitle', 'obj', 'pic', 'tbl', 'chart', 'dgm', 'media', 'clipArt'].includes(t) ? 'body' : t)
  if (idx != null && idx !== '0') { const m = list.find((p) => p.idx === idx); if (m) return m }
  return list.find((p) => p.type === type) || list.find((p) => norm(p.type) === norm(type)) || null
}

function readCustGeom(cg: X): CustomGeom | null {
  const paths = kids(kid(cg, 'pathLst'), 'path')
  if (!paths.length) return null
  let d = ''
  let pw = 0, phh = 0
  for (const p of paths) {
    const w = num(attr(p, 'w')), h = num(attr(p, 'h'))
    pw = Math.max(pw, w); phh = Math.max(phh, h)
    let cx = 0, cy = 0
    for (const c of kids(p)) {
      const pts = kids(c, 'pt').map((pt) => [num(attr(pt, 'x')), num(attr(pt, 'y'))])
      if (c.localName === 'moveTo' && pts[0]) { d += `M${pts[0][0]},${pts[0][1]}`; [cx, cy] = pts[0] }
      else if (c.localName === 'lnTo' && pts[0]) { d += `L${pts[0][0]},${pts[0][1]}`; [cx, cy] = pts[0] }
      else if (c.localName === 'cubicBezTo' && pts.length === 3) { d += `C${pts.map((q) => q.join(',')).join(' ')}`; [cx, cy] = pts[2] }
      else if (c.localName === 'quadBezTo' && pts.length === 2) { d += `Q${pts.map((q) => q.join(',')).join(' ')}`; [cx, cy] = pts[1] }
      else if (c.localName === 'close') d += 'Z'
      else if (c.localName === 'arcTo') {
        const wR = num(attr(c, 'wR')), hR = num(attr(c, 'hR')), st = num(attr(c, 'stAng')) / 60000 * Math.PI / 180, sw = num(attr(c, 'swAng')) / 60000 * Math.PI / 180
        const ox = cx - wR * Math.cos(st), oy = cy - hR * Math.sin(st)
        const ex = ox + wR * Math.cos(st + sw), ey = oy + hR * Math.sin(st + sw)
        d += `A${wR},${hR} 0 ${Math.abs(sw) > Math.PI ? 1 : 0} ${sw > 0 ? 1 : 0} ${+ex.toFixed(1)},${+ey.toFixed(1)}`
        cx = ex; cy = ey
      }
    }
  }
  if (!pw || !phh) return null
  return { d, pw, ph: phh, xml: new XMLSerializer().serializeToString(cg) }
}

interface SlideCtx { ctx: Ctx; part: Part; layout: Layout | null; master: Master; groups: Group[]; footer: Deck['footer']; isMaster?: boolean }

function phTextChain(sc: SlideCtx, type: string, idx: string | null, own: X | null) {
  const lph = sc.layout ? findPh(sc.layout.ph, type, idx) : null
  // Layouts inherit from the master by type, not by index: index 2 on the master is often the date.
  const mph = findPh(sc.master.ph, lph?.type || type, null)
  const isTitle = type === 'title' || type === 'ctrTitle'
  const tx = isTitle ? sc.master.txStyles.title : ['body', 'subTitle', 'obj', 'tx'].includes(type) || (type === 'obj') ? sc.master.txStyles.body : sc.master.txStyles.other
  const chain = [own, lph?.lstStyle, mph?.lstStyle, tx].filter(Boolean) as X[]
  return { chain, lph, mph }
}

function textFrom(sp: X, sc: SlideCtx, phType: string | null, phIdx: string | null, fontRefColor: Color | null): { html: string; text: TextProps } {
  const txBody = kid(sp, 'txBody')
  const ownList = path(sp, 'txBody', 'lstStyle')
  let chain: X[]
  let bodyPrs: (X | null)[] = [kid(txBody, 'bodyPr')]
  let bulletsByDefault = false
  if (phType) {
    const r = phTextChain(sc, phType, phIdx, ownList)
    chain = r.chain
    bodyPrs = [kid(txBody, 'bodyPr'), r.lph?.bodyPr || null, r.mph?.bodyPr || null]
    bulletsByDefault = !['title', 'ctrTitle', 'subTitle', 'sldNum', 'dt', 'ftr'].includes(phType)
  } else {
    // A shape's own font colour (p:style/a:fontRef) wins over the master's "other" text style.
    let other = sc.master.txStyles.other as X | null
    if (other && fontRefColor) {
      other = other.cloneNode(true) as X
      Array.from(other.getElementsByTagNameNS('*', 'defRPr')).forEach((d) => Array.from(d.children).filter((c) => c.localName === 'solidFill').forEach((c) => c.remove()))
    }
    chain = [ownList, other].filter(Boolean) as X[]
  }
  const lvl0 = levelProps(chain, 0)
  const firstP = kid(txBody, 'p')
  const firstR = firstP ? kids(firstP).find((k) => k.localName === 'r') : null
  const pr = [kid(firstR, 'rPr'), kid(kid(firstP, 'pPr'), 'defRPr'), ...lvl0.map((l) => kid(l, 'defRPr'))]
  const prDef = lvl0.map((l) => kid(l, 'defRPr'))
  const size = num(pick(prDef, (e) => attr(e, 'sz')), 1800) / 100
  const color = pick(prDef, (e) => { const f = kid(e, 'solidFill'); return f ? readColor(f, sc.ctx) : null }) || fontRefColor || 'tx1'
  const family = pick(prDef, (e) => fontName(attr(kid(e, 'latin'), 'typeface'), sc.ctx)) || fontName(phType === 'title' || phType === 'ctrTitle' ? '+mj' : '+mn', sc.ctx)!
  const b = pick(prDef, (e) => attr(e, 'b'))
  const i = pick(prDef, (e) => attr(e, 'i'))
  const algn = pick([kid(firstP, 'pPr'), ...lvl0], (e) => attr(e, 'algn'))
  const lnPct = pick(lvl0, (e) => attr(path(e, 'lnSpc', 'spcPct'), 'val'))
  void pr
  const base: TextProps = {
    family, size, color, bold: b === '1' || undefined, italic: i === '1' || undefined,
    align: algn === 'ctr' ? 'center' : algn === 'r' ? 'right' : algn === 'just' ? 'justify' : 'left',
    lineSpacing: lnPct ? +(num(lnPct) / 100000).toFixed(2) : undefined,
    ...readBodyPr(bodyPrs),
  }
  if (!txBody) return { html: '', text: base }
  // "Shrink on overflow" with no stored scale means PowerPoint found the text fits. Our fallback fonts can
  // measure a little larger, so don't let a free text box shrink itself on open; placeholders still do.
  const fontScale = pick(bodyPrs, (e) => attr(kid(e, 'normAutofit'), 'fontScale'))
  if (base.autofit === 'shrink' && !phType && !fontScale) base.autofit = 'none'
  // When every run sets the same size, make that the box's size, so bullets and new text match it.
  const runs = desc(txBody, 'r').map((r) => attr(kid(r, 'rPr'), 'sz'))
  if (runs.length && runs.every((v) => v && v === runs[0])) base.size = num(runs[0]) / 100
  const faces = desc(txBody, 'r').map((r) => attr(kid(kid(r, 'rPr'), 'latin'), 'typeface'))
  if (faces.length && faces.every((v) => v && v === faces[0])) base.family = fontName(faces[0], sc.ctx)!
  const paras = readParagraphs(txBody, { chain, defaults: { size, color, family }, bulletsByDefault, fontRefColor }, sc.ctx, sc.part, base)
  const hasText = paras.some((p) => p.html)
  return { html: hasText ? parasToHtml(paras) : '', text: base }
}

const LAYOUT_MAP: Record<string, LayoutId> = { title: 'title', obj: 'content', tx: 'content', secHead: 'section', twoObj: 'two', twoTxTwoObj: 'compare', titleOnly: 'titleOnly', blank: 'blank', objTx: 'caption', picTx: 'picture', vertTx: 'content', cust: 'content' }

function styleColor(sp: X, ref: string, sc: SlideCtx): Color | null {
  const r = path(sp, 'style', ref)
  if (!r || (ref !== 'fontRef' && attr(r, 'idx') === '0')) return null
  return readColor(r, sc.ctx)
}

function readShape(sp: X, sc: SlideCtx, out: El[]) {
  const nv = kid(sp, 'nvSpPr') || kid(sp, 'nvCxnSpPr')
  const cNvPr = kid(nv, 'cNvPr')
  const ph = phInfo(sp)
  const phType = ph?.type || null
  if (phType && sc.isMaster) return
  if (phType === 'sldNum' || phType === 'dt' || phType === 'ftr') {
    if (sc.footer) {
      if (phType === 'sldNum') sc.footer.number = true
      if (phType === 'dt') sc.footer.date = true
      if (phType === 'ftr') sc.footer.text = (kid(sp, 'txBody')?.textContent || '').trim()
    }
    return
  }
  const spPr = kid(sp, 'spPr')
  let xf = readXfrm(kid(spPr, 'xfrm'))
  if (!xf && ph) {
    const l = sc.layout ? findPh(sc.layout.ph, ph.type, ph.idx) : null
    xf = l?.xfrm || findPh(sc.master.ph, l?.type || ph.type, null)?.xfrm || null
  }
  if (!xf) return
  xf = mapThroughGroups(xf, sc.groups)
  const prst = kid(spPr, 'prstGeom')
  const cust = kid(spPr, 'custGeom')
  const geom = attr(prst, 'prst') || 'rect'
  const adj = kids(kid(prst, 'avLst'), 'gd').map((g) => num((attr(g, 'fmla') || '').replace(/^val\s+/, '')))
  const lph = ph && sc.layout ? findPh(sc.layout.ph, ph.type, ph.idx) : null
  let fill = readFill(spPr, sc.ctx, sc.part) || (lph ? readFill(lph.spPr, sc.ctx, sc.layout!) : null)
  if (!fill) { const c = styleColor(sp, 'fillRef', sc); fill = c ? { type: 'solid', color: c } : { type: 'none' } }
  let line = readLine(kid(spPr, 'ln'), sc.ctx)
  if (line === undefined) {
    const c = styleColor(sp, 'lnRef', sc)
    const lnW = attr(kid(spPr, 'ln'), 'w')
    line = c ? { color: c, width: lnW ? num(lnW) / 12700 : 1 } : null
  }
  const connector = sp.localName === 'cxnSp'
  const fontRef = styleColor(sp, 'fontRef', sc)
  const { html, text } = connector ? { html: '', text: {} as TextProps } : textFrom(sp, sc, phType, ph?.idx ?? null, fontRef)
  const el: ShapeEl = {
    id: newId(), type: 'shape', name: attr(cNvPr, 'name') || undefined,
    x: xf.x, y: xf.y, w: xf.w, h: xf.h, rot: xf.rot || undefined, flipH: xf.flipH || undefined, flipV: xf.flipV || undefined,
    geom: connector && geom === 'rect' ? 'line' : geom, adj: adj.length ? adj : undefined,
    custom: cust ? readCustGeom(cust) || undefined : undefined,
    fill, line, html, text,
    shadow: !!first(kid(spPr, 'effectLst'), 'outerShdw') || undefined,
    txBox: attr(kid(nv, 'cNvSpPr'), 'txBox') === '1' || undefined,
    connector: connector || undefined,
    hidden: attr(cNvPr, 'hidden') === '1' || undefined,
  }
  if (ph) el.ph = { type: (['title', 'ctrTitle', 'subTitle', 'body', 'pic', 'obj'].includes(phType!) ? phType : 'body') as PhType, idx: ph.idx ? +ph.idx : undefined }
  if (el.ph?.type === 'obj') el.ph.type = 'body'
  const link = rid(kid(cNvPr, 'hlinkClick'), 'id')
  if (link && sc.part.rels.get(link)?.external) el.link = sc.part.rels.get(link)!.target
  out.push(el)
}

function readPic(pic: X, sc: SlideCtx, out: El[]) {
  const nv = kid(pic, 'nvPicPr')
  const cNvPr = kid(nv, 'cNvPr')
  const spPr = kid(pic, 'spPr')
  let xf = readXfrm(kid(spPr, 'xfrm'))
  const ph = phInfo(pic)
  if (!xf && ph) xf = (sc.layout ? findPh(sc.layout.ph, ph.type, ph.idx)?.xfrm : null) || findPh(sc.master.ph, ph.type, null)?.xfrm || null
  if (!xf) return
  if (first(nv, 'videoFile') || first(nv, 'audioFile') || first(nv, 'media')) sc.ctx.warnings.add('Videos and sounds come in as their preview picture.')
  xf = mapThroughGroups(xf, sc.groups)
  const blip = path(pic, 'blipFill', 'blip')
  const id = rid(blip, 'embed') || rid(blip, 'link')
  const target = id ? sc.part.rels.get(id)?.target : null
  const src = target ? sc.ctx.media.get(target) : null
  if (!src) { sc.ctx.warnings.add('Some pictures could not be read and were left out.'); return }
  if (/\.(emf|wmf)$/i.test(target || '')) sc.ctx.warnings.add('Some pictures are Windows metafiles (EMF/WMF), which Folio can\'t draw. They keep their place but show as blank boxes.')
  const sr = path(pic, 'blipFill', 'srcRect')
  const crop = sr ? { l: num(attr(sr, 'l')) / 100000, t: num(attr(sr, 't')) / 100000, r: num(attr(sr, 'r')) / 100000, b: num(attr(sr, 'b')) / 100000 } : undefined
  const geom = attr(kid(spPr, 'prstGeom'), 'prst') || undefined
  const el: ImageEl = {
    id: newId(), type: 'image', name: attr(cNvPr, 'name') || undefined, src, alt: attr(cNvPr, 'descr') || undefined,
    x: xf.x, y: xf.y, w: xf.w, h: xf.h, rot: xf.rot || undefined, flipH: xf.flipH || undefined, flipV: xf.flipV || undefined,
    crop: crop && (crop.l || crop.t || crop.r || crop.b) ? crop : undefined,
    line: readLine(kid(spPr, 'ln'), sc.ctx) || null, geom: geom && geom !== 'rect' ? geom : undefined,
    shadow: !!first(kid(spPr, 'effectLst'), 'outerShdw') || undefined,
    hidden: attr(cNvPr, 'hidden') === '1' || undefined,
  }
  const alpha = first(blip, 'alphaModFix')
  if (alpha) el.opacity = num(attr(alpha, 'amt'), 100000) / 100000
  if (first(blip, 'grayscl')) el.gray = true
  const lum = first(blip, 'lum')
  if (lum) { const b = num(attr(lum, 'bright')) / 100000, c = num(attr(lum, 'contrast')) / 100000; if (b) el.bright = b; if (c) el.contrast = c }
  if (ph) el.ph = { type: 'pic', idx: ph.idx ? +ph.idx : undefined }
  out.push(el)
}

async function readTableStyles(zip: JSZip): Promise<Map<string, string>> {
  const m = new Map<string, string>()
  const f = zip.file('ppt/tableStyles.xml')
  if (!f) return m
  for (const s of desc(parseXml(await f.async('string')), 'tblStyle')) m.set(attr(s, 'styleId') || '', attr(s, 'styleName') || '')
  return m
}
let tableStyleNames = new Map<string, string>()

function readTable(tbl: X, xf: Xfrm, sc: SlideCtx): TableData {
  const tblPr = kid(tbl, 'tblPr')
  const styleId = kid(tblPr, 'tableStyleId')?.textContent || ''
  const name = tableStyleNames.get(styleId) || (styleId ? 'Medium Style 2 - Accent 1' : '')
  const accN = /Accent (\d)/.exec(name)?.[1]
  const look: TableData['look'] = !name || /No Style/i.test(name) ? 'plain' : /Light/i.test(name) ? 'light' : /Grid/i.test(name) || /Themed/i.test(name) ? 'grid' : 'medium'
  const cols = kids(kid(tbl, 'tblGrid'), 'gridCol').map((g) => px(attr(g, 'w')))
  const t: TableData = {
    cols, rows: [], header: attr(tblPr, 'firstRow') === '1', banded: attr(tblPr, 'bandRow') === '1', firstCol: attr(tblPr, 'firstCol') === '1', lastRow: attr(tblPr, 'lastRow') === '1' || undefined,
    accent: accN ? `accent${accN}` : name && !/Accent/.test(name) ? 'tx1' : 'accent1', look,
    text: { family: '+mn', size: 18, color: 'tx1', anchor: 't' },
  }
  const sizes: number[] = []
  for (const tr of kids(tbl, 'tr')) {
    const cells: Cell[] = kids(tr, 'tc').map((tc) => {
      const tcPr = kid(tc, 'tcPr')
      const txBody = kid(tc, 'txBody')
      const firstR = first(txBody, 'rPr')
      if (firstR && attr(firstR, 'sz')) sizes.push(num(attr(firstR, 'sz')) / 100)
      const paras = txBody ? readParagraphs(txBody, { chain: [], defaults: { size: 18, color: 'tx1', family: '+mn' }, bulletsByDefault: false }, sc.ctx, sc.part, { size: 18, color: 'tx1', family: '+mn' }) : []
      const fill = tcPr ? readFill(tcPr, sc.ctx) : null
      const anchor = attr(tcPr, 'anchor')
      return {
        html: paras.some((p) => p.html) ? parasToHtml(paras) : '',
        fill: fill?.type === 'solid' ? fill.color : fill?.type === 'none' ? null : undefined,
        colSpan: num(attr(tc, 'gridSpan'), 1) > 1 ? num(attr(tc, 'gridSpan')) : undefined,
        rowSpan: num(attr(tc, 'rowSpan'), 1) > 1 ? num(attr(tc, 'rowSpan')) : undefined,
        merged: attr(tc, 'hMerge') === '1' || attr(tc, 'vMerge') === '1' || undefined,
        anchor: anchor === 'ctr' ? 'ctr' : anchor === 'b' ? 'b' : undefined,
      } as Cell
    })
    t.rows.push({ h: px(attr(tr, 'h')), cells })
  }
  // The most common run size becomes the table's size, so the table-wide size control works.
  if (sizes.length) {
    const common = sizes.sort((a, b) => sizes.filter((v) => v === b).length - sizes.filter((v) => v === a).length)[0]
    t.text.size = common
    for (const r of t.rows) for (const c of r.cells) c.html = c.html.replace(new RegExp(`font-size: ${common}pt;? ?`, 'g'), '').replace(/ style=""/g, '')
  }
  // A cell with no explicit fill in an unstyled table is transparent.
  const totalW = cols.reduce((a, b) => a + b, 0)
  if (totalW && Math.abs(totalW - xf.w) > 2) t.cols = cols.map((c) => c * xf.w / totalW)
  return t
}

async function readChart(zip: JSZip, p: string, ctx: Ctx): Promise<ChartData | null> {
  const f = zip.file(p)
  if (!f) return null
  const doc = parseXml(await f.async('string'))
  const plot = first(doc, 'plotArea')
  if (!plot) return null
  const typeEl = kids(plot).find((k) => /Chart$/.test(k.localName))
  if (!typeEl) return null
  const tn = typeEl.localName
  const barDir = attr(kid(typeEl, 'barDir'), 'val')
  const kind: ChartKind = tn.startsWith('bar') ? (barDir === 'bar' ? 'bar' : 'column') : tn.startsWith('line') ? 'line' : tn.startsWith('pie') || tn === 'ofPieChart' ? 'pie' : tn === 'doughnutChart' ? 'doughnut' : tn.startsWith('area') ? 'area' : tn === 'scatterChart' || tn === 'bubbleChart' ? 'scatter' : 'column'
  if (/3D/.test(tn)) ctx.warnings.add('3-D charts are shown flat.')
  const grouping = attr(kid(typeEl, 'grouping'), 'val')
  const cache = (e: X | null): string[] => {
    const c = first(e, 'strCache') || first(e, 'numCache')
    if (!c) { const v = first(e, 'v'); return v ? [v.textContent || ''] : [] }
    const n = num(attr(kid(c, 'ptCount'), 'val'))
    const arr = Array.from({ length: n }, () => '')
    for (const pt of kids(c, 'pt')) arr[num(attr(pt, 'idx'))] = kid(pt, 'v')?.textContent || ''
    return arr
  }
  const sers = kids(typeEl, 'ser')
  const categories = sers.length ? cache(kid(sers[0], 'cat') || kid(sers[0], 'xVal')) : []
  const series = sers.map((s, i) => ({
    name: cache(kid(s, 'tx'))[0] || `Series ${i + 1}`,
    values: cache(kid(s, 'val') || kid(s, 'yVal')).map((v) => +v || 0),
    color: kind === 'pie' || kind === 'doughnut' ? undefined : (() => { const sp = kid(s, 'spPr'); const fl = readFill(sp, ctx); if (fl?.type === 'solid') return fl.color; const ln = readLine(kid(sp, 'ln'), ctx); return kind === 'line' && ln ? ln.color : undefined })(),
  }))
  const titleEl = first(doc, 'title')
  const title = titleEl ? desc(titleEl, 't').map((t) => t.textContent).join('') || (attr(first(doc, 'autoTitleDeleted'), 'val') === '1' ? '' : series.length === 1 ? series[0].name : '') : ''
  const legendPos = attr(first(first(doc, 'legend'), 'legendPos'), 'val')
  const dl = first(typeEl, 'dLbls')
  return {
    kind, grouping: grouping === 'stacked' ? 'stacked' : grouping === 'percentStacked' ? 'percent' : 'clustered',
    categories: categories.length ? categories : (series[0]?.values.map((_, i) => `${i + 1}`) || []), series, title: title || undefined,
    legend: !first(doc, 'legend') ? 'none' : legendPos === 'r' || legendPos === 'l' ? 'right' : legendPos === 't' ? 'top' : 'bottom',
    labels: attr(kid(dl, 'showVal'), 'val') === '1' || attr(kid(dl, 'showPercent'), 'val') === '1',
    gridlines: !!first(doc, 'majorGridlines'), markers: kind === 'line' ? !kids(typeEl, 'marker').some((m) => attr(m, 'val') === '0') : undefined,
  }
}

async function readGraphicFrame(gf: X, sc: SlideCtx, out: El[]) {
  let xf = readXfrm(kid(gf, 'xfrm'))
  if (!xf) return
  xf = mapThroughGroups(xf, sc.groups)
  const gd = path(gf, 'graphic', 'graphicData')
  const uri = attr(gd, 'uri') || ''
  const name = attr(path(gf, 'nvGraphicFramePr', 'cNvPr'), 'name') || undefined
  if (uri.endsWith('/table')) {
    const tbl = kid(gd, 'tbl')
    if (tbl) {
      const table = readTable(tbl, xf, sc)
      const h = table.rows.reduce((a, r) => a + r.h, 0)
      out.push({ id: newId(), type: 'table', name, x: xf.x, y: xf.y, w: xf.w, h: Math.max(xf.h, h), table })
    }
    return
  }
  if (uri.endsWith('/chart')) {
    const id = rid(kid(gd, 'chart'), 'id')
    const target = id ? sc.part.rels.get(id)?.target : null
    const chart = target ? await readChart(sc.ctx.zip, target, sc.ctx) : null
    if (chart) out.push({ id: newId(), type: 'chart', name, x: xf.x, y: xf.y, w: xf.w, h: xf.h, chart })
    else sc.ctx.warnings.add('Some charts could not be read and were left out.')
    return
  }
  if (uri.endsWith('/diagram')) {
    // SmartArt: draw the shapes PowerPoint saved for it, as ordinary shapes.
    const dm = kid(gd, 'relIds')
    const dmRel = rid(dm, 'dm')
    const dataPath = dmRel ? sc.part.rels.get(dmRel)?.target : null
    const drawing = [...sc.part.rels.values()].find((r) => r.type.endsWith('/diagramDrawing') && (!dataPath || true))
    if (drawing) {
      const dp = await readPart(sc.ctx.zip, drawing.target)
      if (dp) {
        const tree = first(dp.doc, 'spTree')
        const g: Group = { off: xf, chOff: { x: 0, y: 0 }, chExt: { w: xf.w, h: xf.h } }
        await readTree(tree, { ...sc, part: dp, groups: [...sc.groups, g] }, out)
        sc.ctx.warnings.add('SmartArt graphics come in as separate shapes you can edit.')
        return
      }
    }
    sc.ctx.warnings.add('Some SmartArt graphics could not be shown.')
    return
  }
  // OLE objects and others: use their fallback picture if there is one.
  const pic = first(gd, 'pic')
  if (pic) { const before = out.length; readPic(pic, { ...sc }, out); if (out.length > before) { const e = out[out.length - 1]; Object.assign(e, { x: xf.x, y: xf.y, w: xf.w, h: xf.h }) } sc.ctx.warnings.add('Embedded objects come in as pictures.'); return }
  sc.ctx.warnings.add('Some embedded objects were left out.')
}

async function readTree(tree: X | null, sc: SlideCtx, out: El[]) {
  if (!tree) return
  for (let c of kids(tree)) {
    if (c.localName === 'AlternateContent') {
      const choice = kid(c, 'Choice')
      const fb = kid(c, 'Fallback')
      const pickEl = (fb && kids(fb)[0]) || (choice && kids(choice)[0])
      if (!pickEl) continue
      c = pickEl
    }
    switch (c.localName) {
      case 'sp': case 'cxnSp': readShape(c, sc, out); break
      case 'pic': readPic(c, sc, out); break
      case 'graphicFrame': await readGraphicFrame(c, sc, out); break
      case 'grpSp': {
        const x = path(c, 'grpSpPr', 'xfrm')
        const off = readXfrm(x)
        const chOff = kid(x, 'chOff'), chExt = kid(x, 'chExt')
        if (off && chOff && chExt) {
          const g: Group = { off, chOff: { x: px(attr(chOff, 'x')), y: px(attr(chOff, 'y')) }, chExt: { w: px(attr(chExt, 'cx')), h: px(attr(chExt, 'cy')) } }
          await readTree(c, { ...sc, groups: [...sc.groups, g] }, out)
        } else await readTree(c, sc, out)
        break
      }
      case 'contentPart': sc.ctx.warnings.add('Ink drawings were left out.'); break
    }
  }
}

function readBg(doc: Document, ctx: Ctx, part: Part): Fill | null {
  const bg = first(doc, 'bg')
  if (!bg) return null
  const bgPr = kid(bg, 'bgPr')
  if (bgPr) return readFill(bgPr, ctx, part)
  const ref = kid(bg, 'bgRef')
  if (ref) { const c = readColor(ref, ctx); return c ? { type: 'solid', color: c } : null }
  return null
}

// ---------------------------------------------------------------------------
// Transitions and animations

const SPEED: Record<string, number> = { slow: 1000, med: 750, fast: 500 }
const DIRS: Record<string, Dir> = { l: 'l', r: 'r', u: 'u', d: 'd' }

function readTransition(sld: Document): Transition | undefined {
  let tr = first(sld.documentElement, 'transition')
  if (!tr) return undefined
  // Prefer the newer (p14) choice for its duration; keep the type from whichever names a known one.
  const alt = tr.parentElement?.localName === 'Choice' ? tr.parentElement.parentElement : null
  const fb = alt ? path(alt, 'Fallback', 'transition') : null
  const dur = attr(tr, 'p14:dur') || tr.getAttributeNS('http://schemas.microsoft.com/office/powerpoint/2010/main', 'dur')
  const known: Record<string, TransitionType> = { fade: 'fade', push: 'push', wipe: 'wipe', split: 'split', cover: 'cover', pull: 'uncover', zoom: 'zoom', dissolve: 'dissolve', cut: 'cut', randomBar: 'randomBar', circle: 'circle', flip: 'flip', reveal: 'fade', vortex: 'zoom', ripple: 'zoom', ferris: 'push', gallery: 'push', conveyor: 'push', pan: 'push', glitter: 'dissolve', honeycomb: 'dissolve', flash: 'fade', shred: 'dissolve', switch: 'flip', flythrough: 'zoom', warp: 'zoom', prism: 'push', doors: 'split', window: 'split', morph: 'fade', blinds: 'wipe', checker: 'dissolve', comb: 'wipe', diamond: 'circle', newsflash: 'zoom', plus: 'circle', strips: 'wipe', wedge: 'circle', wheel: 'circle', random: 'fade' }
  let typeEl = kids(tr).find((k) => known[k.localName])
  if (!typeEl && fb) { tr = fb; typeEl = kids(fb).find((k) => known[k.localName]) }
  const child = kids(tr).find((k) => k.localName !== 'sndAc' && k.localName !== 'extLst')
  const type: TransitionType = typeEl ? known[typeEl.localName] : child ? 'fade' : 'none'
  const d = attr(typeEl, 'dir')
  const dir: Dir | undefined = d ? (DIRS[d] || (d === 'horz' || d === 'in' ? 'l' : d === 'vert' || d === 'out' ? 'u' : undefined)) : undefined
  return {
    type, dir, duration: dur ? +dur : SPEED[attr(tr, 'spd') || 'fast'] || 500,
    advanceAfter: attr(tr, 'advTm') ? num(attr(tr, 'advTm')) : null,
    advanceOnClick: attr(tr, 'advClick') !== '0',
  }
}

const ENTR: Record<number, AnimEffect> = { 1: 'appear', 2: 'fly', 10: 'fade', 16: 'split', 21: 'wheel', 22: 'wipe', 23: 'zoom', 53: 'zoom', 42: 'float', 47: 'float', 26: 'bounce', 31: 'zoom', 55: 'zoom' }
const EMPH: Record<number, AnimEffect> = { 6: 'grow', 8: 'spin', 9: 'transparency', 26: 'pulse', 32: 'teeter', 35: 'pulse' }

function readTiming(sld: Document, spIdMap: Map<string, string>): Anim[] {
  const main = desc(sld, 'cTn').find((c) => attr(c, 'nodeType') === 'mainSeq')
  if (!main) return []
  const anims: Anim[] = []
  for (const effect of desc(main, 'cTn').filter((c) => attr(c, 'presetClass'))) {
    const cls = attr(effect, 'presetClass') as AnimClass
    if (cls !== 'entr' && cls !== 'exit' && cls !== 'emph') continue
    const spid = attr(first(effect, 'spTgt'), 'spid')
    const el = spid ? spIdMap.get(spid) : null
    if (!el) continue
    const pid = num(attr(effect, 'presetID'))
    const sub = num(attr(effect, 'presetSubtype'))
    const nodeType = attr(effect, 'nodeType')
    const durs = desc(effect, 'cTn').map((c) => attr(c, 'dur')).filter((d) => d && d !== 'indefinite' && +d > 1).map(Number)
    const effectName: AnimEffect = (cls === 'emph' ? EMPH[pid] : ENTR[pid]) || (cls === 'emph' ? 'pulse' : 'fade')
    const dir: Dir | undefined = effectName === 'fly' || effectName === 'wipe' ? ({ 1: 'u', 2: 'r', 4: 'd', 8: 'l' } as Record<number, Dir>)[sub] : undefined
    anims.push({
      id: newId('a'), el, cls, effect: effectName,
      start: nodeType === 'withEffect' ? 'with' : nodeType === 'afterEffect' ? 'after' : 'click',
      dur: durs.length ? Math.max(...durs) : 500, delay: num(attr(first(kid(effect, 'stCondLst'), 'cond'), 'delay')) || 0,
      dir, preset: { id: pid, sub },
    })
  }
  return anims
}

// ---------------------------------------------------------------------------

export interface PptxResult { deck: Deck; warnings: string[] }

export async function importPptx(bytes: Uint8Array): Promise<PptxResult> {
  const zip = await JSZip.loadAsync(bytes)
  const presPath = (() => {
    const ct = Object.keys(zip.files).find((f) => /^ppt\/presentation\.xml$/i.test(f))
    return ct || 'ppt/presentation.xml'
  })()
  const pres = await readPart(zip, presPath)
  if (!pres) throw new Error('This file is not a PowerPoint presentation.')
  const sz = first(pres.doc, 'sldSz')
  const W = Math.round(px(attr(sz, 'cx')) || 1280), H = Math.round(px(attr(sz, 'cy')) || 720)

  // Media, as data URLs.
  const media = new Map<string, string>()
  const mimes: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp', tif: 'image/tiff', tiff: 'image/tiff', emf: 'image/emf', wmf: 'image/wmf' }
  await Promise.all(Object.keys(zip.files).filter((f) => f.startsWith('ppt/media/')).map(async (f) => {
    const ext = f.split('.').pop()!.toLowerCase()
    if (!mimes[ext]) return
    media.set(f, `data:${mimes[ext]};base64,${await zip.file(f)!.async('base64')}`)
  }))

  const ctx: Ctx = { zip, theme: null as unknown as Theme, clrMap: {}, warnings: new Set(), media }
  tableStyleNames = await readTableStyles(zip)

  const slideRels = kids(first(pres.doc, 'sldIdLst'), 'sldId').map((s) => pres.rels.get(rid(s, 'id') || '')?.target).filter(Boolean) as string[]
  const masterRel = relOfType(pres, 'slideMaster')
  const masters = new Map<string, Master>()
  const layouts = new Map<string, Layout>()

  let primary: { theme: string; clrMap: string } | null = null
  const useMaster = (m: Master) => { ctx.clrMap = m.clrMap; ctx.alt = m.alt }
  async function loadMaster(p: string): Promise<Master> {
    if (masters.has(p)) return masters.get(p)!
    const part = (await readPart(zip, p))!
    const themeRel = relOfType(part, 'theme')
    const clrMap: Record<string, string> = {}
    const cm = first(part.doc, 'clrMap')
    if (cm) for (const a of Array.from(cm.attributes)) clrMap[a.name] = a.value
    let alt: Ctx['alt']
    if (!ctx.theme) {
      if (themeRel) ctx.theme = await readTheme(zip, themeRel.target)
      primary = { theme: themeRel?.target || '', clrMap: JSON.stringify(clrMap) }
    } else if (primary && (themeRel?.target !== primary.theme || JSON.stringify(clrMap) !== primary.clrMap)) {
      // A second master with its own theme (common when slides were pasted in from another deck).
      const t = themeRel && themeRel.target !== primary.theme ? await readTheme(zip, themeRel.target) : ctx.theme
      alt = { colors: t.colors, fonts: t.fonts }
    }
    ctx.clrMap = clrMap; ctx.alt = alt
    const ph = desc(first(part.doc, 'spTree'), 'sp').map(phInfo).filter(Boolean) as PhInfo[]
    const tx = first(part.doc, 'txStyles')
    const m: Master = { ...part, clrMap, alt, ph, txStyles: { title: kid(tx, 'titleStyle'), body: kid(tx, 'bodyStyle'), other: kid(tx, 'otherStyle') }, bg: null, deco: [] }
    m.bg = readBg(part.doc, ctx, part)
    await readTree(first(part.doc, 'spTree'), { ctx, part, layout: null, master: m, groups: [], footer: undefined, isMaster: true }, m.deco)
    masters.set(p, m)
    return m
  }
  async function loadLayout(p: string): Promise<Layout> {
    if (layouts.has(p)) return layouts.get(p)!
    const part = (await readPart(zip, p))!
    const master = await loadMaster(relOfType(part, 'slideMaster')!.target)
    useMaster(master)
    const root = part.doc.documentElement
    const l: Layout = {
      ...part, master, type: attr(root, 'type') || 'cust', name: attr(first(part.doc, 'cSld'), 'name') || '',
      ph: desc(first(part.doc, 'spTree'), 'sp').map(phInfo).filter(Boolean) as PhInfo[], bg: readBg(part.doc, ctx, part), deco: [],
      showMasterSp: attr(root, 'showMasterSp') !== '0',
    }
    await readTree(first(part.doc, 'spTree'), { ctx, part, layout: null, master, groups: [], footer: undefined, isMaster: true }, l.deco)
    layouts.set(p, l)
    return l
  }

  if (masterRel) await loadMaster(masterRel.target)
  if (!ctx.theme) ctx.theme = await readTheme(zip, 'ppt/theme/theme1.xml')
  const firstMaster = masterRel ? masters.get(masterRel.target)! : null
  ctx.theme.background = firstMaster?.bg || { type: 'solid', color: 'lt1' }

  const footer: NonNullable<Deck['footer']> = { text: '', number: false, date: false, hideOnTitle: true }
  const slides: Slide[] = []
  for (const sp of slideRels) {
    const part = await readPart(zip, sp)
    if (!part) continue
    const lrel = relOfType(part, 'slideLayout')
    const layout = lrel ? await loadLayout(lrel.target) : null
    const master = layout?.master || firstMaster
    if (!master) continue
    useMaster(master)
    const elements: El[] = []
    const showMaster = part.doc.documentElement.getAttribute('showMasterSp') !== '0'
    // Pictures and shapes on the layout and master show on the slide; they come in locked at the back.
    const deco = [...(showMaster && layout?.showMasterSp !== false ? master.deco : []), ...(showMaster ? layout?.deco || [] : [])]
    for (const d of deco) elements.push({ ...structuredClone(d), id: newId(), locked: true } as El)
    const sc: SlideCtx = { ctx, part, layout, master, groups: [], footer }
    // Map PowerPoint shape ids to ours as we go, for animations.
    const before = elements.length
    const tree = first(part.doc, 'spTree')
    await readTree(tree, sc, elements)
    for (const e of elements) if (e.type === 'shape' && e.html.includes(SLIDENUM)) e.html = e.html.split(SLIDENUM).join(String(slides.length + 1))
    const spIdMap = new Map<string, string>()
    const ids = collectIds(tree)
    elements.slice(before).forEach((e, i) => { if (ids[i]) spIdMap.set(ids[i], e.id) })
    let notes = ''
    const nrel = relOfType(part, 'notesSlide')
    if (nrel) {
      const np = await readPart(zip, nrel.target)
      const body = np && desc(np.doc, 'sp').find((s) => { const ph = first(s, 'ph'); return attr(ph, 'type') === 'body' || (ph && !attr(ph, 'type') && attr(ph, 'idx') === '1') })
      if (body) notes = kids(kid(body, 'txBody'), 'p').map((p) => desc(p, 't').map((t) => t.textContent).join('')).join('\n').trim()
    }
    // A master without a background of its own is white, not the first master's background.
    const bg = readBg(part.doc, ctx, part) || layout?.bg || master.bg || (master !== firstMaster ? { type: 'solid', color: '#ffffff' } as Fill : null)
    slides.push({
      id: newId('s'), layout: LAYOUT_MAP[layout?.type || ''] || 'content', elements, notes,
      background: bg, transition: readTransition(part.doc), anims: readTiming(part.doc, spIdMap),
      hidden: part.doc.documentElement.getAttribute('show') === '0' || undefined,
    })
  }
  if (!slides.length) throw new Error('This presentation has no slides Folio can read.')
  // A layout background that equals the theme's isn't an override.
  const themeBg = JSON.stringify(ctx.theme.background)
  for (const s of slides) if (s.background && JSON.stringify(s.background) === themeBg) s.background = null

  const core = zip.file('docProps/core.xml') ? parseXml(await zip.file('docProps/core.xml')!.async('string')) : null
  const fonts: NonNullable<Deck['fonts']> = []
  for (const ef of desc(first(pres.doc, 'embeddedFontLst'), 'embeddedFont')) {
    const family = attr(kid(ef, 'font'), 'typeface')
    if (!family) continue
    for (const kind of ['regular', 'bold', 'italic', 'boldItalic'] as const) {
      const id = rid(kid(ef, kind), 'id')
      const f = id ? zip.file(pres.rels.get(id)?.target || '') : null
      if (f) fonts.push({ family, kind, data: await f.async('base64') })
    }
  }
  const deck: Deck = { w: W, h: H, theme: ctx.theme, slides, footer, fonts: fonts.length ? fonts : undefined, title: first(core, 'title')?.textContent || undefined, author: first(core, 'creator')?.textContent || undefined }
  return { deck, warnings: [...ctx.warnings] }
}

/** PowerPoint shape ids of the elements readTree produces, in the same order (best effort). */
function collectIds(tree: X | null): string[] {
  const out: string[] = []
  const walk = (t: X | null) => {
    for (let c of kids(t)) {
      if (c.localName === 'AlternateContent') { const f = kid(c, 'Fallback') || kid(c, 'Choice'); c = (f && kids(f)[0]) || c }
      if (c.localName === 'grpSp') { walk(c); continue }
      if (!['sp', 'cxnSp', 'pic', 'graphicFrame'].includes(c.localName)) continue
      const ph = first(c, 'ph')
      if (ph && ['sldNum', 'dt', 'ftr'].includes(attr(ph, 'type') || '')) continue
      const id = attr(first(c, 'cNvPr'), 'id')
      if (c.localName === 'graphicFrame' && attr(path(c, 'graphic', 'graphicData'), 'uri')?.endsWith('/diagram')) continue
      out.push(id || '')
    }
  }
  walk(tree)
  return out
}

async function readTheme(zip: JSZip, p: string): Promise<Theme> {
  const f = zip.file(p)
  const base: Theme = { id: 'imported', name: 'Imported theme', colors: { dk1: '#000000', lt1: '#ffffff', dk2: '#44546a', lt2: '#e7e6e6', accent1: '#4472c4', accent2: '#ed7d31', accent3: '#a5a5a5', accent4: '#ffc000', accent5: '#5b9bd5', accent6: '#70ad47', hlink: '#0563c1', folHlink: '#954f72' }, fonts: { major: 'Calibri Light', minor: 'Calibri' }, background: { type: 'solid', color: 'lt1' } }
  if (!f) return base
  const doc = parseXml(await f.async('string'))
  const scheme = first(doc, 'clrScheme')
  base.name = attr(doc.documentElement, 'name') || base.name
  for (const c of kids(scheme)) {
    const k = c.localName as keyof ThemeColors
    if (!(k in base.colors)) continue
    const v = kids(c)[0]
    if (!v) continue
    base.colors[k] = v.localName === 'sysClr' ? '#' + (attr(v, 'lastClr') || '000000').toLowerCase() : '#' + (attr(v, 'val') || '000000').toLowerCase()
  }
  const fs = first(doc, 'fontScheme')
  const major = attr(path(fs, 'majorFont', 'latin'), 'typeface'), minor = attr(path(fs, 'minorFont', 'latin'), 'typeface')
  if (major) base.fonts.major = major
  if (minor) base.fonts.minor = minor
  void hexToRgb
  return base
}

