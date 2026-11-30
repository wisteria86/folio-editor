// Track changes ("suggesting"): while it's on, typing is marked as an insertion and
// deleting marks text as deleted instead of removing it. Each change can then be
// accepted or rejected. Changes travel through .folio and Word files.
import { Extension, Mark, mergeAttributes } from '@tiptap/core'
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { ReplaceStep } from '@tiptap/pm/transform'
import { Fragment, Slice, type Node as PMNode, type Mark as PMMark } from '@tiptap/pm/model'
import type { JSONContent } from '@tiptap/react'

export interface ChangeAttrs { id: string; author: string; date: string }

declare module '@tiptap/react' {
  interface Commands<ReturnType> {
    trackChanges: {
      setTrackChanges: (on: boolean) => ReturnType
      acceptChange: (id: string) => ReturnType
      rejectChange: (id: string) => ReturnType
      acceptAllChanges: () => ReturnType
      rejectAllChanges: () => ReturnType
    }
  }
}

const changeAttrs = () => ({
  id: { default: null, parseHTML: (el: HTMLElement) => el.getAttribute('data-id'), renderHTML: (a: Record<string, unknown>) => ({ 'data-id': a.id }) },
  author: { default: '', parseHTML: (el: HTMLElement) => el.getAttribute('data-author') || el.getAttribute('cite') || '', renderHTML: (a: Record<string, unknown>) => ({ 'data-author': a.author }) },
  date: { default: '', parseHTML: (el: HTMLElement) => el.getAttribute('data-date') || el.getAttribute('datetime') || '', renderHTML: (a: Record<string, unknown>) => ({ 'data-date': a.date }) },
})

export const Insertion = Mark.create({
  name: 'insertion',
  inclusive: false,
  excludes: '',
  addAttributes: changeAttrs,
  parseHTML: () => [{ tag: 'ins', priority: 60 }],
  renderHTML: ({ HTMLAttributes }) => ['ins', mergeAttributes(HTMLAttributes, { class: 'tc-ins', title: `Inserted by ${HTMLAttributes['data-author'] || 'someone'}` }), 0],
})

export const Deletion = Mark.create({
  name: 'deletion',
  inclusive: false,
  excludes: '',
  addAttributes: changeAttrs,
  parseHTML: () => [{ tag: 'del', priority: 60 }],
  renderHTML: ({ HTMLAttributes }) => ['del', mergeAttributes(HTMLAttributes, { class: 'tc-del', title: `Deleted by ${HTMLAttributes['data-author'] || 'someone'}` }), 0],
})

export const trackKey = new PluginKey<{ on: boolean }>('trackChanges')
const SKIP = 'trackChangesSkip'

const newChangeId = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

/** The change (if any) right before or after `pos` by this author, so typing extends one change. */
function adjacentChange(doc: PMNode, pos: number, type: 'insertion' | 'deletion', author: string): { id: string; date: string } | null {
  const $p = doc.resolve(pos)
  for (const n of [$p.nodeBefore, $p.nodeAfter]) {
    const m = n?.marks.find((mk) => mk.type.name === type && mk.attrs.author === author)
    if (m) return { id: m.attrs.id, date: m.attrs.date }
  }
  return null
}

/** Add `mark` to every inline node of a slice. */
function markSlice(slice: Slice, mark: PMMark): Slice {
  const mapFragment = (frag: Fragment): Fragment => {
    const out: PMNode[] = []
    frag.forEach((node) => {
      if (node.isInline) out.push(node.mark(mark.addToSet(node.marks.filter((m) => m.type.name !== 'deletion'))))
      else out.push(node.copy(mapFragment(node.content)))
    })
    return Fragment.from(out)
  }
  return new Slice(mapFragment(slice.content), slice.openStart, slice.openEnd)
}

/**
 * Rewrite a user's edit so nothing is removed: deleted text gets the deletion mark and
 * new text gets the insertion mark. Returns null when the edit should pass unchanged.
 */
function trackTransaction(tr: Transaction, state: EditorState, author: string): Transaction | null {
  const replaces = tr.steps.filter((s) => s instanceof ReplaceStep) as ReplaceStep[]
  if (replaces.length !== 1 || tr.steps.length !== 1) return null
  const step = replaces[0]
  const { from, to, slice } = step
  const schema = state.schema
  const date = new Date().toISOString()
  const out = state.tr
  out.setMeta(SKIP, true)
  out.setMeta('addToHistory', tr.getMeta('addToHistory'))

  let cursor = to
  let del: { id: string; date: string } | null = null
  // 1. Deleted range: mark text as deleted (or really remove our own pending insertions).
  if (to > from) {
    let hasText = false
    state.doc.nodesBetween(from, to, (n) => { if (n.isInline) hasText = true })
    if (!hasText) return null // structural (joining paragraphs): let it through
    // Across paragraphs we don't join them; the text is just marked.
    del = adjacentChange(state.doc, from, 'deletion', author) || adjacentChange(state.doc, to, 'deletion', author) || { id: newChangeId(), date }
    const delMark = schema.marks.deletion.create({ id: del.id, author, date: del.date })
    // Walk from the end so positions stay valid while removing own insertions.
    const ranges: { from: number; to: number; own: boolean; deleted: boolean }[] = []
    state.doc.nodesBetween(from, to, (n, pos) => {
      if (!n.isInline) return
      const a = Math.max(from, pos)
      const b = Math.min(to, pos + n.nodeSize)
      const ins = n.marks.find((m) => m.type.name === 'insertion')
      ranges.push({ from: a, to: b, own: !!ins && ins.attrs.author === author, deleted: n.marks.some((m) => m.type.name === 'deletion') })
    })
    let removed = 0
    for (const r of ranges) {
      if (r.own) { out.delete(r.from - removed, r.to - removed); removed += r.to - r.from }
      else if (!r.deleted) out.addMark(r.from - removed, r.to - removed, delMark)
    }
    cursor = to - removed
    // Backspace leaves the cursor before the deleted text, Delete after it.
    const backward = state.selection.empty && state.selection.head === to
    if (slice.size === 0) {
      const at = backward ? from : cursor
      out.setSelection(TextSelection.create(out.doc, Math.min(at, out.doc.content.size)))
      return out
    }
  }

  // 2. Inserted content goes after any deleted text.
  if (slice.size > 0) {
    // Typing over a selection is one "replace" change: both halves share an id.
    const ins = del || adjacentChange(out.doc, cursor, 'insertion', author) || { id: newChangeId(), date }
    const insMark = schema.marks.insertion.create({ id: ins.id, author, date: ins.date })
    const before = out.doc.content.size
    out.replace(cursor, cursor, markSlice(slice, insMark))
    const after = cursor + (out.doc.content.size - before)
    // Keep stored marks (bold while typing etc.) and put the cursor after the new text.
    const sel = TextSelection.near(out.doc.resolve(Math.min(after, out.doc.content.size)))
    out.setSelection(sel)
    if (tr.storedMarks) out.setStoredMarks(tr.storedMarks)
  }
  return out
}

export const TrackChanges = Extension.create<{ author: () => string }>({
  name: 'trackChanges',
  addOptions() {
    return { author: () => localStorage.getItem('folio-author') || 'Me' }
  },
  addProseMirrorPlugins() {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const ext = this
    return [new Plugin<{ on: boolean }>({
      key: trackKey,
      state: {
        init: () => ({ on: false }),
        apply: (tr, value) => {
          const meta = tr.getMeta(trackKey)
          return meta ? { on: meta.on } : value
        },
      },
      // Intercept edits before they apply, so deleted text is never lost.
      filterTransaction(tr, state) {
        if (!trackKey.getState(state)?.on) return true
        if (!tr.docChanged || tr.getMeta(SKIP) || tr.getMeta('history$') || tr.getMeta(trackKey) || tr.getMeta('preventUpdate')) return true
        const rewritten = trackTransaction(tr, state, ext.options.author())
        if (!rewritten) return true
        // Drop the original and apply the tracked version right after.
        queueMicrotask(() => { if (ext.editor.view.state === state) ext.editor.view.dispatch(rewritten) })
        return false
      },
    })]
  },
  addCommands() {
    const resolve = (accept: boolean, only?: string) => ({ tr, state, dispatch }: { tr: Transaction; state: EditorState; dispatch?: (tr: Transaction) => void }) => {
      const spans: { from: number; to: number; kind: 'insertion' | 'deletion'; mark: PMMark }[] = []
      state.doc.descendants((n, pos) => {
        if (!n.isInline) return
        for (const m of n.marks) {
          if ((m.type.name === 'insertion' || m.type.name === 'deletion') && (!only || m.attrs.id === only)) {
            spans.push({ from: pos, to: pos + n.nodeSize, kind: m.type.name, mark: m })
          }
        }
      })
      if (!spans.length) return false
      if (dispatch) {
        tr.setMeta(SKIP, true)
        // From the end, so earlier positions stay valid.
        for (const s of spans.sort((a, b) => b.from - a.from)) {
          const remove = (s.kind === 'insertion') !== accept
          if (remove) tr.delete(s.from, s.to)
          else tr.removeMark(s.from, s.to, s.mark)
        }
      }
      return true
    }
    return {
      setTrackChanges: (on) => ({ tr, dispatch }) => {
        if (dispatch) tr.setMeta(trackKey, { on }).setMeta('addToHistory', false)
        return true
      },
      acceptChange: (id) => resolve(true, id) as never,
      rejectChange: (id) => resolve(false, id) as never,
      acceptAllChanges: () => resolve(true) as never,
      rejectAllChanges: () => resolve(false) as never,
    }
  },
  addKeyboardShortcuts() {
    return {
      'Mod-Shift-e': () => this.editor.commands.setTrackChanges(!trackKey.getState(this.editor.state)?.on),
    }
  },
})

export const TRACK_EXTENSIONS = () => [Insertion, Deletion, TrackChanges]

export const isTracking = (state: EditorState) => !!trackKey.getState(state)?.on

export interface ChangeSummary { id: string; kind: 'insertion' | 'deletion' | 'replace'; author: string; date: string; inserted: string; deleted: string; from: number }

/** All tracked changes in document order. An insertion and deletion side by side read as one "replace". */
export function listChanges(doc: PMNode): ChangeSummary[] {
  const byId = new Map<string, ChangeSummary>()
  doc.descendants((n, pos) => {
    if (!n.isText) return
    for (const m of n.marks) {
      if (m.type.name !== 'insertion' && m.type.name !== 'deletion') continue
      let c = byId.get(m.attrs.id)
      if (!c) {
        c = { id: m.attrs.id, kind: m.type.name, author: m.attrs.author, date: m.attrs.date, inserted: '', deleted: '', from: pos }
        byId.set(m.attrs.id, c)
      }
      if (m.type.name === 'insertion') c.inserted += n.text
      else c.deleted += n.text
    }
  })
  return [...byId.values()].sort((a, b) => a.from - b.from)
}

/** JSON with every change accepted, for exports that can't show markup. */
export function acceptAllJSON(doc: JSONContent): JSONContent {
  const walk = (n: JSONContent): JSONContent | null => {
    if (n.marks?.some((m) => m.type === 'deletion')) return null
    const out: JSONContent = { ...n }
    if (n.marks) {
      const marks = n.marks.filter((m) => m.type !== 'insertion')
      if (marks.length) out.marks = marks
      else delete out.marks
    }
    if (n.content) out.content = n.content.map(walk).filter(Boolean) as JSONContent[]
    return out
  }
  return walk(doc)!
}

export const hasChanges = (doc: JSONContent): boolean =>
  !!doc.marks?.some((m) => m.type === 'insertion' || m.type === 'deletion') || !!doc.content?.some(hasChanges)
