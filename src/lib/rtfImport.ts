// Rich Text Format (.rtf) → editor HTML and page setup. Covers what Word, WordPad,
// TextEdit and LibreOffice write: character and paragraph formatting, lists, tables,
// pictures, links, footnotes, headers and footers.
import type { HeaderFooter, PageSetup } from './page'
import { bytesToBase64 } from './exportUtil'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

interface CharFmt { b: boolean; i: boolean; ul: boolean; strike: boolean; sup: boolean; sub: boolean; fs: number; cf: number; f: number; hl: number; hidden: boolean }
interface ParaFmt { pagebb: boolean; align: string; li: number; fi: number; sb: number; sa: number | null; sl: number; intbl: boolean; ls: number; ilvl: number; style: number; outline: number }
type Dest =
  | 'body' | 'skip' | 'fonttbl' | 'colortbl' | 'stylesheet' | 'pict' | 'fldinst' | 'footnote' | 'header' | 'footer'
  | 'listtext' | 'listtable' | 'listoverride'
interface State { c: CharFmt; dest: Dest; uc: number; field?: Field }
interface Field { inst: string; start: number; inResult: boolean; depth: number }

type Seg = { text: string; c: CharFmt; link?: string } | { html: string }

const defaultChar = (): CharFmt => ({ b: false, i: false, ul: false, strike: false, sup: false, sub: false, fs: 24, cf: 0, f: -1, hl: 0, hidden: false })
const defaultPara = (): ParaFmt => ({ pagebb: false, align: '', li: 0, fi: 0, sb: 0, sa: null, sl: 0, intbl: false, ls: 0, ilvl: 0, style: 0, outline: -1 })

const CP1252 = new TextDecoder('windows-1252')

interface CellDef { right: number; vfirst: boolean; vmerge: boolean; hfirst: boolean; hmerge: boolean; bg: number; valign: string }

export function importRtf(src: string) {
  if (!src.trimStart().startsWith('{\\rtf')) throw new Error('This file does not look like an RTF document.')
  const warn = new Set<string>()
  const fonts = new Map<number, string>()
  const colors: (string | null)[] = []
  const styleOutline = new Map<number, number>()
  const listNfc = new Map<number, number[]>() // listid → nfc per level
  const lsToList = new Map<number, number>()
  const page: Partial<PageSetup> = {}
  let header: HeaderFooter | null = null
  let footer: HeaderFooter | null = null

  let out = ''
  let segs: Seg[] = []
  let pf = defaultPara()
  let st: State = { c: defaultChar(), dest: 'body', uc: 1 }
  const stack: State[] = []
  let skipChars = 0
  let defaultFs = 24
  {
    const counts = new Map<number, number>()
    for (const mm of src.matchAll(/\\fs(\d+)/g)) counts.set(+mm[1], (counts.get(+mm[1]) || 0) + 1)
    let best = 0
    for (const [k, v] of counts) if (v > best) { best = v; defaultFs = k }
  }
  let paperW = 0
  let paperH = 0

  // Destination-local buffers
  let destText = ''
  let curFont = -1
  let pict = { hex: '', type: '', w: 0, h: 0, wgoal: 0, hgoal: 0, sx: 100, sy: 100 }
  let curColor = { r: 0, g: 0, b: 0, set: false }
  let curStyle = { num: 0, outline: -1, para: true }
  let curList = { nfc: [] as number[] }
  let curOverride = { listid: 0 }
  let listTextBuf = ''
  let hfAlign: HeaderFooter['align'] = 'left'

  // Lists and tables being built
  const listStack: { tag: string; open: boolean }[] = []
  let cellDefs: CellDef[] = []
  let pendingCell: Partial<CellDef> = {}
  let rowCells: string[] = []
  let cellBuf = ''
  let tableRows: { cells: string[]; defs: CellDef[]; header: boolean }[] = []
  let rowHeader = false

  const color = (n: number) => colors[n] || null

  const runsHtml = (list: Seg[], heading: boolean) => {
    let html = ''
    for (const s of list) {
      if ('html' in s) { html += s.html; continue }
      if (s.c.hidden || !s.text) continue
      let t = esc(s.text).replace(/\t/g, '\t')
      const c = s.c
      const css: string[] = []
      const col = color(c.cf)
      if (col && col !== '#000000') css.push(`color: ${col}`)
      const font = c.f !== firstFont ? fonts.get(c.f) : undefined
      if (font && !/^Calibri$/i.test(font)) css.push(`font-family: ${font}`)
      if (!heading && c.fs !== defaultFs) css.push(`font-size: ${c.fs / 2}pt`)
      if (css.length) t = `<span style="${css.join('; ')}">${t}</span>`
      const hl = color(c.hl)
      if (c.hl && hl) t = `<mark data-color="${hl}" style="background-color: ${hl}">${t}</mark>`
      if (c.sup) t = `<sup>${t}</sup>`
      else if (c.sub) t = `<sub>${t}</sub>`
      if (c.strike) t = `<s>${t}</s>`
      if (c.ul && !s.link) t = `<u>${t}</u>`
      if (c.i) t = `<em>${t}</em>`
      if (c.b && !heading) t = `<strong>${t}</strong>`
      if (s.link) t = `<a href="${esc(s.link)}">${t}</a>`
      html += t
    }
    return html
  }
  let firstFont = -1

  const closeLists = (depth: number) => {
    while (listStack.length > depth) {
      const top = listStack.pop()!
      out += (top.open ? '</li>' : '') + `</${top.tag}>`
    }
  }

  const emit = (html: string) => {
    if (pf.intbl) cellBuf += html
    else { flushTable(); out += html }
  }

  const listTag = () => {
    const listid = lsToList.get(pf.ls)
    const nfc = listid != null ? listNfc.get(listid)?.[pf.ilvl] : undefined
    const label = listTextBuf.replace(/[\t\s]+/g, '').trim()
    let ordered: boolean
    if (nfc != null) ordered = nfc !== 23 && nfc !== 255
    else ordered = /^\(?[0-9a-zA-Z]+[.)]$/.test(label)
    let type = ''
    if (ordered) {
      const map: Record<number, string> = { 1: 'I', 2: 'i', 3: 'A', 4: 'a' }
      if (nfc != null) type = map[nfc] || ''
      else if (/^[ivxlcdm]{2,}[.)]$/.test(label)) type = 'i'
      else if (/^[a-z][.)]$/.test(label)) type = 'a'
      else if (/^[A-Z][.)]$/.test(label)) type = 'A'
    }
    let style = ''
    if (!ordered && /[◦o]/.test(label)) style = ' style="list-style-type: circle"'
    if (!ordered && /[▪■§]/.test(label)) style = ' style="list-style-type: square"'
    return { tag: ordered ? 'ol' : 'ul', attrs: (type ? ` type="${type}"` : '') + style }
  }

  const paraCss = (heading = false) => {
    const css: string[] = []
    if (pf.align && pf.align !== 'left') css.push(`text-align: ${pf.align}`)
    if (pf.li && !pf.ls) css.push(`margin-left: ${Math.round((pf.li / 567) * 100) / 100}cm`)
    if (pf.fi && !pf.ls) css.push(`text-indent: ${Math.round((pf.fi / 567) * 100) / 100}cm`)
    if (pf.sb && !heading) css.push(`margin-top: ${pf.sb / 20}pt`)
    if (!heading && pf.sa != null && ![160, 200, 120].includes(pf.sa) && !pf.ls) css.push(`margin-bottom: ${pf.sa / 20}pt`)
    if (pf.sl > 0 && ![240, 276, 259].includes(pf.sl)) css.push(`line-height: ${Math.round((pf.sl / 240) * 100) / 100}`)
    return css.length ? ` style="${css.join('; ')}"` : ''
  }

  const endPara = () => {
    const outline = pf.outline >= 0 ? pf.outline : styleOutline.get(pf.style) ?? -1
    const heading = outline >= 0 && outline < 4
    const html = runsHtml(segs, heading)
    segs = []
    if (pf.pagebb && !pf.intbl) { closeLists(0); flushTable(); out += '<div data-page-break></div>'; pf.pagebb = false }
    if (pf.ls && !pf.intbl) {
      const { tag, attrs } = listTag()
      const level = Math.min(8, pf.ilvl)
      flushTable()
      closeLists(level + 1)
      if (listStack.length === level + 1 && listStack[level].tag !== tag) closeLists(level)
      while (listStack.length < level + 1) { out += `<${tag}${attrs}>`; listStack.push({ tag, open: false }) }
      const top = listStack[listStack.length - 1]
      if (top.open) out += '</li>'
      out += `<li><p>${html}</p>`
      top.open = true
    } else {
      if (!pf.intbl) closeLists(0)
      const isImg = /^<img [^>]*>$/.test(html.trim())
      if (isImg) emit(html.replace('<img ', `<img data-align="${pf.align === 'center' ? 'center' : pf.align === 'right' ? 'right' : 'left'}" `))
      else if (heading) emit(`<h${outline + 1}${paraCss(true)}>${html}</h${outline + 1}>`)
      else emit(`<p${paraCss()}>${html}</p>`)
    }
    listTextBuf = ''
  }

  const flushTable = () => {
    if (!tableRows.length) return
    closeLists(0)
    // Vertical merges: a cell flagged vfirst spans down over following vmerge cells in the same column.
    // Rows may split the width differently (a merged cell is often one wide cell):
    // lay every cell on the shared set of right edges to find its column span.
    const edges: number[] = []
    for (const row of tableRows) for (const d of row.defs) if (d.right && !edges.some((e) => Math.abs(e - d.right) < 30)) edges.push(d.right)
    edges.sort((a, b) => a - b)
    const colOf = (x: number) => { const i = edges.findIndex((e) => Math.abs(e - x) < 30); return i < 0 ? edges.length : i }
    const place = tableRows.map((row) => {
      let left = -1
      return row.defs.map((d) => {
        const start = left < 0 ? 0 : colOf(left) + 1
        const end = d.right ? colOf(d.right) : start
        left = d.right
        return { start, span: Math.max(1, end - start + 1) }
      })
    })
    let html = '<table><tbody>'
    tableRows.forEach((row, r) => {
      html += '<tr>'
      row.defs.forEach((d, c) => {
        if (d.vmerge || d.hmerge) return
        let cs = edges.length ? place[r][c].span : 1
        for (let k = c + 1; row.defs[k]?.hmerge; k++) cs += edges.length ? place[r][k].span : 1
        let rs = 1
        if (d.vfirst) while (tableRows[r + rs]?.defs.some((d2, c2) => d2.vmerge && place[r + rs][c2].start === place[r][c].start)) rs++
        const tag = row.header ? 'th' : 'td'
        const bg = color(d.bg)
        const css = [bg && !(row.header && bg === '#f2f2f2') ? `background-color: ${bg}` : '', d.valign ? `vertical-align: ${d.valign}` : ''].filter(Boolean)
        html += `<${tag}${cs > 1 ? ` colspan="${cs}"` : ''}${rs > 1 ? ` rowspan="${rs}"` : ''}${css.length ? ` style="${css.join('; ')}"` : ''}>${row.cells[c] || '<p></p>'}</${tag}>`
      })
      html += '</tr>'
    })
    out += html + '</tbody></table>'
    tableRows = []
  }

  const addText = (t: string) => {
    if (skipChars > 0) {
      const n = Math.min(skipChars, t.length)
      skipChars -= n
      t = t.slice(n)
      if (!t) return
    }
    switch (st.dest) {
      case 'body': {
        const f = st.field
        const last = segs[segs.length - 1]
        const link = f?.inResult ? /HYPERLINK\s+"([^"]+)"/.exec(f.inst)?.[1] : undefined
        if (last && 'text' in last && sameFmt(last.c, st.c) && last.link === link) last.text += t
        else segs.push({ text: t, c: { ...st.c }, link })
        break
      }
      case 'fldinst': if (st.field) st.field.inst += t; break
      case 'colortbl':
        for (const ch of t) if (ch === ';') {
          colors.push(curColor.set ? '#' + [curColor.r, curColor.g, curColor.b].map((n) => n.toString(16).padStart(2, '0')).join('') : null)
          curColor = { r: 0, g: 0, b: 0, set: false }
        }
        break
      case 'fonttbl': case 'stylesheet': {
        destText += t
        const semi = destText.indexOf(';')
        if (semi < 0) break
        const name = destText.slice(0, semi).trim()
        destText = ''
        if (st.dest === 'fonttbl') { if (curFont >= 0) fonts.set(curFont, name); curFont = -1 }
        else {
          const h = /^heading\s*(\d)$/i.exec(name)
          if (curStyle.para && (curStyle.outline >= 0 || h)) styleOutline.set(curStyle.num, curStyle.outline >= 0 ? curStyle.outline : +h![1] - 1)
          curStyle = { num: 0, outline: -1, para: true }
        }
        break
      }
      case 'footnote': case 'header': case 'footer':
        destText += t
        break
      case 'listtext': listTextBuf += t; break
      case 'pict': pict.hex += t.replace(/[^0-9a-fA-F]/g, ''); break
      default: break
    }
  }

  // ---- Tokenizer ----
  const re = /\\([a-zA-Z]+)(-?\d+)? ?|\\'([0-9a-fA-F]{2})|\\([^a-zA-Z])|([{}])|([^\\{}\r\n]+)|[\r\n]+/g
  let m: RegExpExecArray | null
  let ignorableNext = false
  let pendingHex: number[] = []
  const flushHex = () => {
    if (!pendingHex.length) return
    const s = CP1252.decode(new Uint8Array(pendingHex))
    pendingHex = []
    addText(s)
  }

  const groupEnd = () => {
    const prev = st
    st = stack.pop() || { c: defaultChar(), dest: 'body', uc: 1 }
    if (prev.dest !== st.dest || prev.field !== st.field) {
      switch (prev.dest) {
        case 'pict':
          if (st.dest !== 'pict') {
            if (pict.type && pict.hex) {
              const bytes = new Uint8Array(pict.hex.length / 2)
              for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(pict.hex.substr(i * 2, 2), 16)
              const wpx = pict.wgoal ? Math.round((pict.wgoal * pict.sx) / 100 / 15) : pict.w
              segs.push({ html: `<img src="data:image/${pict.type};base64,${bytesToBase64(bytes)}"${wpx ? ` width="${wpx}"` : ''}>` })
            } else if (pict.hex) warn.add('Some pictures in an unsupported format (WMF/EMF) were left out.')
            pict = { hex: '', type: '', w: 0, h: 0, wgoal: 0, hgoal: 0, sx: 100, sy: 100 }
          }
          break
        case 'footnote':
          if (st.dest === 'body') {
            segs.push({ html: `<sup data-footnote="${esc(destText.replace(/\s+/g, ' ').trim())}"></sup>` })
            destText = ''
          }
          break
        case 'header': case 'footer':
          if (st.dest !== 'header' && st.dest !== 'footer') {
            const text = destText.replace(/\s+/g, ' ').trim()
            if (text) {
              const hf = { text, align: hfAlign }
              if (prev.dest === 'header') header ??= hf
              else footer ??= hf
            }
            destText = ''
            hfAlign = 'left'
          }
          break
        default:
      }
    }
    // Leaving a field's result: a PAGE/NUMPAGES field in a header becomes a token.
    if (prev.field && prev.field !== st.field && prev.field.depth === stack.length) {
      const inst = prev.field.inst.trim()
      if (st.dest === 'header' || st.dest === 'footer') {
        destText = destText.slice(0, prev.field.start) + (/^PAGE\b/.test(inst) ? '{page}' : /^NUMPAGES\b/.test(inst) ? '{pages}' : destText.slice(prev.field.start))
      }
    }
  }
  while ((m = re.exec(src))) {
    if (m[3]) { pendingHex.push(parseInt(m[3], 16)); continue }
    flushHex()
    if (m[5] === '{') {
      stack.push(st)
      st = { ...st, c: { ...st.c } }
      continue
    }
    if (m[5] === '}') { groupEnd(); ignorableNext = false; continue }
    if (m[6] !== undefined) { if (st.dest !== 'skip') addText(m[6]); continue }
    if (m[4] !== undefined) {
      const sym = m[4]
      if (sym === '*') { ignorableNext = true; continue }
      if (st.dest === 'skip') continue
      if (sym === '\\' || sym === '{' || sym === '}') addText(sym)
      else if (sym === '~') addText(' ')
      else if (sym === '_') addText('‑')
      else if (sym === '\n' || sym === '\r') { if (st.dest === 'body') endPara() }
      continue
    }
    if (!m[1]) continue
    const word = m[1]
    const hasArg = m[2] !== undefined
    const arg = hasArg ? +m[2] : 1
    const starred = ignorableNext
    ignorableNext = false
    if (st.dest === 'skip') continue

    // Destinations
    const DESTS: Record<string, Dest> = {
      fonttbl: 'fonttbl', colortbl: 'colortbl', stylesheet: 'stylesheet', pict: 'pict', fldinst: 'fldinst',
      footnote: 'footnote', header: 'header', headerl: 'header', headerr: 'header', footer: 'footer', footerl: 'footer', footerr: 'footer',
      listtext: 'listtext', pntext: 'listtext', listtable: 'listtable', listoverridetable: 'listoverride',
    }
    if (word in DESTS) {
      if (DESTS[word] === 'fldinst') {
        st.dest = 'fldinst'
      } else if ((word === 'footnote' && st.dest !== 'body') || ((DESTS[word] === 'header' || DESTS[word] === 'footer') && st.dest !== 'body')) {
        st.dest = 'skip'
      } else {
        st.dest = DESTS[word]
        if (word === 'footnote' || DESTS[word] === 'header' || DESTS[word] === 'footer') destText = ''
        if (word === 'colortbl') { colors.length = 0; curColor = { r: 0, g: 0, b: 0, set: false } }
      }
      continue
    }
    if (['headerf', 'footerf', 'info', 'nonshppict', 'xmlnstbl', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'rsidtbl', 'generator', 'mmathPr', 'pgdsctbl', 'bkmkstart', 'bkmkend', 'atnid', 'atnauthor', 'annotation', 'atrfstart', 'atrfend', 'atndate', 'atnref', 'objdata', 'result', 'filetbl', 'revtbl', 'listpicture', 'fchars', 'lchars', 'docvar', 'wgrffmtfilter', 'shpinst', 'do', 'ftnsep', 'ftnsepc', 'aftnsep', 'aftnsepc', 'template', 'userprops', 'protusertbl'].includes(word)) {
      if (word === 'annotation') warn.add('Comments in the RTF file were left out.')
      st.dest = 'skip'
      continue
    }
    if (word === 'shppict' || word === 'fldrslt') {
      if (word === 'fldrslt' && st.field) { st.field = { ...st.field, inResult: true }; st.dest = stack[st.field.depth]?.dest ?? 'body' }
      continue
    }
    if (starred && !['list', 'listlevel', 'listoverride', 'shppict', 'pict', 'fldinst', 'panose', 'falt'].includes(word)) { st.dest = 'skip'; continue }

    const inBody = st.dest === 'body'
    switch (word) {
      // Document
      case 'paperw': paperW = arg; break
      case 'paperh': paperH = arg; break
      case 'margl': page.marginCm = Math.round((arg / 567) * 10) / 10; break
      case 'landscape': page.landscape = true; break
      case 'titlepg': page.differentFirst = true; break
      case 'deff': firstFont = arg; break
      case 'field': st.field = { inst: '', start: destText.length, inResult: false, depth: stack.length - 1 }; break
      case 'deflang': case 'ansicpg': break
      // Tables of fonts, colours, styles, lists
      case 'f':
        if (st.dest === 'fonttbl') { curFont = arg; destText = '' } else st.c.f = arg
        break
      case 'red': curColor.r = arg; curColor.set = true; break
      case 'green': curColor.g = arg; curColor.set = true; break
      case 'blue': curColor.b = arg; curColor.set = true; break
      case 'outlinelevel':
        if (st.dest === 'stylesheet') curStyle.outline = arg
        else if (inBody) pf.outline = arg
        break
      case 's': if (st.dest === 'stylesheet') curStyle.num = arg; else if (inBody) pf.style = arg; break
      case 'cs': case 'ds': case 'ts': if (st.dest === 'stylesheet') curStyle.para = false; break
      case 'listid':
        if (st.dest === 'listtable') { listNfc.set(arg, curList.nfc); curList = { nfc: [] } }
        else if (st.dest === 'listoverride') curOverride.listid = arg
        break
      case 'levelnfc': if (st.dest === 'listtable') curList.nfc.push(arg); break
      case 'ls': if (st.dest === 'listoverride') lsToList.set(arg, curOverride.listid); else if (inBody) pf.ls = arg; break
      case 'ilvl': if (inBody) pf.ilvl = arg; break
      // Pictures
      case 'pngblip': pict.type = 'png'; break
      case 'jpegblip': pict.type = 'jpeg'; break
      case 'picw': pict.w = arg; break
      case 'pich': pict.h = arg; break
      case 'picwgoal': pict.wgoal = arg; break
      case 'pichgoal': pict.hgoal = arg; break
      case 'picscalex': pict.sx = arg; break
      case 'picscaley': pict.sy = arg; break
      case 'wmetafile': case 'emfblip': case 'macpict': pict.type = ''; break
      // Character formatting
      case 'plain': st.c = { ...defaultChar(), fs: defaultFs }; break
      case 'b': st.c.b = arg !== 0; break
      case 'i': st.c.i = arg !== 0; break
      case 'ul': st.c.ul = arg !== 0; break
      case 'uld': case 'uldb': case 'ulw': case 'ulwave': case 'uldash': st.c.ul = arg !== 0; break
      case 'ulnone': st.c.ul = false; break
      case 'strike': case 'striked': st.c.strike = arg !== 0; break
      case 'super': st.c.sup = true; st.c.sub = false; break
      case 'sub': st.c.sub = true; st.c.sup = false; break
      case 'nosupersub': st.c.sup = st.c.sub = false; break
      case 'fs': st.c.fs = arg; break
      case 'deffs': defaultFs = arg; break
      case 'cf': st.c.cf = arg; break
      case 'highlight': case 'cb': case 'chcbpat': st.c.hl = arg; break
      case 'v': st.c.hidden = arg !== 0; break
      case 'uc': st.uc = arg; break
      case 'u': addText(String.fromCharCode(arg < 0 ? arg + 65536 : arg)); skipChars = st.uc; break
      // Paragraph formatting
      case 'pard': if (inBody) pf = defaultPara(); break
      case 'ql': if (inBody) pf.align = 'left'; break
      case 'qc': if (inBody) pf.align = 'center'; break
      case 'qr': if (inBody) pf.align = 'right'; break
      case 'qj': if (inBody) pf.align = 'justify'; break
      case 'li': if (inBody) pf.li = arg; break
      case 'fi': if (inBody) pf.fi = arg; break
      case 'sb': if (inBody) pf.sb = arg; break
      case 'sa': if (inBody) pf.sa = arg; break
      case 'sl': if (inBody) pf.sl = arg; break
      case 'intbl': if (inBody) pf.intbl = true; break
      case 'pagebb': if (inBody) pf.pagebb = true; break
      case 'par':
        if (st.dest === 'body') endPara()
        else if (st.dest === 'footnote' || st.dest === 'header' || st.dest === 'footer') destText += ' '
        break
      case 'line': if (st.dest === 'body') segs.push({ html: '<br>' }); else addText(' '); break
      case 'tab': addText('\t'); break
      case 'emdash': addText('—'); break
      case 'endash': addText('–'); break
      case 'bullet': addText('•'); break
      case 'lquote': addText('‘'); break
      case 'rquote': addText('’'); break
      case 'ldblquote': addText('“'); break
      case 'rdblquote': addText('”'); break
      case 'emspace': case 'enspace': case 'qmspace': addText(' '); break
      case 'page':
        if (st.dest === 'body') {
          if (segs.length) endPara()
          if (!pf.intbl) { closeLists(0); flushTable(); out += '<div data-page-break></div>' }
        }
        break
      case 'chpgn': if (st.dest === 'header' || st.dest === 'footer') destText += '{page}'; break
      // Tables
      case 'trowd': cellDefs = []; pendingCell = {}; rowHeader = false; break
      case 'trhdr': rowHeader = true; break
      case 'clvmgf': pendingCell.vfirst = true; break
      case 'clvmrg': pendingCell.vmerge = true; break
      case 'clmgf': pendingCell.hfirst = true; break
      case 'clmrg': pendingCell.hmerge = true; break
      case 'clcbpat': pendingCell.bg = arg; break
      case 'clvertalc': pendingCell.valign = 'middle'; break
      case 'clvertalb': pendingCell.valign = 'bottom'; break
      case 'cellx':
        cellDefs.push({ right: arg, vfirst: false, vmerge: false, hfirst: false, hmerge: false, bg: 0, valign: '', ...pendingCell })
        pendingCell = {}
        break
      case 'cell':
        if (st.dest !== 'body') break
        pf.intbl = true
        if (segs.length || !cellBuf) endPara()
        rowCells.push(cellBuf)
        cellBuf = ''
        break
      case 'nestcell': case 'nesttableprops': warn.add('Nested tables were flattened.'); break
      case 'row':
        if (st.dest !== 'body') break
        tableRows.push({ cells: rowCells, defs: cellDefs.length ? cellDefs.slice(0, Math.max(rowCells.length, 1)) : rowCells.map(() => ({ right: 0, vfirst: false, vmerge: false, hfirst: false, hmerge: false, bg: 0, valign: '' })), header: rowHeader })
        rowCells = []
        break
      case 'sect': break
      default:
    }
    if (st.dest === 'header' || st.dest === 'footer') {
      if (word === 'qc') hfAlign = 'center'
      if (word === 'qr') hfAlign = 'right'
    }
  }
  flushHex()

  if (segs.length) endPara()
  closeLists(0)
  flushTable()

  if (paperW && paperH) {
    const long = Math.max(paperW, paperH) / 1440 * 25.4
    page.size = Math.abs(long - 355.6) < 5 ? 'Legal' : Math.abs(long - 279.4) < 5 ? 'Letter' : 'A4'
    if (paperW > paperH) page.landscape = true
  }
  if (header) page.header = header
  if (footer) page.footer = footer
  if (!header && !footer) delete page.differentFirst
  return { html: out || '<p></p>', page, warnings: [...warn] }

  function sameFmt(a: CharFmt, b: CharFmt) {
    return a.b === b.b && a.i === b.i && a.ul === b.ul && a.strike === b.strike && a.sup === b.sup && a.sub === b.sub
      && a.fs === b.fs && a.cf === b.cf && a.f === b.f && a.hl === b.hl && a.hidden === b.hidden
  }
}
