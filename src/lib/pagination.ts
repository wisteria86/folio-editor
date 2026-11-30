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
  m: number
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

/** The pieces we can move to a new page: top-level blocks, and items of lists and quotes. */
function units(doc: PMNode) {
  const out: { pos: number; node: PMNode }[] = []
  doc.forEach((node, offset) => {
    if (CONTAINERS.has(node.type.name) && node.childCount > 1) node.forEach((child, o) => out.push({ pos: offset + 1 + o, node: child }))
    else out.push({ pos: offset, node })
  })
  return out
}

function layout(view: EditorView) {
  const geom = pageLayout.geom
  const current = key.getState(view.state)!
  const dispatch = (decos: Decoration[], spec: string) => {
    if (spec === current.spec) return
    view.dispatch(view.state.tr.setMeta(key, { decos, spec }).setMeta('addToHistory', false))
  }
  if (!geom) { dispatch([], 'off'); return }
  const { h, m, gap } = geom
  const pitch = h + gap
  // offsetTop is in unzoomed px in current Chromium; correct if it ever reports zoomed px.
  const rect = view.dom.getBoundingClientRect().height
  const f = geom.zoom !== 1 && view.dom.offsetHeight && Math.abs(rect / view.dom.offsetHeight - 1) < 0.01 ? 1 / geom.zoom : 1

  const decos: Decoration[] = []
  const spec: string[] = []
  let applied = 0 // pushes currently in the DOM above this unit
  let added = 0 // pushes in the new layout above this unit
  let prevBottom: number | null = null
  let afterBreak = false
  let lastBottom = m
  for (const { pos, node } of units(view.state.doc)) {
    const el = view.nodeDOM(pos)
    if (!(el instanceof HTMLElement)) continue
    applied += parseFloat(el.dataset.pgExtra || '0')
    const top = el.offsetTop * f - applied // where it would sit with no pushes
    const height = el.offsetHeight * f
    const y = m + top + added // page coordinates in the new layout
    const p = Math.floor(y / pitch)
    const contentTop = p * pitch + m
    const contentBottom = p * pitch + h - m
    let push = 0
    if (prevBottom != null) {
      if (afterBreak && y > contentTop + 1) push = (p + 1) * pitch + m - y
      else if (y < contentTop) push = contentTop - y // landed in the top margin
      else if (y + height > contentBottom + 0.5 && y > contentTop + 1 && height <= h - 2 * m) push = (p + 1) * pitch + m - y
    }
    if (push > 0.5) {
      const gapAbove = top - (prevBottom as number)
      added += push
      decos.push(Decoration.node(pos, pos + node.nodeSize, {
        class: 'pg-push',
        style: `--pg-gap: ${(gapAbove + push).toFixed(1)}px`,
        'data-pg-extra': push.toFixed(1),
      }))
      spec.push(`${pos}:${push.toFixed(0)}`)
    }
    afterBreak = node.type.name === 'pageBreak'
    prevBottom = top + height
    lastBottom = y + push + height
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
