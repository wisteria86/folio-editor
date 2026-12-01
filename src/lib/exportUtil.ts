import { TABLE_STYLES } from './blocks'
// Helpers shared by the ODT and RTF writers.
import type { JSONContent } from '@tiptap/react'

/** Any CSS colour we produce → 'rrggbb' (no #), or undefined. */
export const hex6 = (c?: string | null) => {
  if (!c) return undefined
  const m = /^#?([0-9a-f]{6})$/i.exec(c.trim()) || /^#?([0-9a-f]{3})$/i.exec(c.trim())
  if (m) return (m[1].length === 3 ? m[1].split('').map((x) => x + x).join('') : m[1]).toLowerCase()
  const rgb = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c)
  return rgb ? rgb.slice(1, 4).map((n) => (+n).toString(16).padStart(2, '0')).join('') : undefined
}

/** '12pt' | '16px' → points */
export const sizePt = (size?: string | null) => {
  if (!size) return undefined
  const n = parseFloat(size)
  if (!n) return undefined
  return Math.round((size.endsWith('px') ? n * 0.75 : n) * 2) / 2
}

export const firstFont = (f?: string | null) => (f ? f.split(',')[0].replace(/["']/g, '').trim() : undefined)

export const textOf = (n: JSONContent): string => n.text || (n.content || []).map(textOf).join('')

export interface GridCell { cell: JSONContent; r: number; c: number; rs: number; cs: number }
export type GridSlot = { origin: GridCell } | { coveredBy: GridCell }

/** Lay a table out on a grid so merged cells can be written as covered slots. */
export function tableGrid(table: JSONContent) {
  const rows = table.content || []
  const slots: GridSlot[][] = rows.map(() => [])
  rows.forEach((row, r) => {
    let c = 0
    for (const cell of row.content || []) {
      while (slots[r][c]) c++
      const g: GridCell = { cell, r, c, rs: Math.max(1, cell.attrs?.rowspan || 1), cs: Math.max(1, cell.attrs?.colspan || 1) }
      for (let dr = 0; dr < g.rs && r + dr < rows.length; dr++)
        for (let dc = 0; dc < g.cs; dc++) slots[r + dr][c + dc] = dr === 0 && dc === 0 ? { origin: g } : { coveredBy: g }
      c += g.cs
    }
  })
  const ncols = Math.max(1, ...slots.map((s) => s.length))
  // Fill holes (ragged rows) with empty cells so every row is ncols wide.
  slots.forEach((s, r) => {
    for (let c = 0; c < ncols; c++) {
      if (!s[c]) s[c] = { origin: { cell: { type: 'tableCell', content: [{ type: 'paragraph' }] }, r, c, rs: 1, cs: 1 } }
    }
  })
  // Column widths in px where the editor knows them.
  const widths: (number | undefined)[] = Array(ncols).fill(undefined)
  for (const s of slots) for (const slot of s) {
    if ('origin' in slot && slot.origin.cs === 1 && slot.origin.cell.attrs?.colwidth?.[0]) widths[slot.origin.c] ??= slot.origin.cell.attrs.colwidth[0]
  }
  return { slots, ncols, widths }
}

const ROMAN: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]
export function listNumber(n: number, type: string) {
  if (type === 'a' || type === 'A') {
    let s = ''
    for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(97 + ((x - 1) % 26)) + s
    return type === 'A' ? s.toUpperCase() : s
  }
  if (type === 'i' || type === 'I') {
    let s = ''
    let x = n
    for (const [v, r] of ROMAN) while (x >= v) { s += r; x -= v }
    return type === 'I' ? s.toUpperCase() : s
  }
  return String(n)
}

export const BULLETS: Record<string, string[]> = { disc: ['•', '◦', '▪'], circle: ['◦', '▪', '•'], square: ['▪', '•', '◦'] }
export const NUMBER_CYCLE = ['1', 'a', 'i']

/** Read the pixel size of an image (data URL or remote) through the browser. */
export async function imageSize(src: string) {
  const img = new Image()
  img.src = src
  try { await img.decode() } catch { return null }
  return { w: img.naturalWidth || 400, h: img.naturalHeight || 300 }
}

export function bytesToBase64(bytes: Uint8Array) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/** Cell fill from a table's style (header colour, banded rows), as 6-digit hex. */
export function styleFill(table: { attrs?: Record<string, unknown> }, header: boolean, bodyRow: number): string | undefined {
  const ts = TABLE_STYLE_FILLS[(table.attrs?.tableStyle as string) || '']
  if (header) return ts ? ts.header : 'f2f2f2'
  if (ts?.band && table.attrs?.banded && bodyRow % 2 === 1) return ts.band
  return undefined
}
const TABLE_STYLE_FILLS: Record<string, { header: string; band?: string }> = Object.fromEntries(
  TABLE_STYLES.map((t) => [t.id, { header: t.header.slice(1), band: t.band?.slice(1) }]),
)
