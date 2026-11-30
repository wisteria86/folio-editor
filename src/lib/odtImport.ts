// OpenDocument Text (.odt) → editor HTML, page setup and comments.
import JSZip from 'jszip'
import type { PageSetup, HeaderFooter } from './page'
import type { Comments } from './formatting'
import { bytesToBase64 } from './exportUtil'
import { mathmlToLatex } from './math'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

interface StyleInfo {
  parent?: string
  family?: string
  text: Record<string, string>
  para: Record<string, string>
  cell: Record<string, string>
  master?: string
}

interface ListLevel { ordered: boolean; format?: string; bullet?: string }

interface Ctx {
  zip: JSZip
  styles: Map<string, StyleInfo>
  lists: Map<string, ListLevel[]>
  images: Map<string, string>
  formulas: Map<string, string>
  comments: Comments
  open: string[]
  /** unnamed annotations: they close at the end of their paragraph */
  point: string[]
  warn: Set<string>
}

const attr = (el: Element, name: string) => {
  for (const a of Array.from(el.attributes)) if (a.localName === name) return a.value
  return null
}
const kids = (el: Element) => Array.from(el.children)

function readStyles(root: Element | null, into: Map<string, StyleInfo>, lists: Map<string, ListLevel[]>) {
  if (!root) return
  for (const el of Array.from(root.getElementsByTagName('*'))) {
    if (el.localName === 'style' || el.localName === 'default-style') {
      const name = attr(el, 'name') || (el.localName === 'default-style' ? `__default_${attr(el, 'family')}` : null)
      if (!name) continue
      const info: StyleInfo = { parent: attr(el, 'parent-style-name') || undefined, family: attr(el, 'family') || undefined, text: {}, para: {}, cell: {}, master: attr(el, 'master-page-name') || undefined }
      for (const k of kids(el)) {
        const bag = k.localName === 'text-properties' ? info.text : k.localName === 'paragraph-properties' ? info.para : k.localName === 'table-cell-properties' ? info.cell : null
        if (bag) for (const a of Array.from(k.attributes)) bag[a.localName] = a.value
      }
      into.set(name, info)
    } else if (el.localName === 'list-style') {
      const name = attr(el, 'name')
      if (!name) continue
      const levels: ListLevel[] = []
      for (const k of kids(el)) {
        const lvl = +(attr(k, 'level') || 1) - 1
        if (k.localName === 'list-level-style-number') levels[lvl] = { ordered: true, format: attr(k, 'num-format') || '1' }
        else if (k.localName === 'list-level-style-bullet') levels[lvl] = { ordered: false, bullet: attr(k, 'bullet-char') || '•' }
      }
      lists.set(name, levels)
    }
  }
}

/** Resolve a property through the style's parents. */
function prop(ctx: Ctx, styleName: string | null, bag: 'text' | 'para' | 'cell', key: string): string | undefined {
  let name = styleName
  for (let i = 0; name && i < 12; i++) {
    const s = ctx.styles.get(name)
    if (!s) return undefined
    if (s[bag][key] != null) return s[bag][key]
    name = s.parent || null
  }
  return undefined
}

const lenToCm = (v?: string) => {
  if (!v) return undefined
  const n = parseFloat(v)
  if (isNaN(n)) return undefined
  if (v.endsWith('cm')) return n
  if (v.endsWith('mm')) return n / 10
  if (v.endsWith('in')) return n * 2.54
  if (v.endsWith('pt')) return (n / 72) * 2.54
  if (v.endsWith('px')) return (n / 96) * 2.54
  return undefined
}
const lenToPt = (v?: string) => { const cm = lenToCm(v); return cm == null ? undefined : Math.round((cm / 2.54) * 72 * 10) / 10 }
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d

function paraCss(ctx: Ctx, style: string | null, isHeading: boolean) {
  const css: string[] = []
  const align = prop(ctx, style, 'para', 'text-align')
  const map: Record<string, string> = { start: 'left', left: 'left', center: 'center', end: 'right', right: 'right', justify: 'justify' }
  if (align && map[align] && map[align] !== 'left') css.push(`text-align: ${map[align]}`)
  // Only direct (automatic) properties: inherited defaults would clutter every paragraph.
  const own = ctx.styles.get(style || '')
  const direct = own && !['Standard', 'Text_20_body', 'Heading'].includes(style || '') && !/^Heading_20_\d$/.test(style || '') ? own.para : {}
  const ml = lenToCm(direct['margin-left'])
  if (ml) css.push(`margin-left: ${round(ml)}cm`)
  const ti = lenToCm(direct['text-indent'])
  if (ti) css.push(`text-indent: ${round(ti)}cm`)
  if (!isHeading) {
    const mt = lenToPt(direct['margin-top'])
    if (mt != null && mt > 0) css.push(`margin-top: ${mt}pt`)
    const mb = lenToPt(direct['margin-bottom'])
    if (mb != null) css.push(`margin-bottom: ${mb}pt`)
  }
  const lh = direct['line-height']
  if (lh && lh.endsWith('%')) css.push(`line-height: ${round(parseFloat(lh) / 100)}`)
  return css.length ? ` style="${css.join('; ')}"` : ''
}

function wrapText(ctx: Ctx, style: string | null, html: string) {
  if (!style || !html) return html
  const get = (k: string) => prop(ctx, style, 'text', k)
  const css: string[] = []
  const color = get('color')
  if (color && color !== '#000000') css.push(`color: ${color}`)
  const font = (get('font-family') || get('font-name'))?.replace(/['"]/g, '')
  if (font && font !== 'Calibri' && font !== 'Liberation Serif' && font !== 'Liberation Sans') css.push(`font-family: ${font}`)
  const size = get('font-size')
  if (size && size.endsWith('pt') && parseFloat(size) !== 11 && parseFloat(size) !== 12) css.push(`font-size: ${parseFloat(size)}pt`)
  let out = html
  if (css.length) out = `<span style="${css.join('; ')}">${out}</span>`
  const bg = get('background-color')
  if (bg && bg !== 'transparent') out = `<mark data-color="${bg}" style="background-color: ${bg}">${out}</mark>`
  const pos = get('text-position')
  if (pos?.startsWith('super') || (pos && parseFloat(pos) > 0)) out = `<sup>${out}</sup>`
  else if (pos?.startsWith('sub') || (pos && parseFloat(pos) < 0)) out = `<sub>${out}</sub>`
  const lt = get('text-line-through-style')
  if (lt && lt !== 'none') out = `<s>${out}</s>`
  const ul = get('text-underline-style')
  if (ul && ul !== 'none') out = `<u>${out}</u>`
  if (get('font-style') === 'italic') out = `<em>${out}</em>`
  const fw = get('font-weight')
  if (fw === 'bold' || (fw && +fw >= 600)) out = `<strong>${out}</strong>`
  return out
}

/** Text runs inside a paragraph. */
function inline(ctx: Ctx, el: Element, style: string | null = null): string {
  let out = ''
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === 3) {
      const t = esc((node.textContent || '').replace(/\s+/g, ' '))
      out += wrapComments(ctx, wrapText(ctx, style, t))
      continue
    }
    if (node.nodeType !== 1) continue
    const k = node as Element
    switch (k.localName) {
      case 'span': out += inline(ctx, k, attr(k, 'style-name') || style); break
      case 's': out += wrapComments(ctx, wrapText(ctx, style, '&nbsp;'.repeat(Math.max(1, +(attr(k, 'c') || 1))))); break
      case 'tab': out += wrapComments(ctx, wrapText(ctx, style, '\t')); break
      case 'line-break': out += '<br>'; break
      case 'a': {
        const href = attr(k, 'href') || ''
        out += `<a href="${esc(href)}">${inline(ctx, k, style)}</a>`
        break
      }
      case 'note': {
        const body = kids(k).find((c) => c.localName === 'note-body')
        const text = body ? kids(body).map((p) => p.textContent || '').join(' ').trim() : ''
        out += `<sup data-footnote="${esc(text)}"></sup>`
        break
      }
      case 'annotation': {
        const name = attr(k, 'name') || `odt${Object.keys(ctx.comments).length}`
        const creator = kids(k).find((c) => c.localName === 'creator')?.textContent || 'Unknown'
        const date = kids(k).find((c) => c.localName === 'date')?.textContent || new Date().toISOString()
        const text = kids(k).filter((c) => c.localName === 'p').map((p) => p.textContent || '').join('\n')
        const parent = attr(k, 'parent-name')
        const entry = { id: `o${name}`, author: creator, date: new Date(date).toISOString(), text }
        if (parent && ctx.comments[`o${parent}`]) ctx.comments[`o${parent}`].replies.push(entry)
        else {
          ctx.comments[entry.id] = { ...entry, resolved: attr(k, 'resolved') === 'true', replies: [] }
          // A named annotation spans until its annotation-end; an unnamed one marks the rest of the paragraph.
          ctx.open.push(entry.id)
          if (!attr(k, 'name')) ctx.point.push(entry.id)
        }
        break
      }
      case 'annotation-end': {
        const id = `o${attr(k, 'name')}`
        ctx.open = ctx.open.filter((x) => x !== id)
        break
      }
      case 'frame': out += frame(ctx, k); break
      case 'page-number': case 'page-count': case 'date': case 'time': case 'title': case 'chapter':
        out += wrapText(ctx, style, esc(k.textContent || '')); break
      case 'bookmark': case 'bookmark-start': case 'bookmark-end': case 'soft-page-break': case 'reference-mark': break
      default: out += inline(ctx, k, style)
    }
  }
  return out
}

function wrapComments(ctx: Ctx, html: string) {
  if (!html) return html
  for (const id of ctx.open) html = `<span data-comment-id="${id}">${html}</span>`
  return html
}

function frame(ctx: Ctx, f: Element) {
  const obj = Array.from(f.getElementsByTagName('*')).find((c) => c.localName === 'object')
  if (obj) {
    const dir = (attr(obj, 'href') || '').replace(/^\.\//, '').replace(/\/$/, '')
    const latex = ctx.formulas.get(dir)
    if (latex != null) return `<span data-latex="${esc(latex)}"></span>`
    ctx.warn.add('Some embedded objects (charts, spreadsheets) were left out.')
    return ''
  }
  const img = Array.from(f.getElementsByTagName('*')).find((c) => c.localName === 'image')
  const href = img && attr(img, 'href')
  const src = href && ctx.images.get(href.replace(/^\.\//, ''))
  if (!src) { ctx.warn.add('Some drawings or embedded objects were left out.'); return '' }
  const wcm = lenToCm(attr(f, 'width') || undefined)
  const width = wcm ? ` width="${Math.round((wcm / 2.54) * 96)}"` : ''
  return `<img src="${src}"${width}>`
}

function para(ctx: Ctx, el: Element): string {
  const style = attr(el, 'style-name')
  let pre = ''
  if (prop(ctx, style, 'para', 'break-before') === 'page') pre = '<div data-page-break></div>'
  // A paragraph holding only an image becomes an image block.
  const content = inline(ctx, el, style)
  if (ctx.point.length) { ctx.open = ctx.open.filter((x) => !ctx.point.includes(x)); ctx.point = [] }
  if (/^<span data-latex="[^"]*"><\/span>$/.test(content.trim())) return pre + content.trim().replace(/^<span/, '<div').replace(/<\/span>$/, '</div>')
  if (/^<img [^>]*>$/.test(content.trim())) {
    const align = prop(ctx, style, 'para', 'text-align')
    return pre + content.replace('<img ', `<img data-align="${align === 'center' ? 'center' : align === 'end' || align === 'right' ? 'right' : 'left'}" `)
  }
  const parentChain = (() => { const names: string[] = []; let n = style; for (let i = 0; n && i < 8; i++) { names.push(n); n = ctx.styles.get(n)?.parent || null } return names })()
  // LibreOffice often writes Word headings as plain paragraphs in a "Heading N" style.
  const styled = parentChain.map((n) => /^Heading_20_(\d)$/.exec(n)?.[1]).find(Boolean)
  if (el.localName === 'h' || styled) {
    const level = Math.min(4, Math.max(1, +(attr(el, 'outline-level') || styled || 1)))
    return `${pre}<h${level}${paraCss(ctx, style, true)}>${content}</h${level}>`
  }
  if (parentChain.some((n) => /^Quotations$|Quote/.test(n))) return `${pre}<blockquote><p>${content}</p></blockquote>`
  if (parentChain.some((n) => /Preformatted/.test(n))) return `${pre}<pre><code>${content.replace(/<[^>]+>/g, '')}</code></pre>`
  return `${pre}<p${paraCss(ctx, style, false)}>${content}</p>`
}

function list(ctx: Ctx, el: Element, styleName: string | null, level: number): string {
  const ls = attr(el, 'style-name') || styleName
  const info = (ls && ctx.lists.get(ls)?.[level]) || { ordered: false }
  const tag = info.ordered ? 'ol' : 'ul'
  let attrs = ''
  if (info.ordered && info.format && info.format !== '1') attrs += ` type="${info.format}"`
  if (!info.ordered && info.bullet && /[◦○]/.test(info.bullet)) attrs += ' style="list-style-type: circle"'
  if (!info.ordered && info.bullet && /[▪■]/.test(info.bullet)) attrs += ' style="list-style-type: square"'
  let out = ''
  for (const item of kids(el)) {
    if (item.localName !== 'list-item' && item.localName !== 'list-header') continue
    const start = attr(item, 'start-value')
    if (start && out === '' && info.ordered) attrs += ` start="${start}"`
    out += '<li>' + kids(item).map((c) => (c.localName === 'list' ? list(ctx, c, ls, level + 1) : block(ctx, c))).join('') + '</li>'
  }
  return `<${tag}${attrs}>${out}</${tag}>`
}

function table(ctx: Ctx, el: Element): string {
  let rows = ''
  const rowEls: { row: Element; header: boolean }[] = []
  const collect = (parent: Element, header: boolean) => {
    for (const k of kids(parent)) {
      if (k.localName === 'table-row') rowEls.push({ row: k, header })
      else if (k.localName === 'table-header-rows') collect(k, true)
      else if (k.localName === 'table-rows' || k.localName === 'table-row-group') collect(k, header)
    }
  }
  collect(el, false)
  for (const { row, header } of rowEls) {
    let cells = ''
    for (const c of kids(row)) {
      if (c.localName !== 'table-cell') continue
      const tag = header ? 'th' : 'td'
      const cs = +(attr(c, 'number-columns-spanned') || 1)
      const rs = +(attr(c, 'number-rows-spanned') || 1)
      const style = attr(c, 'style-name')
      const bg = prop(ctx, style, 'cell', 'background-color')
      const va = prop(ctx, style, 'cell', 'vertical-align')
      const css = [bg && bg !== 'transparent' && !(header && bg.toLowerCase() === '#f2f2f2') ? `background-color: ${bg}` : '', va === 'middle' || va === 'bottom' ? `vertical-align: ${va}` : ''].filter(Boolean)
      const repeat = +(attr(c, 'number-columns-repeated') || 1)
      const inner = kids(c).map((k) => block(ctx, k)).join('') || '<p></p>'
      for (let i = 0; i < Math.min(repeat, 64); i++) {
        cells += `<${tag}${cs > 1 ? ` colspan="${cs}"` : ''}${rs > 1 ? ` rowspan="${rs}"` : ''}${css.length ? ` style="${css.join('; ')}"` : ''}>${inner}</${tag}>`
      }
    }
    rows += `<tr>${cells}</tr>`
  }
  return `<table><tbody>${rows}</tbody></table>`
}

function block(ctx: Ctx, el: Element): string {
  switch (el.localName) {
    case 'p': case 'h': return para(ctx, el)
    case 'list': return list(ctx, el, null, 0)
    case 'table': return table(ctx, el)
    case 'section': return kids(el).map((k) => block(ctx, k)).join('')
    case 'table-of-content': return '<div data-toc></div>'
    case 'soft-page-break': case 'sequence-decls': case 'variable-decls': case 'tracked-changes': case 'user-field-decls': return ''
    default: return kids(el).map((k) => block(ctx, k)).join('')
  }
}

function hfText(el: Element | undefined, ctx: Ctx): HeaderFooter | null {
  if (!el) return null
  let text = ''
  let align: HeaderFooter['align'] = 'center'
  for (const p of Array.from(el.getElementsByTagName('*')).filter((x) => x.localName === 'p' || x.localName === 'h')) {
    let line = ''
    const walk = (n: Node) => {
      for (const c of Array.from(n.childNodes)) {
        if (c.nodeType === 3) line += c.textContent
        else if (c.nodeType === 1) {
          const e = c as Element
          if (e.localName === 'page-number') line += '{page}'
          else if (e.localName === 'page-count') line += '{pages}'
          else if (e.localName === 'tab') line += '  '
          else if (e.localName === 's') line += ' '
          else walk(e)
        }
      }
    }
    walk(p)
    if (line.trim()) {
      text += (text ? ' · ' : '') + line.trim()
      const a = prop(ctx, attr(p, 'style-name'), 'para', 'text-align')
      align = a === 'end' || a === 'right' ? 'right' : a === 'start' || a === 'left' ? 'left' : 'center'
    }
  }
  return text ? { text, align } : null
}

export async function importOdt(bytes: Uint8Array) {
  const zip = await JSZip.loadAsync(bytes)
  const contentXml = await zip.file('content.xml')?.async('string')
  if (!contentXml) throw new Error('This file does not look like an OpenDocument text file (content.xml is missing).')
  const stylesXml = await zip.file('styles.xml')?.async('string')
  const parser = new DOMParser()
  const content = parser.parseFromString(contentXml, 'application/xml').documentElement
  const styles = stylesXml ? parser.parseFromString(stylesXml, 'application/xml').documentElement : null
  const ctx: Ctx = { zip, styles: new Map(), lists: new Map(), images: new Map(), formulas: new Map(), comments: {}, open: [], point: [], warn: new Set() }
  const findAll = (root: Element | null, name: string) => (root ? Array.from(root.getElementsByTagName('*')).filter((e) => e.localName === name) : [])
  readStyles(styles, ctx.styles, ctx.lists)
  for (const auto of findAll(content, 'automatic-styles')) readStyles(auto, ctx.styles, ctx.lists)

  for (const path of Object.keys(zip.files)) {
    if (!path.startsWith('Pictures/') || zip.files[path].dir) continue
    const ext = path.split('.').pop()!.toLowerCase()
    const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'svg' ? 'image/svg+xml' : `image/${ext}`
    if (!/^(png|jpe?g|gif|bmp|webp|svg)$/.test(ext)) continue
    ctx.images.set(path, `data:${mime};base64,${bytesToBase64(await zip.file(path)!.async('uint8array'))}`)
  }

  for (const path of Object.keys(zip.files)) {
    const m = /^(.+)\/content\.xml$/.exec(path)
    if (!m) continue
    const xml = await zip.file(path)!.async('string')
    const root = parser.parseFromString(xml, 'application/xml').documentElement
    if (root.localName === 'math') ctx.formulas.set(m[1], mathmlToLatex(root))
  }

  const text = findAll(content, 'text')[0] || findAll(content, 'body')[0]
  if (!text) throw new Error('The document body is empty.')
  if (findAll(content, 'tracked-changes').length) ctx.warn.add('Tracked changes were accepted as they appear.')
  const html = kids(text).map((k) => block(ctx, k)).join('')

  const page: Partial<PageSetup> = {}
  const layout = findAll(styles, 'page-layout-properties')[0]
  if (layout) {
    const w = lenToCm(attr(layout, 'page-width') || undefined)
    const h = lenToCm(attr(layout, 'page-height') || undefined)
    if (w && h) {
      const long = Math.max(w, h)
      page.size = Math.abs(long - 35.56) < 0.5 ? 'Legal' : Math.abs(long - 27.94) < 0.5 ? 'Letter' : 'A4'
      page.landscape = w > h
    }
    const ml = lenToCm(attr(layout, 'margin-left') || undefined)
    if (ml) page.marginCm = round(ml, 1)
  }
  const masters = findAll(styles, 'master-page')
  const master = masters.find((m) => attr(m, 'name') === 'Standard') || masters[0]
  if (master) {
    const hdr = hfText(kids(master).find((k) => k.localName === 'header'), ctx)
    const ftr = hfText(kids(master).find((k) => k.localName === 'footer'), ctx)
    if (hdr) page.header = hdr
    if (ftr) page.footer = ftr
    const firstPara = text.querySelector('*')
    const first = firstPara && ctx.styles.get(attr(firstPara, 'style-name') || '')?.master
    if (first && first !== attr(master, 'name') && (hdr || ftr)) page.differentFirst = true
  }
  return { html: html || '<p></p>', page, comments: ctx.comments, warnings: [...ctx.warn] }
}
