// Typed access to the desktop bridge (electron/preload.cjs), with browser fallbacks
// so the app also runs with `npm run dev:web` for quick UI work.

export interface OpenedFile {
  path?: string
  name: string
  ext: string
  base64?: string
  text?: string
}

export interface SaveOptions {
  path?: string | null
  format: string
  data: string
  encoding: 'utf8' | 'base64'
  suggestedName: string
  saveAs?: boolean
}

export interface RecoverySnapshot {
  savedAt: number
  name: string
  path: string | null
  doc: unknown
}

export interface VersionEntry {
  id: string
  date: string
  label: string
  named: boolean
  words: number
}

export interface ManyFile { name: string; data: string; encoding: 'utf8' | 'base64' }

export interface LibraryEntry { path: string; name: string; ext: string; size: number; mtime: number; folder: string }

interface FolioBridge {
  isDesktop: true
  platform: string
  openDialog(): Promise<OpenedFile | null>
  openPath(p: string): Promise<OpenedFile>
  pendingOpen(): Promise<OpenedFile | null>
  save(o: SaveOptions): Promise<{ path: string; name: string } | null>
  exportPdf(o: { suggestedName: string; pageSize: string | { width: number; height: number } }): Promise<{ path: string; name: string } | null>
  print(): Promise<{ ok: boolean }>
  recent(): Promise<string[]>
  reveal(p: string): Promise<void>
  saveMany(files: ManyFile[]): Promise<{ dir: string; written: number } | null>
  libraryPickFolder(): Promise<string | null>
  libraryScan(folders: string[]): Promise<LibraryEntry[]>
  libraryRead(p: string): Promise<OpenedFile>
  writeRecovery(s: RecoverySnapshot): Promise<void>
  readRecovery(): Promise<RecoverySnapshot | null>
  clearRecovery(): Promise<void>
  confirmClose(info: { dirty: boolean; name: string }): Promise<'cancel' | 'save' | 'closed'>
  setTitle(t: string): Promise<void>
  listVersions(key: string): Promise<VersionEntry[]>
  readVersion(key: string, id: string): Promise<unknown>
  saveVersion(key: string, entry: Omit<VersionEntry, 'id' | 'date'>, data: unknown): Promise<string>
  onMenu(cb: (id: string) => void): () => void
  onOpenPath(cb: (p: string) => void): () => void
  onBeforeClose(cb: () => void): () => void
  // Slide show on a second screen
  showDisplays?(): Promise<number>
  showOpen?(deck: unknown, force?: boolean): Promise<{ external: boolean } | null>
  showSend?(msg: unknown): Promise<void>
  showClose?(): Promise<void>
  showReady?(): Promise<void>
  showInput?(msg: unknown): void
  onShowMsg?(cb: (m: never) => void): () => void
  onShowInput?(cb: (m: never) => void): () => void
}

declare global {
  interface Window { folio?: FolioBridge }
}

export const desktop = window.folio
export const isMac = desktop ? desktop.platform === 'darwin' : /Mac/.test(navigator.platform)
export const modKey = isMac ? '⌘' : 'Ctrl'

const RECOVERY_KEY = 'folio-recovery'
const VERSIONS_KEY = (k: string) => `folio-versions:${k}`

function download(name: string, blob: Blob) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export function bytesToBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/** Formats that travel as base64 rather than text. */
export const BINARY = new Set(['docx', 'odt', 'pdf', 'pptx', 'ppsx', 'potx', 'pptm'])
/** Files that open in presentation mode. */
export const PRESENTATION_EXTS = new Set(['pptx', 'ppsx', 'potx', 'pptm'])

export const platform = {
  async openDialog(): Promise<OpenedFile | null> {
    if (desktop) return desktop.openDialog()
    return new Promise((resolve) => {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = '.docx,.pptx,.ppsx,.potx,.odt,.pdf,.rtf,.folio,.html,.htm,.md,.markdown,.txt'
      input.onchange = async () => {
        const f = input.files?.[0]
        if (!f) return resolve(null)
        const ext = f.name.split('.').pop()!.toLowerCase()
        if (BINARY.has(ext)) resolve({ name: f.name, ext, base64: bytesToBase64(new Uint8Array(await f.arrayBuffer())) })
        else resolve({ name: f.name, ext, text: await f.text() })
      }
      input.click()
    })
  },

  async save(o: SaveOptions) {
    if (desktop) return desktop.save(o)
    const bytes = o.encoding === 'base64' ? base64ToBytes(o.data) : new TextEncoder().encode(o.data)
    download(o.suggestedName, new Blob([bytes as BlobPart]))
    return { path: '', name: o.suggestedName }
  },

  /** Saves several files at once: into one chosen folder on desktop, as downloads in a browser. */
  async saveMany(files: ManyFile[]) {
    if (desktop) return desktop.saveMany(files)
    for (const f of files) {
      const bytes = f.encoding === 'base64' ? base64ToBytes(f.data) : new TextEncoder().encode(f.data)
      download(f.name, new Blob([bytes as BlobPart]))
      await new Promise((r) => setTimeout(r, 250)) // browsers drop rapid-fire downloads
    }
    return { dir: '', written: files.length }
  },

  async exportPdf(suggestedName: string, pageSize: string | { width: number; height: number }) {
    if (desktop) return desktop.exportPdf({ suggestedName, pageSize })
    window.print() // browser: the print dialog offers "Save as PDF"
    return null
  },

  async print() {
    if (desktop) return desktop.print()
    window.print()
    return { ok: true }
  },

  async writeRecovery(s: RecoverySnapshot) {
    if (desktop) return desktop.writeRecovery(s)
    localStorage.setItem(RECOVERY_KEY, JSON.stringify(s))
  },
  async readRecovery(): Promise<RecoverySnapshot | null> {
    if (desktop) return desktop.readRecovery()
    try { return JSON.parse(localStorage.getItem(RECOVERY_KEY) || 'null') } catch { return null }
  },
  async listVersions(key: string): Promise<VersionEntry[]> {
    if (desktop) return desktop.listVersions(key)
    return JSON.parse(localStorage.getItem(VERSIONS_KEY(key)) || '[]').map(({ data: _d, ...v }: VersionEntry & { data: unknown }) => v)
  },
  async readVersion(key: string, id: string): Promise<unknown> {
    if (desktop) return desktop.readVersion(key, id)
    const list = JSON.parse(localStorage.getItem(VERSIONS_KEY(key)) || '[]') as (VersionEntry & { data: unknown })[]
    return list.find((v) => v.id === id)?.data ?? null
  },
  async saveVersion(key: string, entry: Omit<VersionEntry, 'id' | 'date'>, data: unknown) {
    if (desktop) return desktop.saveVersion(key, entry, data)
    // Browser mode keeps only a few versions; localStorage is small.
    const list = JSON.parse(localStorage.getItem(VERSIONS_KEY(key)) || '[]')
    const id = `v${Date.now()}`
    list.unshift({ ...entry, id, date: new Date().toISOString(), data })
    try { localStorage.setItem(VERSIONS_KEY(key), JSON.stringify(list.slice(0, 10))) } catch { /* storage full */ }
    return id
  },
  async clearRecovery() {
    if (desktop) return desktop.clearRecovery()
    localStorage.removeItem(RECOVERY_KEY)
  },
}
