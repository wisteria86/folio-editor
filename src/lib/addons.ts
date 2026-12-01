// Add-ons: your own tools, kept on this computer. Three kinds:
//   format  - one button that applies a set of formatting (a "quick format")
//   snippet - inserts a piece of text or HTML (a signature, a boilerplate clause)
//   script  - a small JavaScript program that gets an `api` object to work with the document
// Add-ons appear on the ribbon's Add-ons tab and in the command palette, can have a
// keyboard shortcut, and can be shared as .folio-addon files.
import type { Editor } from '@tiptap/react'

export interface QuickFormat {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strike?: boolean
  color?: string
  highlight?: string
  font?: string
  size?: string // e.g. "14pt"
  smallCaps?: boolean
  allCaps?: boolean
  letterSpacing?: number
  styleId?: string
  clearFirst?: boolean
}

export interface Addon {
  id: string
  name: string
  kind: 'format' | 'snippet' | 'script'
  icon?: string
  description?: string
  shortcut?: string // "Ctrl+Alt+1"
  enabled: boolean
  format?: QuickFormat
  html?: string
  code?: string
}

export interface AddonApi {
  editor: Editor
  /** the selected text, or '' */
  selection(): string
  /** replace the selection (or insert at the cursor) with plain text */
  replaceSelection(text: string): void
  insertText(text: string): void
  insertHTML(html: string): void
  getText(): string
  getHTML(): string
  setHTML(html: string): void
  /** a short message at the bottom of the window */
  toast(message: string): void
  /** ask a question; resolves to the answer, or null when cancelled */
  ask(question: string, initial?: string): Promise<string | null>
  /** show a longer result in a dialog */
  show(title: string, text: string): void
}

const KEY = 'folio-addons'

export const SAMPLE_ADDONS: Addon[] = [
  {
    id: 'sample-important', name: 'Important', kind: 'format', icon: '❗', enabled: true, shortcut: 'Ctrl+Alt+1',
    description: 'Bold red text on a pale yellow highlight.',
    format: { bold: true, color: '#c00000', highlight: '#fff2cc' },
  },
  {
    id: 'sample-legal', name: 'Legal term', kind: 'format', icon: '§', enabled: true,
    description: 'Small caps with a little extra letter spacing.',
    format: { smallCaps: true, letterSpacing: 0.5, bold: true },
  },
  {
    id: 'sample-signoff', name: 'Sign-off', kind: 'snippet', icon: '✍', enabled: true,
    description: 'A closing for letters. Edit it to add your name.',
    html: '<p>Kind regards,</p><p></p><p><strong>Your Name</strong><br>Your title</p>',
  },
  {
    id: 'sample-date', name: 'Long date', kind: 'script', icon: '📅', enabled: true, shortcut: 'Ctrl+Alt+D',
    description: 'Inserts today\'s date, written out in full.',
    code: "api.insertText(new Date().toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }))",
  },
  {
    id: 'sample-sort', name: 'Sort lines', kind: 'script', icon: '⇅', enabled: true,
    description: 'Sorts the selected lines (paragraphs) A to Z.',
    code: [
      "const { state } = api.editor",
      "const { from, to } = state.selection",
      "const lines = []",
      "state.doc.nodesBetween(from, to, (n) => { if (n.type.name === 'paragraph') { lines.push(n.textContent); return false } })",
      "if (lines.length < 2) { api.toast('Select two or more paragraphs to sort.'); return }",
      "lines.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))",
      "const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;')",
      "api.insertHTML(lines.map((l) => '<p>' + esc(l) + '</p>').join(''))",
    ].join('\n'),
  },
  {
    id: 'sample-freq', name: 'Word frequency', kind: 'script', icon: '📊', enabled: true,
    description: 'Lists the words you use most.',
    code: [
      "const stop = new Set('the a an and or of to in is it that for on with as was be by this are at from'.split(' '))",
      "const counts = {}",
      "for (const w of api.getText().toLowerCase().match(/[\\p{L}']+/gu) || []) if (!stop.has(w) && w.length > 2) counts[w] = (counts[w] || 0) + 1",
      "const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 25)",
      "api.show('Most used words', top.map(([w, n]) => n + '  ' + w).join('\\n') || 'No words yet.')",
    ].join('\n'),
  },
  {
    id: 'sample-replace', name: 'Smart quotes', kind: 'script', icon: '❝', enabled: true,
    description: 'Turns straight quotes into curly ones across the document.',
    code: [
      "let n = 0",
      "const tr = api.editor.state.tr",
      "api.editor.state.doc.descendants((node, pos) => {",
      "  if (!node.isText) return",
      "  const t = node.text.replace(/(^|[\\s(\\[{\\u2014])\"/g, '$1\\u201c').replace(/\"/g, '\\u201d').replace(/(^|[\\s(\\[{\\u2014])'/g, '$1\\u2018').replace(/'/g, '\\u2019')",
      "  if (t !== node.text) { tr.insertText(t, tr.mapping.map(pos), tr.mapping.map(pos + node.nodeSize)); n++ }",
      "})",
      "api.editor.view.dispatch(tr)",
      "api.toast(n ? 'Curled the quotes in ' + n + ' places.' : 'No straight quotes found.')",
    ].join('\n'),
  },
]

export function loadAddons(): Addon[] {
  const raw = localStorage.getItem(KEY)
  if (raw == null) return SAMPLE_ADDONS
  try { return JSON.parse(raw) as Addon[] } catch { return SAMPLE_ADDONS }
}
export function saveAddons(list: Addon[]) {
  localStorage.setItem(KEY, JSON.stringify(list))
}
export const newAddonId = () => `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

/** A shareable file holding one or more add-ons. */
export function addonFile(list: Addon[]): string {
  return JSON.stringify({ format: 'folio-addon', version: 1, addons: list.map(({ enabled: _e, ...a }) => a) }, null, 2)
}
export function parseAddonFile(text: string): Addon[] {
  const f = JSON.parse(text)
  const list = Array.isArray(f) ? f : f.format === 'folio-addon' ? f.addons : f.kind ? [f] : null
  if (!Array.isArray(list)) throw new Error('This is not a Folio add-on file.')
  return list.filter((a) => a && a.name && ['format', 'snippet', 'script'].includes(a.kind)).map((a) => ({ ...a, id: newAddonId(), enabled: true }))
}

/** Does a keyboard event match a shortcut such as "Ctrl+Alt+1"? */
export function matchesShortcut(e: KeyboardEvent, shortcut?: string) {
  if (!shortcut) return false
  const parts = shortcut.toLowerCase().split('+').map((p) => p.trim())
  const key = parts.pop()
  const want = { ctrl: parts.includes('ctrl') || parts.includes('cmd') || parts.includes('mod'), alt: parts.includes('alt') || parts.includes('option'), shift: parts.includes('shift') }
  if ((e.ctrlKey || e.metaKey) !== want.ctrl || e.altKey !== want.alt || e.shiftKey !== want.shift) return false
  const pressed = e.code.startsWith('Key') ? e.code.slice(3).toLowerCase() : e.code.startsWith('Digit') ? e.code.slice(5) : e.key.toLowerCase()
  return pressed === key
}

export function applyQuickFormat(editor: Editor, f: QuickFormat) {
  let c = editor.chain().focus()
  if (f.clearFirst) c = c.unsetAllMarks()
  if (f.bold) c = c.setBold()
  if (f.italic) c = c.setItalic()
  if (f.underline) c = c.setUnderline()
  if (f.strike) c = c.setStrike()
  if (f.color) c = c.setColor(f.color)
  if (f.highlight) c = c.setHighlight({ color: f.highlight })
  if (f.font) c = c.setFontFamily(f.font)
  if (f.size) c = c.setFontSize(f.size)
  if (f.smallCaps) c = c.setTextAttr('smallCaps', 'true')
  if (f.allCaps) c = c.setTextAttr('allCaps', 'true')
  if (f.letterSpacing) c = c.setTextAttr('letterSpacing', f.letterSpacing)
  if (f.styleId) c = c.setParagraphFormat({ styleId: f.styleId })
  c.run()
}

export async function runAddon(a: Addon, api: AddonApi) {
  if (a.kind === 'format' && a.format) applyQuickFormat(api.editor, a.format)
  else if (a.kind === 'snippet' && a.html != null) api.editor.chain().focus().insertContent(a.html).run()
  else if (a.kind === 'script' && a.code) {
    // The user's own code, run with the document api. Async code (await) is allowed.
    const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (...args: string[]) => (api: AddonApi) => Promise<unknown>
    const fn = new AsyncFunction('api', a.code)
    await fn(api)
  }
}

export function makeApi(editor: Editor, ui: { toast: (m: string) => void; ask: AddonApi['ask']; show: AddonApi['show'] }): AddonApi {
  return {
    editor,
    selection: () => { const { from, to } = editor.state.selection; return editor.state.doc.textBetween(from, to, '\n') },
    replaceSelection: (text) => { editor.chain().focus().insertContent({ type: 'text', text }).run() },
    insertText: (text) => { editor.chain().focus().insertContent({ type: 'text', text }).run() },
    insertHTML: (html) => { editor.chain().focus().insertContent(html).run() },
    getText: () => editor.getText({ blockSeparator: '\n\n' }),
    getHTML: () => editor.getHTML(),
    setHTML: (html) => { editor.chain().focus().setContent(html).run() },
    ...ui,
  }
}
