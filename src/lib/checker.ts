// Document checker: finds messy formatting and small mistakes, and fixes them in one click.
import type { Editor } from '@tiptap/react'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import { referenceTargets } from './blocks'

export type IssueKind = 'spacing' | 'structure' | 'consistency' | 'mistake' | 'accessibility'

export interface Issue {
  id: string
  kind: IssueKind
  title: string
  detail: string
  from: number
  to: number
  /** Applies the fix to a transaction. Positions are those of the document the check ran on. */
  fix?: (tr: Transaction) => void
  fixLabel?: string
}

export const KIND_LABELS: Record<IssueKind, string> = {
  structure: 'Structure',
  consistency: 'Consistency',
  spacing: 'Spacing',
  mistake: 'Possible mistakes',
  accessibility: 'Accessibility',
}

const snippet = (s: string, n = 48) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

function textRuns(doc: PMNode, cb: (text: string, pos: number, parent: PMNode) => void) {
  doc.descendants((node, pos, parent) => {
    if (node.isText && parent && parent.type.name !== 'codeBlock' && !node.marks.some((m) => m.type.name === 'code')) cb(node.text || '', pos, parent)
  })
}

export function checkDocument(doc: PMNode): Issue[] {
  const issues: Issue[] = []
  let n = 0
  const add = (i: Omit<Issue, 'id'>) => issues.push({ ...i, id: `${i.kind}-${i.from}-${n++}` })

  // --- Spacing inside text
  textRuns(doc, (text, pos) => {
    for (const m of text.matchAll(/(?<=\S) {2,}(?=\S)/g)) {
      const from = pos + m.index!
      add({ kind: 'spacing', title: 'Double space', detail: `“${snippet(text.slice(Math.max(0, m.index! - 16), m.index! + m[0].length + 16).trim())}”`, from, to: from + m[0].length, fixLabel: 'Use one space', fix: (tr) => { tr.insertText(' ', from, from + m[0].length) } })
    }
    for (const m of text.matchAll(/(?<=\w) +([,.;:!?])(?=\s|$)/g)) {
      const from = pos + m.index!
      add({ kind: 'spacing', title: 'Space before punctuation', detail: `“${snippet(text.slice(Math.max(0, m.index! - 16), m.index! + m[0].length + 4).trim())}”`, from, to: from + m[0].length, fixLabel: 'Remove the space', fix: (tr) => { tr.insertText(m[1], from, from + m[0].length) } })
    }
    for (const m of text.matchAll(/\b(\w{2,})\s+\1\b/gi)) {
      if (m[1].toLowerCase() !== m[0].split(/\s+/)[1].toLowerCase()) continue
      if (/^(had|that|is|very|so|bye|ha|no|yes)$/i.test(m[1])) continue
      const from = pos + m.index!
      add({ kind: 'mistake', title: 'Repeated word', detail: `“${m[0]}”`, from, to: from + m[0].length, fixLabel: `Keep one “${m[1]}”`, fix: (tr) => { tr.insertText(m[1], from, from + m[0].length) } })
    }
  })

  // --- Paragraph-level checks
  let prevLevel = 0
  let emptyRun: { from: number; to: number; count: number } | null = null
  const flushEmpty = () => {
    if (emptyRun && emptyRun.count >= 2) {
      const { from, to, count } = emptyRun
      add({ kind: 'spacing', title: `${count} empty paragraphs in a row`, detail: 'Use “Space before” or a page break instead of blank lines.', from, to, fixLabel: 'Keep one', fix: (tr) => {
        // Delete all but the first empty paragraph.
        const first = tr.doc.nodeAt(from)
        if (first) tr.delete(from + first.nodeSize, to)
      } })
    }
    emptyRun = null
  }
  const fontCount = new Map<string, number>()
  const fontRuns: { font: string; from: number; to: number }[] = []

  doc.forEach((node, offset) => {
    const pos = offset
    const end = pos + node.nodeSize
    const isEmptyPara = node.type.name === 'paragraph' && node.content.size === 0
    if (isEmptyPara) {
      if (emptyRun && emptyRun.to === pos) { emptyRun.to = end; emptyRun.count++ } else { flushEmpty(); emptyRun = { from: pos, to: end, count: 1 } }
    } else flushEmpty()

    if (node.type.name === 'heading') {
      const level = Number(node.attrs.level) || 1
      if (!node.textContent.trim()) {
        add({ kind: 'structure', title: 'Empty heading', detail: 'An empty heading shows up as a blank line in the outline and the table of contents.', from: pos, to: end, fixLabel: 'Make it normal text', fix: (tr) => { tr.setNodeMarkup(pos, doc.type.schema.nodes.paragraph) } })
      } else if (prevLevel && level > prevLevel + 1) {
        const want = prevLevel + 1
        add({ kind: 'structure', title: `Heading jumps from level ${want - 1} to ${level}`, detail: `“${snippet(node.textContent)}”`, from: pos, to: end, fixLabel: `Make it Heading ${want}`, fix: (tr) => { tr.setNodeMarkup(pos, undefined, { ...node.attrs, level: want }) } })
      } else if (!prevLevel && level > 2) {
        add({ kind: 'structure', title: `First heading is level ${level}`, detail: `“${snippet(node.textContent)}”`, from: pos, to: end, fixLabel: 'Make it Heading 1', fix: (tr) => { tr.setNodeMarkup(pos, undefined, { ...node.attrs, level: 1 }) } })
      }
      if (node.textContent.trim()) prevLevel = level
    }

    // A short paragraph that is all bold and stands alone looks like a heading but isn't one.
    if (node.type.name === 'paragraph' && !node.attrs.styleId && node.childCount > 0) {
      const text = node.textContent.trim()
      let allBold = true
      let big = false
      node.forEach((c) => {
        if (!c.isText) { allBold = false; return }
        if (!c.marks.some((m) => m.type.name === 'bold')) allBold = false
        const size = c.marks.find((m) => m.type.name === 'textStyle')?.attrs.fontSize as string | undefined
        if (size && parseFloat(size) >= 14) big = true
      })
      if (text && text.length <= 80 && !/[.:;,]$/.test(text) && (allBold || big) && text.split(/\s+/).length <= 12) {
        const level = big && !allBold ? 1 : prevLevel === 1 ? 2 : prevLevel || 1
        add({ kind: 'structure', title: 'Looks like a heading, but isn’t one', detail: `“${snippet(text)}” is formatted by hand, so it won’t appear in the outline or the table of contents.`, from: pos, to: end, fixLabel: `Make it Heading ${level}`, fix: (tr) => {
          const h = doc.type.schema.nodes.heading
          tr.setNodeMarkup(pos, h, { ...node.attrs, level })
          tr.removeMark(pos + 1, end - 1, doc.type.schema.marks.bold)
          const ts = doc.type.schema.marks.textStyle
          if (ts) tr.removeMark(pos + 1, end - 1, ts)
        } })
      }
    }

    // Trailing spaces at the end of a paragraph.
    if (node.isTextblock && node.type.name !== 'codeBlock') {
      const last = node.lastChild
      if (last?.isText && /[ \t]+$/.test(last.text || '') && node.textContent.trim()) {
        const len = (last.text || '').match(/[ \t]+$/)![0].length
        const to = end - 1
        add({ kind: 'spacing', title: 'Spaces at the end of a paragraph', detail: `“${snippet(node.textContent.trim(), 36)}”`, from: to - len, to, fixLabel: 'Remove them', fix: (tr) => { tr.delete(to - len, to) } })
      }
    }
  })
  flushEmpty()

  // --- Fonts used by hand in body text
  doc.descendants((node, pos, parent) => {
    if (!node.isText || parent?.type.name === 'heading') return
    const font = node.marks.find((m) => m.type.name === 'textStyle')?.attrs.fontFamily as string | undefined
    const key = font || ''
    fontCount.set(key, (fontCount.get(key) || 0) + (node.text?.length || 0))
    if (font) fontRuns.push({ font, from: pos, to: pos + node.nodeSize })
  })
  if (fontCount.size > 2) {
    const main = [...fontCount.entries()].sort((a, b) => b[1] - a[1])[0][0]
    const odd = fontRuns.filter((r) => r.font !== main)
    const byFont = new Map<string, typeof odd>()
    odd.forEach((r) => byFont.set(r.font, [...(byFont.get(r.font) || []), r]))
    byFont.forEach((runs, font) => {
      add({ kind: 'consistency', title: `${runs.length} ${runs.length === 1 ? 'piece' : 'pieces'} of text in ${font.replace(/["']/g, '').split(',')[0]}`, detail: `Most of the document uses ${main ? main.replace(/["']/g, '').split(',')[0] : 'the body font'}. Mixed fonts usually come from pasted text.`, from: runs[0].from, to: runs[0].to, fixLabel: main ? 'Match the main font' : 'Use the body font', fix: (tr) => {
        const ts = doc.type.schema.marks.textStyle
        for (const r of [...runs].reverse()) {
          const mark = tr.doc.rangeHasMark(r.from, r.to, ts) ? tr.doc.nodeAt(r.from)?.marks.find((m) => m.type === ts) : null
          if (!mark) continue
          tr.removeMark(r.from, r.to, ts)
          const attrs = { ...mark.attrs, fontFamily: main || null }
          if (Object.values(attrs).some((v) => v != null && v !== '')) tr.addMark(r.from, r.to, ts.create(attrs))
        }
      } })
    })
  }

  // --- Cross-references and pictures
  const targets = new Set(referenceTargets(doc).map((t) => t.id))
  doc.descendants((node, pos) => {
    if (node.type.name === 'crossRef' && node.attrs.target && !targets.has(node.attrs.target)) {
      add({ kind: 'mistake', title: 'Broken cross-reference', detail: `“${node.attrs.label || 'see above'}” points to something that no longer exists.`, from: pos, to: pos + node.nodeSize, fixLabel: 'Turn it into plain text', fix: (tr) => { tr.replaceWith(pos, pos + node.nodeSize, doc.type.schema.text(node.attrs.label || 'see above')) } })
    }
    if (node.type.name === 'image' && !node.attrs.alt) {
      add({ kind: 'accessibility', title: 'Picture without alt text', detail: 'Screen readers and some exports use a short description of the picture.', from: pos, to: pos + node.nodeSize })
    }
    if (node.type.name === 'table') {
      const first = node.firstChild
      if (first && first.firstChild?.type.name !== 'tableHeader' && node.childCount > 2) {
        add({ kind: 'accessibility', title: 'Table without a header row', detail: 'A header row repeats on each page and helps screen readers.', from: pos, to: pos + node.nodeSize })
      }
    }
  })

  return issues.sort((a, b) => a.from - b.from)
}

/** Applies every fixable issue. Runs a few passes so fixes that touch the same text don't clash. */
export function fixAll(editor: Editor): number {
  let fixed = 0
  for (let pass = 0; pass < 8; pass++) {
    const list = checkDocument(editor.state.doc).filter((i) => i.fix)
    if (!list.length) break
    const tr = editor.state.tr
    let lastFrom = Infinity
    for (const i of [...list].sort((a, b) => b.from - a.from)) {
      if (i.to > lastFrom) continue
      try { i.fix!(tr); fixed++; lastFrom = i.from } catch { /* skip a fix that no longer applies */ }
    }
    if (!tr.docChanged) break
    editor.view.dispatch(tr)
  }
  return fixed
}

export function fixOne(editor: Editor, issue: Issue) {
  if (!issue.fix) return
  const tr = editor.state.tr
  issue.fix(tr)
  if (tr.docChanged) editor.view.dispatch(tr)
}
