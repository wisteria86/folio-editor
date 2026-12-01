import { Node, mergeAttributes, Extension } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { TextStyle, Color, FontFamily, FontSize, LineHeight } from '@tiptap/extension-text-style'
import Highlight from '@tiptap/extension-highlight'
import TextAlign from '@tiptap/extension-text-align'
import { TableRow } from '@tiptap/extension-table'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import { MATH_EXTENSIONS } from './math'
import { TRACK_EXTENSIONS } from './track'
import { Pagination } from './pagination'
import { COMMENT_EXTENSIONS, FORMATTING_EXTENSIONS, FormattedTable, FormattedTableCell, FormattedTableHeader, AlignedImage } from './formatting'
import Subscript from '@tiptap/extension-subscript'
import Superscript from '@tiptap/extension-superscript'
import { Placeholder, CharacterCount } from '@tiptap/extensions'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { TextEffects } from './textfx'
import { BLOCK_EXTENSIONS } from './blocks'
import { ListFormat } from './lists'

declare module '@tiptap/react' {
  interface Commands<ReturnType> {
    pageBreak: { setPageBreak: () => ReturnType }
    pasteStyle: { setPasteKeepsFormatting: (keep: boolean) => ReturnType }
  }
}

/** A hard page break, like Ctrl+Enter in Word. */
export const PageBreak = Node.create({
  name: 'pageBreak',
  group: 'block',
  atom: true,
  selectable: true,
  parseHTML() {
    return [
      { tag: 'div[data-page-break]' },
      // Word and most HTML exporters mark page breaks with this CSS
      { tag: 'br[style*="page-break-before"]' },
      { tag: 'div[style*="page-break-after: always"]' },
    ]
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-page-break': '', class: 'page-break', style: 'page-break-after: always' })]
  },
  addCommands() {
    return {
      setPageBreak: () => ({ chain }) =>
        chain().insertContent([{ type: 'pageBreak' }, { type: 'paragraph' }]).run(),
    }
  },
  addKeyboardShortcuts() {
    return { 'Mod-Enter': () => this.editor.commands.setPageBreak() }
  },
})

/**
 * Paste behaviour: by default pasted text takes the document's styles
 * (fonts, colours and sizes from the source are dropped; bold, italic,
 * links, lists, headings and tables are kept).
 */
export const CleanPaste = Extension.create({
  name: 'pasteStyle',
  addStorage() {
    return { keepFormatting: false }
  },
  addCommands() {
    return {
      setPasteKeepsFormatting: (keep: boolean) => () => {
        this.storage.keepFormatting = keep
        return true
      },
    }
  },
  addProseMirrorPlugins() {
    const storage = this.storage
    return [
      new Plugin({
        key: new PluginKey('cleanPaste'),
        props: {
          transformPastedHTML(html: string) {
            if (storage.keepFormatting) return html
            return html
              .replace(/\s(style|class|face|color|size)="[^"]*"/gi, '')
              .replace(/<\/?(font|span)[^>]*>/gi, '')
          },
        },
      }),
    ]
  },
})

export const FONT_FAMILIES = [
  { label: 'Default (Calibri)', value: '' },
  { label: 'Georgia', value: 'Georgia, serif' },
  { label: 'Times New Roman', value: '"Times New Roman", Times, serif' },
  { label: 'Arial', value: 'Arial, Helvetica, sans-serif' },
  { label: 'Calibri', value: 'Calibri, Carlito, sans-serif' },
  { label: 'Cambria', value: 'Cambria, Caladea, serif' },
  { label: 'Garamond', value: 'Garamond, "EB Garamond", serif' },
  { label: 'Courier New', value: '"Courier New", Courier, monospace' },
]

export const FONT_SIZES = ['8pt', '9pt', '10pt', '11pt', '12pt', '14pt', '16pt', '18pt', '20pt', '24pt', '28pt', '36pt', '48pt', '72pt']

export function buildExtensions() {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4] },
      link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
    }),
    TextStyle,
    Color,
    FontFamily,
    FontSize,
    LineHeight,
    Highlight.configure({ multicolor: true }),
    TextAlign.configure({ types: ['heading', 'paragraph'], alignments: ['left', 'center', 'right', 'justify'] }),
    AlignedImage.configure({
      inline: false,
      allowBase64: true,
      resize: { enabled: true, directions: ['bottom-right', 'bottom-left', 'top-right', 'top-left'], minWidth: 40, minHeight: 20, alwaysPreserveAspectRatio: true },
    }),
    FormattedTable.configure({ resizable: true, lastColumnResizable: false }),
    TableRow,
    FormattedTableCell,
    FormattedTableHeader,
    TaskList,
    TaskItem.configure({ nested: true }),
    ...FORMATTING_EXTENSIONS,
    ...COMMENT_EXTENSIONS(),
    ...MATH_EXTENSIONS(),
    ...TRACK_EXTENSIONS(),
    TextEffects,
    ...BLOCK_EXTENSIONS(),
    ListFormat,
    Pagination,
    Subscript,
    Superscript,
    PageBreak,
    CleanPaste,
    CharacterCount,
    Placeholder.configure({
      placeholder: ({ node }) =>
        node.type.name === 'heading' ? 'Heading' : 'Start writing, or type / for blocks',
    }),
  ]
}
