// Extra character formatting, as in Word's Font dialog: underline styles and colour,
// double strikethrough, small caps, all caps, character spacing, text effects and
// text background (shading).
import { Extension } from '@tiptap/react'

export type UnderlineVariant = 'single' | 'double' | 'dotted' | 'dashed' | 'wavy' | 'thick'
export type TextEffect = 'shadow' | 'outline' | 'emboss' | 'engrave' | 'glow'

declare module '@tiptap/react' {
  interface Commands<ReturnType> {
    textEffects: {
      /** Set (or clear with null) one character attribute on the selection. */
      setTextAttr: (name: TextAttr, value: string | number | null) => ReturnType
      setUnderlineStyle: (variant: UnderlineVariant | null, color?: string | null) => ReturnType
    }
  }
}

export type TextAttr = 'letterSpacing' | 'smallCaps' | 'allCaps' | 'effect' | 'textScale' | 'baselineShift' | 'shading' | 'hidden'

const EFFECT_CSS: Record<TextEffect, string> = {
  shadow: 'text-shadow: 1px 1px 2px rgba(0,0,0,.35)',
  outline: '-webkit-text-stroke: 0.7px currentColor; color: transparent',
  emboss: 'text-shadow: -1px -1px 0 rgba(255,255,255,.8), 1px 1px 0 rgba(0,0,0,.35)',
  engrave: 'text-shadow: 1px 1px 0 rgba(255,255,255,.8), -1px -1px 0 rgba(0,0,0,.35)',
  glow: 'text-shadow: 0 0 4px rgba(47,111,222,.8), 0 0 8px rgba(47,111,222,.5)',
}

export const UNDERLINE_CSS: Record<UnderlineVariant, string> = {
  single: 'solid', double: 'double', dotted: 'dotted', dashed: 'dashed', wavy: 'wavy', thick: 'solid',
}

const attr = (name: string, parse: (el: HTMLElement) => unknown, render: (v: never) => Record<string, string>) => ({
  [name]: { default: null, parseHTML: parse, renderHTML: (a: Record<string, unknown>) => (a[name] == null || a[name] === false ? {} : render(a[name] as never)) },
})

export const TextEffects = Extension.create({
  name: 'textEffects',
  addGlobalAttributes() {
    return [
      {
        types: ['textStyle'],
        attributes: {
          ...attr('letterSpacing', (el) => { const v = el.style.letterSpacing; return v && v !== 'normal' ? parseFloat(v) * (v.endsWith('px') ? 0.75 : 1) : null },
            (v: number) => ({ style: `letter-spacing: ${v}pt` })),
          ...attr('smallCaps', (el) => (el.style.fontVariant === 'small-caps' || el.style.fontVariantCaps === 'small-caps' ? true : null),
            () => ({ style: 'font-variant: small-caps' })),
          ...attr('allCaps', (el) => (el.style.textTransform === 'uppercase' ? true : null),
            () => ({ style: 'text-transform: uppercase' })),
          ...attr('effect', (el) => el.getAttribute('data-effect'),
            (v: TextEffect) => ({ 'data-effect': v, style: EFFECT_CSS[v] || '' })),
          ...attr('textScale', (el) => { const m = /scaleX\(([\d.]+)\)/.exec(el.style.transform); return m ? Math.round(+m[1] * 100) : null },
            (v: number) => ({ style: `display: inline-block; transform: scaleX(${v / 100}); transform-origin: left` })),
          ...attr('baselineShift', (el) => { const v = el.getAttribute('data-shift'); return v ? +v : null },
            (v: number) => ({ 'data-shift': String(v), style: `position: relative; top: ${-v}pt` })),
          ...attr('shading', (el) => el.getAttribute('data-shading'),
            (v: string) => ({ 'data-shading': v, style: `background-color: ${v}` })),
          ...attr('hidden', (el) => (el.getAttribute('data-hidden') ? true : null),
            () => ({ 'data-hidden': 'true', class: 'hidden-text' })),
        },
      },
      {
        types: ['underline'],
        attributes: {
          ...attr('variant', (el) => el.getAttribute('data-variant'),
            (v: UnderlineVariant) => ({ 'data-variant': v, style: `text-decoration-style: ${UNDERLINE_CSS[v] || 'solid'}${v === 'thick' ? '; text-decoration-thickness: 2.5px' : ''}` })),
          ...attr('color', (el) => el.getAttribute('data-underline-color'),
            (v: string) => ({ 'data-underline-color': v, style: `text-decoration-color: ${v}` })),
        },
      },
      {
        types: ['strike'],
        attributes: {
          ...attr('double', (el) => (el.getAttribute('data-double') ? true : null),
            () => ({ 'data-double': 'true', style: 'text-decoration-style: double' })),
        },
      },
    ]
  },
  addCommands() {
    return {
      setTextAttr: (name, value) => ({ chain }) =>
        chain().setMark('textStyle', { [name]: value === '' ? null : value }).removeEmptyTextStyle().run(),
      setUnderlineStyle: (variant, color) => ({ chain }) => {
        if (!variant) return chain().unsetUnderline().run()
        return chain().setMark('underline', { variant: variant === 'single' ? null : variant, color: color ?? null }).run()
      },
    }
  },
})

/** A broad set of fonts people have on Windows and macOS (with free metric-compatible fallbacks). */
export const MORE_FONTS: { label: string; value: string }[] = [
  'Aptos', 'Arial', 'Arial Black', 'Arial Narrow', 'Bahnschrift', 'Book Antiqua', 'Bookman Old Style', 'Calibri', 'Calibri Light',
  'Cambria', 'Candara', 'Century Gothic', 'Comic Sans MS', 'Consolas', 'Constantia', 'Corbel', 'Courier New', 'Ebrima', 'Franklin Gothic Medium',
  'Gabriola', 'Garamond', 'Georgia', 'Gill Sans MT', 'Helvetica', 'Impact', 'Lucida Console', 'Lucida Sans Unicode', 'Palatino Linotype',
  'Rockwell', 'Segoe Print', 'Segoe Script', 'Segoe UI', 'Sitka Text', 'Sylfaen', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana',
].map((f) => ({ label: f, value: /\s/.test(f) ? `"${f}"` : f }))

/** Fonts installed on this computer, where the browser lets us ask (Chromium/Electron). */
export async function systemFonts(): Promise<string[]> {
  const q = (window as unknown as { queryLocalFonts?: () => Promise<{ family: string }[]> }).queryLocalFonts
  if (!q) return []
  try {
    const list = await q()
    return [...new Set(list.map((f) => f.family))].sort((a, b) => a.localeCompare(b))
  } catch {
    return []
  }
}
