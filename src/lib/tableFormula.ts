// Table maths: a cell can hold a formula such as SUM(ABOVE) or B2*C2. The result is kept
// up to date as you type, and the cell keeps plain text, so every export shows the number.
// Also: type a sum like 450*3= anywhere and Folio fills in the answer.
import { Extension, InputRule } from '@tiptap/react'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { Node as PMNode } from '@tiptap/pm/model'
import { TableMap } from '@tiptap/pm/tables'
import { evaluate, formatNumber, looksLikeSum, parseNumber } from './calc'

const key = new PluginKey('tableFormula')

declare module '@tiptap/react' {
  interface Commands<ReturnType> {
    tableFormula: { setCellFormula: (formula: string | null) => ReturnType }
  }
}

/** Works out every formula in one table. Returns [cellPos, text] pairs whose text should change. */
function computeTable(table: PMNode, tablePos: number): [number, string, PMNode][] {
  const map = TableMap.get(table)
  const cellAt = (col: number, row: number) => {
    if (col < 0 || row < 0 || col >= map.width || row >= map.height) return null
    const rel = map.map[row * map.width + col]
    return { rel, node: table.nodeAt(rel)! }
  }
  const values = new Map<number, number | null>()
  const value = (col: number, row: number, seen: Set<number>): number | null => {
    const c = cellAt(col, row)
    if (!c) return null
    if (values.has(c.rel)) return values.get(c.rel)!
    if (c.node.attrs.formula) {
      if (seen.has(c.rel)) return null
      seen.add(c.rel)
      const v = run(c.node.attrs.formula, col, row, seen)
      values.set(c.rel, v)
      return v
    }
    const v = parseNumber(c.node.textContent)
    values.set(c.rel, v)
    return v
  }
  const collect = (cells: [number, number][], seen: Set<number>) => cells.map(([c, r]) => value(c, r, seen)).filter((v): v is number => v != null)
  const run = (formula: string, col: number, row: number, seen: Set<number>): number | null => {
    try {
      return evaluate(formula.replace(/^=/, ''), {
        cell: (c, r) => value(c, r, seen),
        range: (c1, r1, c2, r2) => { const out: [number, number][] = []; for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) out.push([c, r]); return collect(out, seen) },
        direction: (dir) => {
          const out: [number, number][] = []
          if (dir === 'ABOVE') for (let r = row - 1; r >= 0; r--) out.push([col, r])
          if (dir === 'BELOW') for (let r = row + 1; r < map.height; r++) out.push([col, r])
          if (dir === 'LEFT') for (let c = col - 1; c >= 0; c--) out.push([c, row])
          if (dir === 'RIGHT') for (let c = col + 1; c < map.width; c++) out.push([c, row])
          // Skip the header row's text and stop nowhere else: empty and text cells count as nothing.
          return collect(out, seen)
        },
      })
    } catch { return null }
  }
  const changes: [number, string, PMNode][] = []
  for (let row = 0; row < map.height; row++) {
    for (let col = 0; col < map.width; col++) {
      const c = cellAt(col, row)!
      if (map.map[row * map.width + col] !== c.rel || !c.node.attrs.formula) continue
      if (row > 0 && map.map[(row - 1) * map.width + col] === c.rel) continue
      if (col > 0 && map.map[row * map.width + col - 1] === c.rel) continue
      const v = run(c.node.attrs.formula, col, row, new Set([c.rel]))
      // Match the look of the numbers it adds up: currency symbol, grouping and decimals.
      // Sample the numbers in the same column (or, failing that, the same row).
      const sample = (() => {
        const t: string[] = []
        const pick = (cc: number, rr: number) => { const x = cellAt(cc, rr); if (x && !x.node.attrs.formula && parseNumber(x.node.textContent) != null) t.push(x.node.textContent.trim()) }
        for (let r = 0; r < map.height; r++) if (r !== row) pick(col, r)
        if (!t.length) for (let cc = 0; cc < map.width; cc++) if (cc !== col) pick(cc, row)
        return t
      })()
      const prefix = sample.map((s) => /^[^\d\s(.-]+/.exec(s)?.[0]).find(Boolean) || ''
      const decimals = Math.max(0, ...sample.map((s) => (/\.(\d+)/.exec(s)?.[1].length) || 0))
      const grouping = sample.some((s) => /\d,\d{3}/.test(s))
      const text = v == null ? '#ERROR' : formatNumber(v, { prefix, grouping: grouping || undefined, decimals: decimals || undefined })
      if (c.node.textContent !== text) changes.push([tablePos + 1 + c.rel, text, c.node])
    }
  }
  return changes
}

export const TableFormula = Extension.create({
  name: 'tableFormula',
  addGlobalAttributes() {
    return [{
      types: ['tableCell', 'tableHeader'],
      attributes: {
        formula: {
          default: null,
          parseHTML: (el) => el.getAttribute('data-formula'),
          renderHTML: (a) => (a.formula ? { 'data-formula': a.formula, title: `Formula: ${a.formula}` } : {}),
        },
      },
    }]
  },
  addCommands() {
    return {
      setCellFormula: (formula) => ({ state, dispatch }) => {
        const $f = state.selection.$from
        for (let d = $f.depth; d > 0; d--) {
          const n = $f.node(d)
          if (n.type.name === 'tableCell' || n.type.name === 'tableHeader') {
            if (dispatch) {
              const tr = state.tr.setNodeMarkup($f.before(d), undefined, { ...n.attrs, formula: formula ? formula.replace(/^=/, '').toUpperCase() : null })
              if (!formula) tr.setMeta(key, 'clear')
              dispatch(tr)
            }
            return true
          }
        }
        return false
      },
    }
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key,
        appendTransaction(trs, _old, state) {
          if (!trs.some((t) => t.docChanged) || trs.some((t) => t.getMeta(key) === 'self')) return null
          const all: [number, string, PMNode][] = []
          state.doc.descendants((node, pos) => {
            if (node.type.name !== 'table') return true
            let has = false
            node.descendants((n) => { if (n.attrs.formula) has = true; return !has })
            if (has) all.push(...computeTable(node, pos))
            return false
          })
          if (!all.length) return null
          const tr = state.tr
          for (const [cellPos, text] of all.sort((a, b) => b[0] - a[0])) {
            const cell = tr.doc.nodeAt(cellPos)
            if (!cell) continue
            const para = cell.firstChild
            const marks = para?.firstChild?.marks
            const content = state.schema.nodes.paragraph.create(para?.type.name === 'paragraph' ? para.attrs : null, text ? state.schema.text(text, marks) : null)
            tr.replaceWith(cellPos + 1, cellPos + cell.nodeSize - 1, content)
          }
          return tr.setMeta(key, 'self').setMeta('addToHistory', true)
        },
      }),
    ]
  },
  addInputRules() {
    // "450*3=" becomes "450*3=1350".
    return [
      new InputRule({
        find: /(?:^|[^\w.,])([\d.,()\s+\-*/×÷^%]*\d[\d.,()\s+\-*/×÷^%]*)=$/,
        handler: ({ state, range, match }) => {
          const exprText = match[1].trim()
          if (!looksLikeSum(exprText)) return null
          let v: number
          try { v = evaluate(exprText) } catch { return null }
          const grouping = /\d,\d{3}/.test(exprText)
          state.tr.insertText(formatNumber(v, { grouping: grouping || undefined }), range.to, range.to)
        },
      }),
    ]
  },
})
