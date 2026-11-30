// Editor JSON → .docx, using the `docx` library.
import {
  AlignmentType, BorderStyle, Document, ExternalHyperlink, FootnoteReferenceRun, Footer, Header, HeadingLevel,
  ImageRun, LevelFormat, Packer, PageBreak, PageNumber, Paragraph, ShadingType, Table, TableCell, TableRow,
  TextRun, VerticalAlign, WidthType, type ParagraphChild, type IParagraphOptions,
} from 'docx'
import type { JSONContent } from '@tiptap/react'
import { pageDims, type HeaderFooter, type PageSetup } from './page'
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
      if (n.type !== 'text') continue
      const marks: Marks = n.marks || []
      const has = (t: string) => marks.find((m) => m.type === t)
      const style = has('textStyle')?.attrs || {}
      const hl = has('highlight')
      const code = base.code || !!has('code')
      const runOpts = {
        text: n.text || '',
        bold: !!has('bold'),
        italics: !!has('italic'),
        underline: has('underline') ? {} : undefined,
        strike: !!has('strike'),
        superScript: !!has('superscript'),
        subScript: !!has('subscript'),
        color: hex(style.color),
        size: halfPoints(style.fontSize),
        font: code ? 'Consolas' : firstFont(style.fontFamily) || base.font,
        shading: hl ? { type: ShadingType.CLEAR, color: 'auto', fill: hex(hl.attrs?.color) || 'FFF59D' } : undefined,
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
    const indent = a.indent || a.firstLine
      ? {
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
        }
      : undefined
    const children = this.runs(n.content)
    if (prefix) children.unshift(new TextRun(prefix))
    return new Paragraph({ alignment: align || undefined, indent, spacing, children, ...extra })
  }

  image(n: JSONContent): Paragraph {
    const info = this.images.get(n.attrs?.src)
    if (!info) return new Paragraph({ children: [new TextRun({ text: '[image]', italics: true })] })
    let { w, h } = info
    if (n.attrs?.width && n.attrs?.height) { w = Math.round(+n.attrs.width); h = Math.round(+n.attrs.height) }
    else if (n.attrs?.width) { h = Math.round((h * +n.attrs.width) / w); w = Math.round(+n.attrs.width) }
    return new Paragraph({
      alignment: ALIGN[n.attrs?.align] || undefined,
      children: [new ImageRun({ type: info.type, data: info.data, transformation: { width: w, height: h } })],
    })
  }

  list(n: JSONContent, level: number, instance: number): Block[] {
    const ordered = n.type === 'orderedList'
    const task = n.type === 'taskList'
    const ref = ordered ? `numbers-${NUMBER_TYPES[n.attrs?.type as string] ? n.attrs!.type : '1'}` : `bullets-${n.attrs?.bulletStyle || 'disc'}`
    const out: Block[] = []
    for (const item of n.content || []) {
      let first = true
      for (const child of item.content || []) {
        if (child.type === 'bulletList' || child.type === 'orderedList' || child.type === 'taskList') {
          out.push(...this.list(child, level + 1, child.type === 'orderedList' ? ++this.listInstance : 0))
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
    const rows = (n.content || []).map((row) => new TableRow({
      tableHeader: (row.content || []).every((c) => c.type === 'tableHeader') || undefined,
      children: (row.content || []).map((cell) => new TableCell({
        columnSpan: (cell.attrs?.colspan ?? 1) > 1 ? cell.attrs!.colspan : undefined,
        rowSpan: (cell.attrs?.rowspan ?? 1) > 1 ? cell.attrs!.rowspan : undefined,
        shading: hex(cell.attrs?.background)
          ? { type: ShadingType.CLEAR, color: 'auto', fill: hex(cell.attrs?.background)! }
          : cell.type === 'tableHeader' ? { type: ShadingType.CLEAR, color: 'auto', fill: 'F2F2F2' } : undefined,
        verticalAlign: cell.attrs?.verticalAlign === 'middle' ? VerticalAlign.CENTER : cell.attrs?.verticalAlign === 'bottom' ? VerticalAlign.BOTTOM : undefined,
        width: cell.attrs?.colwidth?.[0] ? { size: Math.round(cell.attrs.colwidth.reduce((a: number, b: number) => a + b, 0) * 15), type: WidthType.DXA } : undefined,
        children: (() => {
          const blocks = (cell.content || []).flatMap((c) => this.block(c))
          return blocks.length && !(blocks.at(-1) instanceof Table) ? blocks : [...blocks, new Paragraph({})]
        })(),
      })),
    }))
    const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
    const line = { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' }
    const b = n.attrs?.borders
    const borders = b === 'none'
      ? { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none }
      : b === 'outer'
        ? { top: line, bottom: line, left: line, right: line, insideHorizontal: none, insideVertical: none }
        : b === 'horizontal'
          ? { top: line, bottom: line, left: none, right: none, insideHorizontal: line, insideVertical: none }
          : undefined
    return new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE }, borders })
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
      default:
        return n.content ? n.content.flatMap((c) => this.block(c)) : []
    }
  }
}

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
  format: level === 0 ? NUMBER_TYPES[type] : NUMBER_CYCLE[level % 3],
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

export async function exportDocx(doc: JSONContent, page: PageSetup, title: string, comments: Comments = {}): Promise<string> {
  const w = new Writer(doc, comments)
  w.countFor('')
  await w.preloadImages(doc)
  const children = (doc.content || []).flatMap((n) => w.block(n))
  // Word needs a paragraph after a table that ends the document (and in table cells).
  if (children.at(-1) instanceof Table) children.push(new Paragraph({}))
  const dims = pageDims(page)
  const twips = (mm: number) => Math.round((mm / 25.4) * 1440)
  const margin = Math.round(page.marginCm * 567)

  const file = new Document({
    title,
    creator: 'Folio',
    comments: w.commentsOption(),
    styles: {
      default: {
        document: { run: { font: 'Calibri', size: 22 }, paragraph: { spacing: { after: 160, line: 276 } } },
        heading1: { run: { size: 40, bold: true, font: 'Calibri' }, paragraph: { spacing: { before: 360, after: 120 } } },
        heading2: { run: { size: 32, bold: true, font: 'Calibri' }, paragraph: { spacing: { before: 280, after: 100 } } },
        heading3: { run: { size: 26, bold: true, font: 'Calibri' }, paragraph: { spacing: { before: 240, after: 80 } } },
        heading4: { run: { size: 22, bold: true, italics: true, font: 'Calibri' }, paragraph: { spacing: { before: 200, after: 80 } } },
        hyperlink: { run: { color: '1F5FBF', underline: {} } },
      },
      paragraphStyles: [
        { id: 'Quote', name: 'Quote', basedOn: 'Normal', next: 'Normal', run: { italics: true, color: '555555' } },
      ],
    },
    numbering: {
      config: [
        ...Object.keys(BULLET_CHARS).map((k) => ({ reference: `bullets-${k}`, levels: bulletLevels(k) })),
        ...Object.keys(NUMBER_TYPES).map((k) => ({ reference: `numbers-${k}`, levels: numberLevels(k) })),
      ],
    },
    sections: [{
      properties: {
        page: {
          size: { width: twips(dims.w), height: twips(dims.h), orientation: page.landscape ? 'landscape' : 'portrait' },
          margin: { top: margin, bottom: margin, left: margin, right: margin, header: Math.round(margin / 2), footer: Math.round(margin / 2) },
        },
        titlePage: page.differentFirst || undefined,
      },
      headers: page.header.text
        ? { default: new Header({ children: [headerFooterParagraph(page.header, title)] }), ...(page.differentFirst ? { first: new Header({ children: [new Paragraph({})] }) } : {}) }
        : undefined,
      footers: page.footer.text
        ? { default: new Footer({ children: [headerFooterParagraph(page.footer, title)] }), ...(page.differentFirst ? { first: new Footer({ children: [new Paragraph({})] }) } : {}) }
        : undefined,
      children: children.length ? children : [new Paragraph({})],
    }],
  })
  const packed = await Packer.toBase64String(file)
  return w.math.length ? injectMath(packed, w.math) : packed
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
