// Word-style formatting that Tiptap doesn't ship: paragraph indents and spacing,
// change case, bullet styles, table cell shading, footnotes, table of contents.
import { Extension, Mark, Node, mergeAttributes } from '@tiptap/react'
import { TableCell, TableHeader, Table } from '@tiptap/extension-table'
import Image from '@tiptap/extension-image'
import { TextSelection } from '@tiptap/pm/state'

export const INDENT_STEP_CM = 1.27 // Word's default tab stop (0.5 inch)

export interface ParagraphFormat {
  indent?: number // left indent, cm
  firstLine?: number // cm; negative = hanging indent
  spaceBefore?: number // pt
  spaceAfter?: number // pt
  lineHeight?: string // multiple, e.g. "1.5"
  rightIndent?: number | null
  border?: string | null
  borderColor?: string | null
  borderStyle?: string | null
  borderWidth?: number | null
  shading?: string | null
  keepNext?: boolean | null
  keepLines?: boolean | null
  pageBreakBefore?: boolean | null
  styleId?: string | null
  textAlign?: string | null
}

declare module '@tiptap/react' {
  interface Commands<ReturnType> {
    paragraphFormat: {
      setParagraphFormat: (f: ParagraphFormat) => ReturnType
      indentParagraph: () => ReturnType
      outdentParagraph: () => ReturnType
    }
    textCase: { changeCase: (mode: 'upper' | 'lower' | 'title' | 'sentence' | 'toggle') => ReturnType }
    footnote: { insertFootnote: (text?: string) => ReturnType }
    tableOfContents: { insertTableOfContents: () => ReturnType }
    cellFormat: { setCellAttribute2: (name: 'background' | 'verticalAlign', value: string | null) => ReturnType }
  }
}

const num = (v: string | null | undefined) => (v == null || v === '' ? null : parseFloat(v))
const cm = (v: string) => {
  const n = parseFloat(v)
  if (Number.isNaN(n)) return null
  if (v.endsWith('pt')) return n / 28.3465
  if (v.endsWith('px')) return n / 37.795
  if (v.endsWith('in')) return n * 2.54
  if (v.endsWith('mm')) return n / 10
  return n
}
const pt = (v: string) => {
  const n = parseFloat(v)
  if (Number.isNaN(n)) return null
  if (v.endsWith('px')) return n * 0.75
  if (v.endsWith('cm')) return n * 28.3465
  return n
}
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d

/** Indents, first-line/hanging indent, space before/after and line spacing on paragraphs and headings. */
export const ParagraphFormatting = Extension.create({
  name: 'paragraphFormat',
  addGlobalAttributes() {
    return [{
      types: ['paragraph', 'heading'],
      attributes: {
        indent: {
          default: null,
          parseHTML: (el) => { const v = el.style.marginLeft; const c = v ? cm(v) : null; return c ? round(c) : null },
          renderHTML: (a) => (a.indent ? { style: `margin-left: ${a.indent}cm` } : {}),
        },
        firstLine: {
          default: null,
          parseHTML: (el) => { const v = el.style.textIndent; const c = v ? cm(v) : null; return c ? round(c) : null },
          renderHTML: (a) => (a.firstLine ? { style: `text-indent: ${a.firstLine}cm` } : {}),
        },
        spaceBefore: {
          default: null,
          parseHTML: (el) => { const v = el.style.marginTop; const p = v ? pt(v) : null; return p != null ? round(p, 1) : null },
          renderHTML: (a) => (a.spaceBefore != null ? { style: `margin-top: ${a.spaceBefore}pt` } : {}),
        },
        spaceAfter: {
          default: null,
          parseHTML: (el) => { const v = el.style.marginBottom; const p = v ? pt(v) : null; return p != null ? round(p, 1) : null },
          renderHTML: (a) => (a.spaceAfter != null ? { style: `margin-bottom: ${a.spaceAfter}pt` } : {}),
        },
        lineHeight: {
          default: null,
          parseHTML: (el) => { const v = el.style.lineHeight; return v && /^[\d.]+$/.test(v) ? v : null },
          renderHTML: (a) => (a.lineHeight ? { style: `line-height: ${a.lineHeight}` } : {}),
        },
        rightIndent: {
          default: null,
          parseHTML: (el) => { const v = el.style.marginRight; const c = v ? cm(v) : null; return c ? round(c) : null },
          renderHTML: (a) => (a.rightIndent ? { style: `margin-right: ${a.rightIndent}cm` } : {}),
        },
        /** Paragraph border: box, top, bottom, left, right, topbottom */
        border: {
          default: null,
          parseHTML: (el) => el.getAttribute('data-border'),
          renderHTML: (a) => {
            if (!a.border) return {}
            const line = `${a.borderWidth || 1}px ${a.borderStyle || 'solid'} ${a.borderColor || '#7f7f7f'}`
            const sides = a.border === 'box' ? ['top', 'right', 'bottom', 'left'] : a.border === 'topbottom' ? ['top', 'bottom'] : [a.border as string]
            return { 'data-border': a.border, style: sides.map((s) => `border-${s}: ${line}`).join('; ') + '; padding: 2pt 4pt' }
          },
        },
        borderColor: { default: null, parseHTML: (el) => el.getAttribute('data-border-color'), renderHTML: (a) => (a.borderColor ? { 'data-border-color': a.borderColor } : {}) },
        borderStyle: { default: null, parseHTML: (el) => el.getAttribute('data-border-style'), renderHTML: (a) => (a.borderStyle ? { 'data-border-style': a.borderStyle } : {}) },
        borderWidth: { default: null, parseHTML: (el) => num(el.getAttribute('data-border-width')), renderHTML: (a) => (a.borderWidth ? { 'data-border-width': String(a.borderWidth) } : {}) },
        shading: {
          default: null,
          parseHTML: (el) => el.getAttribute('data-shading'),
          renderHTML: (a) => (a.shading ? { 'data-shading': a.shading, style: `background-color: ${a.shading}` } : {}),
        },
        keepNext: { default: null, parseHTML: (el) => (el.getAttribute('data-keep-next') ? true : null), renderHTML: (a) => (a.keepNext ? { 'data-keep-next': 'true', style: 'break-after: avoid' } : {}) },
        keepLines: { default: null, parseHTML: (el) => (el.getAttribute('data-keep-lines') ? true : null), renderHTML: (a) => (a.keepLines ? { 'data-keep-lines': 'true', style: 'break-inside: avoid' } : {}) },
        pageBreakBefore: { default: null, parseHTML: (el) => (el.getAttribute('data-break-before') || el.style.breakBefore === 'page' ? true : null), renderHTML: (a) => (a.pageBreakBefore ? { 'data-break-before': 'true', style: 'break-before: page' } : {}) },
        /** A named style (built-in like "title", or one the user made) */
        styleId: { default: null, parseHTML: (el) => el.getAttribute('data-style'), renderHTML: (a) => (a.styleId ? { 'data-style': a.styleId } : {}) },
      },
    }]
  },
  addCommands() {
    const update = (fn: (attrs: Record<string, unknown>) => Record<string, unknown>) =>
      ({ tr, state, dispatch }: { tr: import('@tiptap/pm/state').Transaction; state: import('@tiptap/pm/state').EditorState; dispatch?: unknown }) => {
        const { from, to } = state.selection
        let changed = false
        state.doc.nodesBetween(from, to, (node, pos) => {
          if (node.type.name === 'paragraph' || node.type.name === 'heading') {
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...fn(node.attrs) })
            changed = true
          }
          return !['paragraph', 'heading'].includes(node.type.name)
        })
        if (changed && dispatch) (dispatch as (t: typeof tr) => void)(tr)
        return changed
      }
    return {
      setParagraphFormat: (f) => update(() => f as Record<string, unknown>),
      indentParagraph: () => ({ editor, ...rest }) => {
        if (editor.isActive('listItem') || editor.isActive('taskItem')) {
          return editor.commands.sinkListItem(editor.isActive('taskItem') ? 'taskItem' : 'listItem')
        }
        return update((a) => ({ indent: round(((a.indent as number) || 0) + INDENT_STEP_CM) }))(rest as never)
      },
      outdentParagraph: () => ({ editor, ...rest }) => {
        if (editor.isActive('listItem') || editor.isActive('taskItem')) {
          return editor.commands.liftListItem(editor.isActive('taskItem') ? 'taskItem' : 'listItem')
        }
        return update((a) => {
          const n = round(((a.indent as number) || 0) - INDENT_STEP_CM)
          return { indent: n > 0.01 ? n : null }
        })(rest as never)
      },
    }
  },
  addKeyboardShortcuts() {
    return {
      'Mod-m': () => this.editor.commands.indentParagraph(),
      'Mod-Shift-m': () => this.editor.commands.outdentParagraph(),
    }
  },
})

/** UPPER CASE, lower case, Title Case, Sentence case, keeping formatting. */
export const TextCase = Extension.create({
  name: 'textCase',
  addCommands() {
    return {
      changeCase: (mode) => ({ state, tr, dispatch }) => {
        const { from, to, empty } = state.selection
        if (empty) return false
        const original = state.doc.textBetween(from, to, '\n', '\n')
        const isUpper = original === original.toUpperCase()
        const fn = (s: string, atStart: boolean): string => {
          switch (mode) {
            case 'upper': return s.toUpperCase()
            case 'lower': return s.toLowerCase()
            case 'toggle': return isUpper ? s.toLowerCase() : s.toUpperCase()
            case 'title': return s.toLowerCase().replace(/(^|[\s\-–—("“])(\p{L})/gu, (_m, a, b) => a + b.toUpperCase())
            case 'sentence': {
              const lower = s.toLowerCase()
              return lower.replace(/(^|[.!?]\s+)(\p{L})/gu, (m, a, b, off) => (off === 0 && !atStart ? m : a + b.toUpperCase()))
            }
          }
        }
        let first = true
        state.doc.nodesBetween(from, to, (node, pos) => {
          if (!node.isText) return true
          const start = Math.max(from, pos)
          const end = Math.min(to, pos + node.nodeSize)
          const text = node.text!.slice(start - pos, end - pos)
          const next = fn(text, first)
          first = false
          if (next !== text) tr.replaceWith(tr.mapping.map(start), tr.mapping.map(end), state.schema.text(next, node.marks))
          return false
        })
        tr.setSelection(TextSelection.create(tr.doc, from, tr.mapping.map(to)))
        if (dispatch) dispatch(tr)
        return true
      },
    }
  },
  addKeyboardShortcuts() {
    return { 'Shift-F3': () => this.editor.commands.changeCase('toggle') }
  },
})

/** Bullet shape (disc, circle, square) for bulleted lists. */
export const BulletStyle = Extension.create({
  name: 'bulletStyle',
  addGlobalAttributes() {
    return [{
      types: ['bulletList'],
      attributes: {
        bulletStyle: {
          default: null,
          parseHTML: (el) => el.style.listStyleType || null,
          renderHTML: (a) => (a.bulletStyle ? { style: `list-style-type: ${a.bulletStyle}` } : {}),
        },
      },
    }]
  },
})

const cellAttributes = {
  background: {
    default: null,
    parseHTML: (el: HTMLElement) => el.getAttribute('data-background') || el.style.backgroundColor || null,
    renderHTML: (a: Record<string, unknown>) => (a.background ? { 'data-background': a.background, style: `background-color: ${a.background}` } : {}),
  },
  verticalAlign: {
    default: null,
    parseHTML: (el: HTMLElement) => el.style.verticalAlign || null,
    renderHTML: (a: Record<string, unknown>) => (a.verticalAlign ? { style: `vertical-align: ${a.verticalAlign}` } : {}),
  },
}

export const FormattedTableCell = TableCell.extend({
  addAttributes() { return { ...this.parent?.(), ...cellAttributes } },
})
export const FormattedTableHeader = TableHeader.extend({
  addAttributes() { return { ...this.parent?.(), ...cellAttributes } },
})

/** Table border style: all grid lines, outside only, or none. */
export const FormattedTable = Table.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      borders: {
        default: 'all',
        parseHTML: (el: HTMLElement) => el.getAttribute('data-borders') || 'all',
        renderHTML: (a: Record<string, unknown>) => ({ 'data-borders': a.borders }),
      },
    }
  },
})

export const CellFormat = Extension.create({
  name: 'cellFormat',
  addCommands() {
    return {
      setCellAttribute2: (name, value) => ({ commands }) => commands.setCellAttribute(name, value),
    }
  },
})

/** Images with alignment (left / center / right) and drag-to-resize. */
export const AlignedImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      align: {
        default: 'left',
        parseHTML: (el: HTMLElement) => el.getAttribute('data-align') || (el.style.marginLeft === 'auto' && el.style.marginRight === 'auto' ? 'center' : 'left'),
        renderHTML: (a: Record<string, unknown>) => ({ 'data-align': a.align }),
      },
    }
  },
})

/**
 * A footnote. The note text is stored on the node; the number is drawn by CSS counters,
 * so notes renumber themselves as you move text around.
 */
export const Footnote = Node.create({
  name: 'footnote',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      text: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-footnote') || el.getAttribute('title') || '',
        renderHTML: (a) => ({ 'data-footnote': a.text, title: a.text }),
      },
    }
  },
  parseHTML() {
    // Higher priority than the superscript mark, which also reads <sup>.
    return [{ tag: 'sup[data-footnote]', priority: 1000 }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['sup', mergeAttributes(HTMLAttributes, { class: 'footnote-ref' })]
  },
  renderText() {
    return '*'
  },
  addCommands() {
    return {
      insertFootnote: (text = '') => ({ chain }) =>
        chain().insertContent({ type: 'footnote', attrs: { text } }).run(),
    }
  },
  addKeyboardShortcuts() {
    return { 'Mod-Alt-f': () => this.editor.commands.insertFootnote('') }
  },
})

/** A table of contents that rebuilds itself from the document's headings. */
export const TableOfContents = Node.create({
  name: 'tableOfContents',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  parseHTML() {
    return [{ tag: 'div[data-toc]' }, { tag: 'nav[data-toc]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-toc': '', class: 'toc' })]
  },
  addCommands() {
    return {
      insertTableOfContents: () => ({ chain }) => chain().insertContent({ type: 'tableOfContents' }).run(),
    }
  },
  addNodeView() {
    return ({ editor }) => {
      const dom = document.createElement('div')
      dom.className = 'toc'
      dom.setAttribute('data-toc', '')
      dom.contentEditable = 'false'
      const render = () => {
        const items: { level: number; text: string; pos: number }[] = []
        editor.state.doc.descendants((n, pos) => {
          if (n.type.name === 'heading' && n.attrs.level <= 3 && n.textContent.trim()) items.push({ level: n.attrs.level, text: n.textContent, pos })
          return n.isBlock && n.type.name !== 'heading'
        })
        dom.innerHTML = ''
        const title = document.createElement('div')
        title.className = 'toc-title'
        title.textContent = 'Contents'
        dom.appendChild(title)
        if (!items.length) {
          const empty = document.createElement('div')
          empty.className = 'toc-empty'
          empty.textContent = 'Add headings and they will be listed here.'
          dom.appendChild(empty)
        }
        for (const it of items) {
          const a = document.createElement('a')
          a.className = `toc-item toc-l${it.level}`
          a.textContent = it.text
          a.onmousedown = (e) => {
            e.preventDefault()
            editor.chain().focus().setTextSelection(it.pos + 1).run()
            ;(editor.view.nodeDOM(it.pos) as HTMLElement | null)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          }
          dom.appendChild(a)
        }
      }
      render()
      editor.on('update', render)
      return {
        dom,
        ignoreMutation: () => true,
        destroy: () => { editor.off('update', render) },
      }
    }
  },
})

export const FORMATTING_EXTENSIONS = [ParagraphFormatting, TextCase, BulletStyle, CellFormat, Footnote, TableOfContents]
export const COMMENT_EXTENSIONS = () => [CommentMark]

/** Headings in the document, for a static table of contents in exports. */
export function headingsOf(doc: import('@tiptap/react').JSONContent, maxLevel = 3) {
  const out: { level: number; text: string }[] = []
  const text = (n: import('@tiptap/react').JSONContent): string => n.text || (n.content || []).map(text).join('')
  for (const n of doc.content || []) if (n.type === 'heading' && (n.attrs?.level || 1) <= maxLevel) out.push({ level: n.attrs?.level || 1, text: text(n) })
  return out
}

export { num }

// ---------------------------------------------------------------------------
// Comments: the highlighted range is a mark that carries only the thread id.
// The thread itself (text, author, replies, resolved) lives beside the document.

export interface CommentReply { id: string; author: string; date: string; text: string }
export interface CommentThread extends CommentReply { resolved?: boolean; replies: CommentReply[] }
export type Comments = Record<string, CommentThread>

declare module '@tiptap/react' {
  interface Commands<ReturnType> {
    comment: {
      setComment: (id: string) => ReturnType
      removeComment: (id: string) => ReturnType
    }
  }
}

export const CommentMark = Mark.create({
  name: 'comment',
  inclusive: false,
  excludes: '', // comments may overlap
  addAttributes() {
    return {
      commentId: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-comment-id'),
        renderHTML: (a) => ({ 'data-comment-id': a.commentId }),
      },
    }
  },
  parseHTML() {
    return [{ tag: 'span[data-comment-id]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { class: 'comment-mark' }), 0]
  },
  addCommands() {
    return {
      setComment: (id) => ({ commands }) => commands.setMark(this.name, { commentId: id }),
      removeComment: (id) => ({ tr, state, dispatch }) => {
        const type = state.schema.marks.comment
        let found = false
        state.doc.descendants((node, pos) => {
          if (!node.isText) return
          const m = node.marks.find((mk) => mk.type === type && mk.attrs.commentId === id)
          if (m) { tr.removeMark(pos, pos + node.nodeSize, m); found = true }
        })
        if (found && dispatch) dispatch(tr)
        return found
      },
    }
  },
})

/** Comment ids in document order, with the text each one covers. */
export function commentRanges(doc: import('@tiptap/pm/model').Node) {
  const out = new Map<string, { from: number; to: number; quote: string }>()
  doc.descendants((node, pos) => {
    if (!node.isText) return
    for (const m of node.marks) {
      if (m.type.name !== 'comment' || !m.attrs.commentId) continue
      const cur = out.get(m.attrs.commentId)
      if (cur) { cur.to = pos + node.nodeSize; cur.quote += node.text }
      else out.set(m.attrs.commentId, { from: pos, to: pos + node.nodeSize, quote: node.text || '' })
    }
  })
  return out
}

export const newId = (prefix = 'c') => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
