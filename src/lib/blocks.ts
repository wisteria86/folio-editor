// More things to insert, as in Word's Insert tab: columns, text boxes, shapes, video and
// audio, bookmarks and cross-references, captions, drop caps. Also table styles and sort,
// and picture formatting (wrap, border, shadow, rotation).
import { Extension, Node, mergeAttributes } from '@tiptap/react'
import type { Node as PMNode } from '@tiptap/pm/model'

declare module '@tiptap/react' {
  interface Commands<ReturnType> {
    blocks: {
      setColumns: (count: number) => ReturnType
      insertTextBox: (attrs?: Partial<TextBoxAttrs>) => ReturnType
      insertShape: (shape: ShapeKind) => ReturnType
      insertMedia: (attrs: MediaAttrs) => ReturnType
      insertBookmark: (name: string) => ReturnType
      insertCrossRef: (target: string, label: string) => ReturnType
      setDropCap: (on: boolean) => ReturnType
      sortTable: (column: number, desc: boolean) => ReturnType
      setTableAttr: (name: string, value: unknown) => ReturnType
    }
  }
}

// ---------------------------------------------------------------------------
// Columns: a section of the document set in 2 or 3 columns.

export const Columns = Node.create({
  name: 'columns',
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes() {
    return {
      count: { default: 2, parseHTML: (el) => +(el.getAttribute('data-columns') || 2), renderHTML: (a) => ({ 'data-columns': a.count, style: `column-count: ${a.count}` }) },
      rule: { default: false, parseHTML: (el) => el.hasAttribute('data-rule'), renderHTML: (a) => (a.rule ? { 'data-rule': '' } : {}) },
    }
  },
  parseHTML: () => [{ tag: 'div[data-columns]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { class: 'columns' }), 0],
})

// ---------------------------------------------------------------------------
// Text box: a bordered box of real, editable text that can float beside the body text.

export interface TextBoxAttrs { width: number; float: 'none' | 'left' | 'right' | 'center'; border: string; fill: string; radius: number }

export const TextBox = Node.create({
  name: 'textBox',
  group: 'block',
  content: 'block+',
  defining: true,
  isolating: true,
  draggable: true,
  addAttributes() {
    return {
      width: { default: 260, parseHTML: (el) => +(el.getAttribute('data-width') || 260) },
      float: { default: 'right', parseHTML: (el) => el.getAttribute('data-float') || 'right' },
      border: { default: '#7f7f7f', parseHTML: (el) => el.getAttribute('data-border') || '#7f7f7f' },
      fill: { default: '#ffffff', parseHTML: (el) => el.getAttribute('data-fill') || '#ffffff' },
      radius: { default: 0, parseHTML: (el) => +(el.getAttribute('data-radius') || 0) },
    }
  },
  parseHTML: () => [{ tag: 'div[data-textbox]' }],
  renderHTML: ({ node, HTMLAttributes }) => {
    const a = node.attrs
    return ['div', mergeAttributes(HTMLAttributes, {
      'data-textbox': '', class: `textbox float-${a.float}`,
      'data-width': a.width, 'data-float': a.float, 'data-border': a.border, 'data-fill': a.fill, 'data-radius': a.radius,
      style: `width: ${a.width}px; border: 1px solid ${a.border}; background: ${a.fill}; border-radius: ${a.radius}px`,
    }), 0]
  },
})

// ---------------------------------------------------------------------------
// Shapes, drawn as SVG.

export type ShapeKind = 'rect' | 'rounded' | 'ellipse' | 'triangle' | 'diamond' | 'arrow' | 'star' | 'line' | 'callout' | 'heart' | 'hexagon' | 'chevron'

export const SHAPES: { kind: ShapeKind; label: string }[] = [
  { kind: 'rect', label: 'Rectangle' }, { kind: 'rounded', label: 'Rounded rectangle' }, { kind: 'ellipse', label: 'Oval' },
  { kind: 'triangle', label: 'Triangle' }, { kind: 'diamond', label: 'Diamond' }, { kind: 'hexagon', label: 'Hexagon' },
  { kind: 'arrow', label: 'Arrow' }, { kind: 'chevron', label: 'Chevron' }, { kind: 'star', label: 'Star' },
  { kind: 'heart', label: 'Heart' }, { kind: 'callout', label: 'Speech bubble' }, { kind: 'line', label: 'Line' },
]

export function shapeSvg(a: { shape: ShapeKind; width: number; height: number; fill: string; stroke: string; strokeWidth: number; text: string; textColor: string }) {
  const w = a.width
  const h = a.height
  const s = a.strokeWidth
  const i = s / 2
  const paint = `fill="${a.shape === 'line' ? 'none' : a.fill}" stroke="${a.stroke}" stroke-width="${s}"`
  let body = ''
  switch (a.shape) {
    case 'rect': body = `<rect x="${i}" y="${i}" width="${w - s}" height="${h - s}" ${paint}/>`; break
    case 'rounded': body = `<rect x="${i}" y="${i}" width="${w - s}" height="${h - s}" rx="${Math.min(w, h) * 0.18}" ${paint}/>`; break
    case 'ellipse': body = `<ellipse cx="${w / 2}" cy="${h / 2}" rx="${w / 2 - i}" ry="${h / 2 - i}" ${paint}/>`; break
    case 'triangle': body = `<polygon points="${w / 2},${i} ${w - i},${h - i} ${i},${h - i}" ${paint}/>`; break
    case 'diamond': body = `<polygon points="${w / 2},${i} ${w - i},${h / 2} ${w / 2},${h - i} ${i},${h / 2}" ${paint}/>`; break
    case 'hexagon': body = `<polygon points="${w * 0.25},${i} ${w * 0.75},${i} ${w - i},${h / 2} ${w * 0.75},${h - i} ${w * 0.25},${h - i} ${i},${h / 2}" ${paint}/>`; break
    case 'arrow': body = `<polygon points="${i},${h * 0.3} ${w * 0.62},${h * 0.3} ${w * 0.62},${i} ${w - i},${h / 2} ${w * 0.62},${h - i} ${w * 0.62},${h * 0.7} ${i},${h * 0.7}" ${paint}/>`; break
    case 'chevron': body = `<polygon points="${i},${i} ${w * 0.7},${i} ${w - i},${h / 2} ${w * 0.7},${h - i} ${i},${h - i} ${w * 0.3},${h / 2}" ${paint}/>`; break
    case 'star': {
      const pts: string[] = []
      for (let k = 0; k < 10; k++) {
        const r = k % 2 ? 0.4 : 1
        const ang = -Math.PI / 2 + (k * Math.PI) / 5
        pts.push(`${w / 2 + (w / 2 - i) * r * Math.cos(ang)},${h / 2 + (h / 2 - i) * r * Math.sin(ang)}`)
      }
      body = `<polygon points="${pts.join(' ')}" ${paint}/>`
      break
    }
    case 'heart': body = `<path d="M${w / 2},${h * 0.9} C${w * 0.1},${h * 0.6} ${i},${h * 0.35} ${w * 0.2},${h * 0.15} C${w * 0.35},${i} ${w * 0.5},${h * 0.12} ${w / 2},${h * 0.28} C${w * 0.5},${h * 0.12} ${w * 0.65},${i} ${w * 0.8},${h * 0.15} C${w - i},${h * 0.35} ${w * 0.9},${h * 0.6} ${w / 2},${h * 0.9}Z" ${paint}/>`; break
    case 'callout': body = `<path d="M${i},${i + 8} Q${i},${i} ${i + 8},${i} L${w - i - 8},${i} Q${w - i},${i} ${w - i},${i + 8} L${w - i},${h * 0.72} Q${w - i},${h * 0.8} ${w - i - 8},${h * 0.8} L${w * 0.35},${h * 0.8} L${w * 0.18},${h - i} L${w * 0.22},${h * 0.8} L${i + 8},${h * 0.8} Q${i},${h * 0.8} ${i},${h * 0.72} Z" ${paint}/>`; break
    case 'line': body = `<line x1="${i}" y1="${h / 2}" x2="${w - i}" y2="${h / 2}" stroke="${a.stroke}" stroke-width="${Math.max(2, s)}"/>`; break
  }
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const text = a.text
    ? `<text x="${w / 2}" y="${(a.shape === 'callout' ? h * 0.4 : h / 2)}" dominant-baseline="middle" text-anchor="middle" font-family="Calibri, Carlito, sans-serif" font-size="${Math.max(10, Math.min(18, h / 5))}" fill="${a.textColor}">${esc(a.text)}</text>`
    : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}${text}</svg>`
}

export const Shape = Node.create({
  name: 'shape',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    const a = (name: string, def: unknown, num = false) => ({
      [name]: { default: def, parseHTML: (el: HTMLElement) => { const v = el.getAttribute(`data-${name}`); return v == null ? def : num ? +v : v } },
    })
    return {
      ...a('shape', 'rect'), ...a('width', 160, true), ...a('height', 100, true), ...a('fill', '#4472c4'), ...a('stroke', '#2f528f'),
      ...a('strokeWidth', 2, true), ...a('text', ''), ...a('textColor', '#ffffff'), ...a('float', 'none'),
    }
  },
  parseHTML: () => [{ tag: 'span[data-shape]' }],
  renderHTML: ({ node, HTMLAttributes }) => {
    const a = node.attrs as Parameters<typeof shapeSvg>[0] & { float: string }
    const span = document.createElement('span')
    const attrs = mergeAttributes(HTMLAttributes, { class: `shape float-${a.float}` })
    for (const [k, v] of Object.entries(attrs)) span.setAttribute(k, String(v))
    for (const [k, v] of Object.entries(a)) span.setAttribute(`data-${k}`, String(v))
    span.innerHTML = shapeSvg(a)
    return span
  },
  addCommands() {
    return {
      insertShape: (shape) => ({ commands }) => commands.insertContent({
        type: 'shape',
        attrs: shape === 'line' ? { shape, width: 220, height: 20, fill: 'none', stroke: '#2f528f', strokeWidth: 3 } : { shape, height: shape === 'arrow' || shape === 'chevron' ? 70 : 100 },
      }),
    }
  },
})

// ---------------------------------------------------------------------------
// Video, audio and web embeds (YouTube, Vimeo).

export interface MediaAttrs { kind: 'video' | 'audio' | 'embed'; src: string; title?: string; width?: number }

export function embedUrl(url: string): string | null {
  const yt = /(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{6,})/.exec(url)
  if (yt) return `https://www.youtube-nocookie.com/embed/${yt[1]}`
  const vm = /vimeo\.com\/(\d+)/.exec(url)
  if (vm) return `https://player.vimeo.com/video/${vm[1]}`
  return null
}

export const Media = Node.create({
  name: 'media',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return {
      kind: { default: 'video', parseHTML: (el) => el.getAttribute('data-kind') || 'video' },
      src: { default: '', parseHTML: (el) => el.getAttribute('data-src') || '' },
      title: { default: '', parseHTML: (el) => el.getAttribute('data-title') || '' },
      width: { default: 560, parseHTML: (el) => +(el.getAttribute('data-width') || 560) },
    }
  },
  parseHTML: () => [{ tag: 'figure[data-media]' }],
  renderHTML: ({ node }) => {
    const a = node.attrs as MediaAttrs & { width: number }
    const attrs = { 'data-media': '', 'data-kind': a.kind, 'data-src': a.src, 'data-title': a.title || '', 'data-width': String(a.width), class: `media media-${a.kind}`, contenteditable: 'false' }
    const inner = a.kind === 'audio'
      ? ['audio', { src: a.src, controls: 'true', preload: 'metadata', style: 'width: 100%' }]
      : a.kind === 'embed'
        ? ['iframe', { src: a.src, width: String(a.width), height: String(Math.round(a.width * 9 / 16)), frameborder: '0', allowfullscreen: 'true', allow: 'encrypted-media; picture-in-picture', title: a.title || 'Video' }]
        : ['video', { src: a.src, controls: 'true', preload: 'metadata', width: String(a.width) }]
    return ['figure', attrs, inner, ['figcaption', { class: 'media-print' }, `${a.kind === 'audio' ? '🔊' : '▶'} ${a.title || (a.src.startsWith('data:') ? 'Embedded ' + a.kind : a.src)}`]]
  },
  addCommands() {
    return { insertMedia: (attrs) => ({ commands }) => commands.insertContent({ type: 'media', attrs }) }
  },
})

// ---------------------------------------------------------------------------
// Bookmarks and cross-references.

export const Bookmark = Node.create({
  name: 'bookmark',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return { name: { default: '', parseHTML: (el) => el.getAttribute('data-bookmark') || el.id || '' } }
  },
  parseHTML: () => [{ tag: 'span[data-bookmark]' }],
  renderHTML: ({ node }) => ['span', { 'data-bookmark': node.attrs.name, id: `bm-${node.attrs.name}`, class: 'bookmark', title: `Bookmark: ${node.attrs.name}` }],
  addCommands() {
    return { insertBookmark: (name) => ({ commands }) => commands.insertContent({ type: 'bookmark', attrs: { name } }) }
  },
})

export const CrossRef = Node.create({
  name: 'crossRef',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      target: { default: '', parseHTML: (el) => el.getAttribute('data-target') || '' },
      label: { default: '', parseHTML: (el) => el.textContent || '' },
    }
  },
  parseHTML: () => [{ tag: 'a[data-xref]' }],
  renderHTML: ({ node }) => ['a', { 'data-xref': '', 'data-target': node.attrs.target, href: `#${node.attrs.target}`, class: 'xref' }, node.attrs.label || 'see above'],
  renderText: ({ node }) => node.attrs.label,
  addCommands() {
    return { insertCrossRef: (target, label) => ({ commands }) => commands.insertContent({ type: 'crossRef', attrs: { target, label } }) }
  },
})

/** Places a cross-reference can point to: bookmarks and headings. */
export function referenceTargets(doc: PMNode) {
  const out: { id: string; label: string; kind: 'bookmark' | 'heading' }[] = []
  let h = 0
  doc.descendants((n) => {
    if (n.type.name === 'bookmark' && n.attrs.name) out.push({ id: `bm-${n.attrs.name}`, label: n.attrs.name, kind: 'bookmark' })
    if (n.type.name === 'heading') { h++; out.push({ id: `h-${h}`, label: n.textContent, kind: 'heading' }) }
  })
  return out
}

// ---------------------------------------------------------------------------
// Drop cap, columns and table commands.

export const BlockCommands = Extension.create({
  name: 'blockCommands',
  addGlobalAttributes() {
    return [{
      types: ['paragraph'],
      attributes: {
        dropCap: { default: null, parseHTML: (el) => (el.hasAttribute('data-dropcap') ? true : null), renderHTML: (a) => (a.dropCap ? { 'data-dropcap': '' } : {}) },
      },
    }, {
      types: ['table'],
      attributes: {
        tableStyle: { default: null, parseHTML: (el) => el.getAttribute('data-table-style'), renderHTML: (a) => (a.tableStyle ? { 'data-table-style': a.tableStyle } : {}) },
        banded: { default: null, parseHTML: (el) => (el.hasAttribute('data-banded') ? true : null), renderHTML: (a) => (a.banded ? { 'data-banded': '' } : {}) },
        borderColor: { default: null, parseHTML: (el) => el.getAttribute('data-border-color'), renderHTML: (a) => (a.borderColor ? { 'data-border-color': a.borderColor, style: `--tb-border: ${a.borderColor}` } : {}) },
        tableAlign: { default: null, parseHTML: (el) => el.getAttribute('data-table-align'), renderHTML: (a) => (a.tableAlign ? { 'data-table-align': a.tableAlign } : {}) },
      },
    }]
  },
  addCommands() {
    return {
      setColumns: (count) => ({ state, tr, dispatch }) => {
        const { $from, $to } = state.selection
        // Already inside a columns section: change or remove it.
        for (let d = $from.depth; d > 0; d--) {
          const n = $from.node(d)
          if (n.type.name === 'columns') {
            const pos = $from.before(d)
            if (count <= 1) tr.replaceWith(pos, pos + n.nodeSize, n.content)
            else tr.setNodeMarkup(pos, undefined, { ...n.attrs, count })
            if (dispatch) dispatch(tr)
            return true
          }
        }
        if (count <= 1) return false
        // Wrap the selected top-level blocks (or the whole document when nothing is selected).
        const whole = state.selection.empty
        const from = whole ? 0 : $from.before(1)
        const to = whole ? state.doc.content.size : $to.after(1)
        const content = state.doc.slice(from, to).content
        tr.replaceWith(from, to, state.schema.nodes.columns.create({ count }, content))
        if (dispatch) dispatch(tr)
        return true
      },
      insertTextBox: (attrs) => ({ commands }) => commands.insertContent({ type: 'textBox', attrs, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Type in the text box' }] }] }),
      setDropCap: (on) => ({ commands }) => commands.updateAttributes('paragraph', { dropCap: on || null }),
      setTableAttr: (name, value) => ({ commands }) => commands.updateAttributes('table', { [name]: value }),
      sortTable: (column, desc) => ({ state, tr, dispatch }) => {
        const { $from } = state.selection
        let depth = -1
        for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === 'table') { depth = d; break }
        if (depth < 0) return false
        const table = $from.node(depth)
        const pos = $from.before(depth)
        const rows: PMNode[] = []
        table.forEach((r) => rows.push(r))
        const header = rows.length && rows[0].firstChild?.type.name === 'tableHeader' ? [rows.shift()!] : []
        const key = (r: PMNode) => (r.childCount > column ? r.child(column).textContent.trim() : '')
        const numeric = rows.every((r) => key(r) === '' || !Number.isNaN(Number(key(r).replace(/[,$%€£]/g, ''))))
        rows.sort((a, b) => {
          const x = key(a)
          const y = key(b)
          const c = numeric ? Number(x.replace(/[,$%€£]/g, '') || 0) - Number(y.replace(/[,$%€£]/g, '') || 0) : x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' })
          return desc ? -c : c
        })
        tr.replaceWith(pos, pos + table.nodeSize, table.type.create(table.attrs, [...header, ...rows]))
        if (dispatch) dispatch(tr)
        return true
      },
    }
  },
})

/** Ready-made table looks, as in Word's Table Design gallery. */
export const TABLE_STYLES: { id: string; name: string; header: string; headerText: string; band?: string; border: string }[] = [
  { id: 'plain', name: 'Plain grid', header: '#f2f2f2', headerText: '#000000', border: '#bfbfbf' },
  { id: 'blue', name: 'Blue', header: '#4472c4', headerText: '#ffffff', band: '#d9e2f3', border: '#8eaadb' },
  { id: 'orange', name: 'Orange', header: '#ed7d31', headerText: '#ffffff', band: '#fbe4d5', border: '#f4b083' },
  { id: 'green', name: 'Green', header: '#70ad47', headerText: '#ffffff', band: '#e2efd9', border: '#a8d08d' },
  { id: 'gold', name: 'Gold', header: '#ffc000', headerText: '#000000', band: '#fff2cc', border: '#ffd966' },
  { id: 'grey', name: 'Grey', header: '#595959', headerText: '#ffffff', band: '#ededed', border: '#a5a5a5' },
  { id: 'dark', name: 'Dark', header: '#000000', headerText: '#ffffff', band: '#d9d9d9', border: '#000000' },
  { id: 'light', name: 'Light lines', header: '#ffffff', headerText: '#000000', band: '#f2f2f2', border: '#d9d9d9' },
  { id: 'purple', name: 'Purple', header: '#7030a0', headerText: '#ffffff', band: '#e7d9f3', border: '#b48ad2' },
  { id: 'teal', name: 'Teal', header: '#00838f', headerText: '#ffffff', band: '#d6eff1', border: '#7cc4cb' },
]

export function tableStylesCss(scope = '.doc') {
  return TABLE_STYLES.map((t) => `
${scope} table[data-table-style="${t.id}"] td, ${scope} table[data-table-style="${t.id}"] th { border-color: ${t.border}; }
${scope} table[data-table-style="${t.id}"] th:not([data-background]) { background: ${t.header}; color: ${t.headerText}; }
${t.band ? `${scope} table[data-table-style="${t.id}"][data-banded] tr:nth-child(even) td:not([data-background]) { background: ${t.band}; }` : ''}`).join('\n')
}

// ---------------------------------------------------------------------------
// Picture formatting.

export const ImageFormatting = Extension.create({
  name: 'imageFormatting',
  addGlobalAttributes() {
    const css: Record<string, (v: never) => string> = {
      wrap: (v: string) => (v === 'left' ? 'float: left; margin: 4px 14px 8px 0' : v === 'right' ? 'float: right; margin: 4px 0 8px 14px' : ''),
      border: (v: string) => `border: 2px solid ${v}`,
      radius: (v: number) => `border-radius: ${v}px`,
      shadow: () => 'box-shadow: 0 4px 14px rgba(0,0,0,.28)',
      rotate: (v: number) => `transform: rotate(${v}deg)`,
      flip: (v: string) => `transform: scale(${v === 'h' ? '-1, 1' : '1, -1'})`,
      filter: (v: string) => `filter: ${v === 'gray' ? 'grayscale(1)' : v === 'sepia' ? 'sepia(.85)' : v === 'bright' ? 'brightness(1.2) contrast(1.1)' : v === 'faded' ? 'opacity(.55)' : 'none'}`,
    }
    const attrs: Record<string, object> = {}
    for (const [name, fn] of Object.entries(css)) {
      attrs[name] = {
        default: null,
        parseHTML: (el: HTMLElement) => { const v = el.getAttribute(`data-${name}`); return v == null ? null : /^-?\d+(\.\d+)?$/.test(v) ? +v : v === 'true' ? true : v },
        renderHTML: (a: Record<string, unknown>) => (a[name] == null || a[name] === false ? {} : { [`data-${name}`]: String(a[name]), style: fn(a[name] as never) }),
      }
    }
    return [{ types: ['image'], attributes: attrs }]
  },
})

export const BLOCK_EXTENSIONS = () => [Columns, TextBox, Shape, Media, Bookmark, CrossRef, BlockCommands, ImageFormatting]
