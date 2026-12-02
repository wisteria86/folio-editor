// Text formatting inside slide text boxes. While typing in a box, commands act on the selection
// (contentEditable + execCommand with CSS styles). With a box selected but not being edited,
// commands act on the whole box, as in PowerPoint.

export function editingBody(): HTMLElement | null {
  const a = document.activeElement as HTMLElement | null
  if (a && a.isContentEditable && (a.classList.contains('txt-body') || a.classList.contains('cell-body'))) return a
  return null
}

let cssMode = false
function css() { if (!cssMode) { try { document.execCommand('styleWithCSS', false, 'true'); document.execCommand('defaultParagraphSeparator', false, 'p') } catch { /* ignore */ } cssMode = true } }

/** Runs execCommand-based edits on a node that isn't being edited, by selecting all of it. */
export function onWhole(node: HTMLElement, fn: () => void): string {
  const was = node.contentEditable
  node.contentEditable = 'true'
  const sel = window.getSelection()!
  const saved = sel.rangeCount ? sel.getRangeAt(0) : null
  const r = document.createRange()
  r.selectNodeContents(node)
  sel.removeAllRanges(); sel.addRange(r)
  css()
  fn()
  const html = node.innerHTML
  sel.removeAllRanges()
  if (saved) try { sel.addRange(saved) } catch { /* gone */ }
  node.contentEditable = was === 'inherit' ? 'false' : was
  if (was !== 'true') node.removeAttribute('contenteditable')
  return html
}

export function exec(cmd: string, value?: string) {
  css()
  document.execCommand(cmd, false, value)
}

/** Sets a font size in points on the selection (execCommand only knows sizes 1–7). */
export function setSelFontSize(pt: number, root: HTMLElement) {
  css()
  document.execCommand('fontSize', false, '7')
  root.querySelectorAll<HTMLElement>('span[style*="xxx-large"], font[size="7"]').forEach((n) => {
    if (n.tagName === 'FONT') { const s = document.createElement('span'); s.style.fontSize = `${pt}pt`; s.innerHTML = n.innerHTML; n.replaceWith(s) }
    else n.style.fontSize = `${pt}pt`
  })
}

/** Removes inline styles (and tags) that would override a box-wide setting. */
export function stripInline(html: string, prop: 'fontSize' | 'fontFamily' | 'color' | 'fontWeight' | 'fontStyle' | 'textAlign' | 'lineHeight'): string {
  const d = document.createElement('div')
  d.innerHTML = html
  d.querySelectorAll<HTMLElement>('[style]').forEach((n) => { n.style[prop] = '' ; if (!n.getAttribute('style')) n.removeAttribute('style') })
  if (prop === 'fontWeight') d.querySelectorAll('b, strong').forEach(unwrap)
  if (prop === 'fontStyle') d.querySelectorAll('i, em').forEach(unwrap)
  if (prop === 'fontFamily' || prop === 'color' || prop === 'fontSize') d.querySelectorAll('font').forEach(unwrap)
  d.querySelectorAll('span:not([style]):not([class])').forEach(unwrap)
  return d.innerHTML
}
function unwrap(n: Element) { const p = n.parentNode; if (!p) return; while (n.firstChild) p.insertBefore(n.firstChild, n); p.removeChild(n) }

/** Block elements touched by the current selection inside `root`. */
export function selectedBlocks(root: HTMLElement): HTMLElement[] {
  const sel = window.getSelection()
  const blocks = Array.from(root.querySelectorAll<HTMLElement>('p, li, div, h1, h2, h3, h4'))
  if (!sel || !sel.rangeCount) return blocks
  const r = sel.getRangeAt(0)
  const hit = blocks.filter((b) => r.intersectsNode(b) && !b.querySelector('p, li, div'))
  if (hit.length) return hit
  // Text typed straight into the box without a paragraph: wrap it.
  if (!root.querySelector('p, li, div')) { const p = document.createElement('p'); while (root.firstChild) p.appendChild(root.firstChild); root.appendChild(p); return [p] }
  return blocks
}

export function setBlockStyle(root: HTMLElement, prop: 'lineHeight' | 'textAlign' | 'marginTop', value: string) {
  for (const b of selectedBlocks(root)) b.style[prop] = value
}

export interface SelState { bold: boolean; italic: boolean; underline: boolean; strike: boolean; sup: boolean; sub: boolean; ul: boolean; ol: boolean; size: number | null; family: string | null; color: string | null; align: string | null }

export function selectionState(): SelState | null {
  const body = editingBody()
  if (!body) return null
  const sel = window.getSelection()
  let node = sel?.focusNode || null
  if (node && node.nodeType === 3) node = node.parentNode
  const elNode = (node as HTMLElement | null) && body.contains(node) ? node as HTMLElement : body
  const cs = getComputedStyle(elNode)
  const q = (c: string) => { try { return document.queryCommandState(c) } catch { return false } }
  const size = parseFloat(cs.fontSize) * 0.75 / (parseFloat((body.style.zoom as string) || '1') || 1)
  const fam = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim()
  const block = elNode.closest('p, li, div') as HTMLElement | null
  return {
    bold: q('bold'), italic: q('italic'), underline: q('underline'), strike: q('strikeThrough'), sup: q('superscript'), sub: q('subscript'),
    ul: !!elNode.closest('ul'), ol: !!elNode.closest('ol'),
    size: Math.round(size * 2) / 2, family: fam, color: cs.color, align: block ? getComputedStyle(block).textAlign : cs.textAlign,
  }
}

export function changeCase(root: HTMLElement, mode: 'upper' | 'lower' | 'title' | 'sentence' | 'toggle', whole: boolean) {
  const sel = window.getSelection()
  const range = !whole && sel && sel.rangeCount ? sel.getRangeAt(0) : null
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let start = true
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    if (range && !range.intersectsNode(n)) continue
    let s = n.data
    if (mode === 'upper') s = s.toUpperCase()
    else if (mode === 'lower') s = s.toLowerCase()
    else if (mode === 'title') s = s.toLowerCase().replace(/(^|\s)(\p{L})/gu, (_m, a, b) => a + b.toUpperCase())
    else if (mode === 'toggle') s = [...s].map((ch) => ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase()).join('')
    else { s = s.toLowerCase().replace(/(^|[.!?]\s+)(\p{L})/gu, (_m, a, b) => a + b.toUpperCase()); if (start) s = s.replace(/^\s*\p{L}/u, (m) => m.toUpperCase()) }
    start = false
    n.data = s
  }
  return root.innerHTML
}

export const FONT_SIZES = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 66, 72, 80, 88, 96]
