export type HFAlign = 'left' | 'center' | 'right'

export interface HeaderFooter {
  text: string // may contain {page}, {pages}, {title}, {date}
  align: HFAlign
}

export type PaperSize = 'A4' | 'Letter' | 'Legal' | 'A3' | 'A5' | 'B5' | 'Executive' | 'Tabloid' | 'Custom'

export interface Margins { top: number; right: number; bottom: number; left: number } // cm

export interface Watermark { text: string; color: string; opacity: number; diagonal: boolean }
export interface PageBorder { style: 'solid' | 'double' | 'dashed' | 'dotted'; color: string; width: number } // width in pt

export interface PageSetup {
  size: PaperSize
  /** for size "Custom", in mm */
  customSize?: { w: number; h: number }
  landscape: boolean
  /** all four margins when `margins` isn't set */
  marginCm: number
  margins?: Margins
  pageColor?: string | null
  watermark?: Watermark | null
  pageBorder?: PageBorder | null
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
export const PAGE_MM: Record<Exclude<PaperSize, 'Custom'>, { w: number; h: number }> = {
  A4: { w: 210, h: 297 },
  Letter: { w: 215.9, h: 279.4 },
  Legal: { w: 215.9, h: 355.6 },
  A3: { w: 297, h: 420 },
  A5: { w: 148, h: 210 },
  B5: { w: 176, h: 250 },
  Executive: { w: 184.2, h: 266.7 },
  Tabloid: { w: 279.4, h: 431.8 },
}

export function pageDims(p: PageSetup) {
  const s = p.size === 'Custom' ? (p.customSize || PAGE_MM.A4) : PAGE_MM[p.size] || PAGE_MM.A4
  return p.landscape ? { w: s.h, h: s.w } : s
}

/** The four margins in cm. */
export function marginsOf(p: PageSetup): Margins {
  return p.margins || { top: p.marginCm, right: p.marginCm, bottom: p.marginCm, left: p.marginCm }
}

export const MARGIN_PRESETS: { name: string; m: Margins }[] = [
  { name: 'Normal', m: { top: 2.54, right: 2.54, bottom: 2.54, left: 2.54 } },
  { name: 'Narrow', m: { top: 1.27, right: 1.27, bottom: 1.27, left: 1.27 } },
  { name: 'Moderate', m: { top: 2.54, right: 1.91, bottom: 2.54, left: 1.91 } },
  { name: 'Wide', m: { top: 2.54, right: 5.08, bottom: 2.54, left: 5.08 } },
  { name: 'Office 2003', m: { top: 2.54, right: 3.18, bottom: 2.54, left: 3.18 } },
]

/** Guess the paper name from a size in mm (portrait or landscape). */
export function paperFromMm(w: number, h: number): { size: PaperSize; landscape: boolean; customSize?: { w: number; h: number } } {
  const landscape = w > h
  const [a, b] = landscape ? [h, w] : [w, h]
  for (const [name, d] of Object.entries(PAGE_MM)) if (Math.abs(d.w - a) < 2 && Math.abs(d.h - b) < 2) return { size: name as PaperSize, landscape }
  return { size: 'Custom', landscape: false, customSize: { w: Math.round(w * 10) / 10, h: Math.round(h * 10) / 10 } }
}

export const MM_TO_PX = 96 / 25.4

export function normalizePage(p: Partial<PageSetup> | undefined): PageSetup {
  const out: PageSetup = {
    ...DEFAULT_PAGE,
    ...p,
    header: { ...DEFAULT_PAGE.header, ...p?.header },
    footer: { ...DEFAULT_PAGE.footer, ...p?.footer },
  }
  // Margins that leave too little room for text (a bad file, a typo) would make
  // every page overflow forever; keep at least 4 cm of text width and height.
  const d = pageDims(out)
  const m = marginsOf(out)
  const fit = (a: number, b: number, total: number) => {
    a = Number.isFinite(a) ? Math.max(0, a) : 2.5
    b = Number.isFinite(b) ? Math.max(0, b) : 2.5
    const room = total / 10 - 4
    if (a + b <= room) return [a, b]
    const k = Math.max(0, room) / (a + b)
    return [Math.round(a * k * 100) / 100, Math.round(b * k * 100) / 100]
  }
  const [left, right] = fit(m.left, m.right, d.w)
  const [top, bottom] = fit(m.top, m.bottom, d.h)
  if (out.margins || left !== m.left || right !== m.right || top !== m.top || bottom !== m.bottom) out.margins = { top, right, bottom, left }
  return out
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
