// The presentation model: a deck of slides, each a list of positioned elements.
// Coordinates are CSS pixels at 96 dpi (1 px = 9525 EMU), so a 16:9 slide is 1280 × 720.
// Colours are '#rrggbb' or a theme colour name ('accent1', 'tx1', …) with optional
// modifiers: 'accent1/lm75/lo25' (luminance mod/offset %), '/sh50' shade, '/ti40' tint, '/a60' alpha.

export const EMU = 9525

export type Color = string

export type Fill =
  | { type: 'none' }
  | { type: 'solid'; color: Color }
  | { type: 'gradient'; stops: { pos: number; color: Color }[]; angle: number; radial?: boolean }
  | { type: 'image'; src: string; tile?: boolean }

export type Dash = 'solid' | 'dash' | 'dot' | 'dashDot' | 'lgDash'
export interface Line { color: Color; width: number; dash?: Dash; head?: 'none' | 'arrow' | 'triangle' | 'oval'; tail?: 'none' | 'arrow' | 'triangle' | 'oval' }

export interface TextProps {
  family?: string // '+mj' heading font, '+mn' body font, or a font name
  size?: number // pt
  color?: Color
  bold?: boolean
  italic?: boolean
  align?: 'left' | 'center' | 'right' | 'justify'
  anchor?: 't' | 'ctr' | 'b'
  autofit?: 'none' | 'shrink' | 'resize'
  inset?: [number, number, number, number] // px: left, top, right, bottom
  lineSpacing?: number // multiple, e.g. 1, 1.5
  wrap?: boolean
  vert?: 'horz' | 'vert' | 'vert270'
  caps?: boolean
}

export type PhType = 'title' | 'ctrTitle' | 'subTitle' | 'body' | 'pic' | 'obj'
export interface Placeholder { type: PhType; idx?: number }

export interface CustomGeom { d: string; pw: number; ph: number; xml?: string }

interface Base {
  id: string
  name?: string
  x: number; y: number; w: number; h: number
  rot?: number // degrees
  flipH?: boolean
  flipV?: boolean
  opacity?: number // 0..1
  hidden?: boolean
  link?: string
  locked?: boolean // layout/master graphics: shown, not selectable
}

export interface ShapeEl extends Base {
  type: 'shape'
  geom: string // OOXML preset name: rect, roundRect, ellipse, …
  adj?: number[] // preset adjust values (OOXML 1/100000 units)
  custom?: CustomGeom
  fill: Fill
  line: Line | null
  shadow?: boolean
  html: string // rich text, '' when empty
  text: TextProps
  ph?: Placeholder
  txBox?: boolean
  connector?: boolean
}

export interface ImageEl extends Base {
  type: 'image'
  src: string // data URL
  crop?: { l: number; t: number; r: number; b: number } // fractions cut from each side
  line: Line | null
  geom?: string
  shadow?: boolean
  alt?: string
  ph?: Placeholder
  /** Picture colour effects from PowerPoint. */
  gray?: boolean
  bright?: number // -1..1
  contrast?: number // -1..1
}

export interface Cell { html: string; fill?: Color | null; colSpan?: number; rowSpan?: number; merged?: boolean; anchor?: 't' | 'ctr' | 'b' }
export interface TableData {
  cols: number[]
  rows: { h: number; cells: Cell[] }[]
  header: boolean
  banded: boolean
  firstCol: boolean
  lastRow?: boolean
  accent: Color
  look: 'medium' | 'light' | 'grid' | 'plain'
  text: TextProps
  borderColor?: Color
}
export interface TableEl extends Base { type: 'table'; table: TableData }

export type ChartKind = 'column' | 'bar' | 'line' | 'pie' | 'doughnut' | 'area' | 'scatter'
export interface ChartData {
  kind: ChartKind
  grouping: 'clustered' | 'stacked' | 'percent'
  categories: string[]
  series: { name: string; values: number[]; color?: Color }[]
  title?: string
  legend: 'none' | 'bottom' | 'right' | 'top'
  labels?: boolean
  gridlines?: boolean
  markers?: boolean
  smooth?: boolean
  text?: TextProps
}
export interface ChartEl extends Base { type: 'chart'; chart: ChartData }

export type El = ShapeEl | ImageEl | TableEl | ChartEl

export type TransitionType = 'none' | 'fade' | 'push' | 'wipe' | 'split' | 'cover' | 'uncover' | 'zoom' | 'dissolve' | 'cut' | 'randomBar' | 'circle' | 'flip'
export type Dir = 'l' | 'r' | 'u' | 'd'
export interface Transition { type: TransitionType; dir?: Dir; duration: number /* ms */; advanceAfter?: number | null /* ms */; advanceOnClick?: boolean }

export type AnimClass = 'entr' | 'emph' | 'exit'
export type AnimEffect = 'appear' | 'fade' | 'fly' | 'wipe' | 'split' | 'zoom' | 'float' | 'wheel' | 'bounce' | 'pulse' | 'spin' | 'grow' | 'teeter' | 'transparency'
export interface Anim { id: string; el: string; cls: AnimClass; effect: AnimEffect; start: 'click' | 'with' | 'after'; dur: number; delay: number; dir?: Dir; preset?: { id: number; sub: number } }

export interface Slide {
  id: string
  layout: LayoutId
  elements: El[]
  notes: string
  background?: Fill | null
  transition?: Transition
  anims: Anim[]
  hidden?: boolean
  section?: string
}

export interface ThemeColors {
  dk1: string; lt1: string; dk2: string; lt2: string
  accent1: string; accent2: string; accent3: string; accent4: string; accent5: string; accent6: string
  hlink: string; folHlink: string
}
export type Decor = 'none' | 'bar-left' | 'band-bottom' | 'corner' | 'frame' | 'stripe-top'
export interface Theme {
  id: string
  name: string
  colors: ThemeColors
  fonts: { major: string; minor: string }
  background: Fill
  decor?: Decor
  titleColor?: Color
}

export interface Deck {
  w: number
  h: number
  theme: Theme
  slides: Slide[]
  title?: string
  author?: string
  footer?: { text: string; number: boolean; date: boolean; hideOnTitle: boolean }
  /** Fonts embedded in the PowerPoint file, kept as the original .fntdata bytes (base64). */
  fonts?: EmbeddedFont[]
}
export interface EmbeddedFont { family: string; kind: 'regular' | 'bold' | 'italic' | 'boldItalic'; data: string }

// ---------------------------------------------------------------------------
// Ids and copies

let counter = 0
export const newId = (p = 'e') => `${p}${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`
export const clone = <T,>(v: T): T => structuredClone(v)

// ---------------------------------------------------------------------------
// Colours

const hex2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')
export function hexToRgb(h: string): [number, number, number] {
  const s = h.replace('#', '')
  const f = s.length === 3 ? s.split('').map((c) => c + c).join('') : s.padEnd(6, '0')
  const n = parseInt(f.slice(0, 6), 16) || 0
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
export const rgbToHex = (r: number, g: number, b: number) => `#${hex2(r)}${hex2(g)}${hex2(b)}`

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h / 6, s, l]
}
function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l * 255, l * 255, l * 255]
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const f = (t: number) => { if (t < 0) t += 1; if (t > 1) t -= 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p }
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255]
}

const ALIASES: Record<string, keyof ThemeColors> = { tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2', dk1: 'dk1', lt1: 'lt1', dk2: 'dk2', lt2: 'lt2' }
export const THEME_KEYS = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'] as const

export function themeBase(c: string, t: Theme): string | null {
  const k = (ALIASES[c] || c) as keyof ThemeColors
  return t.colors[k] || null
}

/** Resolves a model colour to CSS (hex, or rgba when it has alpha). */
export function resolveColor(c: Color | null | undefined, t: Theme): string {
  if (!c) return 'transparent'
  if (c.startsWith('#')) return c
  if (c.startsWith('rgb') || c === 'transparent') return c
  const [name, ...mods] = c.split('/')
  const base = themeBase(name, t)
  if (!base) return '#000000'
  let [r, g, b] = hexToRgb(base)
  let alpha = 1
  let lm = 100, lo = 0
  for (const m of mods) {
    const v = parseFloat(m.replace(/^[a-z]+/, ''))
    if (m.startsWith('lm')) lm = v
    else if (m.startsWith('lo')) lo = v
    else if (m.startsWith('sh')) { r *= v / 100; g *= v / 100; b *= v / 100 }
    else if (m.startsWith('ti')) { r = r * v / 100 + 255 * (1 - v / 100); g = g * v / 100 + 255 * (1 - v / 100); b = b * v / 100 + 255 * (1 - v / 100) }
    else if (m.startsWith('a')) alpha = v / 100
  }
  if (lm !== 100 || lo !== 0) {
    const [h, s, l] = rgbToHsl(r, g, b)
    ;[r, g, b] = hslToRgb(h, s, Math.max(0, Math.min(1, l * lm / 100 + lo / 100)))
  }
  return alpha < 1 ? `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${alpha})` : rgbToHex(r, g, b)
}

export function luminance(hex: string) {
  const [r, g, b] = hexToRgb(hex)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255
}

export function fillCss(f: Fill | null | undefined, t: Theme): string {
  if (!f || f.type === 'none') return 'transparent'
  if (f.type === 'solid') return resolveColor(f.color, t)
  if (f.type === 'gradient') {
    const stops = f.stops.map((s) => `${resolveColor(s.color, t)} ${Math.round(s.pos * 100)}%`).join(', ')
    return f.radial ? `radial-gradient(circle, ${stops})` : `linear-gradient(${(f.angle + 90) % 360}deg, ${stops})`
  }
  return `center / ${f.tile ? 'auto' : 'cover'} ${f.tile ? 'repeat' : 'no-repeat'} url("${f.src}")`
}

export const fontCss = (family: string | undefined, t: Theme) => {
  const f = !family || family === '+mn' ? t.fonts.minor : family === '+mj' ? t.fonts.major : family
  if (/mono|courier|consolas/i.test(f)) return `"${f}", Consolas, "Courier New", monospace`
  return `"${f}", ${f === 'Calibri' || f === 'Calibri Light' ? 'Carlito, ' : ''}"Segoe UI", system-ui, sans-serif`
}

/** The colour behind a slide (for picking readable text and thumbnails). */
export function slideBgHex(s: Slide, t: Theme): string {
  const f = s.background || t.background
  if (f.type === 'solid') { const c = resolveColor(f.color, t); return c.startsWith('#') ? c : '#ffffff' }
  if (f.type === 'gradient') { const c = resolveColor(f.stops[0]?.color, t); return c.startsWith('#') ? c : '#ffffff' }
  return '#808080'
}

// ---------------------------------------------------------------------------
// Themes

const C = (dk1: string, lt1: string, dk2: string, lt2: string, a: string[], hlink = '#0563c1', folHlink = '#954f72'): ThemeColors => ({
  dk1, lt1, dk2, lt2, accent1: a[0], accent2: a[1], accent3: a[2], accent4: a[3], accent5: a[4], accent6: a[5], hlink, folHlink,
})

export const PALETTES: { name: string; colors: ThemeColors }[] = [
  { name: 'Folio', colors: C('#000000', '#ffffff', '#1f2a44', '#e8e6e1', ['#2f6fde', '#ed7d31', '#a5a5a5', '#ffc000', '#5b9bd5', '#70ad47']) },
  { name: 'Classic', colors: C('#000000', '#ffffff', '#44546a', '#e7e6e6', ['#4472c4', '#ed7d31', '#a5a5a5', '#ffc000', '#5b9bd5', '#70ad47']) },
  { name: 'Ocean', colors: C('#0b2239', '#ffffff', '#12395b', '#e3eef7', ['#0f7bbf', '#14a3a3', '#5bc0eb', '#2e5e8c', '#9bc53d', '#e55934']) },
  { name: 'Ember', colors: C('#2b1a12', '#fffaf5', '#5a2e1a', '#f6e7dc', ['#d9480f', '#f59f00', '#c2255c', '#862e9c', '#e8590c', '#495057']) },
  { name: 'Meadow', colors: C('#1b2a1b', '#fbfdf8', '#2f4f2f', '#e9f2e3', ['#2b8a3e', '#94d82d', '#e67700', '#0b7285', '#5c940d', '#d9480f']) },
  { name: 'Berry', colors: C('#2a1030', '#ffffff', '#4a1d55', '#f3e8f5', ['#9c36b5', '#e64980', '#4263eb', '#f08c00', '#12b886', '#868e96']) },
  { name: 'Slate', colors: C('#111418', '#f8f9fa', '#343a40', '#dee2e6', ['#4dabf7', '#ffa94d', '#69db7c', '#f783ac', '#9775fa', '#ffd43b']) },
  { name: 'Mono', colors: C('#111111', '#ffffff', '#3d3d3d', '#ececec', ['#3d3d3d', '#6b6b6b', '#999999', '#bcbcbc', '#1f1f1f', '#d64545']) },
  { name: 'Sunrise', colors: C('#2d1b0e', '#ffffff', '#7a2e0e', '#fff1e0', ['#ff6b35', '#f7c548', '#ef476f', '#118ab2', '#06d6a0', '#073b4c']) },
  { name: 'Marine', colors: C('#081c2c', '#ffffff', '#0d2a45', '#dbe9f4', ['#1c7ed6', '#22b8cf', '#fab005', '#fa5252', '#40c057', '#7950f2']) },
]

export const FONT_PAIRS: { name: string; major: string; minor: string }[] = [
  { name: 'Calibri Light / Calibri', major: 'Calibri Light', minor: 'Calibri' },
  { name: 'Segoe UI', major: 'Segoe UI Semibold', minor: 'Segoe UI' },
  { name: 'Georgia / Calibri', major: 'Georgia', minor: 'Calibri' },
  { name: 'Cambria', major: 'Cambria', minor: 'Cambria' },
  { name: 'Arial', major: 'Arial', minor: 'Arial' },
  { name: 'Trebuchet MS', major: 'Trebuchet MS', minor: 'Trebuchet MS' },
  { name: 'Century Gothic', major: 'Century Gothic', minor: 'Century Gothic' },
  { name: 'Garamond', major: 'Garamond', minor: 'Garamond' },
  { name: 'Franklin Gothic', major: 'Franklin Gothic Medium', minor: 'Franklin Gothic Book' },
  { name: 'Verdana / Tahoma', major: 'Verdana', minor: 'Tahoma' },
]

const P = (i: number) => clone(PALETTES[i].colors)
const solid = (color: Color): Fill => ({ type: 'solid', color })

export const THEMES: Theme[] = [
  { id: 'folio', name: 'Folio', colors: P(0), fonts: { major: 'Calibri Light', minor: 'Calibri' }, background: solid('bg1') },
  { id: 'clean', name: 'Clean', colors: P(1), fonts: { major: 'Segoe UI Semibold', minor: 'Segoe UI' }, background: solid('bg1'), decor: 'stripe-top' },
  { id: 'harbor', name: 'Harbor', colors: P(2), fonts: { major: 'Georgia', minor: 'Calibri' }, background: solid('bg1'), decor: 'bar-left' },
  { id: 'ember', name: 'Ember', colors: P(3), fonts: { major: 'Trebuchet MS', minor: 'Trebuchet MS' }, background: solid('bg1'), decor: 'band-bottom' },
  { id: 'meadow', name: 'Meadow', colors: P(4), fonts: { major: 'Century Gothic', minor: 'Century Gothic' }, background: solid('bg2'), decor: 'corner' },
  { id: 'berry', name: 'Berry', colors: P(5), fonts: { major: 'Franklin Gothic Medium', minor: 'Franklin Gothic Book' }, background: solid('bg1'), decor: 'frame' },
  { id: 'night', name: 'Night', colors: { ...P(6), dk1: '#f8f9fa', lt1: '#16191d', dk2: '#dee2e6', lt2: '#24292f' }, fonts: { major: 'Segoe UI Semibold', minor: 'Segoe UI' }, background: solid('bg1'), decor: 'stripe-top' },
  { id: 'gallery', name: 'Gallery', colors: P(7), fonts: { major: 'Garamond', minor: 'Garamond' }, background: solid('bg1'), decor: 'frame' },
  { id: 'sunrise', name: 'Sunrise', colors: P(8), fonts: { major: 'Arial', minor: 'Arial' }, background: { type: 'gradient', angle: 45, stops: [{ pos: 0, color: '#ffffff' }, { pos: 1, color: 'bg2' }] }, decor: 'band-bottom' },
  { id: 'deep', name: 'Deep sea', colors: { ...P(9), dk1: '#ffffff', lt1: '#0b1e33', dk2: '#dbe9f4', lt2: '#12304f' }, fonts: { major: 'Verdana', minor: 'Tahoma' }, background: { type: 'gradient', angle: 90, stops: [{ pos: 0, color: '#12304f' }, { pos: 1, color: '#081525' }] }, decor: 'bar-left' },
]

export const defaultTheme = () => clone(THEMES[0])

// ---------------------------------------------------------------------------
// Layouts

export type LayoutId = 'title' | 'content' | 'section' | 'two' | 'compare' | 'titleOnly' | 'blank' | 'caption' | 'picture' | 'quote' | 'bigNumber' | 'agenda'

interface PhSpec { type: PhType; idx?: number; x: number; y: number; w: number; h: number; text: TextProps; prompt: string; bullets?: boolean }
export interface LayoutDef { id: LayoutId; name: string; ooxml: string; ph: PhSpec[] }

const TITLE: TextProps = { family: '+mj', size: 40, color: 'tx1', anchor: 'b', autofit: 'shrink' }
const BODY: TextProps = { family: '+mn', size: 24, color: 'tx1', anchor: 't', autofit: 'shrink' }
const SUB: TextProps = { family: '+mn', size: 20, color: 'tx1/lm75/lo25', anchor: 't', align: 'center', autofit: 'shrink' }

// Positions are fractions of the slide.
export const LAYOUTS: LayoutDef[] = [
  { id: 'title', name: 'Title Slide', ooxml: 'title', ph: [
    { type: 'ctrTitle', x: 0.125, y: 0.2, w: 0.75, h: 0.36, text: { ...TITLE, size: 54, align: 'center' }, prompt: 'Click to add title' },
    { type: 'subTitle', idx: 1, x: 0.125, y: 0.58, w: 0.75, h: 0.22, text: SUB, prompt: 'Click to add subtitle' },
  ] },
  { id: 'content', name: 'Title and Content', ooxml: 'obj', ph: [
    { type: 'title', x: 0.07, y: 0.055, w: 0.86, h: 0.19, text: { ...TITLE, anchor: 'ctr' }, prompt: 'Click to add title' },
    { type: 'body', idx: 1, x: 0.07, y: 0.27, w: 0.86, h: 0.64, text: BODY, prompt: 'Click to add text', bullets: true },
  ] },
  { id: 'section', name: 'Section Header', ooxml: 'secHead', ph: [
    { type: 'title', x: 0.07, y: 0.25, w: 0.86, h: 0.42, text: { ...TITLE, size: 54 }, prompt: 'Click to add section title' },
    { type: 'body', idx: 1, x: 0.07, y: 0.67, w: 0.86, h: 0.22, text: { ...BODY, size: 22, color: 'tx1/lm75/lo25' }, prompt: 'Click to add text' },
  ] },
  { id: 'two', name: 'Two Content', ooxml: 'twoObj', ph: [
    { type: 'title', x: 0.07, y: 0.055, w: 0.86, h: 0.19, text: { ...TITLE, anchor: 'ctr' }, prompt: 'Click to add title' },
    { type: 'body', idx: 1, x: 0.07, y: 0.27, w: 0.42, h: 0.64, text: BODY, prompt: 'Click to add text', bullets: true },
    { type: 'body', idx: 2, x: 0.51, y: 0.27, w: 0.42, h: 0.64, text: BODY, prompt: 'Click to add text', bullets: true },
  ] },
  { id: 'compare', name: 'Comparison', ooxml: 'twoTxTwoObj', ph: [
    { type: 'title', x: 0.07, y: 0.055, w: 0.86, h: 0.17, text: { ...TITLE, anchor: 'ctr' }, prompt: 'Click to add title' },
    { type: 'body', idx: 1, x: 0.07, y: 0.25, w: 0.42, h: 0.1, text: { ...BODY, bold: true, anchor: 'b' }, prompt: 'Click to add heading' },
    { type: 'body', idx: 2, x: 0.07, y: 0.36, w: 0.42, h: 0.56, text: { ...BODY, size: 20 }, prompt: 'Click to add text', bullets: true },
    { type: 'body', idx: 3, x: 0.51, y: 0.25, w: 0.42, h: 0.1, text: { ...BODY, bold: true, anchor: 'b' }, prompt: 'Click to add heading' },
    { type: 'body', idx: 4, x: 0.51, y: 0.36, w: 0.42, h: 0.56, text: { ...BODY, size: 20 }, prompt: 'Click to add text', bullets: true },
  ] },
  { id: 'titleOnly', name: 'Title Only', ooxml: 'titleOnly', ph: [
    { type: 'title', x: 0.07, y: 0.055, w: 0.86, h: 0.19, text: { ...TITLE, anchor: 'ctr' }, prompt: 'Click to add title' },
  ] },
  { id: 'blank', name: 'Blank', ooxml: 'blank', ph: [] },
  { id: 'caption', name: 'Content with Caption', ooxml: 'objTx', ph: [
    { type: 'title', x: 0.07, y: 0.09, w: 0.32, h: 0.2, text: { ...TITLE, size: 30 }, prompt: 'Click to add title' },
    { type: 'body', idx: 1, x: 0.43, y: 0.09, w: 0.5, h: 0.82, text: BODY, prompt: 'Click to add text', bullets: true },
    { type: 'body', idx: 2, x: 0.07, y: 0.31, w: 0.32, h: 0.6, text: { ...BODY, size: 16 }, prompt: 'Click to add text' },
  ] },
  { id: 'picture', name: 'Picture with Caption', ooxml: 'picTx', ph: [
    { type: 'title', x: 0.07, y: 0.09, w: 0.32, h: 0.2, text: { ...TITLE, size: 30 }, prompt: 'Click to add title' },
    { type: 'pic', idx: 1, x: 0.43, y: 0.09, w: 0.5, h: 0.82, text: BODY, prompt: 'Click the picture icon to add a picture' },
    { type: 'body', idx: 2, x: 0.07, y: 0.31, w: 0.32, h: 0.6, text: { ...BODY, size: 16 }, prompt: 'Click to add text' },
  ] },
  { id: 'quote', name: 'Quote', ooxml: 'obj', ph: [
    { type: 'title', x: 0.12, y: 0.18, w: 0.76, h: 0.42, text: { ...TITLE, size: 40, italic: true, align: 'center', anchor: 'ctr' }, prompt: 'Click to add a quote' },
    { type: 'body', idx: 1, x: 0.12, y: 0.64, w: 0.76, h: 0.14, text: { ...BODY, size: 20, align: 'center', color: 'tx1/lm75/lo25' }, prompt: 'Click to add the source' },
  ] },
  { id: 'bigNumber', name: 'Big Number', ooxml: 'obj', ph: [
    { type: 'title', x: 0.07, y: 0.14, w: 0.86, h: 0.46, text: { ...TITLE, size: 115, bold: true, color: 'accent1', anchor: 'b', align: 'center' }, prompt: 'Click to add a number' },
    { type: 'body', idx: 1, x: 0.07, y: 0.62, w: 0.86, h: 0.2, text: { ...BODY, size: 24, align: 'center' }, prompt: 'Click to add what it means' },
  ] },
  { id: 'agenda', name: 'Agenda', ooxml: 'obj', ph: [
    { type: 'title', x: 0.07, y: 0.12, w: 0.3, h: 0.5, text: { ...TITLE, size: 44, anchor: 't' }, prompt: 'Agenda' },
    { type: 'body', idx: 1, x: 0.42, y: 0.12, w: 0.51, h: 0.76, text: { ...BODY, size: 24 }, prompt: 'Click to add topics', bullets: true },
  ] },
]

export const layoutDef = (id: LayoutId) => LAYOUTS.find((l) => l.id === id) || LAYOUTS[1]

export function placeholderEl(spec: PhSpec, W: number, H: number): El {
  const box = { x: Math.round(spec.x * W), y: Math.round(spec.y * H), w: Math.round(spec.w * W), h: Math.round(spec.h * H) }
  if (spec.type === 'pic') {
    return { id: newId(), type: 'shape', geom: 'rect', ...box, fill: { type: 'none' }, line: null, html: '', text: { ...spec.text }, ph: { type: 'pic', idx: spec.idx }, name: 'Picture Placeholder' }
  }
  return {
    id: newId(), type: 'shape', geom: 'rect', ...box, fill: { type: 'none' }, line: null, html: '', text: { ...spec.text },
    ph: { type: spec.type, idx: spec.idx }, name: spec.type.includes('itle') ? 'Title' : spec.type === 'subTitle' ? 'Subtitle' : `Content Placeholder ${spec.idx ?? ''}`.trim(),
  }
}

export function promptFor(el: ShapeEl, layout: LayoutId): string {
  const spec = layoutDef(layout).ph.find((p) => p.type === el.ph?.type && (p.idx ?? 0) === (el.ph?.idx ?? 0))
  if (spec) return spec.prompt
  if (el.ph?.type === 'title' || el.ph?.type === 'ctrTitle') return 'Click to add title'
  if (el.ph?.type === 'subTitle') return 'Click to add subtitle'
  return 'Click to add text'
}

/** Whether typing in this placeholder starts a bulleted list, as content placeholders do. */
export function phBullets(el: ShapeEl, layout: LayoutId): boolean {
  if (!el.ph || el.ph.type === 'title' || el.ph.type === 'ctrTitle' || el.ph.type === 'subTitle' || el.ph.type === 'pic') return false
  const spec = layoutDef(layout).ph.find((p) => p.type === el.ph?.type && (p.idx ?? 0) === (el.ph?.idx ?? 0))
  return spec ? !!spec.bullets : el.ph.type === 'obj' || el.ph.type === 'body'
}

export function newSlide(layout: LayoutId, deck: Pick<Deck, 'w' | 'h'>): Slide {
  return { id: newId('s'), layout, elements: layoutDef(layout).ph.map((p) => placeholderEl(p, deck.w, deck.h)), notes: '', anims: [] }
}

/** Switches a slide's layout: placeholders are matched by role and keep their text; leftovers stay put. */
export function applyLayout(s: Slide, layout: LayoutId, deck: Pick<Deck, 'w' | 'h'>): Slide {
  const def = layoutDef(layout)
  const old = s.elements.filter((e): e is ShapeEl => e.type === 'shape' && !!e.ph)
  const used = new Set<string>()
  const role = (t: PhType) => (t === 'ctrTitle' || t === 'title' ? 'title' : t === 'subTitle' || t === 'body' || t === 'obj' ? 'body' : 'pic')
  const placed: El[] = def.ph.map((spec) => {
    const fresh = placeholderEl(spec, deck.w, deck.h)
    const match = old.find((o) => !used.has(o.id) && role(o.ph!.type) === role(spec.type) && (o.html || role(spec.type) === 'title'))
      || old.find((o) => !used.has(o.id) && role(o.ph!.type) === role(spec.type))
    if (!match) return fresh
    used.add(match.id)
    return { ...match, x: fresh.x, y: fresh.y, w: fresh.w, h: fresh.h, ph: (fresh as ShapeEl).ph, text: { ...(fresh as ShapeEl).text, ...pickTextOverrides(match.text) } }
  })
  // Placeholders with text that found no home become plain text boxes, so nothing is lost.
  const orphans: El[] = old.filter((o) => !used.has(o.id) && o.html).map((o) => ({ ...o, ph: undefined, txBox: true }))
  const others = s.elements.filter((e) => !(e.type === 'shape' && e.ph))
  return { ...s, layout, elements: [...placed, ...orphans, ...others] }
}
const pickTextOverrides = (_t: TextProps): Partial<TextProps> => ({})

export function newDeck(theme: Theme = defaultTheme(), w = 1280, h = 720): Deck {
  const first = newSlide('title', { w, h })
  return { w, h, theme, slides: [first], footer: { text: '', number: false, date: false, hideOnTitle: true } }
}

// ---------------------------------------------------------------------------
// Element helpers

export const DEFAULT_TEXT: TextProps = { family: '+mn', size: 18, color: 'tx1', anchor: 't', autofit: 'resize', wrap: true }

export function textBox(x: number, y: number, w = 400, h = 50): ShapeEl {
  return { id: newId(), type: 'shape', geom: 'rect', x, y, w, h, fill: { type: 'none' }, line: null, html: '', text: { ...DEFAULT_TEXT }, txBox: true, name: 'TextBox' }
}

export function shapeEl(geom: string, x: number, y: number, w: number, h: number): ShapeEl {
  const isLine = geom === 'line' || geom === 'arrowLine'
  return {
    id: newId(), type: 'shape', geom: isLine ? 'line' : geom, x, y, w, h,
    fill: isLine ? { type: 'none' } : { type: 'solid', color: 'accent1' },
    line: isLine ? { color: 'accent1', width: 2, tail: geom === 'arrowLine' ? 'triangle' : 'none' } : { color: 'accent1/sh50', width: 1 },
    html: '', text: { family: '+mn', size: 18, color: 'lt1', anchor: 'ctr', align: 'center', autofit: 'none', wrap: true },
    connector: isLine, name: isLine ? 'Straight Connector' : geom,
  }
}

export function stripHtml(html: string) {
  const d = document.createElement('div')
  d.innerHTML = html.replace(/<\/(p|li|div|h\d)>/gi, '$&\n').replace(/<br\s*\/?>/gi, '\n')
  return (d.textContent || '').replace(/\n{2,}/g, '\n').trim()
}

export function slideTitle(s: Slide): string {
  const t = s.elements.find((e): e is ShapeEl => e.type === 'shape' && (e.ph?.type === 'title' || e.ph?.type === 'ctrTitle'))
  return t ? stripHtml(t.html).split('\n')[0] : ''
}

export function textToHtml(text: string) {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return text.split('\n').map((l) => `<p>${esc(l) || '<br>'}</p>`).join('')
}

export const listHtml = (items: string[]) => `<ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`

export function defaultTable(rows: number, cols: number, w: number): TableData {
  const cw = Math.floor(w / cols)
  return {
    cols: Array.from({ length: cols }, () => cw),
    rows: Array.from({ length: rows }, () => ({ h: 40, cells: Array.from({ length: cols }, () => ({ html: '' })) })),
    header: true, banded: true, firstCol: false, accent: 'accent1', look: 'medium',
    text: { family: '+mn', size: 18, color: 'tx1', anchor: 'ctr' },
  }
}

export function defaultChart(kind: ChartKind): ChartData {
  const pie = kind === 'pie' || kind === 'doughnut'
  return {
    kind, grouping: 'clustered',
    categories: pie ? ['North', 'South', 'East', 'West'] : ['Category 1', 'Category 2', 'Category 3', 'Category 4'],
    series: pie ? [{ name: 'Sales', values: [8.2, 3.2, 1.4, 1.2] }] : [
      { name: 'Series 1', values: [4.3, 2.5, 3.5, 4.5] },
      { name: 'Series 2', values: [2.4, 4.4, 1.8, 2.8] },
      { name: 'Series 3', values: [2, 2, 3, 5] },
    ],
    title: 'Chart title', legend: 'bottom', gridlines: !pie, labels: pie, markers: kind === 'line' || kind === 'scatter',
  }
}

/** Every element's text, for search and the outline. */
export function deckText(d: Deck) {
  return d.slides.map((s) => s.elements.map((e) => e.type === 'shape' ? stripHtml(e.html) : e.type === 'table' ? e.table.rows.map((r) => r.cells.map((c) => stripHtml(c.html)).join(' ')).join('\n') : '').filter(Boolean).join('\n') + (s.notes ? '\n' + s.notes : '')).join('\n\n')
}

export const SLIDE_SIZES = [
  { id: '16:9', name: 'Widescreen (16:9)', w: 1280, h: 720 },
  { id: '4:3', name: 'Standard (4:3)', w: 960, h: 720 },
  { id: '16:10', name: 'On-screen (16:10)', w: 1152, h: 720 },
  { id: 'a4', name: 'A4 paper', w: 1123, h: 794 },
  { id: 'square', name: 'Square (1:1)', w: 1080, h: 1080 },
  { id: 'portrait', name: 'Portrait (9:16)', w: 720, h: 1280 },
]

/** Scales every element when the slide size changes. */
export function resizeDeck(d: Deck, w: number, h: number, mode: 'scale' | 'fit' = 'fit'): Deck {
  const sx = w / d.w, sy = h / d.h
  const s = mode === 'fit' ? Math.min(sx, sy) : 1
  const ox = mode === 'fit' ? (w - d.w * s) / 2 : 0, oy = mode === 'fit' ? (h - d.h * s) / 2 : 0
  const map = (e: El): El => {
    const base = { ...e, x: Math.round(e.x * s + ox), y: Math.round(e.y * s + oy), w: Math.round(e.w * s), h: Math.round(e.h * s) }
    if (e.type === 'table') return { ...base, type: 'table', table: { ...e.table, cols: e.table.cols.map((c) => c * s), rows: e.table.rows.map((r) => ({ ...r, h: r.h * s })) } } as TableEl
    return base as El
  }
  return { ...d, w, h, slides: d.slides.map((sl) => ({ ...sl, elements: sl.elements.map(map) })) }
}
