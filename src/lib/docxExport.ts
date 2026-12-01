// Editor JSON → .docx, using the `docx` library.
import {
  AlignmentType, BorderStyle, Document, ExternalHyperlink, FootnoteReferenceRun, Footer, Header, HeadingLevel,
  ImageRun, LevelFormat, Packer, PageBreak, PageNumber, Paragraph, ShadingType, Table, TableCell, TableRow,
  TextRun, VerticalAlign, WidthType, type ParagraphChild, type IParagraphOptions,
  Bookmark, InternalHyperlink, UnderlineType, SectionType, TextWrappingType, TextWrappingSide, HorizontalPositionRelativeFrom,
  HorizontalPositionAlign, VerticalPositionRelativeFrom, LineRuleType, type IRunOptions,
} from 'docx'
import { allStyles, type StyleDef, type StyleSheet } from './styles'
import { TABLE_STYLES, shapeSvg } from './blocks'
import type { JSONContent } from '@tiptap/react'
import { marginsOf, pageDims, type HeaderFooter, type PageSetup } from './page'
import { headingsOf, type Comments } from './formatting'
import { CommentRangeEnd, CommentRangeStart, CommentReference, DeletedTextRun, InsertedTextRun } from 'docx'
import JSZip from 'jszip'
import { mml2omml } from 'mathml2omml'
import { latexToMathml } from './math'

const CM_TO_TWIPS = 567

type Marks = NonNullable<JSONContent['marks']>
type Block = Paragraph | Table

const ALIGN: Record<string, (typeof AlignmentType)[keyof typeof AlignmentType]> = {
  left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT, justify: AlignmentType.JUSTIFIED,
}
const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4]

const hex = (c?: string | null) => {
  if (!c) return undefined
  const m = /^#?([0-9a-f]{6})$/i.exec(c.trim()) || /^#?([0-9a-f]{3})$/i.exec(c.trim())
  if (m) return m[1].length === 3 ? m[1].split('').map((x) => x + x).join('') : m[1]
  const rgb = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c)
  return rgb ? rgb.slice(1, 4).map((n) => (+n).toString(16).padStart(2, '0')).join('') : undefined
}

/** '12pt' | '16px' → half-points */
const halfPoints = (size?: string | null) => {
  if (!size) return undefined
  const n = parseFloat(size)
  if (!n) return undefined
  return Math.round((size.endsWith('px') ? n * 0.75 : n) * 2)
}

const firstFont = (f?: string | null) => f ? f.split(',')[0].replace(/["']/g, '').trim() : undefined

export interface ImageInfo { data: Uint8Array; type: 'png' | 'jpg' | 'gif' | 'bmp'; w: number; h: number }

export async function loadImage(src: string, wantWidth?: number): Promise<ImageInfo | null> {
  const m = /^data:image\/(png|jpe?g|gif|bmp|webp|svg\+xml);base64,(.*)$/i.exec(src)
  const img = new Image()
  img.src = src
  try { await img.decode() } catch { return null }
  let w = img.naturalWidth || 400
  let h = img.naturalHeight || 300
  const maxW = Math.min(wantWidth || w, 640)
  if (w > maxW) { h = Math.round((h * maxW) / w); w = maxW }
  let type = m ? m[1].toLowerCase().replace('jpeg', 'jpg') : ''
  let bytes: Uint8Array
  if (m && ['png', 'jpg', 'gif', 'bmp'].includes(type)) {
    bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0))
  } else {
    // Re-encode other formats (webp, svg, remote) as PNG through a canvas.
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth || w
    canvas.height = img.naturalHeight || h
    canvas.getContext('2d')!.drawImage(img, 0, 0)
    const b64 = canvas.toDataURL('image/png').split(',')[1]
    bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    type = 'png'
  }
  return { data: bytes, type: type as ImageInfo['type'], w, h }
}

const UNDERLINES: Record<string, (typeof UnderlineType)[keyof typeof UnderlineType]> = {
  single: UnderlineType.SINGLE, double: UnderlineType.DOUBLE, thick: UnderlineType.THICK, dotted: UnderlineType.DOTTED, dashed: UnderlineType.DASH, wavy: UnderlineType.WAVE,
}
const BORDER_STYLES = { solid: BorderStyle.SINGLE, double: BorderStyle.DOUBLE, dashed: BorderStyle.DASHED, dotted: BorderStyle.DOTTED } as const
/** Word bookmark names: letters, digits and underscores. */
export const bookmarkName = (id: string) => id.replace(/[^\w]/g, '_').slice(0, 40)
/** Folio style id → Word style id */
const BUILTIN_WORD: Record<string, string> = { title: 'Title', subtitle: 'Subtitle', quote: 'Quote', 'intense-quote': 'IntenseQuote', caption: 'Caption', 'no-spacing': 'NoSpacing', 'emphasis-note': 'Note' }
const wordStyleId = (id: string) => BUILTIN_WORD[id] || `F${id.replace(/[^A-Za-z0-9]/g, '')}`

function paraBorder(kind: string, color?: string | null, style?: string | null, width?: number | null) {
  const b = { style: BORDER_STYLES[(style || 'solid') as keyof typeof BORDER_STYLES] || BorderStyle.SINGLE, size: Math.max(4, Math.round((width || 1) * 6)), color: hex(color) || '7F7F7F', space: 4 }
  const sides = kind === 'box' ? ['top', 'bottom', 'left', 'right'] : kind === 'topbottom' ? ['top', 'bottom'] : [kind]
  return Object.fromEntries(sides.map((x) => [x, kind === 'left' && !width ? { ...b, size: 18 } : b]))
}

/** A Folio style as Word run and paragraph properties. */
function styleProps(s: StyleDef) {
  const run: IRunOptions = {
    font: firstFont(s.font), size: s.size ? Math.round(s.size * 2) : undefined, color: hex(s.color), bold: s.bold, italics: s.italic,
    underline: s.underline ? {} : undefined, allCaps: s.allCaps, smallCaps: s.smallCaps,
    characterSpacing: s.letterSpacing ? Math.round(s.letterSpacing * 20) : undefined,
    shading: s.highlight ? { type: ShadingType.CLEAR, color: 'auto', fill: hex(s.highlight)! } : undefined,
  }
  const paragraph = {
    alignment: s.align ? ALIGN[s.align] : undefined,
    spacing: s.spaceBefore != null || s.spaceAfter != null || s.lineHeight ? { before: s.spaceBefore != null ? Math.round(s.spaceBefore * 20) : undefined, after: s.spaceAfter != null ? Math.round(s.spaceAfter * 20) : undefined, line: s.lineHeight ? Math.round(s.lineHeight * 240) : undefined, lineRule: s.lineHeight ? LineRuleType.AUTO : undefined } : undefined,
    indent: s.indent || s.firstLine ? { left: s.indent ? Math.round(s.indent * CM_TO_TWIPS) : undefined, firstLine: s.firstLine && s.firstLine > 0 ? Math.round(s.firstLine * CM_TO_TWIPS) : undefined, hanging: s.firstLine && s.firstLine < 0 ? Math.round(-s.firstLine * CM_TO_TWIPS) : undefined } : undefined,
    shading: s.shading ? { type: ShadingType.CLEAR, color: 'auto', fill: hex(s.shading)! } : undefined,
    border: s.border ? paraBorder(s.border, s.borderColor) : undefined,
  }
  const clean = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T
  return { run: clean(run), paragraph: clean(paragraph) }
}

class Writer {
  /** comment id → numeric ids for the thread (parent first, then replies) */
  commentIds = new Map<string, number[]>()
  /** text nodes still to come for each comment, so we know where its range ends */
  remaining = new Map<string, number>()
  constructor(public doc: JSONContent, public comments: Comments = {}) {
    let next = 0
    const count = (n: JSONContent) => {
      for (const m of n.marks || []) if (m.type === 'comment' && this.comments[m.attrs?.commentId]) this.remaining.set(m.attrs!.commentId, (this.remaining.get(m.attrs!.commentId) || 0) + 1)
      for (const c of n.content || []) count(c)
    }
    count(doc)
    for (const id of this.remaining.keys()) {
      const t = this.comments[id]
      this.commentIds.set(id, [next++, ...t.replies.map(() => next++)])
    }
  }
  images = new Map<string, ImageInfo | null>()
  headingCount = 0
  /** styles defined in the document (applied by id) */
  styleIds = new Set<string>()
  /** custom bullet symbols → numbering reference */
  bulletRefs = new Map<string, string>()
  listInstance = 0
  revId = 1000
  /** Equations, written as placeholders and swapped for OMML after packing. */
  math: { latex: string; display: boolean }[] = []
  mathRun(latex: string, display: boolean) {
    this.math.push({ latex, display })
    return new TextRun(`\u27E6M${this.math.length - 1}\u27E7`)
  }

  private totals = new Map<string, number>()
  countFor(id: string) {
    if (!this.totals.size) for (const [k, v] of this.remaining) this.totals.set(k, v)
    return this.totals.get(id)
  }

  commentsOption() {
    const children = []
    for (const [id, nums] of this.commentIds) {
      const t = this.comments[id]
      const para = (text: string) => text.split('\n').map((line) => new Paragraph({ children: [new TextRun(line)] }))
      children.push({ id: nums[0], author: t.author, initials: initials(t.author), date: new Date(t.date), children: para(t.text), resolved: t.resolved })
      t.replies.forEach((r, i) => children.push({ id: nums[i + 1], author: r.author, initials: initials(r.author), date: new Date(r.date), children: para(r.text), parentId: nums[0] }))
    }
    return children.length ? { children } : undefined
  }

  async preloadImages(node: JSONContent) {
    if (node.type === 'image' && node.attrs?.src && !this.images.has(node.attrs.src)) {
      this.images.set(node.attrs.src, await loadImage(node.attrs.src, node.attrs.width ? +node.attrs.width : undefined))
    }
    if (node.type === 'shape' && !this.images.has(shapeKey(node))) {
      const svg = shapeSvg(node.attrs as Parameters<typeof shapeSvg>[0])
      // draw at 2x for a crisp picture in Word
      this.images.set(shapeKey(node), await loadImage(`data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg.replace('<svg ', `<svg style="overflow:visible" `))))}`))
    }
    for (const c of node.content || []) await this.preloadImages(c)
  }

  runs(nodes: JSONContent[] = [], base: { font?: string; code?: boolean } = {}): ParagraphChild[] {
    const out: ParagraphChild[] = []
    for (const n of nodes) {
      if (n.type === 'hardBreak') { out.push(new TextRun({ break: 1 })); continue }
      if (n.type === 'mathInline') { out.push(this.mathRun(n.attrs?.latex || '', false)); continue }
      if (n.type === 'footnote') {
        out.push(new FootnoteReferenceRun({ children: [new Paragraph({ children: [new TextRun(n.attrs?.text || '')] })] }))
        continue
      }
      if (n.type === 'bookmark') { out.push(new Bookmark({ id: bookmarkName(`bm-${n.attrs?.name || ''}`), children: [] }) as unknown as ParagraphChild); continue }
      if (n.type === 'crossRef') {
        out.push(new InternalHyperlink({ anchor: bookmarkName(n.attrs?.target || ''), children: [new TextRun({ text: n.attrs?.label || 'see above', style: 'Hyperlink' })] }))
        continue
      }
      if (n.type === 'shape') {
        const info = this.images.get(shapeKey(n))
        if (info) out.push(new ImageRun({ type: info.type, data: info.data, transformation: { width: n.attrs?.width || info.w, height: n.attrs?.height || info.h } }))
        continue
      }
      if (n.type !== 'text') continue
      const marks: Marks = n.marks || []
      const has = (t: string) => marks.find((m) => m.type === t)
      const style = has('textStyle')?.attrs || {}
      const hl = has('highlight')
      const code = base.code || !!has('code')
      const runOpts = {
        text: n.text || '',
        bold: !!has('bold') || undefined,
        italics: !!has('italic') || undefined,
        underline: has('underline') ? { type: UNDERLINES[has('underline')!.attrs?.variant as string] || UnderlineType.SINGLE, color: hex(has('underline')!.attrs?.color) } : undefined,
        strike: (!!has('strike') && !has('strike')!.attrs?.double) || undefined,
        doubleStrike: !!has('strike')?.attrs?.double || undefined,
        smallCaps: !!style.smallCaps || undefined,
        allCaps: !!style.allCaps || undefined,
        characterSpacing: style.letterSpacing ? Math.round(+style.letterSpacing * 20) : undefined,
        scale: style.textScale ? +style.textScale : undefined,
        position: style.baselineShift ? `${+style.baselineShift}pt` as `${number}pt` : undefined,
        vanish: !!style.hidden || undefined,
        emboss: style.effect === 'emboss' || undefined,
        imprint: style.effect === 'engrave' || undefined,
        superScript: !!has('superscript') || undefined,
        subScript: !!has('subscript') || undefined,
        color: hex(style.color),
        size: halfPoints(style.fontSize),
        font: code ? 'Consolas' : firstFont(style.fontFamily) || base.font,
        shading: hl ? { type: ShadingType.CLEAR, color: 'auto', fill: hex(hl.attrs?.color) || 'FFF59D' } : style.shading ? { type: ShadingType.CLEAR, color: 'auto', fill: hex(style.shading)! } : undefined,
        style: has('link') ? 'Hyperlink' : undefined,
      }
      // Tracked changes become real Word revisions.
      const ins = has('insertion')
      const del = has('deletion')
      const rev = (m: NonNullable<typeof ins>) => ({ id: this.revId++, author: m.attrs?.author || 'Unknown', date: m.attrs?.date || new Date().toISOString() })
      const run = del ? new DeletedTextRun({ ...runOpts, ...rev(del) }) : ins ? new InsertedTextRun({ ...runOpts, ...rev(ins) }) : new TextRun(runOpts)
      const link = has('link')
      const cms = marks.filter((m) => m.type === 'comment' && this.commentIds.has(m.attrs?.commentId)).map((m) => m.attrs!.commentId as string)
      for (const id of cms) {
        const nums = this.commentIds.get(id)!
        // the first piece of text under this comment opens its range
        if (this.remaining.get(id) === this.countFor(id)) for (const n of nums) out.push(new CommentRangeStart(n) as unknown as ParagraphChild)
      }
      if (link?.attrs?.href) out.push(new ExternalHyperlink({ link: link.attrs.href, children: [run] }))
      else out.push(run)
      for (const id of cms) {
        const left = this.remaining.get(id)! - 1
        this.remaining.set(id, left)
        if (left === 0) {
          for (const n of this.commentIds.get(id)!) {
            out.push(new CommentRangeEnd(n) as unknown as ParagraphChild)
            out.push(new TextRun({ children: [new CommentReference(n)] }))
          }
        }
      }
    }
    return out
  }

  para(n: JSONContent, extra: Partial<IParagraphOptions> = {}, prefix?: string): Paragraph {
    const a = n.attrs || {}
    const align = a.textAlign && ALIGN[a.textAlign]
    const indent = a.indent || a.firstLine || a.rightIndent
      ? {
          right: a.rightIndent ? Math.round(a.rightIndent * CM_TO_TWIPS) : undefined,
          left: a.indent ? Math.round(a.indent * CM_TO_TWIPS) : undefined,
          firstLine: a.firstLine > 0 ? Math.round(a.firstLine * CM_TO_TWIPS) : undefined,
          hanging: a.firstLine < 0 ? Math.round(-a.firstLine * CM_TO_TWIPS) : undefined,
        }
      : undefined
    const spacing = a.spaceBefore != null || a.spaceAfter != null || a.lineHeight
      ? {
          before: a.spaceBefore != null ? Math.round(a.spaceBefore * 20) : undefined,
          after: a.spaceAfter != null ? Math.round(a.spaceAfter * 20) : undefined,
          line: a.lineHeight ? Math.round(parseFloat(a.lineHeight) * 240) : undefined,
          lineRule: a.lineHeight ? LineRuleType.AUTO : undefined,
        }
      : undefined
    let children = this.runs(n.content)
    if (prefix) children.unshift(new TextRun(prefix))
    if (n.type === 'heading') children = [new Bookmark({ id: bookmarkName(`h-${++this.headingCount}`), children }) as unknown as ParagraphChild]
    const style = a.styleId && this.styleIds.has(a.styleId) ? wordStyleId(a.styleId) : undefined
    return new Paragraph({
      alignment: align || undefined, indent, spacing, children,
      style,
      border: a.border ? paraBorder(a.border, a.borderColor, a.borderStyle, a.borderWidth) : undefined,
      shading: a.shading ? { type: ShadingType.CLEAR, color: 'auto', fill: hex(a.shading)! } : undefined,
      keepNext: a.keepNext || undefined,
      keepLines: a.keepLines || undefined,
      pageBreakBefore: a.pageBreakBefore || undefined,
      ...extra,
    })
  }

  image(n: JSONContent): Paragraph {
    const info = this.images.get(n.attrs?.src)
    if (!info) return new Paragraph({ children: [new TextRun({ text: '[image]', italics: true })] })
    let { w, h } = info
    if (n.attrs?.width && n.attrs?.height) { w = Math.round(+n.attrs.width); h = Math.round(+n.attrs.height) }
    else if (n.attrs?.width) { h = Math.round((h * +n.attrs.width) / w); w = Math.round(+n.attrs.width) }
    const a = n.attrs || {}
    const transformation = { width: w, height: h, rotation: a.rotate ? +a.rotate : undefined, flip: a.flip ? { horizontal: a.flip === 'h', vertical: a.flip === 'v' } : undefined }
    const floating = a.wrap === 'left' || a.wrap === 'right' ? {
      horizontalPosition: { relative: HorizontalPositionRelativeFrom.COLUMN, align: a.wrap === 'left' ? HorizontalPositionAlign.LEFT : HorizontalPositionAlign.RIGHT },
      verticalPosition: { relative: VerticalPositionRelativeFrom.PARAGRAPH, offset: 0 },
      wrap: { type: TextWrappingType.SQUARE, side: TextWrappingSide.BOTH_SIDES },
      margins: { left: 114300, right: 114300, top: 0, bottom: 57150 },
    } : undefined
    return new Paragraph({
      alignment: ALIGN[a.align] || undefined,
      children: [new ImageRun({ type: info.type, data: info.data, transformation, floating, altText: a.alt ? { name: 'Picture', description: a.alt, title: a.alt } : undefined })],
    })
  }

  list(n: JSONContent, level: number, instance: number, inherited?: string): Block[] {
    const ordered = n.type === 'orderedList'
    const task = n.type === 'taskList'
    // levels inside a 1.1.1 list continue its numbering
    const fmt = (n.attrs?.numberFormat as string) || (n.type === 'orderedList' && inherited === 'legal' ? 'legal' : '')
    const numKey = FORMAT_KEYS[fmt] || (NUMBER_TYPES[n.attrs?.type as string] ? n.attrs!.type : '1')
    let ref = ordered ? `numbers-${numKey}` : `bullets-${n.attrs?.bulletStyle || 'disc'}`
    if (!ordered && !task && n.attrs?.bulletStyle && !BULLET_CHARS[n.attrs.bulletStyle]) {
      const sym = String(n.attrs.bulletStyle).replace(/^["']|["']$/g, '').trim() || '•'
      if (!this.bulletRefs.has(sym)) this.bulletRefs.set(sym, `bullets-sym${this.bulletRefs.size}`)
      ref = this.bulletRefs.get(sym)!
    }
    const out: Block[] = []
    for (const item of n.content || []) {
      let first = true
      for (const child of item.content || []) {
        if (child.type === 'bulletList' || child.type === 'orderedList' || child.type === 'taskList') {
          const legalChild = fmt === 'legal' && child.type === 'orderedList' && !child.attrs?.numberFormat
          out.push(...this.list(child, level + 1, child.type === 'orderedList' ? (legalChild ? instance : ++this.listInstance) : 0, fmt))
        } else if (child.type === 'paragraph' && first) {
          out.push(task
            ? this.para(child, { indent: { left: 360 * (level + 1) } }, item.attrs?.checked ? '☑ ' : '☐ ')
            : this.para(child, { numbering: { reference: ref, level, instance: ordered ? instance : 0 } }))
          first = false
        } else {
          out.push(...this.block(child).map((b) =>
            b instanceof Paragraph ? b : b)) // follow-on paragraphs inside an item
        }
      }
    }
    return out
  }

  table(n: JSONContent): Table {
    const ts = TABLE_STYLES.find((t) => t.id === n.attrs?.tableStyle)
    const banded = !!n.attrs?.banded && ts?.band
    let bodyRow = 0
    const rows = (n.content || []).map((row) => {
      const isHeader = (row.content || []).every((c) => c.type === 'tableHeader')
      const fill = isHeader ? (ts ? hex(ts.header) : 'F2F2F2') : banded && bodyRow++ % 2 === 1 ? hex(ts!.band) : undefined
      return new TableRow({
      tableHeader: (row.content || []).every((c) => c.type === 'tableHeader') || undefined,
      children: (row.content || []).map((cell) => new TableCell({
        columnSpan: (cell.attrs?.colspan ?? 1) > 1 ? cell.attrs!.colspan : undefined,
        rowSpan: (cell.attrs?.rowspan ?? 1) > 1 ? cell.attrs!.rowspan : undefined,
        shading: hex(cell.attrs?.background)
          ? { type: ShadingType.CLEAR, color: 'auto', fill: hex(cell.attrs?.background)! }
          : fill && (cell.type === 'tableHeader' || !isHeader) ? { type: ShadingType.CLEAR, color: 'auto', fill } : undefined,
        verticalAlign: cell.attrs?.verticalAlign === 'middle' ? VerticalAlign.CENTER : cell.attrs?.verticalAlign === 'bottom' ? VerticalAlign.BOTTOM : undefined,
        width: cell.attrs?.colwidth?.[0] ? { size: Math.round(cell.attrs.colwidth.reduce((a: number, b: number) => a + b, 0) * 15), type: WidthType.DXA } : undefined,
        children: (() => {
          const content = isHeader && ts && ts.headerText !== '#000000' ? recolor(cell.content || [], ts.headerText) : cell.content || []
          const blocks = content.flatMap((c) => this.block(c))
          return blocks.length && !(blocks.at(-1) instanceof Table) ? blocks : [...blocks, new Paragraph({})]
        })(),
      })),
    })
    })
    const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
    const line = { style: BorderStyle.SINGLE, size: 4, color: hex(n.attrs?.borderColor) || (ts ? hex(ts.border)! : 'BFBFBF') }
    const b = n.attrs?.borders
    const borders = b === 'none'
      ? { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none }
      : b === 'outer'
        ? { top: line, bottom: line, left: line, right: line, insideHorizontal: none, insideVertical: none }
        : b === 'horizontal'
          ? { top: line, bottom: line, left: none, right: none, insideHorizontal: line, insideVertical: none }
          : { top: line, bottom: line, left: line, right: line, insideHorizontal: line, insideVertical: line }
    const alignment = n.attrs?.tableAlign === 'center' ? AlignmentType.CENTER : n.attrs?.tableAlign === 'right' ? AlignmentType.RIGHT : undefined
    return new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE }, borders, alignment })
  }

  block(n: JSONContent): Block[] {
    switch (n.type) {
      case 'paragraph': return [this.para(n)]
      case 'heading': return [this.para(n, { heading: HEADINGS[n.attrs?.level || 1] })]
      case 'blockquote':
        return (n.content || []).flatMap((c) => c.type === 'paragraph'
          ? [this.para(c, {
              style: 'Quote',
              indent: { left: 567 },
              border: { left: { style: BorderStyle.SINGLE, size: 12, color: 'BBBBBB', space: 8 } },
            })]
          : this.block(c))
      case 'codeBlock': {
        const lines = (n.content?.map((c) => c.text).join('') || '').split('\n')
        return lines.map((line) => new Paragraph({
          shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F5F5F5' },
          spacing: { after: 0 },
          children: [new TextRun({ text: line, font: 'Consolas', size: 20 })],
        }))
      }
      case 'bulletList': return this.list(n, 0, 0)
      case 'orderedList': return this.list(n, 0, ++this.listInstance)
      case 'taskList': return this.list(n, 0, 0)
      case 'tableOfContents': {
        const items = headingsOf(this.doc)
        return [
          new Paragraph({ children: [new TextRun({ text: 'Contents', bold: true, size: 28 })], spacing: { after: 120 } }),
          ...items.map((h) => new Paragraph({ indent: { left: (h.level - 1) * 360 }, spacing: { after: 40 }, children: [new TextRun(h.text)] })),
          new Paragraph({}),
        ]
      }
      case 'horizontalRule':
        return [new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'BBBBBB', space: 1 } } })]
      case 'pageBreak': return [new Paragraph({ children: [new PageBreak()] })]
      case 'mathBlock': return [new Paragraph({ alignment: AlignmentType.CENTER, children: [this.mathRun(n.attrs?.latex || '', true)] })]
      case 'image': return [this.image(n)]
      case 'table': return [this.table(n)]
      case 'textBox': {
        // A text box becomes a one-cell table with its border and fill.
        const a = n.attrs || {}
        const b = { style: hex(a.border) ? BorderStyle.SINGLE : BorderStyle.NONE, size: 6, color: hex(a.border) || 'FFFFFF' }
        const blocks = (n.content || []).flatMap((c) => this.block(c))
        return [new Table({
          width: { size: Math.round((a.width || 260) * 15), type: WidthType.DXA },
          alignment: a.float === 'right' ? AlignmentType.RIGHT : a.float === 'center' ? AlignmentType.CENTER : undefined,
          borders: { top: b, bottom: b, left: b, right: b, insideHorizontal: b, insideVertical: b },
          rows: [new TableRow({ children: [new TableCell({
            shading: hex(a.fill) && hex(a.fill) !== 'FFFFFF' ? { type: ShadingType.CLEAR, color: 'auto', fill: hex(a.fill)! } : undefined,
            margins: { top: 100, bottom: 100, left: 160, right: 160 },
            children: blocks.length && !(blocks.at(-1) instanceof Table) ? blocks : [...blocks, new Paragraph({})],
          })] })],
        }), new Paragraph({ spacing: { after: 0 } })]
      }
      case 'media': {
        const a = n.attrs || {}
        const label = `${a.kind === 'audio' ? '🔊' : '▶'} ${a.title || (String(a.src).startsWith('data:') ? `Embedded ${a.kind}` : a.src)}`
        const run = new TextRun({ text: label, style: /^https?:/.test(a.src) ? 'Hyperlink' : undefined, italics: true })
        return [new Paragraph({ alignment: AlignmentType.CENTER, border: { top: { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF', space: 4 }, bottom: { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF', space: 4 } },
          children: [/^https?:/.test(a.src) ? new ExternalHyperlink({ link: a.src, children: [run] }) : run] })]
      }
      default:
        return n.content ? n.content.flatMap((c) => this.block(c)) : []
    }
  }
}

const shapeKey = (n: JSONContent) => `shape:${JSON.stringify(n.attrs)}`
function recolor(content: JSONContent[], color: string): JSONContent[] {
  return content.map((c) => c.type === 'text'
    ? { ...c, marks: [...(c.marks || []).filter((m) => m.type !== 'textStyle'), { type: 'textStyle', attrs: { ...(c.marks?.find((m) => m.type === 'textStyle')?.attrs || {}), color: c.marks?.find((m) => m.type === 'textStyle')?.attrs?.color || color } }, ...(c.marks?.some((m) => m.type === 'bold') ? [] : [{ type: 'bold' }])] }
    : { ...c, content: c.content ? recolor(c.content, color) : undefined })
}
const FORMAT_KEYS: Record<string, string> = { decimal: '1', 'lower-alpha': 'a', 'upper-alpha': 'A', 'lower-roman': 'i', 'upper-roman': 'I', legal: 'legal', 'decimal-leading-zero': 'zero' }
const legalLevels = () => Array.from({ length: 9 }, (_, level) => ({
  level, format: LevelFormat.DECIMAL, text: Array.from({ length: level + 1 }, (_, i) => `%${i + 1}`).join('.') + '.', alignment: AlignmentType.LEFT,
  style: { paragraph: { indent: { left: 432 + level * 288, hanging: 432 + level * 144 } } },
}))
const symbolLevels = (sym: string) => Array.from({ length: 9 }, (_, level) => ({
  level, format: LevelFormat.BULLET, text: sym, alignment: AlignmentType.LEFT,
  style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
}))

const BULLET_CHARS: Record<string, string[]> = { disc: ['•', '◦', '▪'], circle: ['◦', '▪', '•'], square: ['▪', '•', '◦'] }
const bulletLevels = (style: string) => Array.from({ length: 9 }, (_, level) => ({
  level, format: LevelFormat.BULLET, text: BULLET_CHARS[style][level % 3], alignment: AlignmentType.LEFT,
  style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
}))
const NUMBER_TYPES: Record<string, (typeof LevelFormat)[keyof typeof LevelFormat]> = {
  '1': LevelFormat.DECIMAL, a: LevelFormat.LOWER_LETTER, A: LevelFormat.UPPER_LETTER, i: LevelFormat.LOWER_ROMAN, I: LevelFormat.UPPER_ROMAN,
}
const NUMBER_CYCLE = [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN]
const numberLevels = (type: string) => Array.from({ length: 9 }, (_, level) => ({
  level,
  format: level === 0 ? (type === 'zero' ? LevelFormat.DECIMAL_ZERO : NUMBER_TYPES[type]) : NUMBER_CYCLE[level % 3],
  text: `%${level + 1}.`, alignment: AlignmentType.LEFT,
  style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
}))

function headerFooterParagraph(hf: HeaderFooter, title: string): Paragraph {
  const children: (string | (typeof PageNumber)[keyof typeof PageNumber])[] = []
  const re = /\{(page|pages|title|date)\}/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(hf.text))) {
    if (m.index > last) children.push(hf.text.slice(last, m.index))
    if (m[1] === 'page') children.push(PageNumber.CURRENT)
    else if (m[1] === 'pages') children.push(PageNumber.TOTAL_PAGES)
    else if (m[1] === 'title') children.push(title)
    else children.push(new Date().toLocaleDateString())
    last = m.index + m[0].length
  }
  if (last < hf.text.length) children.push(hf.text.slice(last))
  return new Paragraph({
    alignment: ALIGN[hf.align],
    children: [new TextRun({ children, size: 18, color: '666666' })],
  })
}

const initials = (name: string) => name.split(/\s+/).map((p) => p[0] || '').join('').slice(0, 3).toUpperCase() || 'ME'

export async function exportDocx(doc: JSONContent, page: PageSetup, title: string, comments: Comments = {}, docStyles: StyleSheet = {}): Promise<string> {
  const w = new Writer(doc, comments)
  w.countFor('')
  await w.preloadImages(doc)
  const styles = allStyles(docStyles)
  for (const st of styles) if (!(st.id === 'normal' || /^h[1-4]$/.test(st.id))) w.styleIds.add(st.id)
  // Columns sections become Word sections with columns; everything else flows in plain sections.
  const chunks: { cols?: { count: number; rule: boolean }; children: Block[] }[] = [{ children: [] }]
  for (const n of doc.content || []) {
    if (n.type === 'columns') {
      chunks.push({ cols: { count: n.attrs?.count || 2, rule: !!n.attrs?.rule }, children: (n.content || []).flatMap((c) => w.block(c)) })
      chunks.push({ children: [] })
    } else chunks.at(-1)!.children.push(...w.block(n))
  }
  // Two tables in a row would merge into one: keep a paragraph between them.
  for (const c of chunks) c.children = c.children.flatMap((b, i) => (b instanceof Table && c.children[i - 1] instanceof Table ? [new Paragraph({ spacing: { after: 0 } }), b] : [b]))
  const live = chunks.filter((c, i) => c.children.length || i === 0)
  // Word needs a paragraph after a table that ends a section (and in table cells).
  for (const c of live) if (!c.children.length || c.children.at(-1) instanceof Table) c.children.push(new Paragraph({}))
  const sp = (id: string) => styleProps(styles.find((x) => x.id === id) || { id, name: id, block: 'paragraph' })
  const normal = sp('normal')
  const hs = (['h1', 'h2', 'h3', 'h4'] as const).map((h) => (docStyles[h] ? sp(h) : null))
  const dims = pageDims(page)
  const twips = (mm: number) => Math.round((mm / 25.4) * 1440)
  const mg = marginsOf(page)
  const tw = (cm: number) => Math.round(cm * 567)

  const file = new Document({
    title,
    creator: 'Folio',
    background: page.pageColor ? { color: page.pageColor.replace('#', '') } : undefined,
    comments: w.commentsOption(),
    styles: {
      default: {
        document: { run: { font: 'Calibri', size: 22, ...normal.run }, paragraph: Object.assign({ spacing: { after: 160, line: 276, lineRule: LineRuleType.AUTO } }, normal.paragraph) },
        heading1: { run: { size: 40, bold: true, font: 'Calibri', ...hs[0]?.run }, paragraph: { spacing: { before: 360, after: 120 }, keepNext: true, ...hs[0]?.paragraph } },
        heading2: { run: { size: 32, bold: true, font: 'Calibri', ...hs[1]?.run }, paragraph: { spacing: { before: 280, after: 100 }, keepNext: true, ...hs[1]?.paragraph } },
        heading3: { run: { size: 26, bold: true, font: 'Calibri', ...hs[2]?.run }, paragraph: { spacing: { before: 240, after: 80 }, keepNext: true, ...hs[2]?.paragraph } },
        heading4: { run: { size: 22, bold: true, italics: true, font: 'Calibri', ...hs[3]?.run }, paragraph: { spacing: { before: 200, after: 80 }, keepNext: true, ...hs[3]?.paragraph } },
        hyperlink: { run: { color: '1F5FBF', underline: {} } },
      },
      paragraphStyles: [
        ...(w.styleIds.has('quote') ? [] : [{ id: 'Quote', name: 'Quote', basedOn: 'Normal', next: 'Normal', run: { italics: true, color: '555555' } }]),
        ...styles.filter((st) => w.styleIds.has(st.id)).map((st) => {
          const p = styleProps(st)
          return { id: wordStyleId(st.id), name: st.name, basedOn: /^h[1-4]$/.test(st.block) ? `Heading${st.block[1]}` : 'Normal', next: 'Normal', quickFormat: true, run: p.run, paragraph: p.paragraph }
        }),
      ],
    },
    numbering: {
      config: [
        ...Object.keys(BULLET_CHARS).map((k) => ({ reference: `bullets-${k}`, levels: bulletLevels(k) })),
        ...Object.keys(NUMBER_TYPES).map((k) => ({ reference: `numbers-${k}`, levels: numberLevels(k) })),
        { reference: 'numbers-zero', levels: numberLevels('zero') },
        { reference: 'numbers-legal', levels: legalLevels() },
        ...[...w.bulletRefs].map(([sym, ref]) => ({ reference: ref, levels: symbolLevels(sym) })),
      ],
    },
    sections: live.map((chunk, ci) => ({
      properties: {
        type: ci === 0 ? undefined : SectionType.CONTINUOUS,
        column: chunk.cols ? { count: chunk.cols.count, space: 708, separate: chunk.cols.rule, equalWidth: true } : undefined,
        page: {
          size: { width: twips(dims.w), height: twips(dims.h), orientation: page.landscape ? 'landscape' : 'portrait' },
          margin: { top: tw(mg.top), bottom: tw(mg.bottom), left: tw(mg.left), right: tw(mg.right), header: tw(Math.min(1.25, mg.top / 2)), footer: tw(Math.min(1.25, mg.bottom / 2)) },
          borders: page.pageBorder ? (() => {
            const b = { style: ({ solid: BorderStyle.SINGLE, double: BorderStyle.DOUBLE, dashed: BorderStyle.DASHED, dotted: BorderStyle.DOTTED } as const)[page.pageBorder.style], size: Math.round(page.pageBorder.width * 8), color: page.pageBorder.color.replace('#', ''), space: 24 }
            return { pageBorderTop: b, pageBorderBottom: b, pageBorderLeft: b, pageBorderRight: b }
          })() : undefined,
        },
        titlePage: (ci === 0 && page.differentFirst) || undefined,
      },
      headers: ci > 0 ? undefined : page.header.text || page.watermark?.text
        ? { default: new Header({ children: [page.header.text ? headerFooterParagraph(page.header, title) : new Paragraph({})] }), ...(page.differentFirst ? { first: new Header({ children: [new Paragraph({})] }) } : {}) }
        : undefined,
      footers: ci > 0 ? undefined : page.footer.text
        ? { default: new Footer({ children: [headerFooterParagraph(page.footer, title)] }), ...(page.differentFirst ? { first: new Footer({ children: [new Paragraph({})] }) } : {}) }
        : undefined,
      children: chunk.children,
    })),
  })
  let packed = await Packer.toBase64String(file)
  if (w.math.length) packed = await injectMath(packed, w.math)
  if (page.watermark?.text) packed = await injectWatermark(packed, page.watermark)
  return packed
}

/** Word draws watermarks as a WordArt shape in the header. */
async function injectWatermark(base64: string, wm: NonNullable<PageSetup['watermark']>) {
  const zip = await JSZip.loadAsync(base64, { base64: true })
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
  const shape = `<w:r><w:pict xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">`
    + `<v:shapetype id="_x0000_t136" coordsize="21600,21600" o:spt="136" adj="10800" path="m@7,l@8,m@5,21600l@6,21600e"><v:path textpathok="t" o:connecttype="custom"/><v:textpath on="t" fitshape="t"/><o:lock v:ext="edit" text="t" shapetype="t"/></v:shapetype>`
    + `<v:shape id="FolioWatermark" o:spid="_x0000_s2049" type="#_x0000_t136" style="position:absolute;margin-left:0;margin-top:0;width:440pt;height:110pt;${wm.diagonal ? 'rotation:315;' : ''}z-index:-251654144;mso-position-horizontal:center;mso-position-horizontal-relative:margin;mso-position-vertical:center;mso-position-vertical-relative:margin" o:allowincell="f" fillcolor="${wm.color}" stroked="f">`
    + `<v:fill opacity="${wm.opacity}"/><v:textpath style="font-family:&quot;Calibri&quot;;font-size:1pt" string="${esc(wm.text)}"/></v:shape></w:pict></w:r>`
  for (const name of Object.keys(zip.files).filter((f) => /^word\/header\d+\.xml$/.test(f))) {
    let xml = await zip.file(name)!.async('string')
    // first paragraph of each header gets the shape
    if (/<w:p\/>/.test(xml) && !/<w:p[ >]/.test(xml)) xml = xml.replace('<w:p/>', `<w:p>${shape}</w:p>`)
    else xml = xml.replace(/(<w:p[ >](?:(?!<\/w:p>)[\s\S])*?)(<\/w:p>)/, (_, a, b) => `${a}${shape}${b}`)
    zip.file(name, xml)
  }
  return zip.generateAsync({ type: 'base64', compression: 'DEFLATE' })
}

const M_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/math'

/** Replace each equation placeholder run with a real Word equation. */
async function injectMath(base64: string, math: { latex: string; display: boolean }[]) {
  const zip = await JSZip.loadAsync(base64, { base64: true })
  let xml = await zip.file('word/document.xml')!.async('string')
  xml = xml.replace(/<w:r>(?:(?!<w:r>)[\s\S])*?<w:t[^>]*>\u27E6M(\d+)\u27E7<\/w:t><\/w:r>/g, (whole, i) => {
    const eq = math[+i]
    if (!eq) return whole
    try {
      let omml = mml2omml(latexToMathml(eq.latex, eq.display))
      omml = omml.replace(/<\?xml[^>]*>/, '')
      if (!/xmlns:m=/.test(omml)) omml = omml.replace('<m:oMath', `<m:oMath xmlns:m="${M_NS}"`)
      return eq.display ? `<m:oMathPara xmlns:m="${M_NS}">${omml}</m:oMathPara>` : omml
    } catch {
      return whole.replace(/\u27E6M\d+\u27E7/, eq.latex.replace(/&/g, '&amp;').replace(/</g, '&lt;'))
    }
  })
  zip.file('word/document.xml', xml)
  return zip.generateAsync({ type: 'base64', compression: 'DEFLATE' })
}
