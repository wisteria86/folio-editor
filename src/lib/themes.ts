// Themes, two kinds:
//  - App themes change how Folio itself looks (window colours, accent, page tint, UI font).
//  - Document themes are a named set of fonts, colours and styles applied to a whole document.
// Both come with ready-made ones, and you can make, save, share and reuse your own.
import type { StyleDef, StyleSheet } from './styles'

// ---------------------------------------------------------------------------
// App themes

export interface AppTheme {
  id: string
  name: string
  base: 'light' | 'dark'
  builtIn?: boolean
  colors: {
    bg: string; panel: string; page: string; ink: string; ink2: string; ink3: string
    line: string; hover: string; accent: string; accentSoft: string
  }
  uiFont?: string
  radius?: number // px, for buttons and panels
}

export const APP_THEMES: AppTheme[] = [
  { id: 'light', name: 'Light', base: 'light', builtIn: true, colors: { bg: '#f3f2ee', panel: '#fafaf8', page: '#ffffff', ink: '#1d1d1f', ink2: '#5f5f63', ink3: '#8e8e93', line: '#e2e0da', hover: '#ecebe6', accent: '#2f6fde', accentSoft: '#e4edfc' } },
  { id: 'dark', name: 'Dark', base: 'dark', builtIn: true, colors: { bg: '#19191b', panel: '#202023', page: '#26262a', ink: '#ececea', ink2: '#b2b2b6', ink3: '#85858a', line: '#313135', hover: '#2c2c30', accent: '#6d9cf0', accentSoft: '#24324d' } },
  { id: 'word', name: 'Classic blue', base: 'light', builtIn: true, colors: { bg: '#e9eef6', panel: '#f7f9fc', page: '#ffffff', ink: '#1b1f24', ink2: '#4a5463', ink3: '#7b8594', line: '#d3dbe7', hover: '#e2e9f4', accent: '#2b579a', accentSoft: '#dce6f4' } },
  { id: 'sepia', name: 'Sepia', base: 'light', builtIn: true, colors: { bg: '#efe6d4', panel: '#f7f0e1', page: '#fbf6ea', ink: '#3b2f22', ink2: '#6b5a45', ink3: '#968369', line: '#e0d2b6', hover: '#ebdfc6', accent: '#a0522d', accentSoft: '#f1dcc9' } },
  { id: 'forest', name: 'Forest', base: 'light', builtIn: true, colors: { bg: '#e8efe8', panel: '#f5f9f4', page: '#ffffff', ink: '#1c2a1e', ink2: '#4a5d4c', ink3: '#7c8f7d', line: '#d2e0d2', hover: '#e0ebe0', accent: '#2e7d32', accentSoft: '#d8ecd9' } },
  { id: 'rose', name: 'Rose', base: 'light', builtIn: true, colors: { bg: '#f6ecee', panel: '#fcf6f7', page: '#ffffff', ink: '#2a1d20', ink2: '#6a5257', ink3: '#9b8288', line: '#ecd9dd', hover: '#f2e3e6', accent: '#c2185b', accentSoft: '#f8dde7' } },
  { id: 'midnight', name: 'Midnight', base: 'dark', builtIn: true, colors: { bg: '#0f1424', panel: '#161c30', page: '#1c2339', ink: '#e6e9f2', ink2: '#a9b1c7', ink3: '#7a839b', line: '#273050', hover: '#212a44', accent: '#7aa2ff', accentSoft: '#26335a' } },
  { id: 'graphite', name: 'Graphite', base: 'dark', builtIn: true, colors: { bg: '#1e1e1e', panel: '#252526', page: '#2d2d2d', ink: '#e8e8e8', ink2: '#b4b4b4', ink3: '#8a8a8a', line: '#3a3a3a', hover: '#333333', accent: '#f0a030', accentSoft: '#4a3a20' } },
  { id: 'contrast', name: 'High contrast', base: 'light', builtIn: true, colors: { bg: '#ffffff', panel: '#ffffff', page: '#ffffff', ink: '#000000', ink2: '#000000', ink3: '#333333', line: '#000000', hover: '#e6e6e6', accent: '#0000cc', accentSoft: '#d6d6ff' } },
]

const APP_KEY = 'folio-app-themes'
const ACTIVE_KEY = 'folio-app-theme'

export function loadAppThemes(): AppTheme[] {
  try { return [...APP_THEMES, ...(JSON.parse(localStorage.getItem(APP_KEY) || '[]') as AppTheme[])] } catch { return APP_THEMES }
}
export function saveCustomAppThemes(list: AppTheme[]) {
  localStorage.setItem(APP_KEY, JSON.stringify(list.filter((t) => !t.builtIn)))
}
export function activeAppThemeId(): string {
  return localStorage.getItem(ACTIVE_KEY) || (localStorage.getItem('folio-theme') === 'dark' ? 'dark' : 'light')
}

/** Apply a theme to the window. */
export function applyAppTheme(t: AppTheme) {
  const root = document.documentElement
  root.dataset.theme = t.base
  const c = t.colors
  const vars: Record<string, string> = {
    '--bg': c.bg, '--panel': c.panel, '--page': c.page, '--ink': c.ink, '--ink-2': c.ink2, '--ink-3': c.ink3,
    '--line': c.line, '--line-2': c.line, '--hover': c.hover, '--accent': c.accent, '--accent-soft': c.accentSoft,
  }
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v)
  if (t.uiFont) root.style.setProperty('--ui-font', t.uiFont); else root.style.removeProperty('--ui-font')
  if (t.radius != null) root.style.setProperty('--radius', `${t.radius}px`); else root.style.removeProperty('--radius')
  localStorage.setItem(ACTIVE_KEY, t.id)
  localStorage.setItem('folio-theme', t.base)
}

export const newThemeId = (p: string) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`

// ---------------------------------------------------------------------------
// Document themes

export interface DocTheme {
  id: string
  name: string
  builtIn?: boolean
  headingFont: string
  bodyFont: string
  text: string
  heading: string
  accent: string
  /** extra style changes the theme carries (spacing, sizes, custom styles) */
  styles?: StyleSheet
}

export const DOC_THEMES: DocTheme[] = [
  { id: 'office', name: 'Office', builtIn: true, headingFont: '"Calibri Light", Calibri, Carlito, sans-serif', bodyFont: 'Calibri, Carlito, sans-serif', text: '#1d1d1f', heading: '#1f3864', accent: '#2f6fde' },
  { id: 'classic', name: 'Classic', builtIn: true, headingFont: 'Georgia, serif', bodyFont: '"Times New Roman", Times, serif', text: '#222222', heading: '#000000', accent: '#7a1f1f' },
  { id: 'modern', name: 'Modern', builtIn: true, headingFont: '"Segoe UI", Inter, Arial, sans-serif', bodyFont: '"Segoe UI", Inter, Arial, sans-serif', text: '#2b2b2b', heading: '#0f766e', accent: '#0f766e' },
  { id: 'elegant', name: 'Elegant', builtIn: true, headingFont: 'Garamond, "EB Garamond", serif', bodyFont: 'Garamond, "EB Garamond", serif', text: '#2a2a2a', heading: '#5b3a29', accent: '#a0522d' },
  { id: 'bold', name: 'Bold', builtIn: true, headingFont: '"Arial Black", Arial, sans-serif', bodyFont: 'Arial, Helvetica, sans-serif', text: '#1a1a1a', heading: '#c00000', accent: '#c00000' },
  { id: 'report', name: 'Report', builtIn: true, headingFont: 'Cambria, Caladea, serif', bodyFont: 'Cambria, Caladea, serif', text: '#1d1d1f', heading: '#2e5597', accent: '#2e5597' },
  { id: 'minimal', name: 'Minimal', builtIn: true, headingFont: 'Helvetica, Arial, sans-serif', bodyFont: 'Helvetica, Arial, sans-serif', text: '#333333', heading: '#333333', accent: '#888888' },
  { id: 'violet', name: 'Violet', builtIn: true, headingFont: '"Century Gothic", "Trebuchet MS", sans-serif', bodyFont: '"Trebuchet MS", Verdana, sans-serif', text: '#26212e', heading: '#6a1b9a', accent: '#8e24aa' },
]

const DOC_KEY = 'folio-doc-themes'
export function loadDocThemes(): DocTheme[] {
  try { return [...DOC_THEMES, ...(JSON.parse(localStorage.getItem(DOC_KEY) || '[]') as DocTheme[])] } catch { return DOC_THEMES }
}
export function saveCustomDocThemes(list: DocTheme[]) {
  localStorage.setItem(DOC_KEY, JSON.stringify(list.filter((t) => !t.builtIn)))
}

/** The document styles a theme produces: heading and body fonts and colours, plus its own style changes. */
export function themeStyles(t: DocTheme, current: StyleSheet): StyleSheet {
  const base = (id: string, block: StyleDef['block'], name: string) => ({ ...(current[id] || {}), id, name, block, builtIn: true })
  const out: StyleSheet = { ...current }
  out.normal = { ...base('normal', 'paragraph', 'Normal'), font: t.bodyFont, color: t.text }
  ;(['h1', 'h2', 'h3', 'h4'] as const).forEach((h, i) => { out[h] = { ...base(h, h, `Heading ${i + 1}`), font: t.headingFont, color: t.heading } })
  out.title = { ...base('title', 'paragraph', 'Title'), size: 28, spaceAfter: 4, lineHeight: 1.1, letterSpacing: -0.5, font: t.headingFont, color: t.heading }
  out.subtitle = { ...base('subtitle', 'paragraph', 'Subtitle'), size: 14, spaceAfter: 12, font: t.bodyFont, color: t.accent }
  out['intense-quote'] = { ...base('intense-quote', 'paragraph', 'Intense Quote'), italic: true, align: 'center', indent: 1.5, border: 'topbottom', borderColor: t.accent, color: t.accent, spaceBefore: 14, spaceAfter: 14 }
  out['emphasis-note'] = { ...base('emphasis-note', 'paragraph', 'Note'), border: 'left', borderColor: t.accent, shading: '#f4f6fa', size: 10 }
  out.caption = { ...base('caption', 'paragraph', 'Caption'), italic: true, size: 9, color: t.heading, spaceAfter: 10 }
  return { ...out, ...(t.styles || {}) }
}

/** Capture a document's current look as a theme to reuse. */
export function themeFromStyles(name: string, s: StyleSheet): DocTheme {
  return {
    id: newThemeId('t'), name,
    headingFont: s.h1?.font || 'Calibri, Carlito, sans-serif', bodyFont: s.normal?.font || 'Calibri, Carlito, sans-serif',
    text: s.normal?.color || '#1d1d1f', heading: s.h1?.color || '#1f3864', accent: s['intense-quote']?.borderColor || s.h1?.color || '#2f6fde',
    styles: s,
  }
}
