// List numbering formats (1. a. i. A. I. and 1.1.1 legal numbering), custom bullet
// symbols, and real tab characters, as in Word.
import { Extension } from '@tiptap/react'

export type NumberFormat = 'decimal' | 'lower-alpha' | 'upper-alpha' | 'lower-roman' | 'upper-roman' | 'legal' | 'decimal-leading-zero'

declare module '@tiptap/react' {
  interface Commands<ReturnType> {
    listFormat: {
      setNumberFormat: (f: NumberFormat | null) => ReturnType
      setBulletSymbol: (symbol: string | null) => ReturnType
      insertTab: () => ReturnType
    }
  }
}

export const NUMBER_FORMATS: { id: NumberFormat; label: string }[] = [
  { id: 'decimal', label: '1. 2. 3.' },
  { id: 'legal', label: '1. 1.1 1.1.1' },
  { id: 'lower-alpha', label: 'a. b. c.' },
  { id: 'upper-alpha', label: 'A. B. C.' },
  { id: 'lower-roman', label: 'i. ii. iii.' },
  { id: 'upper-roman', label: 'I. II. III.' },
  { id: 'decimal-leading-zero', label: '01. 02. 03.' },
]

/** CSS list-style-type values Word users expect, plus any symbol (quoted string). */
export const BULLET_SYMBOLS: { value: string; label: string }[] = [
  { value: 'disc', label: '●' }, { value: 'circle', label: '○' }, { value: 'square', label: '■' },
  { value: '"➤  "', label: '➤' }, { value: '"✓  "', label: '✓' }, { value: '"◆  "', label: '◆' },
  { value: '"★  "', label: '★' }, { value: '"➢  "', label: '➢' }, { value: '"–  "', label: '–' },
  { value: '"→  "', label: '→' }, { value: '"♦  "', label: '♦' }, { value: '"❖  "', label: '❖' },
]

export const ListFormat = Extension.create({
  name: 'listFormat',
  addGlobalAttributes() {
    return [{
      types: ['orderedList'],
      attributes: {
        numberFormat: {
          default: null,
          parseHTML: (el) => el.getAttribute('data-number-format') || (el.getAttribute('type') === 'a' ? 'lower-alpha' : el.getAttribute('type') === 'A' ? 'upper-alpha' : el.getAttribute('type') === 'i' ? 'lower-roman' : el.getAttribute('type') === 'I' ? 'upper-roman' : null),
          renderHTML: (a) => (a.numberFormat ? { 'data-number-format': a.numberFormat, style: a.numberFormat === 'legal' ? '' : `list-style-type: ${a.numberFormat}` } : {}),
        },
      },
    }]
  },
  addCommands() {
    return {
      setNumberFormat: (f) => ({ chain, editor }) => {
        const c = chain()
        if (!editor.isActive('orderedList')) c.toggleOrderedList()
        return c.updateAttributes('orderedList', { numberFormat: f }).run()
      },
      setBulletSymbol: (symbol) => ({ chain, editor }) => {
        const c = chain()
        if (!editor.isActive('bulletList')) c.toggleBulletList()
        return c.updateAttributes('bulletList', { bulletStyle: symbol }).run()
      },
      insertTab: () => ({ commands }) => commands.insertContent('\t'),
    }
  },
  // Lists and tables use Tab first (indent a list item, move to the next cell).
  priority: 10,
  addKeyboardShortcuts() {
    return {
      Tab: () => {
        const e = this.editor
        if (e.isActive('listItem') || e.isActive('taskItem') || e.isActive('table') || e.isActive('codeBlock')) return false
        return e.commands.insertTab()
      },
    }
  },
})

/** Legal (1.1.1) numbering uses CSS counters. */
export const LIST_CSS = `
ol[data-number-format="legal"], ol[data-number-format="legal"] ol { list-style: none; counter-reset: legal; padding-left: 0; }
ol[data-number-format="legal"] li { counter-increment: legal; position: relative; padding-left: 2.6em; }
ol[data-number-format="legal"] li::before { content: counters(legal, ".") ". "; position: absolute; left: 0; }
ol[data-number-format="legal"] ol li { padding-left: 3.4em; }
`
