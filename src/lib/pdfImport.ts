// Opens a PDF as an editable document, the way Word does: text is reflowed into
// paragraphs, headings, lists, bold and italic; pictures come along; repeated
// headers, footers and page numbers are dropped. Scanned PDFs come in as page images.
import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { TextItem } from 'pdfjs-dist/types/src/display/api'
import { paperFromMm, type PageSetup } from './page'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

const PT_TO_MM = 25.4 / 72

interface Run { text: string; x: number; w: number; size: number; bold: boolean; italic: boolean; mono: boolean }
interface Line { y: number; x: number; right: number; size: number; runs: Run[]; page: number }
interface Img { y: number; src: string; w: number; h: number; page: number; x: number }
type Item = { kind: 'line'; line: Line } | { kind: 'img'; img: Img }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const BULLET = /^\s*([•◦▪▫●○■□‣⁃∙·–\-*➤▶►✓✔→]|\(?\d{1,3}[.)]|\(?[a-z][.)]|\(?[ivx]{1,4}[.)])\s+/i

function fontFlags(name: string, family: string) {
  const n = `${name} ${family}`.toLowerCase()
  return {
    bold: /bold|black|heavy|semibold|demi|[-,]bd\b|w[6-9]00/.test(n),
    italic: /italic|oblique|[-,]it\b|[-,]i\b/.test(n),
    mono: /mono|courier|consol|menlo|code/.test(n),
  }
}

/** The CSS family to use for a PDF font, so Folio's text looks like the original. */
function familyOf(name: string): string | null {
  const base = name.replace(/^[A-Z]{6}\+/, '').replace(/[-,](Bold|Italic|Oblique|BoldItalic|Regular|Roman|Medium|Light|Semibold|MT|PS).*$/i, '').replace(/MT$|PS$|PSMT$/, '')
  if (!base || /^g_d|^f\d|^T\d/.test(base)) return null
  return base.replace(/([a-z])([A-Z])/g, '$1 $2')
}

async function imageToDataUrl(obj: { bitmap?: ImageBitmap; data?: Uint8ClampedArray; width: number; height: number; kind?: number }): Promise<string | null> {
  try {
    const c = document.createElement('canvas')
    c.width = obj.width; c.height = obj.height
    const ctx = c.getContext('2d')!
    if (obj.bitmap) ctx.drawImage(obj.bitmap, 0, 0)
    else if (obj.data) {
      const px = obj.width * obj.height
      const rgba = new Uint8ClampedArray(px * 4)
      const src = obj.data
      const per = src.length / px // 1 = grey, 3 = RGB, 4 = RGBA
      for (let i = 0; i < px; i++) {
        if (per >= 4) { rgba.set(src.subarray(i * 4, i * 4 + 4), i * 4); continue }
        if (per === 3) { rgba[i * 4] = src[i * 3]; rgba[i * 4 + 1] = src[i * 3 + 1]; rgba[i * 4 + 2] = src[i * 3 + 2] }
        else { rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = src[i] }
        rgba[i * 4 + 3] = 255
      }
      ctx.putImageData(new ImageData(rgba, obj.width, obj.height), 0, 0)
    } else return null
    return c.toDataURL(obj.width * obj.height > 250_000 ? 'image/jpeg' : 'image/png', 0.9)
  } catch { return null }
}

const mul = (m: number[], n: number[]) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
]

async function pageImages(page: pdfjs.PDFPageProxy, pageNo: number): Promise<Img[]> {
  const ops = await page.getOperatorList()
  const out: Img[] = []
  const stack: number[][] = []
  let ctm = [1, 0, 0, 1, 0, 0]
  const O = pdfjs.OPS
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i]
    const args = ops.argsArray[i]
    if (fn === O.save) stack.push(ctm)
    else if (fn === O.restore) ctm = stack.pop() || [1, 0, 0, 1, 0, 0]
    else if (fn === O.transform) ctm = mul(ctm, args as number[])
    else if (fn === O.paintImageXObject || fn === O.paintInlineImageXObject) {
      const w = Math.hypot(ctm[0], ctm[1])
      const h = Math.hypot(ctm[2], ctm[3])
      if (w < 30 || h < 30 || out.length > 40) continue // rules, bullets and specks
      let obj = args[0] as unknown
      if (typeof obj === 'string') {
        const id = obj
        obj = await new Promise((resolve) => {
          const store = id.startsWith('g_') ? page.commonObjs : page.objs
          try { store.get(id, resolve) } catch { resolve(null) }
          setTimeout(() => resolve(null), 3000)
        })
      }
      if (!obj) continue
      const src = await imageToDataUrl(obj as never)
      if (src) out.push({ y: ctm[5] + h, x: ctm[4], src, w, h, page: pageNo })
    }
  }
  return out
}

export async function importPdf(bytes: Uint8Array): Promise<{ html: string; page: Partial<PageSetup>; warnings: string[] }> {
  const pdf = await pdfjs.getDocument({ data: bytes.slice(), disableFontFace: true, verbosity: 0 }).promise
  const warnings: string[] = []
  const first = await pdf.getPage(1)
  const vp = first.getViewport({ scale: 1 })
  const pageSetup: Partial<PageSetup> = { ...paperFromMm(vp.width * PT_TO_MM, vp.height * PT_TO_MM) }

  const pages: Item[][] = []
  const fonts = new Map<string, number>()
  let leftMin = Infinity
  let rightMax = 0
  let textChars = 0
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = p === 1 ? first : await pdf.getPage(p)
    const imgs = await pageImages(page, p).catch(() => [] as Img[])
    const tc = await page.getTextContent()
    // Group text pieces into lines by baseline.
    const pieces = (tc.items as TextItem[]).filter((t) => 'str' in t && (t.str.trim() || t.str === ' '))
    const lines: Line[] = []
    for (const t of pieces) {
      const [a, b, , d, x, y] = t.transform
      if (Math.abs(b) > Math.abs(a) * 0.2) continue // rotated text, e.g. margin notes
      const size = Math.round(Math.abs(d || a) * 2) / 2 || 10
      const style = tc.styles[t.fontName]
      let realName = ''
      try { realName = (page.commonObjs.get(t.fontName) as { name?: string })?.name || '' } catch { /* not loaded */ }
      const f = fontFlags(realName, realName ? '' : style?.fontFamily || '')
      if (realName) { const fam = familyOf(realName); if (fam) fonts.set(fam, (fonts.get(fam) || 0) + t.str.length) }
      const run: Run = { text: t.str, x, w: t.width, size, ...f }
      let line = lines.find((l) => Math.abs(l.y - y) < Math.max(2, size * 0.35))
      if (!line) { line = { y, x, right: x + t.width, size, runs: [], page: p }; lines.push(line) }
      line.runs.push(run)
      line.size = Math.max(line.size, size)
      textChars += t.str.trim().length
    }
    for (const l of lines) {
      l.runs.sort((r1, r2) => r1.x - r2.x)
      l.x = l.runs[0].x
      const solid = l.runs.filter((r) => r.text.trim())
      // Bullets are often drawn larger than the text; size the line by its words.
      const words = solid.filter((r) => !/^\s*[•◦▪▫●○■□‣⁃∙·–\-*➤▶►✓✔→]\s*$/.test(r.text))
      if (words.length) l.size = Math.max(...words.map((r) => r.size))
      l.right = solid.length ? Math.max(...solid.map((r) => r.x + r.w)) : l.x
      if (l.runs.some((r) => r.text.trim())) { leftMin = Math.min(leftMin, l.x); rightMax = Math.max(rightMax, l.right) }
    }
    const items: Item[] = [
      ...lines.filter((l) => l.runs.some((r) => r.text.trim())).map((line) => ({ kind: 'line' as const, line })),
      ...imgs.map((img) => ({ kind: 'img' as const, img })),
    ]
    items.sort((i1, i2) => (i1.kind === 'line' ? i1.line.y : i1.img.y) > (i2.kind === 'line' ? i2.line.y : i2.img.y) ? -1 : 1)
    pages.push(items)
    if (pages.length >= 400) { warnings.push('Only the first 400 pages were opened.'); break }
  }

  // Scanned PDFs have no text: bring the pages in as pictures so nothing is lost.
  if (textChars < 20 * pages.length) {
    const parts: string[] = []
    for (let p = 1; p <= Math.min(pdf.numPages, 60); p++) {
      const page = await pdf.getPage(p)
      const v = page.getViewport({ scale: 1.6 })
      const c = document.createElement('canvas')
      c.width = v.width; c.height = v.height
      await page.render({ canvas: c, canvasContext: c.getContext('2d')!, viewport: v }).promise
      parts.push(`<img data-align="center" src="${c.toDataURL("image/jpeg", 0.85)}" alt="Page ${p}" width="${Math.round(v.width / 1.6 * 0.96)}">`)
    }
    warnings.push('This PDF is made of scanned pictures, so its text can’t be edited. Each page came in as a picture you can write around.')
    return { html: parts.join('<div data-page-break></div>'), page: { ...pageSetup, marginCm: 1 }, warnings }
  }

  // Drop running headers, footers and page numbers: lines that repeat at the same height on many pages.
  const key = (l: Line) => `${Math.round(l.y / 4)}|${l.runs.map((r) => r.text).join('').replace(/\d+/g, '#').trim()}`
  const counts = new Map<string, number>()
  for (const items of pages) for (const k of new Set(items.flatMap((i) => (i.kind === 'line' ? [key(i.line)] : [])))) counts.set(k, (counts.get(k) || 0) + 1)
  const repeated = (l: Line) => {
    const txt = l.runs.map((r) => r.text).join('').trim()
    const nearEdge = l.y < vp.height * 0.1 || l.y > vp.height * 0.9
    if (!nearEdge) return false
    if (pages.length >= 2 && (counts.get(key(l)) || 0) >= Math.max(2, pages.length * 0.5)) return true
    return /^(page\s*)?\d{1,4}(\s*(of|\/)\s*\d{1,4})?$/i.test(txt) || /^[-–]\s*\d{1,4}\s*[-–]$/.test(txt)
  }

  // Body text size: the size most characters use.
  const sizes = new Map<number, number>()
  for (const items of pages) for (const i of items) if (i.kind === 'line') for (const r of i.line.runs) sizes.set(r.size, (sizes.get(r.size) || 0) + r.text.length)
  const body = [...sizes.entries()].sort((s1, s2) => s2[1] - s1[1])[0]?.[0] || 11
  const width = rightMax - leftMin
  if (leftMin < Infinity) {
    // Margins in cm. Short documents don't reach the right edge, so mirror the left margin.
    const cm = (pt: number) => Math.min(5, Math.max(1, Math.round(pt * PT_TO_MM) / 10))
    const left = cm(leftMin)
    const right = Math.min(cm(vp.width - rightMax), left)
    pageSetup.margins = { top: 2, bottom: 2, left, right }
  }

  const lineHtml = (l: Line) => {
    let html = ''
    let prevEnd = -1
    let open = ''
    const close = () => { html += open === 'b' ? '</strong>' : open === 'i' ? '</em>' : open === 'bi' ? '</em></strong>' : open === 'm' ? '</code>' : ''; open = '' }
    for (const r of l.runs) {
      let t = r.text
      if (prevEnd >= 0 && r.x - prevEnd > r.size * 0.18 && !/\s$/.test(html) && !/^\s/.test(t)) t = ' ' + t
      if (r.text.trim()) prevEnd = r.x + r.w
      const want = !r.text.trim() ? open : r.mono ? 'm' : r.bold && r.italic ? 'bi' : r.bold ? 'b' : r.italic ? 'i' : ''
      if (want !== open) { close(); html += want === 'b' ? '<strong>' : want === 'i' ? '<em>' : want === 'bi' ? '<strong><em>' : want === 'm' ? '<code>' : ''; open = want }
      html += esc(t)
    }
    close()
    return html.replace(/\s+/g, ' ').replace(/<\/(strong|em|code)>(\s*)<\1>/g, '$2').replace(/ (<\/(strong|em|code)>)/g, '$1 ')
  }
  const plain = (l: Line) => l.runs.map((r) => r.text).join('').trim()
  const allBold = (l: Line) => l.runs.filter((r) => r.text.trim()).every((r) => r.bold)

  // Build blocks.
  type Block = { tag: string; html: string; align?: string; size: number; lastLine?: Line; list?: 'ul' | 'ol'; indent?: boolean }
  const blocks: Block[] = []
  let cur: Block | null = null
  let prev: Line | null = null
  const headingTag = (l: Line) => {
    const words = plain(l).split(/\s+/).length
    if (l.size >= body * 1.6) return 'h1'
    if (l.size >= body * 1.3) return 'h2'
    if (l.size >= body * 1.12) return 'h3'
    if (allBold(l) && words <= 12 && !/[.,;:]$/.test(plain(l))) return 'h4?'
    return 'p'
  }
  // Lines split into cells where there's a wide gap between words.
  const cellsOf = (l: Line) => {
    const cells: { x: number; runs: Run[] }[] = []
    let end = -Infinity
    for (const r of l.runs) {
      if (!r.text.trim()) { if (cells.length) cells[cells.length - 1].runs.push(r); continue } // spaces can be stretched across a whole cell
      if (!cells.length || r.x - end > Math.max(r.size * 1.4, 9)) cells.push({ x: r.x, runs: [] })
      cells[cells.length - 1].runs.push(r)
      end = Math.max(end, r.x + r.w)
    }
    return cells
  }
  const tableRows = new Map<Line, Line[]>() // first line of a table -> its rows
  const inTable = new Set<Line>()
  for (const items of pages) {
    const lines = items.flatMap((i) => (i.kind === 'line' && !repeated(i.line) ? [i.line] : []))
    for (let i = 0; i < lines.length; i++) {
      if (cellsOf(lines[i]).length < 2) continue
      const group = [lines[i]]
      for (let j = i + 1; j < lines.length; j++) {
        const gap = lines[j - 1].y - lines[j].y
        if (gap > lines[j].size * 3.2) break
        const c = cellsOf(lines[j])
        if (c.length < 2) {
          // A wrapped cell: one short piece sitting under a column, not at the left edge.
          if (c.length === 1 && c[0].x - leftMin > body * 4 && gap < lines[j].size * 1.6) { group.push(lines[j]); continue }
          break
        }
        group.push(lines[j])
      }
      const multi = group.filter((l) => cellsOf(l).length >= 2)
      if (multi.length >= 2) {
        tableRows.set(group[0], group)
        group.forEach((l) => inTable.add(l))
        i += group.length - 1
      }
    }
  }
  const tableHtml = (rows: Line[]) => {
    const xs: number[] = []
    for (const l of rows) for (const c of cellsOf(l)) if (!xs.some((x) => Math.abs(x - c.x) < 14)) xs.push(c.x)
    xs.sort((a, b) => a - b)
    const col = (x: number) => { let k = 0; xs.forEach((cx, i) => { if (x >= cx - 14) k = i }); return k }
    const grid: string[][] = []
    for (const l of rows) {
      const cells = cellsOf(l)
      const row: string[] = Array(xs.length).fill('')
      for (const c of cells) row[col(c.x)] += (row[col(c.x)] ? ' ' : '') + lineHtml({ ...l, runs: c.runs })
      if (cells.length === 1 && grid.length) { const last = grid[grid.length - 1]; const k = col(cells[0].x); last[k] += (last[k] ? ' ' : '') + row[k]; continue }
      grid.push(row)
    }
    const head = rows[0].runs.every((r) => r.bold || !r.text.trim())
    return `<table>${grid.map((r, i) => `<tr>${r.map((c) => (i === 0 && head ? `<th><p>${c}</p></th>` : `<td><p>${c}</p></td>`)).join('')}</tr>`).join('')}</table>`
  }

  for (const items of pages) {
    for (const it of items) {
      if (it.kind === 'line' && tableRows.has(it.line)) {
        cur = null; prev = null
        blocks.push({ tag: 'table', html: tableHtml(tableRows.get(it.line)!), size: body })
        continue
      }
      if (it.kind === 'line' && inTable.has(it.line)) continue
      if (it.kind === 'img') {
        cur = null; prev = null
        const maxW = width || 450
        const w = Math.min(it.img.w, maxW)
        blocks.push({ tag: 'img', html: `<img src="${it.img.src}" width="${Math.round(w * 96 / 72)}" alt="">`, size: body, align: Math.abs((it.img.x + it.img.w / 2) - (leftMin + width / 2)) < width * 0.08 && it.img.w < width * 0.8 ? 'center' : undefined })
        continue
      }
      const l = it.line
      if (repeated(l)) continue
      const text = plain(l)
      const tag = headingTag(l)
      const centered = width > 0 && Math.abs((l.x + l.right) / 2 - (leftMin + width / 2)) < width * 0.04 && l.x - leftMin > width * 0.12
      const bullet = tag === "p" ? BULLET.exec(text) : null
      const gap = prev && prev.page === l.page ? prev.y - l.y : null
      const lineGap = Math.max(l.size, prev?.size || 0) * 1.55
      const prevEnded = prev ? /[.!?:;"”)\]]$/.test(plain(prev)) && prev.right < leftMin + width * 0.88 : true
      const indented = l.x - leftMin > body * 0.9
      const startNew = !cur || tag !== (cur.tag === 'li' ? 'p' : cur.tag.replace(/^h4$/, 'h4?')) || !!bullet
        || (gap !== null && gap > lineGap) || (gap === null && prevEnded)
        || (cur.tag === 'p' && indented && prevEnded && !cur.list)
        || (cur.align === 'center') !== centered
        || (prev !== null && Math.abs(prev.size - l.size) > 1.2)
      // A wrapped line that ends with a hyphen joins the next word.
      if (!startNew && cur) {
        if (/[a-z]-<?\/?[a-z]*>?$/.test(cur.html) && /^[a-z]/.test(text)) cur.html = cur.html.replace(/-(<\/(strong|em)>)?$/, '$1')
        else cur.html += ' '
        cur.html += lineHtml(l)
        cur.lastLine = l
      } else {
        const list = bullet ? (/^\s*[•◦▪▫●○■□‣⁃∙·–\-*➤▶►✓✔→]/.test(bullet[0]) ? 'ul' : 'ol') : undefined
        let html = lineHtml(l)
        if (bullet) html = html.replace(/^(\s|<[^>]+>)*([•◦▪▫●○■□‣⁃∙·–\-*➤▶►✓✔→]|\(?\w{1,4}[.)])\s*/, (m) => m.replace(/[^<>]*$/, '').replace(/^\s+/, ''))
        cur = { tag: bullet ? 'li' : tag, html, size: l.size, align: centered ? 'center' : undefined, list, lastLine: l, indent: indented && !bullet }
        blocks.push(cur)
      }
      prev = l
    }
  }

  // Bold short lines become headings only when followed by normal text.
  blocks.forEach((b, i) => { if (b.tag === 'h4?') b.tag = blocks[i + 1] && blocks[i + 1].tag === 'p' && b.html.length < 140 ? 'h3' : 'p' })
  let html = ''
  let openList: string | null = null
  for (const b of blocks) {
    if (b.tag !== 'table' && b.tag !== 'img') b.html = b.html.replace(/<\/(strong|em|code)>(\s*)<\1>/g, '$2')
    if (b.tag === 'li') {
      if (openList !== b.list) { if (openList) html += `</${openList}>`; html += `<${b.list}>`; openList = b.list! }
      html += `<li><p>${b.html.trim()}</p></li>`
      continue
    }
    if (openList) { html += `</${openList}>`; openList = null }
    const style = b.align ? ` style="text-align:${b.align}"` : ''
    if (b.tag === 'img') { html += b.html.replace('<img ', `<img data-align="${b.align || 'left'}" `); continue }
    if (b.tag === 'table') { html += b.html; continue }
    const inner = b.tag.startsWith('h') ? b.html.replace(/<\/?strong>/g, '') : b.html
    html += `<${b.tag}${style}>${inner.trim()}</${b.tag}>`
  }
  if (openList) html += `</${openList}>`

  warnings.push('Opened from PDF: Folio rebuilt the text as paragraphs you can edit. Check tables and multi-column layouts, then export to PDF again when you’re done.')
  return { html, page: pageSetup, warnings }
}

;(window as unknown as { __folioPdf: typeof importPdf }).__folioPdf = importPdf
