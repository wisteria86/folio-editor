// Editor JSON → OpenDocument Text (.odt), for LibreOffice, Google Docs, Pages and Word.
import JSZip from 'jszip'
import { allStyles, type StyleDef, type StyleSheet } from './styles'
import { shapeSvg } from './blocks'
import type { JSONContent } from '@tiptap/react'
import { marginsOf, pageDims, type HeaderFooter, type PageSetup } from './page'
import { headingsOf, type Comments } from './formatting'
import { loadImage } from './docxExport'
import { latexToMathml } from './math'
import { styleFill, BULLETS, NUMBER_CYCLE, firstFont, hex6, sizePt, tableGrid } from './exportUtil'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Text with ODF whitespace rules: runs of spaces, tabs and newlines need elements. */
function odfText(s: string) {
  let out = ''
  let spaces = 0
  const flush = () => {
    if (!spaces) return
    out += ' '
    if (spaces > 1) out += `<text:s text:c="${spaces - 1}"/>`
    spaces = 0
  }
  for (const ch of s) {
    if (ch === ' ') { spaces++; continue }
    flush()
    if (ch === '\t') out += '<text:tab/>'
    else if (ch === '\n') out += '<text:line-break/>'
    else out += esc(ch)
  }
  flush()
  return out
}

const NS = [
  'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"',
  'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"',
  'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"',
  'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"',
  'xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"',
  'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"',
  'xmlns:xlink="http://www.w3.org/1999/xlink"',
  'xmlns:dc="http://purl.org/dc/elements/1.1/"',
  'xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0"',
  'xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"',
  'xmlns:loext="urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0"',
].join(' ')

const ALIGN: Record<string, string> = { left: 'start', center: 'center', right: 'end', justify: 'justify' }
const NUM_FORMAT: Record<string, string> = { '1': '1', a: 'a', A: 'A', i: 'i', I: 'I' }
const pxToCm = (px: number) => `${(px * 2.54 / 96).toFixed(3)}cm`
const LINE = '0.5pt solid #bfbfbf'

class OdtWriter {
  autoStyles: string[] = []
  private styleKeys = new Map<string, string>()
  pictures: { path: string; data: Uint8Array; mime: string }[] = []
  formulas: { dir: string; xml: string }[] = []
  private images = new Map<string, Awaited<ReturnType<typeof loadImage>>>()
  private notes = 0
  private tables = 0
  private frames = 0
  /** Put the "First Page" master on the first paragraph when the cover has no header/footer. */
  firstMaster = false
  private remaining = new Map<string, number>()

  styles: StyleDef[] = []
  modified = new Set<string>()
  sections = 0
  constructor(public doc: JSONContent, public comments: Comments) {
    const count = (n: JSONContent) => {
      for (const m of n.marks || []) {
        const id = m.attrs?.commentId
        if (m.type === 'comment' && comments[id]) this.remaining.set(id, (this.remaining.get(id) || 0) + 1)
      }
      for (const c of n.content || []) count(c)
    }
    count(doc)
  }

  private totals?: Map<string, number>

  /** Find or create an automatic style with these properties; returns its name. */
  style(family: string, prefix: string, props: string, extra = '') {
    const key = `${family}|${props}|${extra}`
    let name = this.styleKeys.get(key)
    if (!name) {
      name = `${prefix}${this.styleKeys.size + 1}`
      this.styleKeys.set(key, name)
      this.autoStyles.push(`<style:style style:name="${name}" style:family="${family}" ${extra}>${props}</style:style>`)
    }
    return name
  }

  async preload(n: JSONContent) {
    if (n.type === 'image' && n.attrs?.src && !this.images.has(n.attrs.src)) {
      this.images.set(n.attrs.src, await loadImage(n.attrs.src, n.attrs.width ? +n.attrs.width : undefined))
    }
    if (n.type === 'shape' && !this.images.has(shapeKey(n))) {
      const svg = shapeSvg(n.attrs as Parameters<typeof shapeSvg>[0])
      this.images.set(shapeKey(n), await loadImage(`data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`))
    }
    for (const c of n.content || []) await this.preload(c)
  }

  paraStyle(n: JSONContent, parent: string, more = '') {
    const a = n.attrs || {}
    const p: string[] = []
    if (a.textAlign && ALIGN[a.textAlign]) p.push(`fo:text-align="${ALIGN[a.textAlign]}"`)
    if (a.indent) p.push(`fo:margin-left="${a.indent}cm"`)
    if (a.firstLine) p.push(`fo:text-indent="${a.firstLine}cm"`)
    if (a.spaceBefore != null) p.push(`fo:margin-top="${a.spaceBefore}pt"`)
    if (a.spaceAfter != null) p.push(`fo:margin-bottom="${a.spaceAfter}pt"`)
    if (a.lineHeight) p.push(`fo:line-height="${Math.round(parseFloat(a.lineHeight) * 100)}%"`)
    if (a.rightIndent) p.push(`fo:margin-right="${a.rightIndent}cm"`)
    if (a.shading) p.push(`fo:background-color="${a.shading}"`)
    if (a.border) {
      const line = `${((a.borderWidth || 1) * 0.75).toFixed(2)}pt ${a.borderStyle === 'double' ? 'double' : a.borderStyle === 'dashed' ? 'dashed' : a.borderStyle === 'dotted' ? 'dotted' : 'solid'} ${a.borderColor || '#7f7f7f'}`
      const sides = a.border === 'box' ? ['top', 'bottom', 'left', 'right'] : a.border === 'topbottom' ? ['top', 'bottom'] : [a.border]
      p.push(...sides.map((x: string) => `fo:border-${x}="${line}"`), 'fo:padding="0.1cm"')
    }
    if (a.keepNext) p.push('fo:keep-with-next="always"')
    if (a.keepLines) p.push('fo:keep-together="always"')
    if (a.pageBreakBefore) p.push('fo:break-before="page"')
    // Named styles are written into the paragraph's own formatting.
    const implicit = n.type === 'heading' ? `h${a.level || 1}` : n.type === 'paragraph' ? 'normal' : ''
    const st = a.styleId ? this.styles.find((x) => x.id === a.styleId) : this.modified.has(implicit) ? this.styles.find((x) => x.id === implicit) : undefined
    let textProps = ''
    if (st) {
      if (st.align && !a.textAlign) p.push(`fo:text-align="${ALIGN[st.align] || 'start'}"`)
      if (st.spaceBefore != null && a.spaceBefore == null) p.push(`fo:margin-top="${st.spaceBefore}pt"`)
      if (st.spaceAfter != null && a.spaceAfter == null) p.push(`fo:margin-bottom="${st.spaceAfter}pt"`)
      if (st.lineHeight && !a.lineHeight) p.push(`fo:line-height="${Math.round(st.lineHeight * 100)}%"`)
      if (st.indent && !a.indent) p.push(`fo:margin-left="${st.indent}cm"`)
      if (st.firstLine && !a.firstLine) p.push(`fo:text-indent="${st.firstLine}cm"`)
      if (st.shading && !a.shading) p.push(`fo:background-color="${st.shading}"`, 'fo:padding="0.1cm"')
      if (st.border && !a.border) {
        const sides = st.border === 'box' ? ['top', 'bottom', 'left', 'right'] : st.border === 'topbottom' ? ['top', 'bottom'] : [st.border]
        p.push(...sides.map((x) => `fo:border-${x}="${st.border === 'left' ? '2.25pt' : '0.75pt'} solid ${st.borderColor || '#7f7f7f'}"`), 'fo:padding="0.1cm"')
      }
      const t: string[] = []
      if (st.font) t.push(`style:font-name="${esc(firstFont(st.font)!)}" fo:font-family="'${esc(firstFont(st.font)!)}'"`)
      if (st.size) t.push(`fo:font-size="${st.size}pt"`)
      if (st.color) t.push(`fo:color="${st.color}"`)
      if (st.bold != null) t.push(`fo:font-weight="${st.bold ? 'bold' : 'normal'}"`)
      if (st.italic != null) t.push(`fo:font-style="${st.italic ? 'italic' : 'normal'}"`)
      if (st.underline) t.push('style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"')
      if (st.allCaps) t.push('fo:text-transform="uppercase"')
      if (st.smallCaps) t.push('fo:font-variant="small-caps"')
      if (st.letterSpacing) t.push(`fo:letter-spacing="${st.letterSpacing}pt"`)
      if (st.highlight) t.push(`fo:background-color="${st.highlight}"`)
      if (t.length) textProps = `<style:text-properties ${t.join(' ')}/>`
    }
    if (more) p.push(more)
    let extra = `style:parent-style-name="${parent}"`
    if (this.firstMaster) { extra += ' style:master-page-name="First_20_Page"'; this.firstMaster = false }
    else if (!p.length && !textProps) return parent
    return this.style('paragraph', 'P', `<style:paragraph-properties ${p.join(' ')}/>${textProps}`, extra)
  }

  inline(nodes: JSONContent[] = [], code = false): string {
    let out = ''
    for (const n of nodes) {
      if (n.type === 'hardBreak') { out += '<text:line-break/>'; continue }
      if (n.type === 'footnote') {
        const id = ++this.notes
        out += `<text:note text:id="ftn${id}" text:note-class="footnote"><text:note-citation>${id}</text:note-citation>`
          + `<text:note-body><text:p text:style-name="Footnote">${odfText(n.attrs?.text || '')}</text:p></text:note-body></text:note>`
        continue
      }
      if (n.type === 'image') { out += this.imageFrame(n); continue }
      if (n.type === 'mathInline') { out += this.formula(n.attrs?.latex || '', false); continue }
      if (n.type === 'shape') { out += this.imageFrame({ type: 'image', attrs: { src: shapeKey(n), width: n.attrs?.width, height: n.attrs?.height } }); continue }
      if (n.type === 'bookmark') { out += `<text:bookmark text:name="bm-${esc(n.attrs?.name || '')}"/>`; continue }
      if (n.type === 'crossRef') { out += `<text:a xlink:type="simple" xlink:href="#${esc(n.attrs?.target || '')}">${odfText(n.attrs?.label || '')}</text:a>`; continue }
      if (n.type !== 'text') continue
      const marks = n.marks || []
      const has = (t: string) => marks.find((m) => m.type === t)
      const ts = has('textStyle')?.attrs || {}
      const props: string[] = []
      if (has('bold')) props.push('fo:font-weight="bold"')
      if (has('italic')) props.push('fo:font-style="italic"')
      const ul = has('underline')?.attrs || {}
      if (has('underline') || has('link')) {
        const v = ul.variant as string | undefined
        const stl = v === 'dotted' ? 'dotted' : v === 'dashed' ? 'dash' : v === 'wavy' ? 'wave' : 'solid'
        props.push(`style:text-underline-style="${stl}" style:text-underline-width="${v === 'thick' ? 'bold' : 'auto'}" style:text-underline-color="${ul.color || 'font-color'}"${v === 'double' ? ' style:text-underline-type="double"' : ''}`)
      }
      if (has('strike')) props.push(`style:text-line-through-style="solid"${has('strike')!.attrs?.double ? ' style:text-line-through-type="double"' : ''}`)
      if (ts.smallCaps) props.push('fo:font-variant="small-caps"')
      if (ts.allCaps) props.push('fo:text-transform="uppercase"')
      if (ts.letterSpacing) props.push(`fo:letter-spacing="${ts.letterSpacing}pt"`)
      if (ts.textScale) props.push(`style:text-scale="${ts.textScale}%"`)
      if (ts.hidden) props.push('text:display="none"')
      if (ts.effect === 'emboss') props.push('style:font-relief="embossed"')
      if (ts.effect === 'engrave') props.push('style:font-relief="engraved"')
      if (ts.effect === 'shadow' || ts.effect === 'glow') props.push('fo:text-shadow="1pt 1pt"')
      if (ts.effect === 'outline') props.push('style:text-outline="true"')
      if (ts.shading && !has('highlight')) props.push(`fo:background-color="${ts.shading}"`)
      if (has('superscript')) props.push('style:text-position="super 58%"')
      if (has('subscript')) props.push('style:text-position="sub 58%"')
      const color = hex6(ts.color) || (has('link') ? '1f5fbf' : undefined)
      if (color) props.push(`fo:color="#${color}"`)
      const size = sizePt(ts.fontSize)
      if (size) props.push(`fo:font-size="${size}pt"`)
      const font = code || has('code') ? 'Consolas' : firstFont(ts.fontFamily)
      if (font) props.push(`style:font-name="${esc(font)}" fo:font-family="'${esc(font)}'"`)
      const hl = has('highlight')
      if (hl) props.push(`fo:background-color="#${hex6(hl.attrs?.color) || 'fff59d'}"`)
      let text = odfText(n.text || '')
      if (props.length) text = `<text:span text:style-name="${this.style('text', 'T', `<style:text-properties ${props.join(' ')}/>`)}">${text}</text:span>`
      if (has('link')?.attrs?.href) text = `<text:a xlink:type="simple" xlink:href="${esc(has('link')!.attrs!.href)}">${text}</text:a>`

      // Comments: annotation at the first piece of text, annotation-end after the last.
      const ids = marks.filter((m) => m.type === 'comment' && this.remaining.has(m.attrs?.commentId)).map((m) => m.attrs!.commentId as string)
      if (!this.totals) this.totals = new Map(this.remaining)
      let before = ''
      let after = ''
      for (const id of ids) {
        if (this.remaining.get(id) === this.totals.get(id)) before += this.annotation(id)
        const left = this.remaining.get(id)! - 1
        this.remaining.set(id, left)
        if (left === 0) after += `<office:annotation-end office:name="${esc(id)}"/>`
      }
      out += before + text + after
    }
    return out
  }

  annotation(id: string) {
    const t = this.comments[id]
    const note = (r: { author: string; date: string; text: string }, attrs: string) =>
      `<office:annotation ${attrs}><dc:creator>${esc(r.author)}</dc:creator><dc:date>${esc(new Date(r.date).toISOString().slice(0, 19))}</dc:date>`
      + r.text.split('\n').map((l) => `<text:p>${odfText(l)}</text:p>`).join('') + '</office:annotation>'
    let out = note(t, `office:name="${esc(id)}"${t.resolved ? ' loext:resolved="true"' : ''}`)
    t.replies.forEach((r, i) => { out += note(r, `office:name="${esc(id)}-r${i}" loext:parent-name="${esc(id)}"`) })
    return out
  }

  /** An embedded LibreOffice Math object holding the equation as MathML. */
  formula(latex: string, display: boolean) {
    const dir = `Object ${this.formulas.length + 1}`
    let mathml = latexToMathml(latex, display)
    if (!/^<math[^>]*\sdisplay=/.test(mathml)) mathml = mathml.replace('<math', `<math display="${display ? 'block' : 'inline'}"`)
    this.formulas.push({ dir, xml: `<?xml version="1.0" encoding="UTF-8"?>\n${mathml}` })
    // A rough size; LibreOffice re-measures the formula when it opens the file.
    const w = Math.max(0.6, Math.min(16, latex.length * 0.18))
    const h = /\\frac|\\sum|\\int|\\begin|\\sqrt/.test(latex) ? 1.1 : 0.55
    const style = this.style('graphic', 'fr', '<style:graphic-properties style:vertical-pos="middle" style:vertical-rel="text" fo:margin-left="0.05cm" fo:margin-right="0.05cm" draw:ole-draw-aspect="1"/>')
    return `<draw:frame draw:style-name="${style}" draw:name="Formula${this.formulas.length}" text:anchor-type="as-char" svg:width="${w.toFixed(2)}cm" svg:height="${h}cm" draw:z-index="0">`
      + `<draw:object xlink:href="./${dir}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/><svg:title>${esc(latex)}</svg:title></draw:frame>`
  }

  imageFrame(n: JSONContent) {
    const info = this.images.get(n.attrs?.src)
    if (!info) return '[image]'
    let { w, h } = info
    if (n.attrs?.width && n.attrs?.height) { w = +n.attrs.width; h = +n.attrs.height }
    else if (n.attrs?.width) { h = (h * +n.attrs.width) / w; w = +n.attrs.width }
    const ext = info.type === 'jpg' ? 'jpg' : info.type
    const path = `Pictures/image${this.pictures.length + 1}.${ext}`
    this.pictures.push({ path, data: info.data, mime: `image/${ext === 'jpg' ? 'jpeg' : ext}` })
    const id = ++this.frames
    return `<draw:frame draw:name="Image${id}" text:anchor-type="as-char" svg:width="${pxToCm(w)}" svg:height="${pxToCm(h)}" draw:z-index="0">`
      + `<draw:image xlink:href="${path}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/></draw:frame>`
  }

  p(n: JSONContent, parent = 'Standard', prefix = '', more = '') {
    return `<text:p text:style-name="${this.paraStyle(n, parent, more)}">${prefix}${this.inline(n.content)}</text:p>`
  }

  list(n: JSONContent, level: number): string {
    const ordered = n.type === 'orderedList'
    const task = n.type === 'taskList'
    let styleAttr = ''
    if (level === 0) {
      const nf = n.attrs?.numberFormat as string | undefined
      const fmtKey = nf === 'legal' ? 'legal' : nf ? ({ decimal: '1', 'lower-alpha': 'a', 'upper-alpha': 'A', 'lower-roman': 'i', 'upper-roman': 'I', 'decimal-leading-zero': '1' } as Record<string, string>)[nf] || '1' : NUM_FORMAT[n.attrs?.type] ? n.attrs!.type : '1'
      let bullet = task ? 'task' : n.attrs?.bulletStyle || 'disc'
      if (!task && !BULLETS[bullet]) {
        // a custom symbol: name the style by its code point
        const sym = String(bullet).replace(/^["']|["']$/g, '').trim() || '•'
        bullet = `sym${[...sym].map((c) => c.codePointAt(0)!.toString(16)).join('_')}`
        this.symbols.set(bullet, sym)
      }
      const name = ordered ? `LN_${fmtKey}` : `LB_${bullet}`
      styleAttr = ` text:style-name="${this.listStyle(name)}"`
    }
    let out = `<text:list${styleAttr}>`
    ;(n.content || []).forEach((item, i) => {
      const start = ordered && i === 0 && level === 0 && (n.attrs?.start ?? 1) !== 1 ? ` text:start-value="${n.attrs!.start}"` : ''
      out += `<text:list-item${start}>`
      let first = true
      for (const c of item.content || []) {
        if (c.type === 'bulletList' || c.type === 'orderedList' || c.type === 'taskList') out += this.list(c, level + 1)
        else if (c.type === 'paragraph' && first && task) { out += this.p(c, 'List_20_Paragraph', item.attrs?.checked ? '☑ ' : '☐ '); first = false }
        else { out += c.type === 'paragraph' ? this.p(c, 'List_20_Paragraph') : this.block(c); first = false }
      }
      out += '</text:list-item>'
    })
    return out + '</text:list>'
  }

  private listStyles = new Set<string>()
  private symbols = new Map<string, string>()
  listStyle(name: string) {
    if (this.listStyles.has(name)) return name
    this.listStyles.add(name)
    let levels = ''
    for (let l = 1; l <= 10; l++) {
      const pos = `<style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="listtab" text:list-tab-stop-position="${(l * 0.635 + 0.635).toFixed(3)}cm" fo:text-indent="-0.635cm" fo:margin-left="${(l * 0.635 + 0.635).toFixed(3)}cm"/></style:list-level-properties>`
      if (name === 'LN_legal') {
        levels += `<text:list-level-style-number text:level="${l}" style:num-suffix="." style:num-format="1" text:display-levels="${l}">${pos}</text:list-level-style-number>`
      } else if (name.startsWith('LN_')) {
        const fmt = l === 1 ? name.slice(3) : NUMBER_CYCLE[(l - 1) % 3]
        levels += `<text:list-level-style-number text:level="${l}" style:num-suffix="." style:num-format="${fmt}">${pos}</text:list-level-style-number>`
      } else {
        const kind = name.slice(3)
        const ch = kind === 'task' ? ' ' : this.symbols.get(kind) || BULLETS[kind]?.[(l - 1) % 3] || '•'
        levels += `<text:list-level-style-bullet text:level="${l}" text:bullet-char="${ch}">${pos}</text:list-level-style-bullet>`
      }
    }
    this.autoStyles.push(`<text:list-style style:name="${name}">${levels}</text:list-style>`)
    return name
  }

  table(n: JSONContent) {
    const { slots, ncols, widths } = tableGrid(n)
    const name = `Table${++this.tables}`
    const mode = n.attrs?.borders || 'all'
    const nrows = slots.length
    let out = `<table:table table:name="${name}" table:style-name="${this.style('table', 'Tbl', '<style:table-properties style:width="17cm" table:align="margins"/>')}">`
    const total = widths.reduce<number>((a, b) => a + (b || 0), 0)
    for (let c = 0; c < ncols; c++) {
      const w = widths[c]
      const colStyle = w && widths.every(Boolean)
        ? this.style('table-column', 'Col', `<style:table-column-properties style:rel-column-width="${Math.round((w / total) * 65535)}*"/>`)
        : undefined
      out += `<table:table-column${colStyle ? ` table:style-name="${colStyle}"` : ''}/>`
    }
    const headerRows = slots.findIndex((row) => !row.every((s) => 'origin' in s && s.origin.cell.type === 'tableHeader'))
    const nHeader = headerRows === -1 ? 0 : headerRows
    slots.forEach((row, r) => {
      if (r === 0 && nHeader) out += '<table:table-header-rows>'
      out += '<table:table-row>'
      for (const slot of row) {
        if ('coveredBy' in slot) { out += '<table:covered-table-cell/>'; continue }
        const g = slot.origin
        const side = (edge: boolean, inner: boolean) => (mode === 'none' ? 'none' : mode === 'all' ? LINE : edge ? (mode === 'outer' || mode === 'horizontal' ? LINE : 'none') : inner ? LINE : 'none')
        const top = side(g.r === 0, mode === 'horizontal')
        const bottom = side(g.r + g.rs >= nrows, mode === 'horizontal')
        const left = mode === 'horizontal' ? 'none' : side(g.c === 0, false)
        const right = mode === 'horizontal' ? 'none' : side(g.c + g.cs >= ncols, false)
        const bg = hex6(g.cell.attrs?.background) || styleFill(n, g.cell.type === 'tableHeader', g.r - nHeader)
        const va = g.cell.attrs?.verticalAlign
        const props = `<style:table-cell-properties fo:padding="0.1cm" fo:border-top="${top}" fo:border-bottom="${bottom}" fo:border-left="${left}" fo:border-right="${right}"`
          + (bg ? ` fo:background-color="#${bg}"` : '') + (va === 'middle' || va === 'bottom' ? ` style:vertical-align="${va}"` : '') + '/>'
        const span = (g.cs > 1 ? ` table:number-columns-spanned="${g.cs}"` : '') + (g.rs > 1 ? ` table:number-rows-spanned="${g.rs}"` : '')
        const content = (g.cell.content || []).map((c) => c.type === 'paragraph'
          ? this.p(c, g.cell.type === 'tableHeader' ? 'Table_20_Heading' : 'Table_20_Contents')
          : this.block(c)).join('') || '<text:p/>'
        out += `<table:table-cell table:style-name="${this.style('table-cell', 'Cell', props)}" office:value-type="string"${span}>${content}</table:table-cell>`
      }
      out += '</table:table-row>'
      if (nHeader && r === nHeader - 1) out += '</table:table-header-rows>'
    })
    return out + '</table:table>'
  }

  block(n: JSONContent): string {
    switch (n.type) {
      case 'paragraph': return this.p(n)
      case 'heading': {
        const level = n.attrs?.level || 1
        return `<text:h text:style-name="${this.paraStyle(n, `Heading_20_${level}`)}" text:outline-level="${level}">${this.inline(n.content)}</text:h>`
      }
      case 'blockquote': return (n.content || []).map((c) => (c.type === 'paragraph' ? this.p(c, 'Quotations') : this.block(c))).join('')
      case 'codeBlock':
        return (n.content?.map((c) => c.text).join('') || '').split('\n')
          .map((line) => `<text:p text:style-name="Preformatted_20_Text">${odfText(line)}</text:p>`).join('')
      case 'bulletList': case 'orderedList': case 'taskList': return this.list(n, 0)
      case 'horizontalRule':
        return `<text:p text:style-name="${this.style('paragraph', 'P', '<style:paragraph-properties fo:border-bottom="0.75pt solid #bbbbbb" fo:padding-bottom="0.05cm"/>', 'style:parent-style-name="Standard"')}"/>`
      case 'pageBreak':
        return `<text:p text:style-name="${this.style('paragraph', 'P', '<style:paragraph-properties fo:break-before="page"/>', 'style:parent-style-name="Standard"')}"/>`
      case 'image': return this.p({ type: 'paragraph', attrs: { textAlign: n.attrs?.align }, content: [n] })
      case 'mathBlock': return `<text:p text:style-name="${this.paraStyle({ type: 'paragraph', attrs: { textAlign: 'center' } }, 'Standard')}">${this.formula(n.attrs?.latex || '', true)}</text:p>`
      case 'table': return this.table(n)
      case 'columns': {
        const name = `Sect${++this.sections}`
        const style = this.style('section', 'Sect', `<style:section-properties><style:columns fo:column-count="${n.attrs?.count || 2}" fo:column-gap="0.75cm">${n.attrs?.rule ? '<style:column-sep style:width="0.02cm" style:color="#999999" style:height="100%"/>' : ''}</style:columns></style:section-properties>`)
        return `<text:section text:style-name="${style}" text:name="${name}">${(n.content || []).map((c) => this.block(c)).join('')}</text:section>`
      }
      case 'textBox': {
        const a = n.attrs || {}
        const box = `fo:border="0.75pt solid ${a.border || '#7f7f7f'}" fo:padding="0.2cm" fo:background-color="${a.fill || '#ffffff'}"`
        return (n.content || []).map((c, i, all) => {
          const sides = all.length === 1 ? box : box.replace('fo:border=', i === 0 ? 'fo:border-bottom="none" fo:border=' : i === all.length - 1 ? 'fo:border-top="none" fo:border=' : 'fo:border-top="none" fo:border-bottom="none" fo:border=')
          return c.type === 'paragraph' ? this.p(c, 'Standard', '', sides) : this.block(c)
        }).join('')
      }
      case 'media': {
        const a = n.attrs || {}
        const label = `${a.kind === 'audio' ? '🔊' : '▶'} ${a.title || (String(a.src).startsWith('data:') ? `Embedded ${a.kind}` : a.src)}`
        const inner = /^https?:/.test(a.src) ? `<text:a xlink:type="simple" xlink:href="${esc(a.src)}">${odfText(label)}</text:a>` : odfText(label)
        return `<text:p text:style-name="${this.paraStyle({ type: 'paragraph', attrs: { textAlign: 'center' } }, 'Standard')}">${inner}</text:p>`
      }
      case 'tableOfContents': {
        const items = headingsOf(this.doc)
        return `<text:p text:style-name="Contents_20_Heading">Contents</text:p>`
          + items.map((h) => `<text:p text:style-name="${this.style('paragraph', 'P', `<style:paragraph-properties fo:margin-left="${(h.level - 1) * 0.635}cm" fo:margin-bottom="0.05cm"/>`, 'style:parent-style-name="Standard"')}">${odfText(h.text)}</text:p>`).join('')
      }
      default: return (n.content || []).map((c) => this.block(c)).join('')
    }
  }
}

const shapeKey = (n: JSONContent) => `shape:${JSON.stringify(n.attrs)}`

function hfContent(hf: HeaderFooter, title: string) {
  let out = ''
  const re = /\{(page|pages|title|date)\}/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(hf.text))) {
    if (m.index > last) out += odfText(hf.text.slice(last, m.index))
    if (m[1] === 'page') out += '<text:page-number text:select-page="current">1</text:page-number>'
    else if (m[1] === 'pages') out += '<text:page-count>1</text:page-count>'
    else if (m[1] === 'title') out += odfText(title)
    else out += odfText(new Date().toLocaleDateString())
    last = m.index + m[0].length
  }
  if (last < hf.text.length) out += odfText(hf.text.slice(last))
  return `<text:p text:style-name="${hf.align === 'left' ? 'HF_Left' : hf.align === 'right' ? 'HF_Right' : 'HF_Center'}">${out}</text:p>`
}

function stylesXml(page: PageSetup, title: string) {
  const d = pageDims(page)
  const mg = marginsOf(page)
  const hfProps = (k: 'header' | 'footer') =>
    `<style:${k}-style><style:header-footer-properties fo:min-height="0cm" ${k === 'header' ? 'fo:margin-bottom' : 'fo:margin-top'}="0.4cm"/></style:${k}-style>`
  const layout = (name: string, withHF: boolean) =>
    `<style:page-layout style:name="${name}"><style:page-layout-properties fo:page-width="${d.w / 10}cm" fo:page-height="${d.h / 10}cm" style:print-orientation="${page.landscape ? 'landscape' : 'portrait'}" fo:margin-top="${withHF && page.header.text ? mg.top / 2 : mg.top}cm" fo:margin-bottom="${withHF && page.footer.text ? mg.bottom / 2 : mg.bottom}cm" fo:margin-left="${mg.left}cm" fo:margin-right="${mg.right}cm"${page.pageColor ? ` fo:background-color="${page.pageColor}"` : ''}${page.pageBorder ? ` fo:border="${page.pageBorder.width}pt ${page.pageBorder.style === 'dashed' || page.pageBorder.style === 'dotted' ? page.pageBorder.style : page.pageBorder.style} ${page.pageBorder.color}" fo:padding="0.5cm"` : ''}/>`
    + (withHF ? hfProps('header') + hfProps('footer') : '') + '</style:page-layout>'
  const heading = (l: number, size: number, extra = '') =>
    `<style:style style:name="Heading_20_${l}" style:display-name="Heading ${l}" style:family="paragraph" style:parent-style-name="Heading" style:next-style-name="Standard" style:default-outline-level="${l}" style:class="text"><style:paragraph-properties fo:margin-top="${[0, 18, 14, 12, 10][l]}pt" fo:margin-bottom="${[0, 6, 5, 4, 4][l]}pt" fo:keep-with-next="always"/><style:text-properties fo:font-size="${size}pt" fo:font-weight="bold"${extra}/></style:style>`
  return `<?xml version="1.0" encoding="UTF-8"?>
<office:document-styles ${NS} office:version="1.3">
<office:font-face-decls><style:font-face style:name="Calibri" svg:font-family="Calibri"/><style:font-face style:name="Consolas" svg:font-family="Consolas"/></office:font-face-decls>
<office:styles>
<style:default-style style:family="paragraph"><style:paragraph-properties fo:margin-top="0cm" fo:margin-bottom="8pt" fo:line-height="115%"/><style:text-properties style:font-name="Calibri" fo:font-family="Calibri" fo:font-size="11pt" fo:language="en"/></style:default-style>
<style:style style:name="Standard" style:family="paragraph" style:class="text"/>
<style:style style:name="Heading" style:family="paragraph" style:parent-style-name="Standard" style:class="text"/>
${heading(1, 20)}${heading(2, 16)}${heading(3, 13)}${heading(4, 11, ' fo:font-style="italic"')}
<style:style style:name="Quotations" style:family="paragraph" style:parent-style-name="Standard" style:class="html"><style:paragraph-properties fo:margin-left="1cm" fo:border-left="1.5pt solid #bbbbbb" fo:padding-left="0.3cm"/><style:text-properties fo:font-style="italic" fo:color="#555555"/></style:style>
<style:style style:name="Preformatted_20_Text" style:display-name="Preformatted Text" style:family="paragraph" style:parent-style-name="Standard" style:class="html"><style:paragraph-properties fo:margin-bottom="0cm" fo:background-color="#f5f5f5"/><style:text-properties style:font-name="Consolas" fo:font-family="Consolas" fo:font-size="10pt"/></style:style>
<style:style style:name="List_20_Paragraph" style:display-name="List Paragraph" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:margin-bottom="2pt"/></style:style>
<style:style style:name="Table_20_Contents" style:display-name="Table Contents" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:margin-bottom="0cm"/></style:style>
<style:style style:name="Table_20_Heading" style:display-name="Table Heading" style:family="paragraph" style:parent-style-name="Table_20_Contents"><style:text-properties fo:font-weight="bold"/></style:style>
<style:style style:name="Contents_20_Heading" style:display-name="Contents Heading" style:family="paragraph" style:parent-style-name="Standard"><style:text-properties fo:font-size="14pt" fo:font-weight="bold"/></style:style>
<style:style style:name="Footnote" style:family="paragraph" style:parent-style-name="Standard" style:class="extra"><style:paragraph-properties fo:margin-bottom="0cm"/><style:text-properties fo:font-size="9pt"/></style:style>
<style:style style:name="HF_Left" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:text-align="start" fo:margin-bottom="0cm"/><style:text-properties fo:font-size="9pt" fo:color="#666666"/></style:style>
<style:style style:name="HF_Center" style:family="paragraph" style:parent-style-name="HF_Left"><style:paragraph-properties fo:text-align="center"/></style:style>
<style:style style:name="HF_Right" style:family="paragraph" style:parent-style-name="HF_Left"><style:paragraph-properties fo:text-align="end"/></style:style>
<text:notes-configuration text:note-class="footnote" style:num-format="1" text:start-value="0" text:footnotes-position="page" text:start-numbering-at="document"/>
</office:styles>
<office:automatic-styles>${layout('PL1', true)}${layout('PL2', false)}</office:automatic-styles>
<office:master-styles>
<style:master-page style:name="Standard" style:page-layout-name="PL1">${page.header.text ? `<style:header>${hfContent(page.header, title)}</style:header>` : ''}${page.footer.text ? `<style:footer>${hfContent(page.footer, title)}</style:footer>` : ''}</style:master-page>
<style:master-page style:name="First_20_Page" style:display-name="First Page" style:page-layout-name="PL2" style:next-style-name="Standard"/>
</office:master-styles>
</office:document-styles>`
}

export async function exportOdt(doc: JSONContent, page: PageSetup, title: string, comments: Comments = {}, docStyles: StyleSheet = {}): Promise<string> {
  const w = new OdtWriter(doc, comments)
  w.styles = allStyles(docStyles)
  w.modified = new Set(Object.keys(docStyles))
  await w.preload(doc)
  w.firstMaster = page.differentFirst && !!(page.header.text || page.footer.text)
  let body = (doc.content || []).map((n) => w.block(n)).join('')
  if (w.firstMaster) body = `<text:p text:style-name="${w.paraStyle({ type: 'paragraph' }, 'Standard')}"/>` + body
  const content = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content ${NS} office:version="1.3">
<office:font-face-decls><style:font-face style:name="Calibri" svg:font-family="Calibri"/><style:font-face style:name="Consolas" svg:font-family="Consolas"/></office:font-face-decls>
<office:automatic-styles>${w.autoStyles.join('')}</office:automatic-styles>
<office:body><office:text>${body || '<text:p/>'}</office:text></office:body>
</office:document-content>`
  const now = new Date().toISOString().slice(0, 19)
  const meta = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-meta ${NS} office:version="1.3"><office:meta><meta:generator>Folio</meta:generator><dc:title>${esc(title)}</dc:title><dc:date>${now}</dc:date><meta:creation-date>${now}</meta:creation-date></office:meta></office:document-meta>`
  const manifest = `<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">
<manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="application/vnd.oasis.opendocument.text"/>
<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
<manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>
<manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/>
${w.pictures.map((p) => `<manifest:file-entry manifest:full-path="${p.path}" manifest:media-type="${p.mime}"/>`).join('\n')}
${w.formulas.map((f) => `<manifest:file-entry manifest:full-path="${f.dir}/" manifest:version="1.3" manifest:media-type="application/vnd.oasis.opendocument.formula"/><manifest:file-entry manifest:full-path="${f.dir}/content.xml" manifest:media-type="text/xml"/>`).join('\n')}
</manifest:manifest>`
  const zip = new JSZip()
  zip.file('mimetype', 'application/vnd.oasis.opendocument.text', { compression: 'STORE' })
  zip.file('content.xml', content)
  zip.file('styles.xml', stylesXml(page, title))
  zip.file('meta.xml', meta)
  zip.file('META-INF/manifest.xml', manifest)
  for (const p of w.pictures) zip.file(p.path, p.data)
  for (const f of w.formulas) zip.file(`${f.dir}/content.xml`, f.xml)
  return zip.generateAsync({ type: 'base64', mimeType: 'application/vnd.oasis.opendocument.text', compression: 'DEFLATE' })
}
