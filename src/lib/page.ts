export interface PageSetup {
  size: 'A4' | 'Letter'
  landscape: boolean
  marginCm: number
}

export const DEFAULT_PAGE: PageSetup = { size: 'A4', landscape: false, marginCm: 2.5 }

// Physical sizes in millimetres
export const PAGE_MM: Record<PageSetup['size'], { w: number; h: number }> = {
  A4: { w: 210, h: 297 },
  Letter: { w: 215.9, h: 279.4 },
}

export function pageDims(p: PageSetup) {
  const s = PAGE_MM[p.size]
  return p.landscape ? { w: s.h, h: s.w } : s
}

export const MM_TO_PX = 96 / 25.4
