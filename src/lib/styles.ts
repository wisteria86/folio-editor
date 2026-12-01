// Named styles, as in Word's Styles gallery. Built-in styles (Normal, Title, Headings…)
// can be changed, and people can create their own from any formatting. A document
// carries the styles it uses; "My styles" are also kept on this computer so they can
// be reused in every document.

export interface StyleDef {
  id: string
  name: string
  /** what the style applies to: plain paragraphs or a heading level */
  block: 'paragraph' | 'h1' | 'h2' | 'h3' | 'h4'
  builtIn?: boolean
  font?: string
  size?: number // pt
  color?: string
  bold?: boolean
  italic?: boolean
  underline?: boolean
  allCaps?: boolean
  smallCaps?: boolean
  letterSpacing?: number // pt
  highlight?: string
  align?: 'left' | 'center' | 'right' | 'justify'
  spaceBefore?: number // pt
  spaceAfter?: number // pt
  lineHeight?: number
  indent?: number // cm
  firstLine?: number // cm
  shading?: string
  border?: 'box' | 'top' | 'bottom' | 'left' | 'topbottom'
  borderColor?: string
}

export type StyleSheet = Record<string, StyleDef>

export const BUILT_IN_STYLES: StyleDef[] = [
  { id: 'normal', name: 'Normal', block: 'paragraph', builtIn: true },
  { id: 'title', name: 'Title', block: 'paragraph', builtIn: true, size: 28, spaceAfter: 4, lineHeight: 1.1, font: '"Calibri Light", Calibri, Carlito, sans-serif', letterSpacing: -0.5 },
  { id: 'subtitle', name: 'Subtitle', block: 'paragraph', builtIn: true, size: 14, color: '#595959', spaceAfter: 12, letterSpacing: 0.5 },
  { id: 'h1', name: 'Heading 1', block: 'h1', builtIn: true },
  { id: 'h2', name: 'Heading 2', block: 'h2', builtIn: true },
  { id: 'h3', name: 'Heading 3', block: 'h3', builtIn: true },
  { id: 'h4', name: 'Heading 4', block: 'h4', builtIn: true },
  { id: 'quote', name: 'Quote', block: 'paragraph', builtIn: true, italic: true, color: '#404040', align: 'center', indent: 1.5, spaceBefore: 10, spaceAfter: 10 },
  { id: 'intense-quote', name: 'Intense Quote', block: 'paragraph', builtIn: true, italic: true, color: '#1f5fbf', align: 'center', indent: 1.5, border: 'topbottom', borderColor: '#1f5fbf', spaceBefore: 14, spaceAfter: 14 },
  { id: 'emphasis-note', name: 'Note', block: 'paragraph', builtIn: true, shading: '#eef3fc', border: 'left', borderColor: '#2f6fde', size: 10 },
  { id: 'caption', name: 'Caption', block: 'paragraph', builtIn: true, italic: true, size: 9, color: '#44546a', spaceAfter: 10 },
  { id: 'no-spacing', name: 'No Spacing', block: 'paragraph', builtIn: true, spaceBefore: 0, spaceAfter: 0, lineHeight: 1 },
]

const MY_STYLES_KEY = 'folio-my-styles'

export function loadMyStyles(): StyleDef[] {
  try { return JSON.parse(localStorage.getItem(MY_STYLES_KEY) || '[]') } catch { return [] }
}
export function saveMyStyles(list: StyleDef[]) {
  localStorage.setItem(MY_STYLES_KEY, JSON.stringify(list))
}

/** Built-ins (with this document's changes) followed by custom styles. */
export function allStyles(doc: StyleSheet): StyleDef[] {
  const seen = new Set<string>()
  const out: StyleDef[] = []
  for (const s of BUILT_IN_STYLES) { out.push(doc[s.id] ? { ...s, ...doc[s.id], builtIn: true } : s); seen.add(s.id) }
  for (const s of Object.values(doc)) if (!seen.has(s.id)) { out.push(s); seen.add(s.id) }
  for (const s of loadMyStyles()) if (!seen.has(s.id)) { out.push(s); seen.add(s.id) }
  return out
}

export function findStyle(doc: StyleSheet, id: string | null | undefined): StyleDef | undefined {
  if (!id) return undefined
  return allStyles(doc).find((s) => s.id === id)
}

/** CSS declarations for a style. */
export function styleCss(s: StyleDef): string {
  const d: string[] = []
  if (s.font) d.push(`font-family: ${s.font}`)
  if (s.size) d.push(`font-size: ${s.size}pt`)
  if (s.color) d.push(`color: ${s.color}`)
  if (s.bold != null) d.push(`font-weight: ${s.bold ? 700 : 400}`)
  if (s.italic != null) d.push(`font-style: ${s.italic ? 'italic' : 'normal'}`)
  if (s.underline) d.push('text-decoration: underline')
  if (s.allCaps) d.push('text-transform: uppercase')
  if (s.smallCaps) d.push('font-variant: small-caps')
  if (s.letterSpacing) d.push(`letter-spacing: ${s.letterSpacing}pt`)
  if (s.highlight) d.push(`background-color: ${s.highlight}`)
  if (s.align) d.push(`text-align: ${s.align}`)
  if (s.spaceBefore != null) d.push(`margin-top: ${s.spaceBefore}pt`)
  if (s.spaceAfter != null) d.push(`margin-bottom: ${s.spaceAfter}pt`)
  if (s.lineHeight) d.push(`line-height: ${s.lineHeight}`)
  if (s.indent) d.push(`margin-left: ${s.indent}cm; margin-right: ${s.block === 'paragraph' && s.align === 'center' ? s.indent + 'cm' : '0'}`)
  if (s.firstLine) d.push(`text-indent: ${s.firstLine}cm`)
  if (s.shading) d.push(`background-color: ${s.shading}; padding: 4pt 6pt`)
  if (s.border) {
    const line = `1px solid ${s.borderColor || '#7f7f7f'}`
    const sides = s.border === 'box' ? ['top', 'right', 'bottom', 'left'] : s.border === 'topbottom' ? ['top', 'bottom'] : [s.border]
    d.push(...sides.map((x) => `border-${x}: ${s.border === 'left' ? `3px solid ${s.borderColor || '#7f7f7f'}` : line}`), 'padding: 4pt 8pt')
  }
  return d.join('; ')
}

/** A stylesheet for the editor and for exported web pages. Direct formatting still wins. */
export function stylesheetCss(doc: StyleSheet, scope = '.doc'): string {
  const rules: string[] = []
  for (const s of allStyles(doc)) {
    const css = styleCss(s)
    if (!css) continue
    if (s.id === 'normal') rules.push(`${scope} p:not([data-style]), ${scope} li p { ${css} }`)
    else if (/^h[1-4]$/.test(s.id)) rules.push(`${scope} ${s.id}:not([data-style]) { ${css} }`)
    else rules.push(`${scope} [data-style="${s.id}"] { ${css} }`)
  }
  return rules.join('\n')
}

export const newStyleId = (name: string) => `u-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'style'}-${Math.random().toString(36).slice(2, 6)}`
