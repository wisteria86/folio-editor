// Editor JSON → Rich Text Format (.rtf). Opens in Word, WordPad, TextEdit, LibreOffice and Pages.
import type { JSONContent } from '@tiptap/react'
import { marginsOf, pageDims, type HeaderFooter, type PageSetup } from './page'
import { headingsOf, type Comments } from './formatting'
import { loadImage } from './docxExport'
import { allStyles, type StyleDef, type StyleSheet } from './styles'
import { styleFill, BULLETS, firstFont, hex6, listNumber, sizePt, tableGrid } from './exportUtil'

/** Escape text for RTF: control characters and anything outside 7-bit ASCII. */
const bulletChars = (k: string) => BULLETS[k] || [k, k, k]

function rtfText(s: string) {
  let out = ''
  for (const ch of s) {
    const code = ch.codePointAt(0)!
    if (ch === '\\' || ch === '{' || ch === '}') out += '\\' + ch
    else if (ch === '\n') out += '\\line '
    else if (ch === '\t') out += '\\tab '
    else if (code === 0xa0) out += '\\~'
    else if (code < 0x80) out += ch
    else if (code > 0xffff) {
      const hi = Math.floor((code - 0x10000) / 0x400) + 0xd800
      const lo = ((code - 0x10000) % 0x400) + 0xdc00
      out += `\\u${hi - 65536}?\\u${lo - 65536}?`
    } else out += `\\u${code > 32767 ? code - 65536 : code}?`
  }
  return out
}

const ALIGN: Record<string, string> = { left: '\\ql', center: '\\qc', right: '\\qr', justify: '\\qj' }
const NFC: Record<string, number> = { '1': 0, I: 1, i: 2, A: 3, a: 4 }
const CYCLE = ['1', 'a', 'i']
const HEADING_SIZE = [0, 40, 32, 26, 22]
const HEADING_SPACE = [[0, 0], [360, 120], [280, 100], [240, 80], [200, 80]]

async function pngOrJpeg(src: string, width?: number) {
  const info = await loadImage(src, width)
  if (!info) return null
  if (info.type === 'png' || info.type === 'jpg') return info
  // Word reads PNG and JPEG blips; redraw anything else as PNG.
  const img = new Image()
  img.src = src
  await img.decode()
  const c = document.createElement('canvas')
  c.width = img.naturalWidth
  c.height = img.naturalHeight
  c.getContext('2d')!.drawImage(img, 0, 0)
  const b64 = c.toDataURL('image/png').split(',')[1]
  return { ...info, type: 'png' as const, data: Uint8Array.from(atob(b64), (x) => x.charCodeAt(0)) }
}

interface ListDef { id: number; ordered: boolean; type: string; bullet: string; start: number }

class RtfWriter {
  fonts = ['Calibri', 'Consolas', 'Segoe UI Symbol']
  colors = ['000000', '1f5fbf', '666666', 'bfbfbf', 'f2f2f2', 'f5f5f5', '555555']
  lists: ListDef[] = []
  images = new Map<string, Awaited<ReturnType<typeof pngOrJpeg>>>()
  contentTwips: number
  private remaining = new Map<string, number>()
  private totals: Map<string, number>
  private nextAnn = 0
  private annIds = new Map<string, number>()

  styles: StyleDef[] = []
  modified = new Set<string>()
  constructor(public doc: JSONContent, public page: PageSetup, public comments: Comments) {
    const dims = pageDims(page)
    const mg = marginsOf(page)
    this.contentTwips = Math.round(((dims.w / 10 - mg.left - mg.right) / 2.54) * 1440)
    const count = (n: JSONContent) => {
      for (const m of n.marks || []) {
        const id = m.attrs?.commentId
        if (m.type === 'comment' && comments[id]) this.remaining.set(id, (this.remaining.get(id) || 0) + 1)
      }
      for (const c of n.content || []) count(c)
    }
    count(doc)
    this.totals = new Map(this.remaining)
  }

  font(name: string) {
    let i = this.fonts.findIndex((f) => f.toLowerCase() === name.toLowerCase())
    if (i < 0) i = this.fonts.push(name) - 1
    return i
  }
  /** Colour table index; index 0 is "auto", so table entries start at 1. */
  color(hex: string) {
    let i = this.colors.indexOf(hex)
    if (i < 0) i = this.colors.push(hex) - 1
    return i + 1
  }

  async preload(n: JSONContent) {
    if (n.type === 'image' && n.attrs?.src && !this.images.has(n.attrs.src)) {
      this.images.set(n.attrs.src, await pngOrJpeg(n.attrs.src, n.attrs.width ? +n.attrs.width : undefined).catch(() => null))
    }
    for (const c of n.content || []) await this.preload(c)
  }

  runs(nodes: JSONContent[] = [], code = false, heading = false): string {
    let out = ''
    for (const n of nodes) {
      if (n.type === 'hardBreak') { out += '\\line '; continue }
      if (n.type === 'footnote') {
        out += `{\\super\\chftn}{\\footnote\\pard\\plain\\fs18{\\super\\chftn} ${rtfText(n.attrs?.text || '')}}`
        continue
      }
      if (n.type === 'image') { out += this.picture(n); continue }
      if (n.type === 'mathInline') { out += `{\\f${this.font('Cambria Math')}\\i ${rtfText(n.attrs?.latex || '')}}`; continue }
      if (n.type === 'bookmark') { const b = `bm_${String(n.attrs?.name || '').replace(/[^\w]/g, '_')}`; out += `{\\*\\bkmkstart ${b}}{\\*\\bkmkend ${b}}`; continue }
      if (n.type === 'crossRef') { out += `{\\field{\\*\\fldinst{HYPERLINK \\\\l "${String(n.attrs?.target || '').replace(/[^\w]/g, '_')}"}}{\\fldrslt{\\ul\\cf${this.color('1f5fbf')} ${rtfText(n.attrs?.label || '')}}}}`; continue }
      if (n.type !== 'text') continue
      const marks = n.marks || []
      const has = (t: string) => marks.find((m) => m.type === t)
      const ts = has('textStyle')?.attrs || {}
      let f = ''
      if (has('bold')) f += '\\b'
      if (has('italic')) f += '\\i'
      const ulv = has('underline')?.attrs?.variant as string | undefined
      if (has('underline') || has('link')) f += ({ double: '\\uldb', thick: '\\ulth', dotted: '\\uld', dashed: '\\uldash', wavy: '\\ulwave' } as Record<string, string>)[ulv || ''] || '\\ul'
      if (has('underline')?.attrs?.color && hex6(has('underline')!.attrs!.color)) f += `\\ulc${this.color(hex6(has('underline')!.attrs!.color)!)}`
      if (has('strike')) f += has('strike')!.attrs?.double ? '\\striked1' : '\\strike'
      if (ts.smallCaps) f += '\\scaps'
      if (ts.allCaps) f += '\\caps'
      if (ts.letterSpacing) f += `\\expndtw${Math.round(+ts.letterSpacing * 20)}`
      if (ts.textScale) f += `\\charscalex${Math.round(+ts.textScale)}`
      if (ts.baselineShift) f += +ts.baselineShift > 0 ? `\\up${Math.round(+ts.baselineShift * 2)}` : `\\dn${Math.round(-ts.baselineShift * 2)}`
      if (ts.hidden) f += '\\v'
      if (ts.effect === 'emboss') f += '\\embo'
      if (ts.effect === 'engrave') f += '\\impr'
      if (ts.effect === 'shadow' || ts.effect === 'glow') f += '\\shad'
      if (ts.effect === 'outline') f += '\\outl'
      if (ts.shading && hex6(ts.shading) && !has('highlight')) f += `\\chcbpat${this.color(hex6(ts.shading)!)}`
      if (has('superscript')) f += '\\super'
      if (has('subscript')) f += '\\sub'
      const color = hex6(ts.color) || (has('link') ? '1f5fbf' : undefined)
      if (color) f += `\\cf${this.color(color)}`
      const size = sizePt(ts.fontSize)
      if (size && !heading) f += `\\fs${Math.round(size * 2)}`
      const font = code || has('code') ? 'Consolas' : firstFont(ts.fontFamily)
      if (font) f += `\\f${this.font(font)}`
      const hl = has('highlight')
      if (hl) f += `\\highlight${this.color(hex6(hl.attrs?.color) || 'ffff00')}`
      let text = `{${f}${f ? ' ' : ''}${rtfText(n.text || '')}}`
      const link = has('link')?.attrs?.href
      if (link) text = `{\\field{\\*\\fldinst{HYPERLINK "${String(link).replace(/[\\"{}]/g, '')}"}}{\\fldrslt${text}}}`

      const ids = marks.filter((m) => m.type === 'comment' && this.remaining.has(m.attrs?.commentId)).map((m) => m.attrs!.commentId as string)
      let before = ''
      let after = ''
      for (const id of ids) {
        if (!this.annIds.has(id)) this.annIds.set(id, ++this.nextAnn)
        const num = this.annIds.get(id)
        if (this.remaining.get(id) === this.totals.get(id)) before += `{\\*\\atrfstart ${num}}`
        const left = this.remaining.get(id)! - 1
        this.remaining.set(id, left)
        if (left === 0) after += `{\\*\\atrfend ${num}}` + this.annotation(id, num!)
      }
      out += before + text + after
    }
    return out
  }

  annotation(id: string, num: number) {
    const t = this.comments[id]
    const one = (r: { author: string; text: string }, ref: boolean) => {
      const initials = r.author.split(/\s+/).map((p) => p[0] || '').join('').slice(0, 3).toUpperCase() || 'ME'
      return `{\\*\\atnid ${rtfText(initials)}}{\\*\\atnauthor ${rtfText(r.author)}}\\chatn{\\*\\annotation${ref ? `{\\*\\atnref ${num}}` : ''}\\pard\\plain\\fs20 ${rtfText(r.text)}}`
    }
    return `{${one(t, true)}}` + t.replies.map((r) => `{${one(r, false)}}`).join('')
  }

  picture(n: JSONContent) {
    const info = this.images.get(n.attrs?.src)
    if (!info) return '[image]'
    let { w, h } = info
    if (n.attrs?.width && n.attrs?.height) { w = +n.attrs.width; h = +n.attrs.height }
    else if (n.attrs?.width) { h = (h * +n.attrs.width) / w; w = +n.attrs.width }
    let hexData = ''
    for (let i = 0; i < info.data.length; i++) {
      hexData += info.data[i].toString(16).padStart(2, '0')
      if (i % 64 === 63) hexData += '\n'
    }
    return `{\\pict\\${info.type === 'jpg' ? 'jpegblip' : 'pngblip'}\\picw${Math.round(w)}\\pich${Math.round(h)}\\picwgoal${Math.round(w * 15)}\\pichgoal${Math.round(h * 15)}\n${hexData}}`
  }

  pardProps(n: JSONContent, intbl: boolean) {
    const a = n.attrs || {}
    let p = '\\pard\\plain' + (intbl ? '\\intbl' : '')
    if (a.textAlign && ALIGN[a.textAlign]) p += ALIGN[a.textAlign]
    if (a.indent) p += `\\li${Math.round(a.indent * 567)}`
    if (a.firstLine) p += `\\fi${Math.round(a.firstLine * 567)}`
    p += a.spaceBefore != null ? `\\sb${Math.round(a.spaceBefore * 20)}` : ''
    p += `\\sa${a.spaceAfter != null ? Math.round(a.spaceAfter * 20) : intbl ? 0 : 160}`
    p += `\\sl${a.lineHeight ? Math.round(parseFloat(a.lineHeight) * 240) : 276}\\slmult1`
    if (a.rightIndent) p += `\\ri${Math.round(a.rightIndent * 567)}`
    if (a.keepNext) p += '\\keepn'
    if (a.keepLines) p += '\\keep'
    if (a.pageBreakBefore) p += '\\pagebb'
    if (a.shading && hex6(a.shading)) p += `\\cbpat${this.color(hex6(a.shading)!)}`
    if (a.border) {
      const kind = a.borderStyle === 'double' ? '\\brdrdb' : a.borderStyle === 'dashed' ? '\\brdrdash' : a.borderStyle === 'dotted' ? '\\brdrdot' : '\\brdrs'
      const line = `${kind}\\brdrw${Math.round((a.borderWidth || 1) * 15)}\\brsp60${hex6(a.borderColor) ? `\\brdrcf${this.color(hex6(a.borderColor)!)}` : ''}`
      const sides = a.border === 'box' ? ['t', 'b', 'l', 'r'] : a.border === 'topbottom' ? ['t', 'b'] : [{ top: 't', bottom: 'b', left: 'l', right: 'r' }[a.border as string]]
      p += sides.map((x) => `\\brdr${x}${line}`).join('')
    }
    return p
  }

  para(n: JSONContent, intbl: boolean, extra = '', prefix = '') {
    const a = n.attrs || {}
    const implicit = n.type === 'paragraph' ? 'normal' : ''
    const st = a.styleId ? this.styles.find((x) => x.id === a.styleId) : this.modified.has(implicit) ? this.styles.find((x) => x.id === implicit) : undefined
    if (!st) return `${this.pardProps(n, intbl)}${extra}\\f0\\fs22 ${prefix}${this.runs(n.content)}\\par\n`
    // A named style's formatting, written into the paragraph (direct formatting still wins)
    let pp = ''
    if (st.align && !a.textAlign) pp += ALIGN[st.align] || ''
    if (st.spaceBefore != null && a.spaceBefore == null) pp += `\\sb${Math.round(st.spaceBefore * 20)}`
    if (st.spaceAfter != null && a.spaceAfter == null) pp += `\\sa${Math.round(st.spaceAfter * 20)}`
    if (st.lineHeight && !a.lineHeight) pp += `\\sl${Math.round(st.lineHeight * 240)}\\slmult1`
    if (st.indent && !a.indent) pp += `\\li${Math.round(st.indent * 567)}`
    if (st.firstLine && !a.firstLine) pp += `\\fi${Math.round(st.firstLine * 567)}`
    if (st.shading && hex6(st.shading) && !a.shading) pp += `\\cbpat${this.color(hex6(st.shading)!)}`
    if (st.border && !a.border) {
      const sides = st.border === 'box' ? ['t', 'b', 'l', 'r'] : st.border === 'topbottom' ? ['t', 'b'] : [({ top: 't', bottom: 'b', left: 'l', right: 'r' } as Record<string, string>)[st.border]]
      pp += sides.map((x) => `\\brdr${x}\\brdrs\\brdrw${x === 'l' && st.border === 'left' ? 45 : 15}\\brsp60${hex6(st.borderColor) ? `\\brdrcf${this.color(hex6(st.borderColor)!)}` : ''}`).join('')
    }
    let rc = ''
    if (st.font) rc += `\\f${this.font(firstFont(st.font)!)}`
    if (st.size) rc += `\\fs${Math.round(st.size * 2)}`
    if (st.color && hex6(st.color)) rc += `\\cf${this.color(hex6(st.color)!)}`
    if (st.bold) rc += '\\b'
    if (st.italic) rc += '\\i'
    if (st.underline) rc += '\\ul'
    if (st.allCaps) rc += '\\caps'
    if (st.smallCaps) rc += '\\scaps'
    if (st.letterSpacing) rc += `\\expndtw${Math.round(st.letterSpacing * 20)}`
    return `${this.pardProps(n, intbl)}${pp}${extra}\\f0\\fs22 {${rc} ${prefix}${this.runs(n.content)}}\\par\n`
  }

  listDef(n: JSONContent): ListDef {
    if (n.type === 'orderedList') {
      const d = { id: this.lists.length + 1, ordered: true, type: NFC[n.attrs?.type] != null ? n.attrs!.type : '1', bullet: '', start: n.attrs?.start ?? 1 }
      this.lists.push(d)
      return d
    }
    const style = n.attrs?.bulletStyle ? (BULLETS[n.attrs.bulletStyle] ? n.attrs.bulletStyle : String(n.attrs.bulletStyle).replace(/^["']|["']$/g, '').trim() || 'disc') : 'disc'
    const found = this.lists.find((l) => !l.ordered && l.bullet === style)
    if (found) return found
    const d = { id: this.lists.length + 1, ordered: false, type: '', bullet: style, start: 1 }
    this.lists.push(d)
    return d
  }

  list(n: JSONContent, level: number, intbl: boolean, def?: ListDef): string {
    const task = n.type === 'taskList'
    const ownDef = task ? undefined : level === 0 || !def || (n.type === 'orderedList') !== def.ordered ? this.listDef(n) : def
    let out = ''
    ;(n.content || []).forEach((item, i) => {
      let first = true
      for (const c of item.content || []) {
        if (c.type === 'bulletList' || c.type === 'orderedList' || c.type === 'taskList') { out += this.list(c, level + 1, intbl, ownDef); continue }
        if (c.type !== 'paragraph') { out += this.block(c, intbl); continue }
        const left = 720 * (level + 1)
        if (task) {
          out += this.para({ ...c, attrs: { ...c.attrs, indent: left / 567 } }, intbl, '', `{\\f2 ${item.attrs?.checked ? '\\u9745?' : '\\u9744?'}} `)
        } else if (first) {
          const d = ownDef!
          const type = d.ordered ? (level === 0 ? d.type : CYCLE[level % 3]) : ''
          const label = d.ordered ? `${listNumber((level === 0 ? d.start : 1) + i, type)}.` : bulletChars(d.bullet)[level % 3]
          out += `${this.pardProps(c, intbl)}\\ls${d.id}\\ilvl${level}\\fi-360\\li${left}\\sa60{\\listtext\\pard\\plain\\f0 ${rtfText(label)}\\tab}\\f0\\fs22 ${this.runs(c.content)}\\par\n`
        } else {
          out += this.para({ ...c, attrs: { ...c.attrs, indent: left / 567 } }, intbl)
        }
        first = false
      }
    })
    return out
  }

  table(n: JSONContent, intbl: boolean): string {
    if (intbl) {
      // RTF nested tables are fiddly and poorly supported; flatten inner tables to paragraphs.
      return (n.content || []).flatMap((r) => r.content || []).flatMap((c) => c.content || []).map((b) => this.block(b, true)).join('')
    }
    const { slots, ncols, widths } = tableGrid(n)
    const mode = n.attrs?.borders || 'all'
    const known = widths.every(Boolean)
    const total = known ? widths.reduce<number>((a, b) => a + b!, 0) : ncols
    const edges: number[] = []
    let acc = 0
    for (let c = 0; c < ncols; c++) { acc += ((known ? widths[c]! : 1) / total) * this.contentTwips; edges.push(Math.round(acc)) }
    const line = `\\brdrs\\brdrw10\\brdrcf${this.color('bfbfbf')}`
    const nrows = slots.length
    let out = ''
    let headerRows = 0
    slots.forEach((row, r) => {
      const header = row.every((s) => 'origin' in s && s.origin.cell.type === 'tableHeader')
      if (header) headerRows = r + 1
      let def = `\\trowd\\trgaph108\\trleft0${header ? '\\trhdr' : ''}`
      let cells = ''
      row.forEach((slot, c) => {
        const g = 'origin' in slot ? slot.origin : slot.coveredBy
        const isOrigin = 'origin' in slot
        const side = (edge: boolean, inner: boolean) => (mode === 'none' ? false : mode === 'all' ? true : edge ? mode === 'outer' || mode === 'horizontal' : inner)
        const b = (name: string, on: boolean) => (on ? `\\clbrdr${name}${line}` : `\\clbrdr${name}\\brdrnone`)
        def += b('t', side(r === 0, mode === 'horizontal')) + b('b', side(r === nrows - 1, mode === 'horizontal'))
        def += b('l', mode !== 'horizontal' && side(c === 0, false)) + b('r', mode !== 'horizontal' && side(c === ncols - 1, false))
        if (g.rs > 1) def += r === g.r ? '\\clvmgf' : '\\clvmrg'
        if (g.cs > 1) def += c === g.c ? '\\clmgf' : '\\clmrg'
        const bg = hex6(g.cell.attrs?.background) || styleFill(n, g.cell.type === 'tableHeader', r - headerRows)
        if (bg) def += `\\clcbpat${this.color(bg)}`
        const va = g.cell.attrs?.verticalAlign
        def += va === 'middle' ? '\\clvertalc' : va === 'bottom' ? '\\clvertalb' : '\\clvertalt'
        def += `\\cellx${edges[c]}`
        if (!isOrigin || (r !== g.r || c !== g.c)) { cells += '\\pard\\intbl\\cell\n'; return }
        let inner = (g.cell.content || []).map((b2) => (b2.type === 'paragraph' && g.cell.type === 'tableHeader'
          ? this.para({ ...b2, content: (b2.content || []).map((t) => ({ ...t, marks: [...(t.marks || []), { type: 'bold' }] })) }, true)
          : this.block(b2, true))).join('')
        if (!inner) inner = '\\pard\\intbl\\par\n'
        cells += inner.replace(/\\par\n$/, '\\cell\n')
      })
      out += `${def}\n${cells}${def}\\row\n`
    })
    return out + '\\pard\\plain\\sa0\\fs4\\par\n'
  }

  block(n: JSONContent, intbl = false): string {
    switch (n.type) {
      case 'paragraph': return this.para(n, intbl)
      case 'heading': {
        const l = Math.min(4, n.attrs?.level || 1)
        const [sb, sa] = HEADING_SPACE[l]
        return `${this.pardProps({ ...n, attrs: { spaceBefore: sb / 20, spaceAfter: sa / 20, ...stripNull(n.attrs) } }, intbl)}\\s${l}\\outlinelevel${l - 1}\\keepn\\f0\\b${l === 4 ? '\\i' : ''}\\fs${HEADING_SIZE[l]} ${this.runs(n.content, false, true)}\\par\n`
      }
      case 'blockquote':
        return (n.content || []).map((c) => (c.type === 'paragraph'
          ? this.para({ ...c, attrs: { indent: 1, ...stripNull(c.attrs) } }, intbl, `\\brdrl\\brdrs\\brdrw30\\brsp120\\brdrcf${this.color('bbbbbb')}\\i\\cf${this.color('555555')}`)
          : this.block(c, intbl))).join('')
      case 'codeBlock':
        return (n.content?.map((c) => c.text).join('') || '').split('\n')
          .map((line) => `\\pard\\plain${intbl ? '\\intbl' : ''}\\sa0\\cbpat${this.color('f5f5f5')}\\f1\\fs20 ${rtfText(line)}\\par\n`).join('')
      case 'bulletList': case 'orderedList': case 'taskList': return this.list(n, 0, intbl)
      case 'horizontalRule': return `\\pard\\plain${intbl ? '\\intbl' : ''}\\brdrb\\brdrs\\brdrw10\\brsp20\\brdrcf${this.color('bbbbbb')}\\sa160\\par\n`
      case 'pageBreak': return '\\pard\\plain\\page\n'
      case 'mathBlock': return `\\pard\\plain${intbl ? '\\intbl' : ''}\\qc\\sa160{\\f${this.font('Cambria Math')}\\i ${rtfText(n.attrs?.latex || '')}}\\par\n`
      case 'image': return `\\pard\\plain${intbl ? '\\intbl' : ''}${ALIGN[n.attrs?.align] || ''}\\sa160 ${this.picture(n)}\\par\n`
      case 'table': return this.table(n, intbl)
      case 'textBox': return (n.content || []).map((c) => c.type === 'paragraph' ? this.para({ ...c, attrs: { ...c.attrs, border: 'box', borderColor: n.attrs?.border, shading: n.attrs?.fill && n.attrs.fill !== '#ffffff' ? n.attrs.fill : null } }, intbl) : this.block(c, intbl)).join('')
      case 'media': {
        const a = n.attrs || {}
        const label = `${a.kind === 'audio' ? 'Audio' : 'Video'}: ${a.title || (String(a.src).startsWith('data:') ? 'embedded' : a.src)}`
        return this.para({ type: 'paragraph', attrs: { textAlign: 'center' }, content: [{ type: 'text', text: label, marks: /^https?:/.test(a.src) ? [{ type: 'link', attrs: { href: a.src } }] : [] }] }, intbl)
      }
      case 'columns': return `\\sect\\sbknone\\cols${n.attrs?.count || 2}\\colsx708${n.attrs?.rule ? '\\linebetcol' : '\\linebetcol0'}\n` + (n.content || []).map((c) => this.block(c, intbl)).join('') + '\\sect\\sbknone\\cols1\\linebetcol0\n'
      case 'tableOfContents':
        return `\\pard\\plain\\sa120\\b\\fs28 Contents\\par\n` + headingsOf(this.doc)
          .map((h) => `\\pard\\plain\\li${(h.level - 1) * 360}\\sa40\\f0\\fs22 ${rtfText(h.text)}\\par\n`).join('') + '\\pard\\plain\\par\n'
      default: return (n.content || []).map((c) => this.block(c, intbl)).join('')
    }
  }

  listTables() {
    if (!this.lists.length) return ''
    let lt = '{\\*\\listtable'
    let lo = '{\\*\\listoverridetable'
    for (const d of this.lists) {
      lt += `{\\list\\listtemplateid${1000 + d.id}`
      for (let l = 0; l < 9; l++) {
        const indent = `\\fi-360\\li${720 * (l + 1)}\\lin${720 * (l + 1)}`
        if (d.ordered) {
          const type = l === 0 ? d.type : CYCLE[l % 3]
          const hexLevel = l.toString(16).padStart(2, '0')
          lt += `{\\listlevel\\levelnfc${NFC[type]}\\levelnfcn${NFC[type]}\\leveljc0\\leveljcn0\\levelfollow0\\levelstartat${l === 0 ? d.start : 1}\\levelspace0\\levelindent0{\\leveltext\\'02\\'${hexLevel}.;}{\\levelnumbers\\'01;}${indent}}`
        } else {
          const ch = bulletChars(d.bullet)[l % 3]
          lt += `{\\listlevel\\levelnfc23\\levelnfcn23\\leveljc0\\leveljcn0\\levelfollow0\\levelstartat1\\levelspace0\\levelindent0{\\leveltext\\'01${rtfText(ch)};}{\\levelnumbers;}${indent}}`
        }
      }
      lt += `{\\listname ;}\\listid${d.id}}`
      lo += `{\\listoverride\\listid${d.id}\\listoverridecount0\\ls${d.id}}`
    }
    return `${lt}}\n${lo}}\n`
  }
}

const stripNull = (a?: Record<string, unknown>) => Object.fromEntries(Object.entries(a || {}).filter(([, v]) => v != null))

function hfRtf(w: RtfWriter, hf: HeaderFooter, title: string) {
  let out = ''
  const re = /\{(page|pages|title|date)\}/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(hf.text))) {
    if (m.index > last) out += rtfText(hf.text.slice(last, m.index))
    if (m[1] === 'page') out += '{\\field{\\*\\fldinst PAGE}{\\fldrslt 1}}'
    else if (m[1] === 'pages') out += '{\\field{\\*\\fldinst NUMPAGES}{\\fldrslt 1}}'
    else if (m[1] === 'title') out += rtfText(title)
    else out += rtfText(new Date().toLocaleDateString())
    last = m.index + m[0].length
  }
  if (last < hf.text.length) out += rtfText(hf.text.slice(last))
  return `\\pard\\plain${ALIGN[hf.align]}\\fs18\\cf${w.color('666666')} ${out}\\par`
}

export async function exportRtf(doc: JSONContent, page: PageSetup, title: string, comments: Comments = {}, docStyles: StyleSheet = {}): Promise<string> {
  const w = new RtfWriter(doc, page, comments)
  w.styles = allStyles(docStyles)
  w.modified = new Set(Object.keys(docStyles))
  await w.preload(doc)
  const body = (doc.content || []).map((n) => w.block(n)).join('')
  const dims = pageDims(page)
  const tw = (mm: number) => Math.round((mm / 25.4) * 1440)
  const mg = marginsOf(page)
  const t = (cm: number) => Math.round(cm * 567)
  const margin = t(mg.top)
  let section = `\\sectd${page.landscape ? '\\lndscpsxn' : ''}\\pgwsxn${tw(dims.w)}\\pghsxn${tw(dims.h)}\\headery${Math.round(margin / 2)}\\footery${Math.round(margin / 2)}`
  if (page.differentFirst && (page.header.text || page.footer.text)) section += '\\titlepg{\\headerf\\pard\\plain\\par}{\\footerf\\pard\\plain\\par}'
  if (page.header.text) section += `{\\header ${hfRtf(w, page.header, title)}}`
  if (page.footer.text) section += `{\\footer ${hfRtf(w, page.footer, title)}}`
  const headings = [1, 2, 3, 4].map((l) => `{\\s${l}\\outlinelevel${l - 1}\\keepn\\b${l === 4 ? '\\i' : ''}\\fs${HEADING_SIZE[l]}\\sbasedon0\\snext0 heading ${l};}`).join('')
  const lists = w.listTables()
  const fonts = w.fonts.map((f, i) => `{\\f${i}\\fnil\\fcharset0 ${rtfText(f)};}`).join('')
  const colors = ';' + w.colors.map((c) => `\\red${parseInt(c.slice(0, 2), 16)}\\green${parseInt(c.slice(2, 4), 16)}\\blue${parseInt(c.slice(4, 6), 16)};`).join('')
  return `{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1
{\\fonttbl${fonts}}
{\\colortbl${colors}}
{\\stylesheet{\\s0\\sa160\\sl276\\slmult1\\f0\\fs22 Normal;}${headings}}
${lists}{\\info{\\title ${rtfText(title)}}{\\doccomm Created with Folio}}
\\paperw${tw(dims.w)}\\paperh${tw(dims.h)}\\margl${t(mg.left)}\\margr${t(mg.right)}\\margt${t(mg.top)}\\margb${t(mg.bottom)}${page.landscape ? '\\landscape' : ''}\\viewkind1
${section}
${body}}`
}
