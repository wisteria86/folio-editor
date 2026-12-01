// Fill-in fields and mail merge.
// A field is an inline atom ({{name}}). Literal "{{name}}" text counts too, so
// documents that went through Word or plain text still merge.
import { Node, InputRule } from '@tiptap/core'
import type { JSONContent } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    mergeField: { insertField: (name: string) => ReturnType }
  }
}

export const FIELD_RE = /\{\{\s*([^{}\n]{1,60}?)\s*\}\}/g

export const MergeField = Node.create({
  name: 'mergeField',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return { name: { default: '', parseHTML: (el) => el.getAttribute('data-field') || '' } }
  },
  parseHTML: () => [{ tag: 'span[data-field]' }],
  renderHTML: ({ node }) => ['span', { 'data-field': node.attrs.name, class: 'merge-field', title: `Field: ${node.attrs.name}` }, `«${node.attrs.name}»`],
  renderText: ({ node }) => `{{${node.attrs.name}}}`,
  addCommands() {
    return { insertField: (name) => ({ commands }) => commands.insertContent({ type: 'mergeField', attrs: { name: name.trim() } }) }
  },
  addInputRules() {
    return [new InputRule({
      find: /\{\{([^{}\n]{1,60})\}\}$/,
      handler: ({ state, range, match }) => {
        const name = match[1].trim()
        if (!name) return null
        const marks = state.doc.resolve(range.from).marks()
        state.tr.replaceWith(range.from, range.to, this.type.create({ name }, null, marks))
      },
    })]
  },
})

/** Field names in document order, without repeats. */
export function fieldsIn(doc: PMNode | JSONContent): string[] {
  const seen = new Set<string>()
  const add = (n: string) => { const k = n.trim(); if (k) seen.add(k) }
  const walk = (n: JSONContent) => {
    if (n.type === 'mergeField') add(n.attrs?.name || '')
    else if (n.type === 'text' && n.text) for (const m of n.text.matchAll(FIELD_RE)) add(m[1])
    n.content?.forEach(walk)
  }
  walk('toJSON' in doc && typeof doc.toJSON === 'function' ? (doc as PMNode).toJSON() : (doc as JSONContent))
  return [...seen]
}

const norm = (s: string) => s.trim().toLowerCase().replace(/[\s_-]+/g, ' ')

/** Looks a field up in a record, ignoring case, spaces and underscores. */
export function lookup(record: Record<string, string>, name: string): string | undefined {
  if (name in record) return record[name]
  const want = norm(name)
  for (const k of Object.keys(record)) if (norm(k) === want) return record[k]
  return undefined
}

/** A copy of the document with every field replaced by the record's value. Missing values stay as fields when keepMissing. */
export function fillJSON(doc: JSONContent, record: Record<string, string>, keepMissing = false): JSONContent {
  const val = (name: string) => lookup(record, name) ?? (keepMissing ? `{{${name.trim()}}}` : '')
  const walk = (n: JSONContent): JSONContent[] => {
    if (n.type === 'mergeField') {
      if (keepMissing && lookup(record, n.attrs?.name || '') === undefined) return [n]
      const text = val(n.attrs?.name || '')
      return text ? [{ type: 'text', text, ...(n.marks ? { marks: n.marks } : {}) }] : []
    }
    if (n.type === 'text' && n.text && n.text.includes('{{')) {
      const text = n.text.replace(FIELD_RE, (_m, name: string) => val(name))
      return text ? [{ ...n, text }] : []
    }
    if (!n.content) return [n]
    return [{ ...n, content: n.content.flatMap(walk) }]
  }
  return walk(doc)[0]
}

/** Turns field nodes into "{{name}}" text, for formats that have no field type. */
export function fieldsToText(doc: JSONContent): JSONContent {
  const walk = (n: JSONContent): JSONContent => {
    if (n.type === 'mergeField') return { type: 'text', text: `{{${n.attrs?.name || ''}}}`, ...(n.marks ? { marks: n.marks } : {}) }
    return n.content ? { ...n, content: n.content.map(walk) } : n
  }
  return walk(doc)
}

/** All records merged into one document, each starting on a new page. */
export function combineJSON(doc: JSONContent, records: Record<string, string>[]): JSONContent {
  const content: JSONContent[] = []
  records.forEach((r, i) => {
    if (i > 0) content.push({ type: 'pageBreak' })
    content.push(...(fillJSON(doc, r).content || []))
  })
  return { type: 'doc', content }
}

// ---- Data ----

export interface Table { headers: string[]; rows: Record<string, string>[] }

/** Parses CSV, semicolon- or tab-separated text (what Excel and Sheets put on the clipboard). */
export function parseTable(src: string): Table {
  const text = src.replace(/^﻿/, '').replace(/\r\n?/g, '\n').replace(/\n+$/, '')
  if (!text.trim()) return { headers: [], rows: [] }
  const first = text.split('\n')[0]
  const count = (ch: string) => first.split(ch).length - 1
  const delim = [['\t', count('\t')], [';', count(';')], [',', count(',')]].sort((a, b) => (b[1] as number) - (a[1] as number))[0]
  const d = (delim[1] as number) > 0 ? (delim[0] as string) : ','
  const out: string[][] = []
  let row: string[] = []
  let cell = ''
  let q = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++ } else q = false }
      else cell += ch
    } else if (ch === '"' && cell === '') q = true
    else if (ch === d) { row.push(cell); cell = '' }
    else if (ch === '\n') { row.push(cell); out.push(row); row = []; cell = '' }
    else cell += ch
  }
  row.push(cell)
  out.push(row)
  const headers = (out.shift() || []).map((h, i) => h.trim() || `Column ${i + 1}`)
  const rows = out
    .filter((r) => r.some((c) => c.trim()))
    .map((r) => Object.fromEntries(headers.map((h, i) => [h, (r[i] ?? '').trim()])))
  return { headers, rows }
}

/** A file name from a pattern like "Letter - {{Name}}", safe for Windows. */
export function fileNameFor(pattern: string, record: Record<string, string>, index: number) {
  const name = pattern.replace(FIELD_RE, (_m, f: string) => lookup(record, f) ?? '').replace(/#/g, String(index + 1))
  return name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120) || `Document ${index + 1}`
}
