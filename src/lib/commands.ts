import type { Editor } from '@tiptap/react'
import { modKey } from './platform'
import { isTracking } from './track'

export type ExportFormat = 'pdf' | 'docx' | 'odt' | 'rtf' | 'epub' | 'html' | 'md' | 'txt' | 'folio'

export interface AppActions {
  newDoc(): void
  open(): void
  save(): void
  saveAs(): void
  exportAs(format: ExportFormat): void
  print(): void
  toggleFocus(): void
  toggleTheme(): void
  toggleOutline(): void
  toggleInspector(): void
  openFind(): void
  insertImage(): void
  insertLink(): void
  pageSetup(): void
  insertTable(): void
  insertSymbol(): void
  insertEquation(display?: boolean): void
  showChanges(): void
  showCheck(): void
  readAloud(): void
  fillFields(): void
  mailMerge(): void
  library(): void
  toggleToolbar(): void
  addPageNumbers(): void
  formatPainter(): void
  addComment(): void
  showHistory(): void
  showComments(): void
}

export interface Command {
  id: string
  title: string
  group: 'Format' | 'Insert' | 'Blocks' | 'File' | 'View' | 'Edit' | 'Table'
  keywords?: string
  shortcut?: string
  /** shows in the "/" menu */
  slash?: boolean
  /** hidden from the palette unless true */
  when?: (editor: Editor) => boolean
  run(editor: Editor, app: AppActions): void
}

const k = (s: string) => s.replace('Mod', modKey)
const inTable = (e: Editor) => e.isActive('table')

export const COMMANDS: Command[] = [
  // Blocks (also in the slash menu)
  { id: 'p', title: 'Body text', group: 'Blocks', keywords: 'paragraph normal text', shortcut: k('Mod+Alt+0'), slash: true, run: (e) => e.chain().focus().setParagraph().run() },
  { id: 'h1', title: 'Heading 1', group: 'Blocks', keywords: 'title h1', shortcut: k('Mod+Alt+1'), slash: true, run: (e) => e.chain().focus().toggleHeading({ level: 1 }).run() },
  { id: 'h2', title: 'Heading 2', group: 'Blocks', keywords: 'subtitle h2', shortcut: k('Mod+Alt+2'), slash: true, run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run() },
  { id: 'h3', title: 'Heading 3', group: 'Blocks', keywords: 'h3', shortcut: k('Mod+Alt+3'), slash: true, run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run() },
  { id: 'h4', title: 'Heading 4', group: 'Blocks', keywords: 'h4', slash: true, run: (e) => e.chain().focus().toggleHeading({ level: 4 }).run() },
  { id: 'ul', title: 'Bulleted list', group: 'Blocks', keywords: 'bullet unordered', shortcut: k('Mod+Shift+8'), slash: true, run: (e) => e.chain().focus().toggleBulletList().run() },
  { id: 'ol', title: 'Numbered list', group: 'Blocks', keywords: 'ordered numbers', shortcut: k('Mod+Shift+7'), slash: true, run: (e) => e.chain().focus().toggleOrderedList().run() },
  { id: 'quote', title: 'Quote', group: 'Blocks', keywords: 'blockquote citation', shortcut: k('Mod+Shift+B'), slash: true, run: (e) => e.chain().focus().toggleBlockquote().run() },
  { id: 'code', title: 'Code block', group: 'Blocks', keywords: 'pre monospace', slash: true, run: (e) => e.chain().focus().toggleCodeBlock().run() },

  // Insert
  { id: 'table', title: 'Table…', group: 'Insert', keywords: 'grid rows columns', slash: true, run: (_e, a) => a.insertTable() },
  { id: 'task', title: 'Checklist', group: 'Blocks', keywords: 'todo task checkbox', shortcut: k('Mod+Shift+9'), slash: true, run: (e) => e.chain().focus().toggleTaskList().run() },
  { id: 'footnote', title: 'Footnote', group: 'Insert', keywords: 'note reference citation', shortcut: k('Mod+Alt+F'), slash: true, run: (e) => e.chain().focus().insertFootnote('').run() },
  { id: 'toc', title: 'Table of contents', group: 'Insert', keywords: 'toc contents index headings', slash: true, run: (e) => e.chain().focus().insertTableOfContents().run() },
  { id: 'track-changes', title: 'Track changes on/off', group: 'Edit', keywords: 'suggest suggesting revisions redline markup', shortcut: k('Mod+Shift+E'), run: (e) => e.chain().focus().setTrackChanges(!isTracking(e.state)).run() },
  { id: 'accept-all', title: 'Accept all changes', group: 'Edit', keywords: 'track revisions', run: (e) => e.chain().focus().acceptAllChanges().run() },
  { id: 'reject-all', title: 'Reject all changes', group: 'Edit', keywords: 'track revisions', run: (e) => e.chain().focus().rejectAllChanges().run() },
  { id: 'read-aloud', title: 'Read aloud', group: 'Edit', keywords: 'speak voice listen tts proofread', run: (_e, a) => a.readAloud() },
  { id: 'library', title: 'Library: find and search all documents', group: 'File', keywords: 'home recent files folders search open documents', run: (_e, a) => a.library() },
  { id: 'fill-fields', title: 'Fill in fields', group: 'Edit', keywords: 'template form placeholder {{ variables answers', run: (_e, a) => a.fillFields() },
  { id: 'mail-merge', title: 'Mail merge from a spreadsheet', group: 'File', keywords: 'csv excel letters labels certificates batch fields', run: (_e, a) => a.mailMerge() },
  { id: 'insert-field', title: 'Field (fill-in blank)', group: 'Insert', keywords: 'merge placeholder variable {{', slash: true, run: (_e, a) => a.fillFields() },
  { id: 'check-document', title: 'Check document for formatting problems', group: 'Edit', keywords: 'checker lint tidy clean fix spaces headings fonts consistency', run: (_e, a) => a.showCheck() },
  { id: 'show-changes', title: 'Show tracked changes', group: 'Edit', keywords: 'track revisions list', run: (_e, a) => a.showChanges() },
  { id: 'equation', title: 'Equation', group: 'Insert', keywords: 'math formula latex fraction', shortcut: 'Alt+=', slash: true, run: (_e, a) => a.insertEquation(false) },
  { id: 'equation-block', title: 'Equation on its own line', group: 'Insert', keywords: 'math formula latex display block', slash: true, run: (_e, a) => a.insertEquation(true) },
  { id: 'symbol', title: 'Symbol…', group: 'Insert', keywords: 'special character copyright degree euro arrow', slash: true, run: (_e, a) => a.insertSymbol() },
  { id: 'page-numbers', title: 'Page numbers', group: 'Insert', keywords: 'footer header numbering', slash: true, run: (_e, a) => a.addPageNumbers() },
  { id: 'image', title: 'Image…', group: 'Insert', keywords: 'picture photo', slash: true, run: (_e, a) => a.insertImage() },
  { id: 'link', title: 'Link…', group: 'Insert', keywords: 'url hyperlink', shortcut: k('Mod+L'), run: (_e, a) => a.insertLink() },
  { id: 'pagebreak', title: 'Page break', group: 'Insert', keywords: 'new page', shortcut: k('Mod+Enter'), slash: true, run: (e) => e.chain().focus().setPageBreak().run() },
  { id: 'hr', title: 'Divider line', group: 'Insert', keywords: 'horizontal rule separator', slash: true, run: (e) => e.chain().focus().setHorizontalRule().run() },
  { id: 'date', title: "Today's date", group: 'Insert', keywords: 'time now', slash: true, run: (e) => e.chain().focus().insertContent(new Date().toLocaleDateString(undefined, { dateStyle: 'long' })).run() },

  // Format
  { id: 'bold', title: 'Bold', group: 'Format', shortcut: k('Mod+B'), run: (e) => e.chain().focus().toggleBold().run() },
  { id: 'italic', title: 'Italic', group: 'Format', shortcut: k('Mod+I'), run: (e) => e.chain().focus().toggleItalic().run() },
  { id: 'underline', title: 'Underline', group: 'Format', shortcut: k('Mod+U'), run: (e) => e.chain().focus().toggleUnderline().run() },
  { id: 'strike', title: 'Strikethrough', group: 'Format', shortcut: k('Mod+Shift+S'), run: (e) => e.chain().focus().toggleStrike().run() },
  { id: 'sup', title: 'Superscript', group: 'Format', shortcut: k('Mod+.'), run: (e) => e.chain().focus().toggleSuperscript().run() },
  { id: 'sub', title: 'Subscript', group: 'Format', shortcut: k('Mod+,'), run: (e) => e.chain().focus().toggleSubscript().run() },
  { id: 'highlight', title: 'Highlight', group: 'Format', keywords: 'marker yellow', shortcut: k('Mod+Shift+H'), run: (e) => e.chain().focus().toggleHighlight({ color: '#fff59d' }).run() },
  { id: 'clear', title: 'Clear formatting', group: 'Format', keywords: 'reset plain remove styles', shortcut: k('Mod+\\'), run: (e) => e.chain().focus().unsetAllMarks().clearNodes().run() },
  { id: 'left', title: 'Align left', group: 'Format', shortcut: k('Mod+Shift+L'), run: (e) => e.chain().focus().setTextAlign('left').run() },
  { id: 'center', title: 'Align center', group: 'Format', shortcut: k('Mod+Shift+E'), run: (e) => e.chain().focus().setTextAlign('center').run() },
  { id: 'right', title: 'Align right', group: 'Format', shortcut: k('Mod+Shift+R'), run: (e) => e.chain().focus().setTextAlign('right').run() },
  { id: 'justify', title: 'Justify', group: 'Format', shortcut: k('Mod+Shift+J'), run: (e) => e.chain().focus().setTextAlign('justify').run() },
  { id: 'lh1', title: 'Line spacing: single', group: 'Format', keywords: 'line height', run: (e) => e.chain().focus().setParagraphFormat({ lineHeight: '1.15' }).run() },
  { id: 'lh15', title: 'Line spacing: 1.5', group: 'Format', keywords: 'line height', run: (e) => e.chain().focus().setParagraphFormat({ lineHeight: '1.5' }).run() },
  { id: 'lh2', title: 'Line spacing: double', group: 'Format', keywords: 'line height', run: (e) => e.chain().focus().setParagraphFormat({ lineHeight: '2' }).run() },
  { id: 'indent', title: 'Increase indent', group: 'Format', keywords: 'tab right', shortcut: k('Mod+M'), run: (e) => e.chain().focus().indentParagraph().run() },
  { id: 'outdent', title: 'Decrease indent', group: 'Format', keywords: 'left', shortcut: k('Mod+Shift+M'), run: (e) => e.chain().focus().outdentParagraph().run() },
  { id: 'first-line', title: 'First-line indent', group: 'Format', keywords: 'paragraph indent', run: (e) => e.chain().focus().setParagraphFormat({ firstLine: 1.27 }).run() },
  { id: 'hanging', title: 'Hanging indent', group: 'Format', keywords: 'paragraph indent bibliography', run: (e) => e.chain().focus().setParagraphFormat({ firstLine: -1.27, indent: 1.27 }).run() },
  { id: 'no-space', title: 'Remove space after paragraph', group: 'Format', keywords: 'spacing compact', run: (e) => e.chain().focus().setParagraphFormat({ spaceAfter: 0 }).run() },
  { id: 'upper', title: 'UPPERCASE', group: 'Format', keywords: 'change case capitals', run: (e) => e.chain().focus().changeCase('upper').run() },
  { id: 'lower', title: 'lowercase', group: 'Format', keywords: 'change case', run: (e) => e.chain().focus().changeCase('lower').run() },
  { id: 'title-case', title: 'Capitalize Each Word', group: 'Format', keywords: 'change case title', run: (e) => e.chain().focus().changeCase('title').run() },
  { id: 'sentence-case', title: 'Sentence case', group: 'Format', keywords: 'change case', run: (e) => e.chain().focus().changeCase('sentence').run() },
  { id: 'painter', title: 'Format painter', group: 'Format', keywords: 'copy formatting', run: (_e, a) => a.formatPainter() },
  { id: 'num-a', title: 'Numbering: a, b, c', group: 'Format', keywords: 'list letters', when: (e) => e.isActive('orderedList'), run: (e) => e.chain().focus().updateAttributes('orderedList', { type: 'a' }).run() },
  { id: 'num-i', title: 'Numbering: i, ii, iii', group: 'Format', keywords: 'list roman', when: (e) => e.isActive('orderedList'), run: (e) => e.chain().focus().updateAttributes('orderedList', { type: 'i' }).run() },
  { id: 'num-1', title: 'Numbering: 1, 2, 3', group: 'Format', keywords: 'list numbers', when: (e) => e.isActive('orderedList'), run: (e) => e.chain().focus().updateAttributes('orderedList', { type: null }).run() },

  // Table
  { id: 'row-after', title: 'Add row below', group: 'Table', when: inTable, run: (e) => e.chain().focus().addRowAfter().run() },
  { id: 'row-before', title: 'Add row above', group: 'Table', when: inTable, run: (e) => e.chain().focus().addRowBefore().run() },
  { id: 'col-after', title: 'Add column right', group: 'Table', when: inTable, run: (e) => e.chain().focus().addColumnAfter().run() },
  { id: 'col-before', title: 'Add column left', group: 'Table', when: inTable, run: (e) => e.chain().focus().addColumnBefore().run() },
  { id: 'row-del', title: 'Delete row', group: 'Table', when: inTable, run: (e) => e.chain().focus().deleteRow().run() },
  { id: 'col-del', title: 'Delete column', group: 'Table', when: inTable, run: (e) => e.chain().focus().deleteColumn().run() },
  { id: 'merge', title: 'Merge cells', group: 'Table', when: inTable, run: (e) => e.chain().focus().mergeCells().run() },
  { id: 'split', title: 'Split cell', group: 'Table', when: inTable, run: (e) => e.chain().focus().splitCell().run() },
  { id: 'header-col', title: 'Toggle header column', group: 'Table', when: inTable, run: (e) => e.chain().focus().toggleHeaderColumn().run() },
  { id: 'borders-none', title: 'Table borders: none', group: 'Table', when: inTable, run: (e) => e.chain().focus().updateAttributes('table', { borders: 'none' }).run() },
  { id: 'borders-all', title: 'Table borders: all', group: 'Table', when: inTable, run: (e) => e.chain().focus().updateAttributes('table', { borders: 'all' }).run() },
  { id: 'cell-shade', title: 'Shade cell grey', group: 'Table', keywords: 'background fill colour', when: inTable, run: (e) => e.chain().focus().setCellAttribute2('background', '#f2f2f2').run() },
  { id: 'header-row', title: 'Toggle header row', group: 'Table', when: inTable, run: (e) => e.chain().focus().toggleHeaderRow().run() },
  { id: 'table-del', title: 'Delete table', group: 'Table', when: inTable, run: (e) => e.chain().focus().deleteTable().run() },

  // Review
  { id: 'comment', title: 'New comment', group: 'Edit', keywords: 'note review annotate', shortcut: k('Mod+Alt+M'), run: (_e, a) => a.addComment() },
  { id: 'comments', title: 'Show comments', group: 'View', keywords: 'review notes', run: (_e, a) => a.showComments() },
  { id: 'history', title: 'Version history…', group: 'File', keywords: 'versions restore backup revert previous', shortcut: k('Mod+Alt+Shift+H'), run: (_e, a) => a.showHistory() },

  // Edit
  { id: 'undo', title: 'Undo', group: 'Edit', shortcut: k('Mod+Z'), run: (e) => e.chain().focus().undo().run() },
  { id: 'redo', title: 'Redo', group: 'Edit', shortcut: k('Mod+Shift+Z'), run: (e) => e.chain().focus().redo().run() },
  { id: 'find', title: 'Find and replace', group: 'Edit', keywords: 'search', shortcut: k('Mod+F'), run: (_e, a) => a.openFind() },
  { id: 'select-all', title: 'Select all', group: 'Edit', shortcut: k('Mod+A'), run: (e) => e.chain().focus().selectAll().run() },

  // File
  { id: 'new', title: 'New document from template…', group: 'File', keywords: 'blank letter resume cv report essay memo meeting', shortcut: k('Mod+N'), run: (_e, a) => a.newDoc() },
  { id: 'open', title: 'Open…', group: 'File', keywords: 'load file docx odt rtf', shortcut: k('Mod+O'), run: (_e, a) => a.open() },
  { id: 'save', title: 'Save', group: 'File', shortcut: k('Mod+S'), run: (_e, a) => a.save() },
  { id: 'save-as', title: 'Save as…', group: 'File', shortcut: k('Mod+Shift+S'), run: (_e, a) => a.saveAs() },
  { id: 'export-pdf', title: 'Export as PDF', group: 'File', keywords: 'pdf print', run: (_e, a) => a.exportAs('pdf') },
  { id: 'export-docx', title: 'Export as Word (.docx)', group: 'File', keywords: 'word microsoft', run: (_e, a) => a.exportAs('docx') },
  { id: 'export-odt', title: 'Export as OpenDocument (.odt)', group: 'File', keywords: 'libreoffice openoffice google docs', run: (_e, a) => a.exportAs('odt') },
  { id: 'export-epub', title: 'Export as e-book (.epub)', group: 'File', keywords: 'kindle kobo ebook reader', run: (_e, a) => a.exportAs('epub') },
  { id: 'export-rtf', title: 'Export as Rich Text (.rtf)', group: 'File', keywords: 'wordpad textedit', run: (_e, a) => a.exportAs('rtf') },
  { id: 'export-html', title: 'Export as web page (.html)', group: 'File', keywords: 'html web', run: (_e, a) => a.exportAs('html') },
  { id: 'export-md', title: 'Export as Markdown (.md)', group: 'File', keywords: 'markdown md', run: (_e, a) => a.exportAs('md') },
  { id: 'export-folio', title: 'Save a copy as Folio document (.folio)', group: 'File', keywords: 'native lossless', run: (_e, a) => a.exportAs('folio') },
  { id: 'export-txt', title: 'Export as plain text (.txt)', group: 'File', keywords: 'text txt', run: (_e, a) => a.exportAs('txt') },
  { id: 'print', title: 'Print…', group: 'File', shortcut: k('Mod+P'), run: (_e, a) => a.print() },
  { id: 'page-setup', title: 'Page setup…', group: 'File', keywords: 'margins paper size a4 letter landscape orientation', run: (_e, a) => a.pageSetup() },

  // View
  { id: 'focus', title: 'Focus mode', group: 'View', keywords: 'distraction free zen', shortcut: k('Mod+Shift+F'), run: (_e, a) => a.toggleFocus() },
  { id: 'theme', title: 'Toggle dark theme', group: 'View', keywords: 'dark light night', run: (_e, a) => a.toggleTheme() },
  { id: 'outline', title: 'Show or hide outline', group: 'View', keywords: 'navigation headings sidebar', shortcut: k('Mod+Shift+O'), run: (_e, a) => a.toggleOutline() },
  { id: 'toolbar', title: 'Show or hide toolbar', group: 'View', keywords: 'ribbon formatting bar', shortcut: k('Mod+Shift+T'), run: (_e, a) => a.toggleToolbar() },
  { id: 'inspector', title: 'Show or hide styles panel', group: 'View', keywords: 'sidebar inspector', shortcut: k('Mod+Shift+I'), run: (_e, a) => a.toggleInspector() },
]

/** Fuzzy-ish match: every word of the query must start a word in title or keywords. */
export function matchCommands(list: Command[], query: string): Command[] {
  const q = query.trim().toLowerCase()
  if (!q) return list
  const terms = q.split(/\s+/)
  const scored = list.map((c) => {
    const hay = `${c.title} ${c.keywords || ''} ${c.group}`.toLowerCase()
    const words = hay.split(/[^a-z0-9.]+/)
    let score = 0
    for (const t of terms) {
      if (c.title.toLowerCase().startsWith(t)) score += 3
      else if (words.some((w) => w.startsWith(t))) score += 2
      else if (hay.includes(t)) score += 1
      else return { c, score: -1 }
    }
    return { c, score }
  })
  return scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score).map((s) => s.c)
}
