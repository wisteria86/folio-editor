import { cleanPlainText, tidyText } from './smartPaste'
import { detectSource, embedImages, normalizePastedHtml, type PasteMode, type PasteSource } from './pasteNormalize'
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
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { DOMParser as PMDOMParser } from '@tiptap/pm/model'
import { TextEffects } from './textfx'
import { BLOCK_EXTENSIONS } from './blocks'
import { ListFormat } from './lists'
import { ReadAloudHighlight } from './readAloud'
import { TableFormula } from './tableFormula'
import { MergeField } from './merge'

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
const toastSoon = (msg: string) => setTimeout(() => window.dispatchEvent(new CustomEvent('folio:toast', { detail: msg })), 50)

export interface PasteRecord { from: number; to: number; html: string; text: string; source: PasteSource; mode: PasteMode }

/**
 * Paste that keeps its shape: HTML from Word, Google Docs, LibreOffice and web pages is
 * normalised so headings, nested lists, tables, colours and fonts come through intact.
 * Plain text with hard line breaks (PDFs, e-mail) becomes real paragraphs and lists.
 * After each paste, a "Paste options" button lets you switch to matching the document or text only.
 */
export const CleanPaste = Extension.create({
  name: 'pasteStyle',
  addStorage() {
    return { keepFormatting: true, bypass: false, last: null as PasteRecord | null }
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
          handlePaste(view, event) {
            if (storage.bypass) return false
            const data = event.clipboardData
            if (!data) return false
            if (Array.from(data.files).some((f) => f.type.startsWith('image/')) && !data.getData('text/html')) return false
            const $from = view.state.selection.$from
            if ($from.parent.type.spec.code) return false
            const html = data.getData('text/html')
            const text = data.getData('text/plain')
            if (!html && !text) return false
            const shift = (view as unknown as { input?: { shiftKey?: boolean } }).input?.shiftKey
            const mode: PasteMode = shift ? 'text' : storage.keepFormatting ? 'keep' : 'match'
            pasteInto(view, storage, html, text, mode)
            return true
          },
        },
      }),
    ]
  },
})

function pasteInto(view: EditorView, storage: { bypass: boolean; last: PasteRecord | null }, html: string, text: string, mode: PasteMode) {
  const from = view.state.selection.from
  const sizeBefore = view.state.doc.content.size - (view.state.selection.to - view.state.selection.from)
  let source: PasteSource = 'web'
  let fixes = 0
  storage.bypass = true
  try {
    if (mode === 'text' || !html) {
      const plain = text || new DOMParser().parseFromString(html, 'text/html').body.innerText
      if (/\n/.test(plain.trim())) {
        const r = cleanPlainText(plain)
        fixes = r.fixes
        insertHtml(view, r.html)
      } else {
        const t = tidyText(plain)
        fixes = t.fixes
        view.dispatch(view.state.tr.insertText(t.text).scrollIntoView())
      }
    } else {
      if (detectSource(html) === 'folio' && mode === 'keep') {
        // Copying inside Folio: ProseMirror already knows exactly what was copied.
        source = 'folio'
        view.pasteHTML(html)
      } else {
        const r = normalizePastedHtml(html, mode)
        source = r.source
        fixes = r.fixes
        insertHtml(view, r.html)
      }
    }
  } finally {
    storage.bypass = false
  }
  const to = from + (view.state.doc.content.size - sizeBefore)
  // Drop empty text-style marks left behind (they carry no formatting).
  const ts = view.state.schema.marks.textStyle
  if (ts) {
    const tr = view.state.tr
    view.state.doc.nodesBetween(from, Math.min(Math.max(from, to), view.state.doc.content.size), (n, pos) => {
      if (!n.isText) return
      const m = n.marks.find((x) => x.type === ts)
      if (m && Object.values(m.attrs).every((v) => v == null || v === '' || v === false)) tr.removeMark(pos, pos + n.nodeSize, m)
    })
    if (tr.docChanged) view.dispatch(tr.setMeta('addToHistory', false))
  }
  storage.last = { from, to: Math.max(from, to), html, text, source, mode }
  window.dispatchEvent(new CustomEvent('folio:pasted', { detail: storage.last }))
  if (fixes && mode !== 'keep') toastSoon(`Smart paste joined broken lines and fixed ${fixes} spacing ${fixes === 1 ? 'problem' : 'problems'}.`)
  void embedPastedImages(view, from, Math.max(from, to))
}

/** Swaps the last paste for the same clipboard content pasted another way. */
export function repasteAs(editor: { view: EditorView; storage: Record<string, unknown> }, mode: PasteMode) {
  const storage = editor.storage.pasteStyle as { bypass: boolean; last: PasteRecord | null }
  const last = storage?.last
  if (!last) return
  const view = editor.view
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, last.from, Math.min(last.to, view.state.doc.content.size))))
  pasteInto(view, storage, last.html, last.text, mode)
}

/** Pastes HTML. Into an empty paragraph, the pasted blocks replace it whole so their styles survive. */
function insertHtml(view: EditorView, html: string) {
  const { $from, empty } = view.state.selection
  const parent = $from.parent
  if (empty && parent.isTextblock && parent.content.size === 0 && $from.depth >= 1) {
    const dom = document.createElement('div')
    dom.innerHTML = html
    const content = PMDOMParser.fromSchema(view.state.schema).parse(dom).content
    if (content.childCount) {
      const start = $from.before()
      try {
        const tr = view.state.tr.replaceWith(start, $from.after(), content)
        const end = start + content.size
        tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(end, tr.doc.content.size)), -1))
        view.dispatch(tr.scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'))
        return
      } catch { /* fall back to the normal paste below */ }
    }
  }
  view.pasteHTML(html)
}

/** Copies pictures that point at a local file or a web address into the document. */
async function embedPastedImages(view: EditorView, from: number, to: number) {
  const urls = new Set<string>()
  view.state.doc.nodesBetween(from, Math.min(to, view.state.doc.content.size), (n) => {
    if (n.type.name === 'image' && typeof n.attrs.src === 'string' && /^(https?|file|blob):/.test(n.attrs.src)) urls.add(n.attrs.src)
  })
  if (!urls.size) return
  const map = await embedImages([...urls])
  if (!map.size) return
  const tr = view.state.tr
  view.state.doc.descendants((n, pos) => {
    if (n.type.name === 'image' && map.has(n.attrs.src)) tr.setNodeMarkup(pos, undefined, { ...n.attrs, src: map.get(n.attrs.src) })
  })
  if (tr.docChanged) view.dispatch(tr.setMeta('addToHistory', false))
}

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
    ReadAloudHighlight,
    TableFormula,
    MergeField,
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
