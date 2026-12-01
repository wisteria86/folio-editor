// .docx → HTML that the editor schema understands.
// A focused OOXML reader: it keeps headings, alignment, fonts, colours, sizes,
// lists, tables (with merged cells), images, links, page breaks and page setup.
// Anything it can't show is listed in `warnings` so the user sees what changed.

import JSZip from 'jszip'
import { ommlToLatex } from './math'
import { paperFromMm, type PageSetup } from './page'
import type { StyleDef, StyleSheet } from './styles'
import type { Comments } from './formatting'

export interface ImportResult {
  comments: Comments
  html: string
  page: Partial<PageSetup>
  warnings: string[]
  styles: StyleSheet
}

const HIGHLIGHT: Record<string, string> = {
  yellow: '#fff59d', green: '#c8e6c9', cyan: '#b2ebf2', magenta: '#f8bbd0', blue: '#bbdefb',
  red: '#ffcdd2', darkBlue: '#9fa8da', darkCyan: '#80cbc4', darkGreen: '#a5d6a7', darkMagenta: '#ce93d8',
  darkRed: '#ef9a9a', darkYellow: '#fff176', darkGray: '#bdbdbd', lightGray: '#eeeeee', black: '#9e9e9e',
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// Look at the local name only; OOXML prefixes (w:, a:, wp:) vary between producers.
const kids = (el: Element | null | undefined, name?: string): Element[] =>
  el ? Array.from(el.children).filter((c) => !name || c.localName === name) : []
const kid = (el: Element | null | undefined, name: string) => kids(el, name)[0] as Element | undefined
const attr = (el: Element | null | undefined, name: string): string | null => {
  if (!el) return null
  for (const a of Array.from(el.attributes)) if (a.localName === name) return a.value
  return null
}
const descendants = (el: Element, name: string): Element[] =>
  Array.from(el.getElementsByTagName('*')).filter((e) => e.localName === name)
const isOn = (el: Element | undefined) => {
  if (!el) return false
  const v = attr(el, 'val')
  return v === null || !['0', 'false', 'off', 'none'].includes(v)
}

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp' }

interface Ctx {
  zip: JSZip
  rels: Map<string, { target: string; external: boolean }>
  styles: Map<string, { name: string; basedOn?: string; el?: Element; type?: string }>
  /** Word paragraph styles brought in as Folio styles */
  docStyles: StyleSheet
  numFmt: Map<string, string> // `${numId}:${ilvl}` → 'bullet' | 'decimal' | …
  images: Map<string, string>
  footnotes: Map<string, string>
  comments: Comments
  replyOf: Map<string, string> // reply comment id → parent id
  openComments: string[]
  warn: Set<string>
}

function parseXml(text: string) {
  return new DOMParser().parseFromString(text, 'application/xml')
}

async function readText(zip: JSZip, path: string) {
  const f = zip.file(path)
  return f ? f.async('text') : null
}

async function loadRels(zip: JSZip) {
  const map = new Map<string, { target: string; external: boolean }>()
  const xml = await readText(zip, 'word/_rels/document.xml.rels')
  if (!xml) return map
  for (const r of descendants(parseXml(xml).documentElement, 'Relationship')) {
    map.set(r.getAttribute('Id')!, { target: r.getAttribute('Target')!, external: r.getAttribute('TargetMode') === 'External' })
  }
  return map
}

async function loadStyles(zip: JSZip) {
  const map = new Map<string, { name: string; basedOn?: string; el?: Element; type?: string }>()
  const xml = await readText(zip, 'word/styles.xml')
  if (!xml) return map
  for (const s of descendants(parseXml(xml).documentElement, 'style')) {
    const id = attr(s, 'styleId')
    if (!id) continue
    map.set(id, { name: (attr(kid(s, 'name'), 'val') || id).toLowerCase(), basedOn: attr(kid(s, 'basedOn'), 'val') || undefined, el: s, type: attr(s, 'type') || 'paragraph' })
  }
  return map
}

async function loadNumbering(zip: JSZip) {
  const map = new Map<string, string>()
  const xml = await readText(zip, 'word/numbering.xml')
  if (!xml) return map
  const root = parseXml(xml).documentElement
  const abstract = new Map<string, Map<string, string>>()
  for (const a of kids(root, 'abstractNum')) {
    const lv = new Map<string, string>()
    for (const l of kids(a, 'lvl')) {
      const fmt = attr(kid(l, 'numFmt'), 'val') || 'decimal'
      const text = attr(kid(l, 'lvlText'), 'val') || ''
      // 1.1.1 numbering and custom bullet symbols
      lv.set(attr(l, 'ilvl') || '0', fmt === 'decimal' && /%1\.%2/.test(text) ? 'legal' : fmt === 'bullet' && text && !'•◦▪·o\uf0b7\uf0a7\uf0d8'.includes(text) ? `bullet:${text}` : fmt)
    }
    abstract.set(attr(a, 'abstractNumId')!, lv)
  }
  for (const n of kids(root, 'num')) {
    const lv = abstract.get(attr(kid(n, 'abstractNumId'), 'val') || '')
    if (lv) for (const [ilvl, fmt] of lv) map.set(`${attr(n, 'numId')}:${ilvl}`, fmt)
  }
  return map
}

function blockKind(ctx: Ctx, styleId: string | null): string {
  let id = styleId
  for (let i = 0; id && i < 6; i++) {
    const st = ctx.styles.get(id)
    const name = st?.name || id.toLowerCase()
    const h = /^heading\s*(\d)$/.exec(name) || /^heading(\d)$/.exec(id.toLowerCase())
    if (h) return 'h' + Math.min(4, Math.max(1, +h[1]))
    if (name === 'quote') return 'blockquote'
    id = st?.basedOn || null
  }
  return 'p'
}

const FOLIO_BUILTIN: Record<string, string> = { title: 'title', subtitle: 'subtitle', 'intense quote': 'intense-quote', caption: 'caption', 'no spacing': 'no-spacing', note: 'emphasis-note' }
const SKIP_STYLES = new Set(['normal', 'list paragraph', 'body text', 'default paragraph font', 'normal (web)', 'plain text'])

/** A Word paragraph style → a Folio style id (creating the Folio style on first use). */
function styleFor(ctx: Ctx, styleId: string | null, kind: string): string | null {
  if (!styleId) return null
  const st = ctx.styles.get(styleId)
  if (!st || st.type !== 'paragraph') return null
  if (FOLIO_BUILTIN[st.name]) return FOLIO_BUILTIN[st.name]
  if (SKIP_STYLES.has(st.name) || /^heading\s*\d$/.test(st.name) || /^(toc|footnote|header|footer|list)/.test(st.name)) return null
  const id = `w-${styleId.replace(/[^\w-]/g, '')}`
  if (!ctx.docStyles[id]) {
    const def: StyleDef = { id, name: (attr(kid(st.el, 'name'), 'val') || styleId), block: (kind.startsWith('h') ? kind : 'paragraph') as StyleDef['block'] }
    // Walk the basedOn chain so inherited formatting comes along (nearest wins).
    const chain: Element[] = []
    for (let cur: typeof st | undefined = st, i = 0; cur?.el && i < 6; cur = cur.basedOn ? ctx.styles.get(cur.basedOn) : undefined, i++) {
      if (['normal'].includes(cur.name)) break
      chain.unshift(cur.el)
    }
    for (const el of chain) Object.assign(def, styleDefFrom(kid(el, 'rPr'), kid(el, 'pPr')))
    ctx.docStyles[id] = def
  }
  return id
}

function styleDefFrom(rPr: Element | undefined, pPr: Element | undefined): Partial<StyleDef> {
  const d: Partial<StyleDef> = {}
  if (rPr) {
    if (kid(rPr, 'b')) d.bold = isOn(kid(rPr, 'b'))
    if (kid(rPr, 'i')) d.italic = isOn(kid(rPr, 'i'))
    const u = attr(kid(rPr, 'u'), 'val')
    if (u && u !== 'none') d.underline = true
    if (isOn(kid(rPr, 'caps'))) d.allCaps = true
    if (isOn(kid(rPr, 'smallCaps'))) d.smallCaps = true
    const color = attr(kid(rPr, 'color'), 'val')
    if (color && /^[0-9a-f]{6}$/i.test(color)) d.color = `#${color}`
    const sz = attr(kid(rPr, 'sz'), 'val')
    if (sz) d.size = +sz / 2
    const font = attr(kid(rPr, 'rFonts'), 'ascii') || attr(kid(rPr, 'rFonts'), 'hAnsi')
    if (font) d.font = /\s/.test(font) ? `"${font}"` : font
    const sp = attr(kid(rPr, 'spacing'), 'val')
    if (sp && +sp) d.letterSpacing = +sp / 20
    const shd = attr(kid(rPr, 'shd'), 'fill')
    if (shd && /^[0-9a-f]{6}$/i.test(shd) && shd.toUpperCase() !== 'FFFFFF') d.highlight = `#${shd}`
  }
  if (pPr) {
    const jc = attr(kid(pPr, 'jc'), 'val')
    if (jc) d.align = jc === 'center' ? 'center' : jc === 'right' || jc === 'end' ? 'right' : jc === 'both' ? 'justify' : 'left'
    const sp = kid(pPr, 'spacing')
    if (attr(sp, 'before') != null) d.spaceBefore = +attr(sp, 'before')! / 20
    if (attr(sp, 'after') != null) d.spaceAfter = +attr(sp, 'after')! / 20
    const line = attr(sp, 'line')
    if (line && (!attr(sp, 'lineRule') || attr(sp, 'lineRule') === 'auto')) d.lineHeight = Math.round((+line / 240) * 100) / 100
    const ind = kid(pPr, 'ind')
    const left = +(attr(ind, 'left') || attr(ind, 'start') || 0)
    if (left) d.indent = Math.round((left / 567) * 100) / 100
    const fl = +(attr(ind, 'firstLine') || 0) - +(attr(ind, 'hanging') || 0)
    if (fl) d.firstLine = Math.round((fl / 567) * 100) / 100
    const shd = attr(kid(pPr, 'shd'), 'fill')
    if (shd && /^[0-9a-f]{6}$/i.test(shd) && shd.toUpperCase() !== 'FFFFFF') d.shading = `#${shd}`
    const b = borderOf(kid(pPr, 'pBdr'))
    if (b) { d.border = b.kind as StyleDef['border']; d.borderColor = b.color }
  }
  return d
}

/** w:pBdr → Folio border kind, colour, style and width */
function borderOf(pBdr: Element | undefined) {
  if (!pBdr) return null
  const on = (side: string) => { const e = kid(pBdr, side); return e && !['nil', 'none'].includes(attr(e, 'val') || '') ? e : undefined }
  const t = on('top'), b = on('bottom'), l = on('left') || on('start'), r = on('right') || on('end')
  const kind = t && b && l && r ? 'box' : t && b ? 'topbottom' : t ? 'top' : b ? 'bottom' : l ? 'left' : r ? 'right' : null
  if (!kind) return null
  const e = (t || b || l || r)!
  const color = attr(e, 'color')
  const val = attr(e, 'val') || 'single'
  return {
    kind, color: color && /^[0-9a-f]{6}$/i.test(color) ? `#${color}` : undefined,
    style: val === 'double' ? 'double' : /dash/.test(val) ? 'dashed' : /dot/.test(val) ? 'dotted' : 'solid',
    width: Math.max(1, Math.round((+(attr(e, 'sz') || 4) / 6) * 2) / 2),
  }
}

async function imageSrc(ctx: Ctx, rid: string | null): Promise<string | null> {
  if (!rid) return null
  if (ctx.images.has(rid)) return ctx.images.get(rid)!
  const rel = ctx.rels.get(rid)
  if (!rel || rel.external) return null
  const path = rel.target.startsWith('/') ? rel.target.slice(1) : 'word/' + rel.target.replace(/^\.\//, '')
  const f = ctx.zip.file(path)
  if (!f) return null
  const ext = path.split('.').pop()!.toLowerCase()
  if (!MIME[ext]) {
    ctx.warn.add(`An image in ${ext.toUpperCase()} format was left out (not supported yet).`)
    return null
  }
  const src = `data:${MIME[ext]};base64,${await f.async('base64')}`
  ctx.images.set(rid, src)
  return src
}

function runStyle(rPr: Element | undefined): { open: string; close: string } {
  if (!rPr) return { open: '', close: '' }
  const open: string[] = []
  const close: string[] = []
  const wrap = (o: string, c: string) => { open.push(o); close.unshift(c) }
  if (isOn(kid(rPr, 'b'))) wrap('<strong>', '</strong>')
  if (isOn(kid(rPr, 'i'))) wrap('<em>', '</em>')
  const u = kid(rPr, 'u')
  const uv = attr(u, 'val')
  if (u && uv !== 'none') {
    const variant = ({ double: 'double', thick: 'thick', dotted: 'dotted', dottedHeavy: 'dotted', dash: 'dashed', dashedHeavy: 'dashed', dashLong: 'dashed', wave: 'wavy', wavyHeavy: 'wavy', wavyDouble: 'wavy' } as Record<string, string>)[uv || '']
    const uc = attr(u, 'color')
    const ucol = uc && /^[0-9a-f]{6}$/i.test(uc) ? `#${uc}` : null
    wrap(`<u${variant ? ` data-variant="${variant}"` : ''}${ucol ? ` data-underline-color="${ucol}"` : ''}>`, '</u>')
  }
  if (isOn(kid(rPr, 'dstrike'))) wrap('<s data-double="true">', '</s>')
  else if (isOn(kid(rPr, 'strike'))) wrap('<s>', '</s>')
  const va = attr(kid(rPr, 'vertAlign'), 'val')
  if (va === 'superscript') wrap('<sup>', '</sup>')
  if (va === 'subscript') wrap('<sub>', '</sub>')
  const css: string[] = []
  const color = attr(kid(rPr, 'color'), 'val')
  if (color && color !== 'auto' && /^[0-9a-f]{6}$/i.test(color) && color.toLowerCase() !== '000000') css.push(`color: #${color}`)
  const sz = attr(kid(rPr, 'sz'), 'val')
  if (sz) css.push(`font-size: ${+sz / 2}pt`)
  const font = attr(kid(rPr, 'rFonts'), 'ascii') || attr(kid(rPr, 'rFonts'), 'hAnsi')
  if (font) css.push(`font-family: ${/\s/.test(font) ? `"${font}"` : font}`)
  if (isOn(kid(rPr, 'smallCaps'))) css.push('font-variant: small-caps')
  if (isOn(kid(rPr, 'caps'))) css.push('text-transform: uppercase')
  const spc = attr(kid(rPr, 'spacing'), 'val')
  if (spc && +spc) css.push(`letter-spacing: ${+spc / 20}pt`)
  const sc = attr(kid(rPr, 'w'), 'val')
  if (sc && +sc !== 100) css.push(`transform: scaleX(${+sc / 100})`)
  const extra: string[] = []
  const pos = attr(kid(rPr, 'position'), 'val')
  if (pos && +pos) extra.push(`data-shift="${+pos / 2}"`)
  if (isOn(kid(rPr, 'vanish'))) extra.push('data-hidden="true"')
  if (isOn(kid(rPr, 'emboss'))) extra.push('data-effect="emboss"')
  else if (isOn(kid(rPr, 'imprint'))) extra.push('data-effect="engrave"')
  else if (isOn(kid(rPr, 'shadow'))) extra.push('data-effect="shadow"')
  else if (isOn(kid(rPr, 'outline'))) extra.push('data-effect="outline"')
  // Text styles are read from <span style>, so always give one.
  if (css.length || extra.length) wrap(`<span ${extra.join(' ')} style="${esc(css.join('; ') || 'font-kerning: auto')}">`, '</span>')
  const hl = attr(kid(rPr, 'highlight'), 'val')
  const shd = attr(kid(rPr, 'shd'), 'fill')
  const bg = hl && hl !== 'none' ? HIGHLIGHT[hl] : shd && /^[0-9a-f]{6}$/i.test(shd) && shd.toUpperCase() !== 'FFFFFF' ? '#' + shd : null
  if (bg) wrap(`<mark data-color="${bg}" style="background-color: ${bg}">`, '</mark>')
  return { open: open.join(''), close: close.join('') }
}

const PAGE_BREAK = '\u0000PB\u0000'

function wrapComments(ctx: Ctx, html: string) {
  for (const id of ctx.openComments) html = `<span data-comment-id="${id}">${html}</span>`
  return html
}

/** comments.xml (+ commentsExtended.xml for replies and resolved state) → threads. */
async function loadComments(zip: JSZip, ctx: Ctx) {
  const xml = await readText(zip, 'word/comments.xml')
  if (!xml) return
  const paraOf = new Map<string, string>() // comment id → its last paragraph's paraId
  const raw: { id: string; author: string; date: string; text: string }[] = []
  for (const c of descendants(parseXml(xml).documentElement, 'comment')) {
    const id = attr(c, 'id')!
    const paras = descendants(c, 'p')
    const text = paras.map((p) => descendants(p, 't').map((t) => t.textContent).join('')).join('\n').trim()
    const pid = paras.length ? attr(paras[paras.length - 1], 'paraId') : null
    if (pid) paraOf.set(id, pid)
    raw.push({ id, author: attr(c, 'author') || 'Unknown', date: attr(c, 'date') || new Date().toISOString(), text })
  }
  const parentByPara = new Map<string, string>()
  const doneByPara = new Set<string>()
  const ext = await readText(zip, 'word/commentsExtended.xml')
  if (ext) {
    for (const ce of descendants(parseXml(ext).documentElement, 'commentEx')) {
      const pid = attr(ce, 'paraId')!
      const parent = attr(ce, 'paraIdParent')
      if (parent) parentByPara.set(pid, parent)
      if (attr(ce, 'done') === '1') doneByPara.add(pid)
    }
  }
  const idByPara = new Map([...paraOf.entries()].map(([id, pid]) => [pid, id]))
  for (const r of raw) {
    const pid = paraOf.get(r.id)
    const parentPara = pid ? parentByPara.get(pid) : undefined
    const parentId = parentPara ? idByPara.get(parentPara) : undefined
    if (parentId) { ctx.replyOf.set(r.id, parentId); continue }
    ctx.comments[`w${r.id}`] = { id: `w${r.id}`, author: r.author, date: r.date, text: r.text, replies: [], resolved: pid ? doneByPara.has(pid) : false }
  }
  for (const r of raw) {
    const parent = ctx.replyOf.get(r.id)
    if (parent && ctx.comments[`w${parent}`]) ctx.comments[`w${parent}`].replies.push({ id: `w${r.id}`, author: r.author, date: r.date, text: r.text })
  }
}

/** Inline content of a paragraph. Page breaks come back as a marker that splits the paragraph. */
async function inlines(ctx: Ctx, parent: Element): Promise<string> {
  let out = ''
  for (const el of kids(parent)) {
    switch (el.localName) {
      case 'r': {
        const { open, close } = runStyle(kid(el, 'rPr'))
        let text = ''
        for (const c of kids(el)) {
          if (c.localName === 't' || c.localName === 'delText') text += esc(c.textContent || '')
          else if (c.localName === 'tab') text += ' '
          else if (c.localName === 'br' || c.localName === 'cr') {
            if (attr(c, 'type') === 'page') { out += open + text + close + PAGE_BREAK; text = '' }
            else text += '<br>'
          } else if (c.localName === 'noBreakHyphen') text += '‑'
          else if (c.localName === 'sym') text += String.fromCharCode(parseInt(attr(c, 'char') || '20', 16) & 0xff || 32)
          else if (c.localName === 'drawing' || c.localName === 'pict') {
            const blip = descendants(c, 'blip')[0] || descendants(c, 'imagedata')[0]
            const src = await imageSrc(ctx, attr(blip, 'embed') || attr(blip, 'id'))
            const ext = descendants(c, 'extent')[0]
            const width = ext ? Math.round(+(attr(ext, 'cx') || 0) / 9525) : 0
            if (src) text += `\u0000IMG${esc(src)}|${width}\u0000`
            else if (descendants(c, 'chart').length) ctx.warn.add('Charts were left out (not supported yet).')
            else if (!blip) ctx.warn.add('Shapes and text boxes were left out (not supported yet).')
          } else if (c.localName === 'footnoteReference' || c.localName === 'endnoteReference') {
            const note = ctx.footnotes.get(`${c.localName === 'footnoteReference' ? 'f' : 'e'}${attr(c, 'id')}`)
            if (note !== undefined) text += `<sup data-footnote="${esc(note)}"></sup>`
            else ctx.warn.add('Some footnotes could not be read and were left out.')
          } else if (c.localName === 'AlternateContent') {
            ctx.warn.add('Shapes and text boxes were left out (not supported yet).')
          }
        }
        if (text) out += wrapComments(ctx, open + text + close)
        break
      }
      case 'oMath':
        out += wrapComments(ctx, `<span data-latex="${esc(ommlToLatex(el))}"></span>`)
        break
      case 'oMathPara':
        for (const m of kids(el).filter((k) => k.localName === 'oMath')) out += `<div data-latex="${esc(ommlToLatex(m))}"></div>`
        break
      case 'commentRangeStart': {
        const id = attr(el, 'id')!
        if (ctx.comments[`w${id}`] && !ctx.replyOf.has(id)) ctx.openComments.push(`w${id}`)
        break
      }
      case 'commentRangeEnd': {
        const i = ctx.openComments.indexOf(`w${attr(el, 'id')}`)
        if (i >= 0) ctx.openComments.splice(i, 1)
        break
      }
      case 'bookmarkStart': {
        const name = attr(el, 'name') || ''
        if (name && !name.startsWith('_') && !/^h_\d+$/.test(name)) out += `<span data-bookmark="${esc(name.replace(/^bm_/, ''))}"></span>`
        break
      }
      case 'hyperlink': {
        const anchor = attr(el, 'anchor')
        if (anchor && !attr(el, 'id')) {
          const label = (descendants(el, 't').map((t) => t.textContent).join('')) || anchor
          const target = /^h_\d+$/.test(anchor) ? anchor.replace('_', '-') : `bm-${anchor.replace(/^bm_/, '')}`
          out += `<a data-xref="" data-target="${esc(target)}">${esc(label)}</a>`
          break
        }
        const rel = ctx.rels.get(attr(el, 'id') || '')
        const href = rel?.external ? rel.target : null
        const inner = await inlines(ctx, el)
        out += href && /^(https?:|mailto:)/i.test(href) ? `<a href="${esc(href)}">${inner}</a>` : inner
        break
      }
      case 'ins': case 'del': {
        // Word revisions stay as tracked changes.
        const inner = await inlines(ctx, el)
        if (!inner) break
        const tag = el.localName
        out += `<${tag} data-id="w${tag}${attr(el, 'id') || ''}" data-author="${esc(attr(el, 'author') || 'Unknown')}" data-date="${esc(attr(el, 'date') || '')}">${inner}</${tag}>`
        break
      }
      case 'smartTag': case 'customXml': case 'fldSimple': case 'bdo': case 'dir':
        out += await inlines(ctx, el)
        break
      case 'sdt':
        out += await inlines(ctx, kid(el, 'sdtContent')!)
        break
      case 'moveFrom':
        ctx.warn.add('Moved text was kept in its new place only.')
        break
    }
  }
  return out
}

function expandImages(html: string) {
  // Images are blocks in the editor: lift them out of the paragraph text.
  return html.replace(/\u0000IMG(?:(center|right)~)?([^|]*)\|(\d+)\u0000/g, (_m, align, src, w) =>
    `</p><img src="${src}"${+w ? ` width="${Math.min(+w, 680)}"` : ''}${align ? ` data-align="${align}"` : ''}><p>`)
}

interface ListFrame { tag: 'ul' | 'ol'; numId: string; level: number }

async function body(ctx: Ctx, container: Element): Promise<string> {
  let html = ''
  const stack: ListFrame[] = []
  const closeLists = (toLevel: number) => {
    while (stack.length > toLevel) html += `</li></${stack.pop()!.tag}>`
  }

  for (const el of kids(container)) {
    if (el.localName === 'sdt') { closeLists(0); html += await body(ctx, kid(el, 'sdtContent')!); continue }
    if (el.localName === 'tbl') { closeLists(0); html += await table(ctx, el); continue }
    if (el.localName !== 'p') continue

    const pPr = kid(el, 'pPr')
    const kind = blockKind(ctx, attr(kid(pPr, 'pStyle'), 'val'))
    const jc = attr(kid(pPr, 'jc'), 'val')
    const align = jc === 'center' ? 'center' : jc === 'right' || jc === 'end' ? 'right' : jc === 'both' || jc === 'distribute' ? 'justify' : null
    const css: string[] = []
    if (align) css.push(`text-align: ${align}`)
    const ind = kid(pPr, 'ind')
    const left = +(attr(ind, 'left') || attr(ind, 'start') || 0)
    const firstLine = +(attr(ind, 'firstLine') || 0) - +(attr(ind, 'hanging') || 0)
    const inList = !!kid(pPr, 'numPr')
    if (left && !inList) css.push(`margin-left: ${Math.round((left / 567) * 100) / 100}cm`)
    if (firstLine && !inList) css.push(`text-indent: ${Math.round((firstLine / 567) * 100) / 100}cm`)
    const sp = kid(pPr, 'spacing')
    if (attr(sp, 'before') != null) css.push(`margin-top: ${+attr(sp, 'before')! / 20}pt`)
    if (attr(sp, 'after') != null) css.push(`margin-bottom: ${+attr(sp, 'after')! / 20}pt`)
    const line = attr(sp, 'line'), rule = attr(sp, 'lineRule')
    if (line && (!rule || rule === 'auto')) css.push(`line-height: ${Math.round((+line / 240) * 100) / 100}`)
    const right = +(attr(ind, 'right') || attr(ind, 'end') || 0)
    if (right && !inList) css.push(`margin-right: ${Math.round((right / 567) * 100) / 100}cm`)
    const dataAttrs: string[] = []
    const pshd = attr(kid(pPr, 'shd'), 'fill')
    if (pshd && /^[0-9a-f]{6}$/i.test(pshd) && pshd.toUpperCase() !== 'FFFFFF') { dataAttrs.push(`data-shading="#${pshd}"`); css.push(`background-color: #${pshd}`) }
    const bd = borderOf(kid(pPr, 'pBdr'))
    if (bd) {
      dataAttrs.push(`data-border="${bd.kind}"`, `data-border-style="${bd.style}"`, `data-border-width="${bd.width}"`)
      if (bd.color) dataAttrs.push(`data-border-color="${bd.color}"`)
    }
    if (isOn(kid(pPr, 'keepNext')) && kind === 'p') dataAttrs.push('data-keep-next="true"')
    if (isOn(kid(pPr, 'keepLines'))) dataAttrs.push('data-keep-lines="true"')
    const folioStyle = styleFor(ctx, attr(kid(pPr, 'pStyle'), 'val'), kind)
    if (folioStyle) dataAttrs.push(`data-style="${folioStyle}"`)
    const alignAttr = (css.length ? ` style="${css.join('; ')}"` : '') + (dataAttrs.length ? ' ' + dataAttrs.join(' ') : '')
    const imgAlign = align === 'center' || align === 'right' ? align : null
    const inner = await inlines(ctx, el)
    const numPr = kid(pPr, 'numPr')
    const numId = attr(kid(numPr, 'numId'), 'val')
    const level = +(attr(kid(numPr, 'ilvl'), 'val') || 0)

    if (isOn(kid(pPr, 'pageBreakBefore'))) { closeLists(0); html += '<div data-page-break></div>' }

    // Lists
    if (numId && numId !== '0' && kind === 'p') {
      const fmt = ctx.numFmt.get(`${numId}:${level}`) || 'decimal'
      const tag: 'ul' | 'ol' = fmt.startsWith('bullet') || fmt === 'none' ? 'ul' : 'ol'
      const olType = ({ lowerLetter: 'a', upperLetter: 'A', lowerRoman: 'i', upperRoman: 'I' } as Record<string, string>)[fmt]
      const open = fmt === 'legal' ? '<ol data-number-format="legal">'
        : fmt === 'decimalZero' ? '<ol data-number-format="decimal-leading-zero">'
        : fmt.startsWith('bullet:') ? `<ul style="list-style-type: &quot;${esc(fmt.slice(7))}  &quot;">`
        : tag === 'ol' && olType ? `<ol type="${olType}">` : `<${tag}>`
      const depth = level + 1
      // nested levels of a legal list are part of it
      if (fmt === 'legal' && stack.length) { /* keep nesting */ }
      if (stack.length && stack.length >= depth && stack[depth - 1].tag !== tag) closeLists(depth - 1)
      if (stack.length > depth) closeLists(depth)
      if (stack.length === depth) html += '</li><li>'
      while (stack.length < depth) {
        html += `${open}<li>`
        stack.push({ tag, numId, level: stack.length })
      }
      html += `<p${alignAttr}>${inner.split(PAGE_BREAK).join('')}</p>`
      continue
    }
    closeLists(0)

    const tag = kind
    const parts = (imgAlign ? inner.replace(/\u0000IMG/g, `\u0000IMG${imgAlign}~`) : inner).split(PAGE_BREAK)
    parts.forEach((part, i) => {
      if (i > 0) html += '<div data-page-break></div>'
      if (tag === 'blockquote') html += `<blockquote><p${alignAttr}>${part}</p></blockquote>`
      else if (part || (i === parts.length - 1 && parts.length === 1)) html += `<${tag}${alignAttr}>${part}</${tag}>`
    })
  }
  closeLists(0)
  return expandImages(html).replace(/<p(?: style="[^"]*")?><\/p>(?=<img)/g, '').replace(/(<img[^>]*>)<p(?: style="[^"]*")?><\/p>/g, '$1')
}

async function table(ctx: Ctx, tbl: Element): Promise<string> {
  type Cell = { html: string; colspan: number; rowspan: number; header: boolean; skip: boolean; style?: string }
  const rows: Cell[][] = []
  const active = new Map<number, Cell>() // grid column → cell being vertically merged
  const trs = kids(tbl, 'tr')
  for (let r = 0; r < trs.length; r++) {
    const tr = trs[r]
    const header = isOn(kid(kid(tr, 'trPr'), 'tblHeader'))
    const row: Cell[] = []
    let col = 0
    for (const tc of kids(tr).flatMap((c) => (c.localName === 'sdt' ? kids(kid(c, 'sdtContent')) : [c])).filter((c) => c.localName === 'tc')) {
      const tcPr = kid(tc, 'tcPr')
      const span = +(attr(kid(tcPr, 'gridSpan'), 'val') || 1)
      const vm = kid(tcPr, 'vMerge')
      const vmVal = vm ? attr(vm, 'val') || 'continue' : null
      if (vmVal === 'continue' && active.has(col)) {
        active.get(col)!.rowspan++
        row.push({ html: '', colspan: span, rowspan: 1, header, skip: true })
      } else {
        const fill = attr(kid(tcPr, 'shd'), 'fill')
        const valign = attr(kid(tcPr, 'vAlign'), 'val')
        const style: string[] = []
        // F2F2F2 on a header row is our own default header shading, not a chosen colour.
        if (fill && /^[0-9a-f]{6}$/i.test(fill) && fill.toUpperCase() !== 'FFFFFF' && !(header && fill.toUpperCase() === 'F2F2F2')) style.push(`background-color: #${fill}`)
        if (valign === 'center' || valign === 'bottom') style.push(`vertical-align: ${valign === 'center' ? 'middle' : 'bottom'}`)
        const cell: Cell = { html: (await body(ctx, tc)) || '<p></p>', colspan: span, rowspan: 1, header, skip: false, style: style.join('; ') }
        if (vmVal === 'restart') active.set(col, cell)
        else active.delete(col)
        row.push(cell)
      }
      col += span
    }
    rows.push(row)
  }
  const tb = kid(kid(tbl, 'tblPr'), 'tblBorders')
  const noBorders = tb && kids(tb).length > 0 && kids(tb).every((b) => ['nil', 'none'].includes(attr(b, 'val') || ''))
  let out = `<table${noBorders ? ' data-borders="none"' : ''}><tbody>`
  for (const row of rows) {
    out += '<tr>'
    for (const c of row) {
      if (c.skip) continue
      const t = c.header ? 'th' : 'td'
      out += `<${t}${c.colspan > 1 ? ` colspan="${c.colspan}"` : ''}${c.rowspan > 1 ? ` rowspan="${c.rowspan}"` : ''}${c.style ? ` style="${c.style}"` : ''}>${c.html}</${t}>`
    }
    out += '</tr>'
  }
  return out + '</tbody></table>'
}

/** Header/footer text with page-number fields turned into {page} / {pages}. */
function readHeaderFooter(root: Element): { text: string; align: 'left' | 'center' | 'right' } {
  const paras = descendants(root, 'p')
  let text = ''
  let align: 'left' | 'center' | 'right' = 'left'
  for (const p of paras) {
    let line = ''
    let inField = false
    let skipResult = false
    const walk = (el: Element) => {
      for (const c of kids(el)) {
        if (c.localName === 'fldSimple') {
          const instr = (attr(c, 'instr') || '').trim().toUpperCase()
          line += instr.startsWith('NUMPAGES') ? '{pages}' : instr.startsWith('PAGE') ? '{page}' : c.textContent
        } else if (c.localName === 'r') {
          for (const r of kids(c)) {
            if (r.localName === 'fldChar') {
              const t = attr(r, 'fldCharType')
              if (t === 'begin') inField = true
              else if (t === 'separate') { inField = false; skipResult = true }
              else if (t === 'end') { inField = false; skipResult = false }
            } else if (r.localName === 'instrText' && inField) {
              const instr = (r.textContent || '').trim().toUpperCase()
              if (instr.startsWith('NUMPAGES')) line += '{pages}'
              else if (instr.startsWith('PAGE')) line += '{page}'
            } else if (r.localName === 't' && !skipResult && !inField) line += r.textContent
            else if (r.localName === 'tab' && !skipResult) line += '  '
          }
        } else if (['hyperlink', 'sdt', 'sdtContent', 'smartTag', 'ins'].includes(c.localName)) walk(c)
      }
    }
    walk(p)
    if (line.trim()) {
      text += (text ? ' · ' : '') + line.trim()
      const jc = attr(kid(kid(p, 'pPr'), 'jc'), 'val')
      align = jc === 'center' ? 'center' : jc === 'right' || jc === 'end' ? 'right' : 'left'
    }
  }
  return { text, align }
}

export async function importDocx(bytes: Uint8Array): Promise<ImportResult> {
  const zip = await JSZip.loadAsync(bytes)
  const docXml = await readText(zip, 'word/document.xml')
  if (!docXml) throw new Error('This file does not look like a Word document (word/document.xml is missing).')
  const ctx: Ctx = {
    zip,
    rels: await loadRels(zip),
    styles: await loadStyles(zip),
    docStyles: {},
    numFmt: await loadNumbering(zip),
    images: new Map(),
    footnotes: new Map(),
    comments: {},
    replyOf: new Map(),
    openComments: [],
    warn: new Set(),
  }
  await loadComments(zip, ctx)
  for (const [file, prefix, tagName] of [['word/footnotes.xml', 'f', 'footnote'], ['word/endnotes.xml', 'e', 'endnote']] as const) {
    const xml = await readText(zip, file)
    if (!xml) continue
    for (const fn of descendants(parseXml(xml).documentElement, tagName)) {
      const type = attr(fn, 'type')
      if (type === 'separator' || type === 'continuationSeparator') continue
      const text = descendants(fn, 't').map((t) => t.textContent).join('').trim()
      ctx.footnotes.set(`${prefix}${attr(fn, 'id')}`, text)
    }
  }
  const doc = parseXml(docXml).documentElement
  const bodyEl = kid(doc, 'body')
  if (!bodyEl) throw new Error('The document body is empty.')
  // A paragraph holding only a display equation becomes an equation block.
  const html = (await body(ctx, bodyEl)).replace(/<p[^>]*>\s*((?:<div data-latex="[^"]*"><\/div>)+)\s*<\/p>/g, '$1')

  // Page setup from the last section.
  const page: Partial<PageSetup> = {}
  const sect = kid(bodyEl, 'sectPr')
  const pgSz = kid(sect, 'pgSz')
  if (pgSz) {
    const w = +(attr(pgSz, 'w') || 11906)
    const h = +(attr(pgSz, 'h') || 16838)
    const paper = paperFromMm((w / 1440) * 25.4, (h / 1440) * 25.4)
    page.size = paper.size
    page.landscape = paper.landscape
    if (paper.customSize) page.customSize = paper.customSize
  }
  const pgMar = kid(sect, 'pgMar')
  if (pgMar) {
    const cm = (k: string) => Math.round((+(attr(pgMar, k) || 1440) / 567) * 100) / 100
    const m = { top: cm('top'), right: cm('right'), bottom: cm('bottom'), left: cm('left') }
    page.marginCm = m.left
    if (!(m.top === m.left && m.right === m.left && m.bottom === m.left)) page.margins = m
  }
  const pgB = kid(sect, 'pgBorders')
  if (pgB) {
    const e = kids(pgB).find((x) => !['nil', 'none'].includes(attr(x, 'val') || ''))
    if (e) {
      const val = attr(e, 'val') || 'single'
      page.pageBorder = { style: val === 'double' ? 'double' : /dash/.test(val) ? 'dashed' : /dot/.test(val) ? 'dotted' : 'solid', color: /^[0-9a-f]{6}$/i.test(attr(e, 'color') || '') ? `#${attr(e, 'color')}` : '#404040', width: Math.max(0.5, +(attr(e, 'sz') || 12) / 8) }
    }
  }
  const bg = attr(kid(doc, 'background'), 'color')
  if (bg && /^[0-9a-f]{6}$/i.test(bg) && bg.toUpperCase() !== 'FFFFFF') page.pageColor = `#${bg}`
  if (sect) {
    const titlePage = isOn(kid(sect, 'titlePg'))
    for (const kind of ['header', 'footer'] as const) {
      const ref = kids(sect, `${kind}Reference`).find((r) => attr(r, 'type') === 'default') || kids(sect, `${kind}Reference`)[0]
      const rel = ref && ctx.rels.get(attr(ref, 'id') || '')
      if (!rel) continue
      const xml = await readText(zip, 'word/' + rel.target.replace(/^\.?\//, ''))
      if (!xml) continue
      const tp = xml.match(/<v:textpath[^>]*string="([^"]*)"/)
      if (tp && kind === 'header') {
        const fill = /fillcolor="(#?[0-9a-fA-F]{6}|[a-z]+)"/.exec(xml)?.[1] || '#c0c0c0'
        const op = /<v:fill[^>]*opacity="([\d.]+)(f?)"/.exec(xml)
        page.watermark = { text: tp[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&amp;/g, '&'), color: fill.startsWith('#') ? fill : fill === 'silver' ? '#c0c0c0' : '#c0c0c0', opacity: op ? (op[2] ? +op[1] / 65536 : +op[1]) : 0.5, diagonal: /rotation:\s*3\d\d/.test(xml) }
      }
      const hf = readHeaderFooter(parseXml(xml).documentElement)
      if (hf.text) {
        page[kind] = hf
        if (titlePage) page.differentFirst = true
      }
      if (descendants(parseXml(xml).documentElement, 'drawing').length) ctx.warn.add(`Images in the ${kind} were left out.`)
    }
  }
  if (sect && kid(sect, 'cols') && +(attr(kid(sect, 'cols'), 'num') || 1) > 1) {
    ctx.warn.add('Multi-column layout was flattened to one column.')
  }
  if (descendants(bodyEl, 'instrText').some((t) => /TOC/.test(t.textContent || ''))) {
    ctx.warn.add('The table of contents was imported as plain text.')
  }
  return { html, page, comments: ctx.comments, warnings: [...ctx.warn], styles: ctx.docStyles }
}
