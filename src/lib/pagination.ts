// Page-by-page layout on screen. The document is one editable flow; this plugin measures
// where each paragraph (or list item) falls and pushes anything that would cross the
// bottom margin down to the top of the next page, so the screen matches print.
// The push is a CSS variable used only on screen, so print and PDF paginate natively.
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import type { Node as PMNode } from '@tiptap/pm/model'

export interface PageGeom {
  /** page height, margin and the gap between pages, in CSS px at 100% */
  h: number
  /** top and bottom margins */
  mt: number
  mb: number
  gap: number
  zoom: number
}

/** Shared between the app (which knows the page setup) and the plugin. */
export const pageLayout = {
  geom: null as PageGeom | null,
  listeners: new Set<(pages: number) => void>(),
  set(geom: PageGeom | null) {
    this.geom = geom
    window.dispatchEvent(new Event('folio:repaginate'))
  },
}

interface PState { deco: DecorationSet; spec: string }
const key = new PluginKey<PState>('pagination')

const CONTAINERS = new Set(['bulletList', 'orderedList', 'taskList', 'blockquote'])

interface Unit {
  pos: number
  node: PMNode
  /** the node whose decoration pushes this unit (the table, for a table's first row) */
  pushPos: number
  pushNode: PMNode
  kind: 'block' | 'row'
  /** position of a textblock whose lines can be split across pages */
  splitPos: number | null
}

const splittable = (n: PMNode) => n.isTextblock && n.type.name !== 'heading' && n.type.name !== 'codeBlock'

/** The pieces we can move to a new page: top-level blocks, items of lists and quotes, table rows. */
function units(doc: PMNode) {
  const out: Unit[] = []
  const add = (node: PMNode, pos: number) => {
    let splitPos: number | null = null
    if (splittable(node)) splitPos = pos
    else if ((node.type.name === 'listItem' || node.type.name === 'taskItem') && node.childCount === 1 && splittable(node.firstChild!)) splitPos = pos + 1
    out.push({ pos, node, pushPos: pos, pushNode: node, kind: 'block', splitPos })
  }
  doc.forEach((node, offset) => {
    if (CONTAINERS.has(node.type.name) && node.childCount > 1) node.forEach((child, o) => add(child, offset + 1 + o))
    else if (node.type.name === 'table') {
      node.forEach((row, o) => {
        const first = o === 0
        out.push({ pos: offset + 1 + o, node: row, pushPos: first ? offset : offset + 1 + o, pushNode: first ? node : row, kind: first ? 'block' : 'row', splitPos: null })
      })
    } else add(node, offset)
  })
  return out
}

/** The top of each line of a textblock, in client px, from its text. */
function lineRects(el: HTMLElement) {
  const tops: { top: number; bottom: number }[] = []
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (!t.textContent) continue
    range.selectNodeContents(t)
    for (const r of Array.from(range.getClientRects())) {
      if (r.height <= 0) continue
      const same = tops.find((l) => Math.abs(l.top - r.top) < r.height / 2 || (r.top >= l.top - 1 && r.bottom <= l.bottom + 1))
      if (same) { same.top = Math.min(same.top, r.top); same.bottom = Math.max(same.bottom, r.bottom) }
      else tops.push({ top: r.top, bottom: r.bottom })
    }
  }
  return tops.sort((a, b) => a.top - b.top)
}

// Layouts tried since the document last changed. Text wrapping around a floated picture can
// flip between two layouts forever (a push changes the wrap, which undoes the push); when a
// layout comes back, we keep the current one instead of flickering.
const tried = new WeakMap<EditorView, { doc: PMNode; geom: PageGeom | null; specs: Set<string>; settles: number }>()

function layout(view: EditorView) {
  const geom = pageLayout.geom
  const current = key.getState(view.state)!
  let memo = tried.get(view)
  if (!memo || memo.doc !== view.state.doc || memo.geom !== geom) {
    memo = { doc: view.state.doc, geom, specs: new Set(), settles: 0 }
    tried.set(view, memo)
  }
  const m = memo
  const dispatch = (decos: Decoration[], spec: string) => {
    if (spec === current.spec) return
    if (m.specs.has(spec) || m.specs.size > 12) return // seen it already: settle on what's on screen
    m.specs.add(spec)
    view.dispatch(view.state.tr.setMeta(key, { decos, spec }).setMeta('addToHistory', false))
  }
  if (current.spec) m.specs.add(current.spec)
  if (!geom) { dispatch([], 'off'); return }
  const { h, mt, mb, gap } = geom
  const pitch = h + gap
  const body = h - mt - mb
  const root = view.dom.getBoundingClientRect()
  // Client px per layout px (CSS zoom on the page).
  const s = view.dom.offsetHeight ? root.height / view.dom.offsetHeight : 1
  // Measure from the top of the page's text area: the editor box itself can start lower when its
  // first block's top margin collapses through it.
  const pageEl = view.dom.closest('.page') as HTMLElement | null
  const base = pageEl ? pageEl.getBoundingClientRect().top + parseFloat(getComputedStyle(pageEl).paddingTop) * s : root.top
  const Y = (clientY: number) => (clientY - base) / s

  const decos: Decoration[] = []
  const spec: string[] = []
  let applied = 0 // pushes currently in the DOM above this unit
  let added = 0 // pushes in the new layout above this unit
  let prevBottom: number | null = null
  let afterBreak = false
  let lastBottom = mt
  for (const u of units(view.state.doc)) {
    const el = view.nodeDOM(u.pos)
    if (!(el instanceof HTMLElement)) continue
    // A wrapped (floating) picture sits outside the flow: move it alone, and nothing below it.
    if (u.kind === 'block' && getComputedStyle(el).float !== 'none') {
      const ownPush = parseFloat(el.dataset.pgExtra || '0')
      const fr = el.getBoundingClientRect()
      const fy = mt + Y(fr.top) - ownPush - applied + added
      const fh = fr.height / s
      const fp = Math.floor(fy / pitch)
      const fBottom = fp * pitch + h - mb
      let fpush = 0
      if (fy < fp * pitch + mt) fpush = fp * pitch + mt - fy
      else if (fy + fh > fBottom + 0.5 && fh <= body) fpush = (fp + 1) * pitch + mt - fy
      if (fpush > 0.5) {
        decos.push(Decoration.node(u.pos, u.pos + u.node.nodeSize, { class: 'pg-push-float', style: `--pg-float: ${fpush.toFixed(1)}px`, 'data-pg-extra': fpush.toFixed(1) }))
        spec.push(`f${u.pos}:${fpush.toFixed(0)}`)
      }
      lastBottom = Math.max(lastBottom, fy + fpush + fh)
      continue
    }
    const pushEl = u.pushPos === u.pos ? el : view.nodeDOM(u.pushPos)
    // A row's push is padding inside it (it grows); a block's push is a margin above it (it moves).
    const own = u.kind === 'row' ? parseFloat(el.dataset.pgExtra || '0') : 0
    if (u.kind === 'block' && pushEl instanceof HTMLElement) applied += parseFloat(pushEl.dataset.pgExtra || '0')
    const r = el.getBoundingClientRect()
    // Line pushes already inside this unit
    const inner = Array.from(el.querySelectorAll<HTMLElement>('.pg-line-push')).map((w) => ({ top: Y(w.getBoundingClientRect().top), h: parseFloat(w.dataset.pgExtra || '0') }))
    const innerSum = inner.reduce((a, b) => a + b.h, 0)
    // For a table's first row, measure from the table's own box (its margin belongs to it).
    const tr0 = u.kind === 'block' && pushEl instanceof HTMLElement && pushEl !== el ? pushEl.getBoundingClientRect().top : r.top
    const top = Y(tr0) - applied // where it would sit with no pushes
    const height = (r.bottom - tr0) / s - innerSum - own
    const y = mt + top + added // page coordinates in the new layout
    const p = Math.floor(y / pitch)
    const contentTop = p * pitch + mt
    const contentBottom = p * pitch + h - mb
    let push = 0
    let split = false
    if (prevBottom != null || u.kind === 'row') {
      if (afterBreak && y > contentTop + 1) push = (p + 1) * pitch + mt - y
      else if (y < contentTop) push = contentTop - y // landed in the top margin
      else if (y + height > contentBottom + 0.5 && y > contentTop + 1) {
        if (u.splitPos != null) split = true
        else if (height <= body) push = (p + 1) * pitch + mt - y
      }
    } else if (u.splitPos != null && y + height > contentBottom + 0.5) split = true

    if (split && u.splitPos != null) {
      // Break between lines, as print does: at least two lines on each side (orphans and widows).
      const tb = view.nodeDOM(u.splitPos) as HTMLElement
      const lines = lineRects(tb).map((l) => {
        const cur = Y(l.top)
        const above = inner.filter((w) => w.top < cur).reduce((a, b) => a + b.h, 0)
        return { top: cur - above - applied - top + y, bottom: Y(l.bottom) - above - applied - top + y, clientMid: (l.top + l.bottom) / 2, clientTop: l.top }
      })
      let shift = 0
      const breaks: { line: number; push: number }[] = []
      let page = p
      for (let i = 0; i < lines.length; i++) {
        const lt = lines[i].top + shift
        const lb = lines[i].bottom + shift
        const bottom = page * pitch + h - mb
        if (lb <= bottom + 0.5) continue
        let at = i
        if (lines.length - at < 2 && at > 0) at = Math.max(0, lines.length - 2) // widow: take a line along
        if (at < 2 && breaks.length === 0) at = 0 // orphan: move the whole paragraph
        const nextTop = (page + 1) * pitch + mt
        const pp = nextTop - (lines[at].top + shift)
        if (pp <= 0.5) { page++; continue }
        breaks.push({ line: at, push: pp })
        shift += pp
        page++
        i = at
      }
      for (const b of breaks) {
        if (b.line === 0) { push += b.push; continue }
        const L = lines[b.line]
        const hit = view.posAtCoords({ left: tb.getBoundingClientRect().left + 1, top: L.clientMid })
        if (!hit) continue
        let pos = hit.pos
        // the first position on that line
        try { while (pos > u.splitPos + 1 && Math.abs(view.coordsAtPos(pos - 1, 1).top - L.clientTop) < 2) pos-- } catch { /* edge of node */ }
        const ph = b.push.toFixed(1)
        decos.push(Decoration.widget(pos, () => {
          const w = document.createElement('span')
          w.className = 'pg-line-push'
          w.style.height = `${ph}px`
          w.dataset.pgExtra = ph
          w.setAttribute('aria-hidden', 'true')
          return w
        }, { side: -1, key: `pgl${pos}:${ph}`, ignoreSelection: true }))
        spec.push(`l${pos}:${b.push.toFixed(0)}`)
        added += b.push
      }
    }
    if (push > 0.5) {
      const gapAbove = prevBottom == null ? 0 : top - prevBottom
      added += push
      if (u.kind === 'row') {
        const w1 = Math.max(0, p * pitch + h - y)
        decos.push(Decoration.node(u.pushPos, u.pushPos + u.pushNode.nodeSize, { class: 'pg-push-row', style: `--pg-gap: ${push.toFixed(1)}px; --pg-w1: ${w1.toFixed(1)}px; --pg-w2: ${(w1 + gap).toFixed(1)}px`, 'data-pg-extra': push.toFixed(1) }))
      } else {
        decos.push(Decoration.node(u.pushPos, u.pushPos + u.pushNode.nodeSize, { class: 'pg-push', style: `--pg-gap: ${(gapAbove + push).toFixed(1)}px`, 'data-pg-extra': push.toFixed(1) }))
      }
      spec.push(`${u.pushPos}:${push.toFixed(0)}`)
    }
    applied += innerSum + own
    afterBreak = u.node.type.name === 'pageBreak'
    prevBottom = top + height
    lastBottom = Math.max(lastBottom, mt + top + added + height)
  }
  const pages = Math.max(1, Math.floor((lastBottom - 1) / pitch) + 1)
  pageLayout.listeners.forEach((fn) => fn(pages))
  dispatch(decos, spec.join(',') || 'none')
}

export const Pagination = Extension.create({
  name: 'pagination',
  addProseMirrorPlugins() {
    return [new Plugin<PState>({
      key,
      state: {
        init: () => ({ deco: DecorationSet.empty, spec: '' }),
        apply(tr, value, _old, state) {
          const meta = tr.getMeta(key) as { decos: Decoration[]; spec: string } | undefined
          if (meta) return { deco: DecorationSet.create(state.doc, meta.decos), spec: meta.spec }
          if (!tr.docChanged) return value
          return { deco: value.deco.map(tr.mapping, tr.doc), spec: '' }
        },
      },
      props: {
        decorations: (state) => key.getState(state)!.deco,
      },
      view: (view) => {
        let raf = 0
        const schedule = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => layout(view)) }
        const ro = new ResizeObserver(schedule)
        ro.observe(view.dom)
        window.addEventListener('folio:repaginate', schedule)
        // Images and web fonts change heights after they load.
        view.dom.addEventListener('load', schedule, true)
        void document.fonts?.ready.then(schedule)
        schedule()
        return {
          update: (_v, prev) => { if (prev.doc !== view.state.doc || key.getState(prev)?.spec !== key.getState(view.state)?.spec) schedule() },
          destroy: () => {
            cancelAnimationFrame(raf)
            ro.disconnect()
            window.removeEventListener('folio:repaginate', schedule)
            view.dom.removeEventListener('load', schedule, true)
          },
        }
      },
    })]
  },
})
