// Paste that keeps its shape. Word, Google Docs, LibreOffice and web pages each put very
// different HTML on the clipboard. This turns all of it into clean HTML that Folio reads
// faithfully: headings, nested lists, tables, colours, fonts, sizes, links and pictures.
import { tidyHtml } from './smartPaste'

export type PasteMode = 'keep' | 'match' | 'text'
export type PasteSource = 'word' | 'gdocs' | 'libreoffice' | 'folio' | 'web'

export function detectSource(html: string): PasteSource {
  if (/docs-internal-guid/.test(html)) return 'gdocs'
  if (/urn:schemas-microsoft-com:office|class="?Mso|mso-/i.test(html)) return 'word'
  if (/content="LibreOffice|<meta name="generator" content="LibreOffice/i.test(html)) return 'libreoffice'
  if (/class="(?:ProseMirror|tiptap)|data-style=|data-pm-slice/.test(html)) return 'folio'
  return 'web'
}

const unwrap = (el: Element) => { el.replaceWith(...Array.from(el.childNodes)) }
const PT_PER_PX = 0.75

function lengthToPx(v: string): number | null {
  const m = /^(-?[\d.]+)\s*(px|pt|in|cm|mm)?$/.exec(v.trim())
  if (!m) return null
  const n = parseFloat(m[1])
  switch (m[2]) {
    case 'pt': return n / PT_PER_PX
    case 'in': return n * 96
    case 'cm': return (n * 96) / 2.54
    case 'mm': return (n * 96) / 25.4
    default: return n
  }
}

/** Word marks list paragraphs with mso-list instead of using <ul>/<ol>. Rebuild real, nested lists. */
function fixWordLists(doc: Document) {
  const paras = Array.from(doc.body.querySelectorAll('p, h1, h2, h3, h4, h5, h6')) as HTMLElement[]
  const info = new Map<HTMLElement, { level: number; ordered: boolean; list: string }>()
  for (const p of paras) {
    const style = p.getAttribute('style') || ''
    const m = /mso-list:\s*(l\d+)\s+level(\d+)/i.exec(style)
    if (!m || /mso-list:\s*Ignore/i.test(style)) continue
    // The visible bullet or number sits in a span marked mso-list:Ignore.
    const marker = Array.from(p.querySelectorAll('span')).find((s) => /mso-list:\s*Ignore/i.test(s.getAttribute('style') || ''))
    const markerText = (marker?.textContent || '').replace(/ /g, ' ').trim()
    const ordered = /^(\(?[\divxlcIVXLC]+[.)]|\(?[a-zA-Z][.)]|\d+(\.\d+)+\.?)$/.test(markerText)
    marker?.remove()
    info.set(p, { level: +m[2], ordered, list: m[1] })
  }
  if (!info.size) return
  // Walk runs of consecutive list paragraphs and replace them with nested lists.
  const handled = new Set<HTMLElement>()
  for (const p of paras) {
    if (!info.has(p) || handled.has(p)) continue
    const run: HTMLElement[] = []
    let cur: Element | null = p
    while (cur && info.has(cur as HTMLElement)) {
      run.push(cur as HTMLElement)
      let next: Element | null = cur.nextElementSibling
      // Skip empty paragraphs Word sometimes leaves between items.
      while (next && !info.has(next as HTMLElement) && next.tagName === 'P' && !next.textContent?.replace(/\u00a0/g, '').trim() && next.nextElementSibling && info.get(next.nextElementSibling as HTMLElement)?.list === info.get(cur as HTMLElement)?.list) { const n2: Element | null = next.nextElementSibling; next.remove(); next = n2 }
      if (next && info.has(next as HTMLElement) && info.get(next as HTMLElement)!.level === 1 && info.get(next as HTMLElement)!.list !== info.get(cur as HTMLElement)!.list) break
      cur = next
    }
    const root = doc.createElement('div')
    const stack: { level: number; list: HTMLElement }[] = []
    for (const item of run) {
      handled.add(item)
      const { level, ordered } = info.get(item)!
      while (stack.length && stack[stack.length - 1].level > level) stack.pop()
      let top = stack[stack.length - 1]
      // Same level but a different kind of list (bullets after numbers): start a new list.
      if (top && top.level === level && (top.list.tagName === 'OL') !== ordered) { stack.pop(); top = stack[stack.length - 1]; if (!top) { const list = doc.createElement(ordered ? 'ol' : 'ul'); root.appendChild(list); top = { level, list }; stack.push(top) } }
      if (!top || top.level < level) {
        const list = doc.createElement(ordered ? 'ol' : 'ul')
        if (top) {
          const lastLi = top.list.lastElementChild || top.list.appendChild(doc.createElement('li'))
          lastLi.appendChild(list)
        } else root.appendChild(list)
        top = { level, list }
        stack.push(top)
      }
      const li = doc.createElement('li')
      const content = doc.createElement(/^H\d$/.test(item.tagName) ? item.tagName.toLowerCase() : 'p')
      content.innerHTML = item.innerHTML.replace(/^(\s|&nbsp;)+/, '')
      li.appendChild(content)
      top.list.appendChild(li)
    }
    p.before(...Array.from(root.childNodes))
    run.forEach((r) => r.remove())
  }
}

/** Lists nested as a direct child of another list (Google Docs, some sites) belong inside the previous item. */
function fixNestedLists(doc: Document) {
  for (const list of Array.from(doc.body.querySelectorAll('ul > ul, ul > ol, ol > ul, ol > ol'))) {
    const prev = list.previousElementSibling
    if (prev && prev.tagName === 'LI') prev.appendChild(list)
    else { const li = doc.createElement('li'); list.before(li); li.appendChild(list) }
  }
  // Google Docs gives the nesting depth as aria-level on flat lists.
  for (const list of Array.from(doc.body.querySelectorAll('ul, ol'))) {
    const items = Array.from(list.children).filter((c) => c.tagName === 'LI' && c.getAttribute('aria-level')) as HTMLElement[]
    if (items.length < 2 || items.every((i) => i.getAttribute('aria-level') === items[0].getAttribute('aria-level'))) continue
    const base = Math.min(...items.map((i) => +i.getAttribute('aria-level')!))
    const stack: { level: number; list: Element }[] = [{ level: base, list }]
    for (const li of items) {
      const level = +li.getAttribute('aria-level')!
      while (stack.length > 1 && stack[stack.length - 1].level > level) stack.pop()
      if (level > stack[stack.length - 1].level) {
        const parentLi = stack[stack.length - 1].list.lastElementChild
        const sub = doc.createElement(list.tagName === 'OL' && /decimal|alpha|roman/.test(li.style.listStyleType) ? 'ol' : li.style.listStyleType && !/decimal|alpha|roman/.test(li.style.listStyleType) ? 'ul' : list.tagName)
        ;(parentLi || stack[stack.length - 1].list).appendChild(sub)
        stack.push({ level, list: sub })
      }
      stack[stack.length - 1].list.appendChild(li)
    }
  }
}

const KEEP_STYLE = new Set([
  'color', 'background-color', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-decoration', 'text-decoration-line',
  'text-decoration-style', 'text-decoration-color', 'vertical-align', 'text-align', 'margin-left', 'text-indent', 'margin-top',
  'margin-bottom', 'line-height', 'letter-spacing', 'text-transform', 'font-variant', 'width', 'border', 'border-top', 'border-bottom',
  'border-left', 'border-right', 'list-style-type', 'border-collapse',
])
const MATCH_DROP = new Set(['color', 'background-color', 'font-family', 'font-size', 'line-height', 'margin-top', 'margin-bottom', 'letter-spacing'])

function cleanStyle(el: HTMLElement, mode: PasteMode, source: PasteSource) {
  const raw = el.getAttribute('style')
  if (!raw) return
  const out: string[] = []
  for (const decl of raw.split(';')) {
    const i = decl.indexOf(':')
    if (i < 0) continue
    const prop = decl.slice(0, i).trim().toLowerCase()
    let val = decl.slice(i + 1).trim()
    if (prop === 'background' && /^(#[0-9a-f]{3,8}|rgba?\([^)]*\)|[a-z]+)$/i.test(val) && !/^(none|transparent|inherit)$/i.test(val)) { if (mode === "match" || (el.tagName === "SPAN" && /^(white|#fff(fff)?)$/i.test(val))) continue; out.push(`background-color: ${val}`); continue }
    if (!val || prop.startsWith('mso-') || !KEEP_STYLE.has(prop)) continue
    if (mode === 'match' && MATCH_DROP.has(prop)) continue
    if (prop === 'background-color' && /^(transparent|white|#fff(fff)?|rgba\(0,\s*0,\s*0,\s*0\))$/i.test(val) && el.tagName === 'SPAN') continue
    if (prop === 'color' && /^(windowtext|black|#000(000)?|rgb\(0,\s*0,\s*0\))$/i.test(val)) continue
    if (prop === 'font-weight' && /^(normal|400)$/.test(val)) continue
    if (prop === 'vertical-align' && el.tagName === 'SPAN' && !/super|sub/.test(val)) continue
    if (prop === 'line-height' && el.tagName === 'SPAN') continue
    if (prop === 'line-height') {
      const pct = /^([\d.]+)%$/.exec(val)
      if (pct) val = String(+(+pct[1] / 100).toFixed(2))
      else if (!/^[\d.]+$/.test(val)) continue
      if (+val > 0.95 && +val < 1.06 && source !== 'folio') continue
    }
    if ((prop === 'margin-top' || prop === 'margin-bottom') && source === 'gdocs' && parseFloat(val) === 0) continue
    if (prop === 'margin-left' && (el.tagName === 'LI' || el.closest('li'))) continue
    if (prop === 'text-indent' && el.closest('li')) continue
    if (prop === 'font-family') val = val.replace(/&quot;/g, '"')
    out.push(`${prop}: ${val}`)
  }
  if (out.length) el.setAttribute('style', out.join('; '))
  else el.removeAttribute('style')
}

export function normalizePastedHtml(html: string, mode: PasteMode = 'keep'): { html: string; source: PasteSource; fixes: number } {
  const source = detectSource(html)
  // Word wraps list markers and other extras in conditional comments; drop the comments, keep the content.
  const pre = html.replace(/<!--\[if[^\]]*\]>(?!-->)[\s\S]*?<!\[endif\]-->/gi, '').replace(/<!\[if !supportLists\]>|<!\[endif\]>|<!\[if [^\]]*\]>/gi, '')
  const doc = new DOMParser().parseFromString(pre, 'text/html')
  const body = doc.body

  body.querySelectorAll('script, style, meta, link, title, noscript, template, iframe:not([src*="youtube"]):not([src*="vimeo"]), button, input, select, textarea, nav, form').forEach((e) => e.remove())
  // Comments and Office-only tags (o:p, w:sdt, v:shape and friends).
  const walker = doc.createTreeWalker(body, NodeFilter.SHOW_COMMENT)
  const comments: Node[] = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) comments.push(n)
  comments.forEach((c) => c.parentNode?.removeChild(c))
  for (const el of Array.from(body.querySelectorAll('*'))) {
    if (el.tagName.includes(':')) {
      if (/^(V|W10|O):(SHAPE|SHAPETYPE|LOCK|FORMULAS|PATH|STROKE|IMAGEDATA)/i.test(el.tagName)) el.remove()
      else unwrap(el)
    }
  }

  if (source === 'gdocs') {
    body.querySelectorAll('b[id^="docs-internal-guid"]').forEach(unwrap)
    // Google Docs puts a <br> between blocks for empty lines; a lone <br> at the top level is one empty paragraph.
    for (const br of Array.from(body.querySelectorAll(':scope > br'))) { const p = doc.createElement('p'); br.replaceWith(p) }
  }
  if (source === 'word') {
    fixWordLists(doc)
    body.querySelectorAll('p.MsoTitle, p[class*="Title"]').forEach((p) => p.setAttribute('data-style', 'title'))
    body.querySelectorAll('p.MsoSubtitle, p[class*="Subtitle"]').forEach((p) => p.setAttribute('data-style', 'subtitle'))
    body.querySelectorAll('p.MsoQuote').forEach((p) => p.setAttribute('data-style', 'quote'))
    body.querySelectorAll('p.MsoIntenseQuote').forEach((p) => p.setAttribute('data-style', 'intense-quote'))
    body.querySelectorAll('p.MsoCaption').forEach((p) => p.setAttribute('data-style', 'caption'))
    // Word often uses <span style="font-weight:bold"> only via the <b> tag, but leaves empty anchors around.
    body.querySelectorAll('a[name^="_"]:not([href])').forEach(unwrap)
  }
  fixNestedLists(doc)

  // Table cells: keep column widths, and make sure every cell holds a paragraph.
  for (const cell of Array.from(body.querySelectorAll('td, th')) as HTMLElement[]) {
    const w = cell.style.width || cell.getAttribute('width') || ''
    const px = w && !w.endsWith('%') ? lengthToPx(w) : null
    if (px && px > 8) cell.setAttribute('colwidth', String(Math.round(px)))
    cell.removeAttribute('width')
    const bg = cell.style.backgroundColor || cell.getAttribute('bgcolor')
    if (bg && mode !== 'match' && !/^(transparent|white|#fff(fff)?)$/i.test(bg)) cell.setAttribute('data-background', bg)
  }
  // Layout tables from web pages (one cell) are just containers.
  for (const t of Array.from(body.querySelectorAll('table')) as HTMLTableElement[]) {
    if (t.rows.length === 1 && t.rows[0].cells.length === 1) { const c = t.rows[0].cells[0]; t.replaceWith(...Array.from(c.childNodes)) }
  }

  // Divs that only hold inline content act as paragraphs on web pages.
  for (const div of Array.from(body.querySelectorAll('div')) as HTMLElement[]) {
    if (div.closest('td, th, li')) continue
    const blocky = div.querySelector('p, div, h1, h2, h3, h4, h5, h6, ul, ol, table, blockquote, pre, figure, hr')
    if (!blocky) { const p = doc.createElement('p'); p.innerHTML = div.innerHTML; for (const a of Array.from(div.attributes)) if (a.name === 'style') p.setAttribute('style', a.value); div.replaceWith(p) } else unwrap(div)
  }
  body.querySelectorAll('section, article, main, header, footer, aside, center').forEach(unwrap)

  // Styles, classes and attributes.
  for (const el of Array.from(body.querySelectorAll('*')) as HTMLElement[]) {
    cleanStyle(el, mode, source)
    if (source !== 'folio') el.removeAttribute('class')
    for (const a of Array.from(el.attributes)) if (/^(lang|dir|id|aria-|role|data-(?!style|background|border|shading|keep|break|bookmark|xref|target|footnote|math|latex|number-format|checked|type|align|variant|underline|double|effect|hidden))/.test(a.name) && !(el.tagName === 'A' && a.name === 'id')) el.removeAttribute(a.name)
    // Old-style <font> tags.
    if (el.tagName === 'FONT') {
      const span = doc.createElement('span')
      const st: string[] = []
      if (mode !== 'match') {
        if (el.getAttribute('color')) st.push(`color: ${el.getAttribute('color')}`)
        if (el.getAttribute('face')) st.push(`font-family: ${el.getAttribute('face')}`)
      }
      if (st.length) span.setAttribute('style', st.join('; '))
      span.innerHTML = el.innerHTML
      el.replaceWith(span)
    }
  }
  // Bold, italic, underline, strike and super/subscript set with CSS become real tags.
  for (const span of Array.from(body.querySelectorAll('span')) as HTMLElement[]) {
    const st = span.style
    const wrap: string[] = []
    const fw = st.fontWeight
    if (fw && (/bold/.test(fw) || +fw >= 600)) { wrap.push('strong'); st.removeProperty('font-weight') }
    if (st.fontStyle === 'italic') { wrap.push('em'); st.removeProperty('font-style') }
    const deco = `${st.textDecorationLine || ''} ${st.textDecoration || ''}`
    if (/underline/.test(deco) && !span.closest('a')) wrap.push('u')
    if (/line-through/.test(deco)) wrap.push('s')
    if (/underline|line-through/.test(deco) && !st.textDecorationStyle && !st.textDecorationColor) { st.removeProperty('text-decoration'); st.removeProperty('text-decoration-line') }
    if (/super/.test(st.verticalAlign)) { wrap.push('sup'); st.removeProperty('vertical-align') } else if (/sub/.test(st.verticalAlign)) { wrap.push('sub'); st.removeProperty('vertical-align') }
    if (/underline/.test(deco) && span.closest('a')) { st.removeProperty('text-decoration'); st.removeProperty('text-decoration-line') }
    if (span.closest('a') && /^(rgb\(17, 85, 204\)|#1155cc|rgb\(5, 99, 193\)|#0563c1|blue)$/i.test(st.color)) st.removeProperty('color')
    for (const tag of wrap) { const w = doc.createElement(tag); w.append(...Array.from(span.childNodes)); span.appendChild(w) }
    if (!span.getAttribute('style')?.trim()) span.removeAttribute('style')
  }
  // Highlighted text (a background colour on a run of text) becomes a real highlight.
  for (const span of Array.from(body.querySelectorAll('span')) as HTMLElement[]) {
    const bg = span.style.backgroundColor
    if (!bg || mode === 'match') continue
    span.style.removeProperty('background-color')
    const mark = doc.createElement('mark')
    mark.setAttribute('data-color', bg)
    mark.style.backgroundColor = bg
    mark.append(...Array.from(span.childNodes))
    span.appendChild(mark)
    if (!span.getAttribute('style')) span.removeAttribute('style')
  }
  // Spans with nothing left to say.
  for (const span of Array.from(body.querySelectorAll('span')) as HTMLElement[]) if (!span.attributes.length) unwrap(span)
  // Empty headings or paragraphs made only of non-breaking spaces become plain empty paragraphs.
  for (const p of Array.from(body.querySelectorAll('p')) as HTMLElement[]) if (!p.textContent?.replace(/ /g, '').trim() && !p.querySelector('img, br, math, [data-math]')) p.innerHTML = ''

  const tidied = tidyHtml(body.innerHTML)
  return { html: tidied.html, source, fixes: tidied.fixes }
}

/** Pictures pasted with a local or web address are copied into the document so they keep working offline. */
export async function embedImages(urls: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  await Promise.all(urls.map(async (u) => {
    try {
      const res = await fetch(u)
      if (!res.ok) return
      const blob = await res.blob()
      if (!blob.type.startsWith('image/') || blob.size > 25 * 1024 * 1024) return
      const data = await new Promise<string>((ok, fail) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = fail; r.readAsDataURL(blob) })
      out.set(u, data)
    } catch { /* leave it as a link */ }
  }))
  return out
}

;(window as unknown as { __folioNormalize?: unknown }).__folioNormalize = normalizePastedHtml
