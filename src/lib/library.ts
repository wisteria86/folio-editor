// The library: every document in the folders you chose, plus recent files, with
// full-text search. Text is extracted once per file version and cached in IndexedDB.
import JSZip from 'jszip'
import type { JSONContent } from '@tiptap/core'
import { desktop, base64ToBytes, type LibraryEntry, type OpenedFile } from './platform'
import { importRtf } from './rtfImport'

export type { LibraryEntry }

const DB = 'folio-library'
const FOLDERS_KEY = 'folio-library-folders'
const PINS_KEY = 'folio-library-pins'

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('text') // path -> { mtime, text }
      req.result.createObjectStore('docs') // browser only: id -> { name, mtime, json, text }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db()
  return new Promise((resolve, reject) => {
    const r = fn(d.transaction(store, mode).objectStore(store))
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

export const folders = {
  list: (): string[] => { try { return JSON.parse(localStorage.getItem(FOLDERS_KEY) || '[]') } catch { return [] } },
  save: (l: string[]) => localStorage.setItem(FOLDERS_KEY, JSON.stringify(l)),
}
export const pins = {
  list: (): string[] => { try { return JSON.parse(localStorage.getItem(PINS_KEY) || '[]') } catch { return [] } },
  toggle(p: string) { const l = pins.list(); const next = l.includes(p) ? l.filter((x) => x !== p) : [p, ...l]; localStorage.setItem(PINS_KEY, JSON.stringify(next)); return next },
}

// ---- Text extraction ----

const decode = (s: string) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(+n)).replace(/&#x([\da-f]+);/gi, (_m, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&amp;/g, '&')

const stripXml = (xml: string, paraEnd: RegExp, tab?: RegExp) => decode(
  xml.replace(tab || /$^/, '\t').replace(paraEnd, '\n').replace(/<[^>]+>/g, ''),
).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()

const htmlText = (html: string) => {
  const d = new DOMParser().parseFromString(html, 'text/html')
  d.querySelectorAll('script,style').forEach((e) => e.remove())
  d.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,tr,div,br').forEach((e) => e.append('\n'))
  return (d.body.textContent || '').replace(/\n{3,}/g, '\n\n').trim()
}

export function jsonText(n: JSONContent): string {
  if (n.type === 'text') return n.text || ''
  if (n.type === 'mergeField') return `{{${n.attrs?.name || ''}}}`
  const inner = (n.content || []).map(jsonText).join('')
  return /paragraph|heading|listItem|tableRow|codeBlock|blockquote/.test(n.type || '') ? inner + '\n' : inner
}

export async function extractText(f: OpenedFile): Promise<string> {
  try {
    if (f.ext === 'docx') {
      const zip = await JSZip.loadAsync(base64ToBytes(f.base64!))
      const parts = Object.keys(zip.files).filter((k) => /^word\/(document|footnotes|endnotes|header\d*|footer\d*)\.xml$/.test(k)).sort((a) => (a === 'word/document.xml' ? -1 : 1))
      const xml = await Promise.all(parts.map((k) => zip.file(k)!.async('string')))
      return xml.map((x) => stripXml(x, /<\/w:p>/g, /<w:tab\/>/g)).join('\n')
    }
    if (f.ext === 'pptx' || f.ext === 'ppsx' || f.ext === 'potx' || f.ext === 'pptm') {
      const zip = await JSZip.loadAsync(base64ToBytes(f.base64!))
      const num = (k: string) => +(k.match(/(\d+)\.xml$/)?.[1] || 0)
      const parts = Object.keys(zip.files).filter((k) => /^ppt\/(slides\/slide|notesSlides\/notesSlide)\d+\.xml$/.test(k)).sort((a, b) => (a.includes('notes') ? 1 : 0) - (b.includes('notes') ? 1 : 0) || num(a) - num(b))
      const xml = await Promise.all(parts.map((k) => zip.file(k)!.async('string')))
      return xml.map((x) => stripXml(x, /<\/a:p>/g, /<a:tab\/>/g)).join('\n')
    }
    if (f.ext === 'odt') {
      const zip = await JSZip.loadAsync(base64ToBytes(f.base64!))
      const xml = await zip.file('content.xml')?.async('string')
      return xml ? stripXml(xml, /<\/text:(p|h)>/g, /<text:tab\/>/g) : ''
    }
    if (f.ext === 'pdf') {
      const pdfjs = await import('pdfjs-dist')
      await import('./pdfImport') // sets up the worker
      const pdf = await pdfjs.getDocument({ data: base64ToBytes(f.base64!), verbosity: 0 }).promise
      const out: string[] = []
      for (let p = 1; p <= Math.min(pdf.numPages, 80); p++) {
        const tc = await (await pdf.getPage(p)).getTextContent()
        out.push(tc.items.map((t) => ('str' in t ? t.str + (t.hasEOL ? '\n' : '') : '')).join(''))
      }
      void pdf.destroy()
      return out.join('\n')
    }
    const text = f.text || ''
    if (f.ext === 'rtf') return htmlText(importRtf(text).html)
    if (f.ext === 'folio') { const j = JSON.parse(text); return jsonText(j.content || j.doc || j) }
    if (f.ext === 'html' || f.ext === 'htm') return htmlText(text)
    return text
  } catch {
    return ''
  }
}

/** Cached text for a file, read and extracted only when it changed. */
export async function textFor(e: LibraryEntry): Promise<string> {
  const cached = await tx<{ mtime: number; text: string } | undefined>('text', 'readonly', (s) => s.get(e.path)).catch(() => undefined)
  if (cached && cached.mtime === e.mtime) return cached.text
  if (!desktop) return cached?.text || ''
  const f = await desktop.libraryRead(e.path)
  const text = (await extractText(f)).slice(0, 400_000)
  await tx('text', 'readwrite', (s) => s.put({ mtime: e.mtime, text }, e.path)).catch(() => {})
  return text
}

// ---- Browser mode: documents live in IndexedDB ----

export interface StoredDoc { name: string; mtime: number; json: JSONContent; text: string; page?: unknown; styles?: unknown }

export async function rememberDoc(id: string, d: StoredDoc) {
  if (desktop) return
  await tx('docs', 'readwrite', (s) => s.put(d, id)).catch(() => {})
  await tx('text', 'readwrite', (s) => s.put({ mtime: d.mtime, text: d.text }, `browser:${id}`)).catch(() => {})
}

export async function storedDoc(id: string) {
  return tx<StoredDoc | undefined>('docs', 'readonly', (s) => s.get(id))
}

export async function forgetDoc(id: string) {
  await tx('docs', 'readwrite', (s) => s.delete(id)).catch(() => {})
}

async function browserEntries(): Promise<LibraryEntry[]> {
  const d = await db()
  return new Promise((resolve) => {
    const out: LibraryEntry[] = []
    const req = d.transaction('docs').objectStore('docs').openCursor()
    req.onsuccess = () => {
      const c = req.result
      if (!c) return resolve(out)
      const v = c.value as StoredDoc
      out.push({ path: `browser:${c.key}`, name: v.name, ext: 'folio', size: v.text.length, mtime: v.mtime, folder: 'This browser' })
      c.continue()
    }
    req.onerror = () => resolve(out)
  })
}

export async function scan(): Promise<LibraryEntry[]> {
  const list = desktop ? await desktop.libraryScan(folders.list()) : await browserEntries()
  return list.sort((a, b) => b.mtime - a.mtime)
}

// ---- Search ----

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export interface Hit { entry: LibraryEntry; score: number; count: number; snippet: { before: string; match: string; after: string } | null }

/** Every word must appear (in the name or the text). Quoted phrases match exactly. */
export function search(q: string, entries: LibraryEntry[], texts: Map<string, string>): Hit[] {
  const terms = [...q.matchAll(/"([^"]+)"|(\S+)/g)].map((m) => fold(m[1] || m[2])).filter(Boolean)
  if (!terms.length) return []
  const hits: Hit[] = []
  for (const entry of entries) {
    const name = fold(entry.name)
    const raw = texts.get(entry.path) || ''
    const text = fold(raw)
    if (!terms.every((t) => name.includes(t) || text.includes(t))) continue
    let count = 0
    for (const t of terms) { let i = text.indexOf(t); while (i >= 0 && count < 999) { count++; i = text.indexOf(t, i + t.length) } }
    const score = terms.filter((t) => name.includes(t)).length * 50 + Math.min(count, 40) + entry.mtime / 1e13
    let snippet: Hit['snippet'] = null
    const first = Math.min(...terms.map((t) => text.indexOf(t)).filter((i) => i >= 0))
    if (Number.isFinite(first)) {
      const t = terms.find((x) => text.indexOf(x) === first)!
      // fold() keeps lengths for most text; fall back gracefully when it doesn't.
      const start = Math.max(0, first - 70)
      const flat = (s: string) => s.replace(/\s+/g, ' ')
      snippet = {
        before: start > 0 ? '…' + flat(raw.slice(start, first)).replace(/^\S*\s/, '') : flat(raw.slice(0, first)),
        match: raw.slice(first, first + t.length),
        after: flat(raw.slice(first + t.length, first + t.length + 110)) + '…',
      }
    }
    hits.push({ entry, score, count, snippet })
  }
  return hits.sort((a, b) => b.score - a.score)
}

export function when(ms: number) {
  const d = new Date(ms)
  const days = Math.floor((Date.now() - ms) / 864e5)
  if (days < 1 && new Date().getDate() === d.getDate()) return `Today, ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
  if (days < 2) return 'Yesterday'
  if (days < 7) return d.toLocaleDateString([], { weekday: 'long' })
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })
}

export const sizeLabel = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`)

// Test hook, like __folioNormalize.
;(window as unknown as { __folioExtract: typeof extractText }).__folioExtract = extractText
