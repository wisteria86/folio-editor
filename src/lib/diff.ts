// Compare two versions of a document: paragraphs are matched first, then changed
// paragraphs are compared word by word.
import type { JSONContent } from '@tiptap/react'

export type Op<T> = { kind: 'same' | 'del' | 'ins'; a?: T; b?: T }

/** Longest-common-subsequence diff of two lists. */
export function diffLists<T>(a: T[], b: T[], eq: (x: T, y: T) => boolean = (x, y) => x === y): Op<T>[] {
  // Trim the common start and end first: most edits are small.
  let s = 0
  while (s < a.length && s < b.length && eq(a[s], b[s])) s++
  let e = 0
  while (e < a.length - s && e < b.length - s && eq(a[a.length - 1 - e], b[b.length - 1 - e])) e++
  const A = a.slice(s, a.length - e)
  const B = b.slice(s, b.length - e)
  const n = A.length
  const m = B.length
  const ops: Op<T>[] = a.slice(0, s).map((x, i) => ({ kind: 'same', a: x, b: b[i] }))
  if (n * m > 4_000_000) {
    A.forEach((x) => ops.push({ kind: 'del', a: x }))
    B.forEach((x) => ops.push({ kind: 'ins', b: x }))
  } else {
    const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = eq(A[i], B[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    let i = 0
    let j = 0
    while (i < n || j < m) {
      if (i < n && j < m && eq(A[i], B[j])) { ops.push({ kind: 'same', a: A[i], b: B[j] }); i++; j++ }
      else if (j < m && (i === n || dp[i][j + 1] >= dp[i + 1][j])) { ops.push({ kind: 'ins', b: B[j] }); j++ }
      else { ops.push({ kind: 'del', a: A[i] }); i++ }
    }
  }
  a.slice(a.length - e).forEach((x, i) => ops.push({ kind: 'same', a: x, b: b[b.length - e + i] }))
  return ops
}

export interface Block { tag: string; text: string }

/** Flattens a document into its paragraphs, headings, list items and table cells. */
export function blocksOf(doc: JSONContent | undefined): Block[] {
  const out: Block[] = []
  const text = (n: JSONContent): string => (n.type === 'text' ? n.text || '' : n.type === 'hardBreak' ? '\n' : n.type === 'crossRef' ? n.attrs?.label || '' : (n.content || []).map(text).join(''))
  const walk = (n: JSONContent, ctx: string) => {
    switch (n.type) {
      case 'heading': out.push({ tag: `h${n.attrs?.level || 1}`, text: text(n) }); return
      case 'paragraph': out.push({ tag: ctx || 'p', text: text(n) }); return
      case 'codeBlock': out.push({ tag: 'pre', text: text(n) }); return
      case 'listItem': case 'taskItem': (n.content || []).forEach((c, i) => walk(c, i === 0 ? 'li' : ctx)); return
      case 'tableCell': case 'tableHeader': (n.content || []).forEach((c) => walk(c, 'td')); return
      case 'image': out.push({ tag: 'img', text: `[Picture${n.attrs?.alt ? `: ${n.attrs.alt}` : ''}]` }); return
      default: (n.content || []).forEach((c) => walk(c, ctx))
    }
  }
  walk(doc || {}, '')
  return out.filter((b) => b.text.trim() || b.tag === 'img')
}

export type Piece = { kind: 'same' | 'del' | 'ins'; text: string }
export interface Row { kind: 'same' | 'del' | 'ins' | 'change'; tag: string; left: Piece[]; right: Piece[] }

const words = (s: string) => s.match(/\s+|[\p{L}\p{N}’'_-]+|[^\s\p{L}\p{N}]/gu) || []

function wordDiff(a: string, b: string): { left: Piece[]; right: Piece[] } {
  const ops = diffLists(words(a), words(b))
  const left: Piece[] = []
  const right: Piece[] = []
  const push = (arr: Piece[], kind: Piece['kind'], t: string) => { const last = arr[arr.length - 1]; if (last && last.kind === kind) last.text += t; else arr.push({ kind, text: t }) }
  for (const o of ops) {
    if (o.kind === 'same') { push(left, 'same', o.a!); push(right, 'same', o.b!) }
    else if (o.kind === 'del') push(left, 'del', o.a!)
    else push(right, 'ins', o.b!)
  }
  return { left, right }
}

const similar = (a: string, b: string) => {
  const wa = new Set(a.toLowerCase().match(/\p{L}+/gu) || [])
  const wb = b.toLowerCase().match(/\p{L}+/gu) || []
  if (!wa.size || !wb.length) return false
  const common = wb.filter((w) => wa.has(w)).length
  return common / Math.max(wa.size, wb.length) >= 0.4
}

export interface Comparison { rows: Row[]; added: number; removed: number; changed: number }

export function compareDocs(oldDoc: JSONContent | undefined, newDoc: JSONContent | undefined): Comparison {
  const A = blocksOf(oldDoc)
  const B = blocksOf(newDoc)
  const ops = diffLists(A, B, (x, y) => x.tag === y.tag && x.text === y.text)
  const rows: Row[] = []
  let added = 0
  let removed = 0
  let changed = 0
  const count = (s: string) => (s.match(/\S+/g) || []).length
  for (let i = 0; i < ops.length; i++) {
    const o = ops[i]
    if (o.kind === 'same') { rows.push({ kind: 'same', tag: o.a!.tag, left: [{ kind: 'same', text: o.a!.text }], right: [{ kind: 'same', text: o.b!.text }] }); continue }
    // Pair up runs of deleted and inserted paragraphs that are edits of each other.
    const dels: Block[] = []
    const inss: Block[] = []
    while (i < ops.length && ops[i].kind !== 'same') { if (ops[i].kind === 'del') dels.push(ops[i].a!); else inss.push(ops[i].b!); i++ }
    i--
    let k = 0
    for (const d of dels) {
      const match = inss.findIndex((x, idx) => idx >= k && similar(d.text, x.text))
      if (match >= 0) {
        for (; k < match; k++) { rows.push({ kind: 'ins', tag: inss[k].tag, left: [], right: [{ kind: 'ins', text: inss[k].text }] }); added += count(inss[k].text) }
        const w = wordDiff(d.text, inss[match].text)
        rows.push({ kind: 'change', tag: inss[match].tag, ...w })
        changed++
        added += w.right.filter((p) => p.kind === 'ins').reduce((a, p) => a + count(p.text), 0)
        removed += w.left.filter((p) => p.kind === 'del').reduce((a, p) => a + count(p.text), 0)
        k = match + 1
      } else { rows.push({ kind: 'del', tag: d.tag, left: [{ kind: 'del', text: d.text }], right: [] }); removed += count(d.text) }
    }
    for (; k < inss.length; k++) { rows.push({ kind: 'ins', tag: inss[k].tag, left: [], right: [{ kind: 'ins', text: inss[k].text }] }); added += count(inss[k].text) }
  }
  return { rows, added, removed, changed }
}
