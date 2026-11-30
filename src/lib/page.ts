export type HFAlign = 'left' | 'center' | 'right'

export interface HeaderFooter {
  text: string // may contain {page}, {pages}, {title}, {date}
  align: HFAlign
}

export interface PageSetup {
  size: 'A4' | 'Letter' | 'Legal'
  landscape: boolean
  marginCm: number
  header: HeaderFooter
  footer: HeaderFooter
  /** Hide header and footer on the first page (cover pages). */
  differentFirst: boolean
}

export const DEFAULT_PAGE: PageSetup = {
  size: 'A4',
  landscape: false,
  marginCm: 2.5,
  header: { text: '', align: 'right' },
  footer: { text: '', align: 'center' },
  differentFirst: false,
}

// Physical sizes in millimetres
export const PAGE_MM: Record<PageSetup['size'], { w: number; h: number }> = {
  A4: { w: 210, h: 297 },
  Letter: { w: 215.9, h: 279.4 },
  Legal: { w: 215.9, h: 355.6 },
}

export function pageDims(p: PageSetup) {
  const s = PAGE_MM[p.size]
  return p.landscape ? { w: s.h, h: s.w } : s
}

export const MM_TO_PX = 96 / 25.4

export function normalizePage(p: Partial<PageSetup> | undefined): PageSetup {
  return {
    ...DEFAULT_PAGE,
    ...p,
    header: { ...DEFAULT_PAGE.header, ...p?.header },
    footer: { ...DEFAULT_PAGE.footer, ...p?.footer },
  }
}

/** Fill header/footer tokens for on-screen display. */
export function fillTokens(text: string, page: number, pages: number, title: string) {
  return text
    .replace(/\{page\}/g, String(page))
    .replace(/\{pages\}/g, String(pages))
    .replace(/\{title\}/g, title)
    .replace(/\{date\}/g, new Date().toLocaleDateString())
}

/** CSS `content:` value for @page margin boxes, so print and PDF get real page numbers. */
export function tokensToCssContent(text: string, title: string) {
  const parts: string[] = []
  const re = /\{(page|pages|title|date)\}/g
  let last = 0
  let m: RegExpExecArray | null
  const str = (s: string) => (s ? `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"` : '')
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(str(text.slice(last, m.index)))
    if (m[1] === 'page') parts.push('counter(page)')
    else if (m[1] === 'pages') parts.push('counter(pages)')
    else if (m[1] === 'title') parts.push(str(title))
    else parts.push(str(new Date().toLocaleDateString()))
    last = m.index + m[0].length
  }
  if (last < text.length) parts.push(str(text.slice(last)))
  return parts.filter(Boolean).join(' ') || '""'
}
