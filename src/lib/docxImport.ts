// .docx → HTML that the editor schema understands.
// A focused OOXML reader: it keeps headings, alignment, fonts, colours, sizes,
// lists, tables (with merged cells), images, links, page breaks and page setup.
// Anything it can't show is listed in `warnings` so the user sees what changed.

import JSZip from 'jszip'
import type { PageSetup } from './page'

export interface ImportResult {
  html: string
  page: Partial<PageSetup>
  warnings: string[]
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
  styles: Map<string, { name: string; basedOn?: string }>
  numFmt: Map<string, string> // `${numId}:${ilvl}` → 'bullet' | 'decimal' | …
  images: Map<string, string>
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
  const map = new Map<string, { name: string; basedOn?: string }>()
  const xml = await readText(zip, 'word/styles.xml')
  if (!xml) return map
  for (const s of descendants(parseXml(xml).documentElement, 'style')) {
    const id = attr(s, 'styleId')
    if (!id) continue
    map.set(id, { name: (attr(kid(s, 'name'), 'val') || id).toLowerCase(), basedOn: attr(kid(s, 'basedOn'), 'val') || undefined })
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
    for (const l of kids(a, 'lvl')) lv.set(attr(l, 'ilvl') || '0', attr(kid(l, 'numFmt'), 'val') || 'decimal')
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
    if (name === 'title') return 'h1'
    if (name === 'subtitle') return 'h2'
    if (name === 'quote' || name === 'intense quote') return 'blockquote'
    id = st?.basedOn || null
  }
  return 'p'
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
  if (u && attr(u, 'val') !== 'none') wrap('<u>', '</u>')
  if (isOn(kid(rPr, 'strike')) || isOn(kid(rPr, 'dstrike'))) wrap('<s>', '</s>')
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
  if (css.length) wrap(`<span style="${esc(css.join('; '))}">`, '</span>')
  const hl = attr(kid(rPr, 'highlight'), 'val')
  const shd = attr(kid(rPr, 'shd'), 'fill')
  const bg = hl && hl !== 'none' ? HIGHLIGHT[hl] : shd && /^[0-9a-f]{6}$/i.test(shd) && shd.toUpperCase() !== 'FFFFFF' ? '#' + shd : null
  if (bg) wrap(`<mark data-color="${bg}" style="background-color: ${bg}">`, '</mark>')
  return { open: open.join(''), close: close.join('') }
}

const PAGE_BREAK = '\u0000PB\u0000'

/** Inline content of a paragraph. Page breaks come back as a marker that splits the paragraph. */
async function inlines(ctx: Ctx, parent: Element): Promise<string> {
  let out = ''
  for (const el of kids(parent)) {
    switch (el.localName) {
      case 'r': {
        const { open, close } = runStyle(kid(el, 'rPr'))
        let text = ''
        for (const c of kids(el)) {
          if (c.localName === 't') text += esc(c.textContent || '')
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
            ctx.warn.add('Footnotes and endnotes were left out (coming in a later version).')
          } else if (c.localName === 'AlternateContent') {
            ctx.warn.add('Shapes and text boxes were left out (not supported yet).')
          }
        }
        if (text) out += open + text + close
        break
      }
      case 'hyperlink': {
        const rel = ctx.rels.get(attr(el, 'id') || '')
        const href = rel?.external ? rel.target : null
        const inner = await inlines(ctx, el)
        out += href && /^(https?:|mailto:)/i.test(href) ? `<a href="${esc(href)}">${inner}</a>` : inner
        break
      }
      case 'ins': case 'smartTag': case 'customXml': case 'fldSimple': case 'bdo': case 'dir':
        out += await inlines(ctx, el)
        break
      case 'sdt':
        out += await inlines(ctx, kid(el, 'sdtContent')!)
        break
      case 'del': case 'moveFrom':
        ctx.warn.add('Tracked changes were accepted: deleted text was dropped and inserted text kept.')
        break
      case 'oMath': case 'oMathPara':
        ctx.warn.add('Equations were imported as plain text.')
        out += esc(el.textContent || '')
        break
      case 'commentRangeStart':
        ctx.warn.add('Comments were left out (coming in v1).')
        break
    }
  }
  return out
}

function expandImages(html: string) {
  // Images are blocks in the editor: lift them out of the paragraph text.
  return html.replace(/\u0000IMG([^|]*)\|(\d+)\u0000/g, (_m, src, w) =>
    `</p><img src="${src}"${+w ? ` width="${Math.min(+w, 680)}"` : ''}><p>`)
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
    const alignAttr = align ? ` style="text-align: ${align}"` : ''
    const inner = await inlines(ctx, el)
    const numPr = kid(pPr, 'numPr')
    const numId = attr(kid(numPr, 'numId'), 'val')
    const level = +(attr(kid(numPr, 'ilvl'), 'val') || 0)

    if (isOn(kid(pPr, 'pageBreakBefore'))) { closeLists(0); html += '<div data-page-break></div>' }

    // Lists
    if (numId && numId !== '0' && kind === 'p') {
      const fmt = ctx.numFmt.get(`${numId}:${level}`) || 'decimal'
      const tag: 'ul' | 'ol' = fmt === 'bullet' || fmt === 'none' ? 'ul' : 'ol'
      const depth = level + 1
      if (stack.length && stack.length >= depth && stack[depth - 1].tag !== tag) closeLists(depth - 1)
      if (stack.length > depth) closeLists(depth)
      if (stack.length === depth) html += '</li><li>'
      while (stack.length < depth) {
        html += `<${tag}><li>`
        stack.push({ tag, numId, level: stack.length })
      }
      html += `<p${alignAttr}>${inner.split(PAGE_BREAK).join('')}</p>`
      continue
    }
    closeLists(0)

    const tag = kind
    const parts = inner.split(PAGE_BREAK)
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
  type Cell = { html: string; colspan: number; rowspan: number; header: boolean; skip: boolean }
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
        const cell: Cell = { html: (await body(ctx, tc)) || '<p></p>', colspan: span, rowspan: 1, header, skip: false }
        if (vmVal === 'restart') active.set(col, cell)
        else active.delete(col)
        row.push(cell)
      }
      col += span
    }
    rows.push(row)
  }
  let out = '<table><tbody>'
  for (const row of rows) {
    out += '<tr>'
    for (const c of row) {
      if (c.skip) continue
      const t = c.header ? 'th' : 'td'
      out += `<${t}${c.colspan > 1 ? ` colspan="${c.colspan}"` : ''}${c.rowspan > 1 ? ` rowspan="${c.rowspan}"` : ''}>${c.html}</${t}>`
    }
    out += '</tr>'
  }
  return out + '</tbody></table>'
}

export async function importDocx(bytes: Uint8Array): Promise<ImportResult> {
  const zip = await JSZip.loadAsync(bytes)
  const docXml = await readText(zip, 'word/document.xml')
  if (!docXml) throw new Error('This file does not look like a Word document (word/document.xml is missing).')
  const ctx: Ctx = {
    zip,
    rels: await loadRels(zip),
    styles: await loadStyles(zip),
    numFmt: await loadNumbering(zip),
    images: new Map(),
    warn: new Set(),
  }
  const doc = parseXml(docXml).documentElement
  const bodyEl = kid(doc, 'body')
  if (!bodyEl) throw new Error('The document body is empty.')
  const html = await body(ctx, bodyEl)

  // Page setup from the last section.
  const page: Partial<PageSetup> = {}
  const sect = kid(bodyEl, 'sectPr')
  const pgSz = kid(sect, 'pgSz')
  if (pgSz) {
    const w = +(attr(pgSz, 'w') || 0)
    page.size = Math.abs(w - 12240) < 200 ? 'Letter' : 'A4'
    if (attr(pgSz, 'orient') === 'landscape') page.landscape = true
  }
  const pgMar = kid(sect, 'pgMar')
  if (pgMar) {
    const left = +(attr(pgMar, 'left') || 1440)
    page.marginCm = Math.round((left / 567) * 10) / 10
  }
  if (sect && (kid(sect, 'headerReference') || kid(sect, 'footerReference'))) {
    ctx.warn.add('Headers and footers were left out (coming in v1).')
  }
  if (sect && kid(sect, 'cols') && +(attr(kid(sect, 'cols'), 'num') || 1) > 1) {
    ctx.warn.add('Multi-column layout was flattened to one column.')
  }
  if (descendants(bodyEl, 'instrText').some((t) => /TOC/.test(t.textContent || ''))) {
    ctx.warn.add('The table of contents was imported as plain text.')
  }
  return { html, page, warnings: [...ctx.warn] }
}
