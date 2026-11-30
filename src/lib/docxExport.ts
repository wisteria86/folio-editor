// Editor JSON → .docx, using the `docx` library.
import {
  AlignmentType, BorderStyle, Document, ExternalHyperlink, HeadingLevel, ImageRun, LevelFormat,
  Packer, PageBreak, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType,
  type ParagraphChild, type IParagraphOptions,
} from 'docx'
import type { JSONContent } from '@tiptap/react'
import { pageDims, type PageSetup } from './page'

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

interface ImageInfo { data: Uint8Array; type: 'png' | 'jpg' | 'gif' | 'bmp'; w: number; h: number }

async function loadImage(src: string, wantWidth?: number): Promise<ImageInfo | null> {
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
  images = new Map<string, ImageInfo | null>()
  listInstance = 0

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
      if (n.type !== 'text') continue
      const marks: Marks = n.marks || []
      const has = (t: string) => marks.find((m) => m.type === t)
      const style = has('textStyle')?.attrs || {}
      const hl = has('highlight')
      const code = base.code || !!has('code')
      const run = new TextRun({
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
      })
      const link = has('link')
      if (link?.attrs?.href) out.push(new ExternalHyperlink({ link: link.attrs.href, children: [run] }))
      else out.push(run)
    }
    return out
  }

  para(n: JSONContent, extra: Partial<IParagraphOptions> = {}): Paragraph {
    const align = n.attrs?.textAlign && ALIGN[n.attrs.textAlign]
    return new Paragraph({ alignment: align || undefined, children: this.runs(n.content), ...extra })
  }

  image(n: JSONContent): Paragraph {
    const info = this.images.get(n.attrs?.src)
    if (!info) return new Paragraph({ children: [new TextRun({ text: '[image]', italics: true })] })
    return new Paragraph({
      children: [new ImageRun({ type: info.type, data: info.data, transformation: { width: info.w, height: info.h } })],
    })
  }

  list(n: JSONContent, level: number, instance: number): Block[] {
    const ordered = n.type === 'orderedList'
    const out: Block[] = []
    for (const item of n.content || []) {
      let first = true
      for (const child of item.content || []) {
        if (child.type === 'bulletList' || child.type === 'orderedList') {
          out.push(...this.list(child, level + 1, child.type === 'orderedList' ? ++this.listInstance : 0))
        } else if (child.type === 'paragraph' && first) {
          out.push(this.para(child, ordered
            ? { numbering: { reference: 'numbers', level, instance } }
            : { bullet: { level } }))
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
        shading: cell.type === 'tableHeader' ? { type: ShadingType.CLEAR, color: 'auto', fill: 'F2F2F2' } : undefined,
        children: (() => {
          const blocks = (cell.content || []).flatMap((c) => this.block(c))
          return blocks.length && !(blocks.at(-1) instanceof Table) ? blocks : [...blocks, new Paragraph({})]
        })(),
      })),
    }))
    return new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } })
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
      case 'horizontalRule':
        return [new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'BBBBBB', space: 1 } } })]
      case 'pageBreak': return [new Paragraph({ children: [new PageBreak()] })]
      case 'image': return [this.image(n)]
      case 'table': return [this.table(n)]
      default:
        return n.content ? n.content.flatMap((c) => this.block(c)) : []
    }
  }
}

const bulletLevels = Array.from({ length: 9 }, (_, level) => ({
  level, format: LevelFormat.BULLET, text: ['•', '◦', '▪'][level % 3], alignment: AlignmentType.LEFT,
  style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
}))
const numberLevels = Array.from({ length: 9 }, (_, level) => ({
  level,
  format: [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN][level % 3],
  text: `%${level + 1}.`, alignment: AlignmentType.LEFT,
  style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
}))

export async function exportDocx(doc: JSONContent, page: PageSetup, title: string): Promise<string> {
  const w = new Writer()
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
        { reference: 'bullets', levels: bulletLevels },
        { reference: 'numbers', levels: numberLevels },
      ],
    },
    sections: [{
      properties: {
        page: {
          size: { width: twips(dims.w), height: twips(dims.h), orientation: page.landscape ? 'landscape' : 'portrait' },
          margin: { top: margin, bottom: margin, left: margin, right: margin },
        },
      },
      children: children.length ? children : [new Paragraph({})],
    }],
  })
  return Packer.toBase64String(file)
}
