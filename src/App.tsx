import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react'
import { buildExtensions } from './lib/extensions'
import { COMMANDS, type AppActions, type ExportFormat } from './lib/commands'
import { platform, desktop, base64ToBytes, modKey, type OpenedFile } from './lib/platform'
import { DEFAULT_PAGE, MM_TO_PX, pageDims, type PageSetup } from './lib/page'
import { importDocx } from './lib/docxImport'
import { exportDocx } from './lib/docxExport'
import { cleanHtml, fromFolio, markdownToHtml, textToHtml, toFolio, toHtmlPage, toMarkdown, toPlainText } from './lib/formats'
import { WELCOME_HTML } from './lib/welcome'
import { CommandPalette } from './components/CommandPalette'
import { SlashMenu, type SlashHandle, type SlashState } from './components/SlashMenu'
import { BubbleToolbar } from './components/BubbleToolbar'
import { Outline } from './components/Outline'
import { Inspector } from './components/Inspector'
import { FindBar } from './components/FindBar'

interface DocMeta { name: string; path: string | null; format: 'folio' | 'docx' | null }
interface Toast { id: number; text: string; kind?: 'error' | 'ok' }

const baseName = (name: string) => name.replace(/\.[^.]+$/, '')
const SAVEABLE = new Set(['folio', 'docx'])

export default function App() {
  const [meta, setMeta] = useState<DocMeta>({ name: 'Untitled', path: null, format: null })
  const [dirty, setDirty] = useState(false)
  const [page, setPage] = useState<PageSetup>(DEFAULT_PAGE)
  const [zoom, setZoom] = useState(1)
  const [focus, setFocus] = useState(false)
  const [theme, setTheme] = useState<'light' | 'dark'>(() => (localStorage.getItem('folio-theme') as 'dark') || 'light')
  const [showOutline, setShowOutline] = useState(true)
  const [showInspector, setShowInspector] = useState(true)
  const [palette, setPalette] = useState(false)
  const [find, setFind] = useState(false)
  const [slash, setSlash] = useState<SlashState | null>(null)
  const [warnings, setWarnings] = useState<string[] | null>(null)
  const [recovery, setRecovery] = useState<{ savedAt: number; name: string; doc: unknown } | null>(null)
  const [linkOpen, setLinkOpen] = useState<string | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [pasteKeeps, setPasteKeeps] = useState(false)
  const [pageCount, setPageCount] = useState(1)
  const slashRef = useRef<SlashHandle>(null)
  const slashOpen = useRef(false)
  const pageRef = useRef<HTMLDivElement>(null)
  const loading = useRef(false)
  const openFileRef = useRef<((f: File) => Promise<void>) | null>(null)

  const toast = useCallback((text: string, kind?: Toast['kind']) => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t, { id, text, kind }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 3500)
  }, [])

  const editor = useEditor({
    extensions: useMemo(buildExtensions, []),
    content: WELCOME_HTML,
    autofocus: 'end',
    editorProps: {
      attributes: { class: 'doc', spellcheck: 'true', 'aria-label': 'Document' },
      handleKeyDown: (_view, event) => (slashOpen.current && slashRef.current ? slashRef.current.onKey(event) : false),
      handleDrop: (view, event) => {
        const files = Array.from(event.dataTransfer?.files || [])
        if (!files.length) return false
        const imgs = files.filter((f) => f.type.startsWith('image/'))
        const docs = files.filter((f) => /\.(docx|folio|md|markdown|txt|html?)$/i.test(f.name))
        if (docs.length) { event.preventDefault(); void openFileRef.current?.(docs[0]); return true }
        if (!imgs.length) return false
        event.preventDefault()
        const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
        imgs.forEach((f) => readAsDataUrl(f).then((src) => editorRef.current?.chain().focus().insertContentAt(pos ?? view.state.selection.from, { type: 'image', attrs: { src } }).run()))
        return true
      },
      handlePaste: (_view, event) => {
        const imgs = Array.from(event.clipboardData?.files || []).filter((f) => f.type.startsWith('image/'))
        if (!imgs.length) return false
        imgs.forEach((f) => readAsDataUrl(f).then((src) => editorRef.current?.chain().focus().setImage({ src }).run()))
        return true
      },
    },
    onUpdate: () => { if (!loading.current) setDirty(true) },
  })
  const editorRef = useRef<Editor | null>(editor)
  editorRef.current = editor

  // ---- Slash menu detection ----
  useEffect(() => {
    if (!editor) return
    const check = () => {
      const { selection } = editor.state
      const $from = selection.$from
      if (!selection.empty || $from.parent.type.name !== 'paragraph') { setSlash((p) => (p ? null : p)); return }
      const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '￼')
      const m = /^\/([\w ]{0,20})$/.exec(before)
      if (!m) { setSlash((p) => (p ? null : p)); return }
      const c = editor.view.coordsAtPos(selection.from)
      const next = { query: m[1], from: selection.from - before.length, to: selection.from, x: c.left, y: c.bottom + 6 }
      // Only update when something changed: menus dispatch their own transactions on re-render.
      setSlash((prev) => prev && prev.query === next.query && prev.from === next.from && prev.to === next.to && prev.x === next.x && prev.y === next.y ? prev : next)
    }
    editor.on('transaction', check)
    return () => { editor.off('transaction', check) }
  }, [editor])
  slashOpen.current = !!slash

  // ---- Page count (approximate: content height over usable page height) ----
  const dims = pageDims(page)
  const pagePx = { w: dims.w * MM_TO_PX, h: dims.h * MM_TO_PX, m: page.marginCm * 10 * MM_TO_PX }
  useEffect(() => {
    const el = pageRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      const breaks = el.querySelectorAll('.page-break').length
      setPageCount(Math.max(1, Math.ceil((el.scrollHeight - 1) / pagePx.h), breaks + 1))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [pagePx.h])

  // ---- Print setup follows page setup ----
  useEffect(() => {
    let style = document.getElementById('print-page') as HTMLStyleElement | null
    if (!style) { style = document.createElement('style'); style.id = 'print-page'; document.head.appendChild(style) }
    style.textContent = `@page { size: ${dims.w}mm ${dims.h}mm; margin: ${page.marginCm}cm; }`
  }, [dims.w, dims.h, page.marginCm])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('folio-theme', theme)
  }, [theme])

  useEffect(() => { editor?.commands.setPasteKeepsFormatting(pasteKeeps) }, [editor, pasteKeeps])

  useEffect(() => {
    const t = `${meta.name}${dirty ? ' •' : ''} — Folio`
    document.title = t
    desktop?.setTitle(t)
  }, [meta.name, dirty])

  // ---- Loading documents ----
  const loadContent = useCallback((content: string | object, next: DocMeta, nextPage?: Partial<PageSetup>) => {
    if (!editor) return
    loading.current = true
    editor.commands.setContent(content as string, { emitUpdate: false })
    loading.current = false
    editor.commands.focus('start')
    setPage({ ...DEFAULT_PAGE, ...nextPage })
    setMeta(next)
    setDirty(false)
    setSlash(null)
    pageRef.current?.parentElement?.scrollTo({ top: 0 })
  }, [editor])

  const loadFile = useCallback(async (f: OpenedFile) => {
    try {
      setWarnings(null)
      if (f.ext === 'docx') {
        const res = await importDocx(base64ToBytes(f.base64!))
        loadContent(res.html, { name: f.name, path: f.path || null, format: 'docx' }, res.page)
        if (res.warnings.length) setWarnings(res.warnings)
        else toast(`Opened ${f.name}`, 'ok')
      } else if (f.ext === 'folio') {
        const { content, page: p } = fromFolio(f.text!)
        loadContent(content, { name: f.name, path: f.path || null, format: 'folio' }, p)
      } else if (f.ext === 'md' || f.ext === 'markdown') {
        loadContent(markdownToHtml(f.text!), { name: baseName(f.name), path: null, format: null })
      } else if (f.ext === 'html' || f.ext === 'htm') {
        loadContent(cleanHtml(f.text!), { name: baseName(f.name), path: null, format: null })
      } else {
        loadContent(textToHtml(f.text || ''), { name: baseName(f.name), path: null, format: null })
      }
    } catch (err) {
      console.error(err)
      toast(`Couldn't open ${f.name}: ${(err as Error).message}`, 'error')
    }
  }, [loadContent, toast])

  const openBrowserFile = useCallback(async (file: File) => {
    const ext = file.name.split('.').pop()!.toLowerCase()
    const path = (file as File & { path?: string }).path
    if (desktop && path) return loadFile(await desktop.openPath(path))
    if (ext === 'docx') {
      const bytes = new Uint8Array(await file.arrayBuffer())
      let b64 = ''
      for (let i = 0; i < bytes.length; i += 0x8000) b64 += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
      return loadFile({ name: file.name, ext, base64: btoa(b64) })
    }
    return loadFile({ name: file.name, ext, text: await file.text() })
  }, [loadFile])
  openFileRef.current = openBrowserFile

  // ---- Saving and exporting ----
  const writeFormat = useCallback(async (format: ExportFormat, opts: { path?: string | null; saveAs?: boolean } = {}) => {
    if (!editor) return null
    const name = baseName(meta.name)
    try {
      if (format === 'pdf') return await platform.exportPdf(`${name}.pdf`, page.size)
      let data: string
      let encoding: 'utf8' | 'base64' = 'utf8'
      if (format === 'docx') { data = await exportDocx(editor.getJSON(), page, name); encoding = 'base64' }
      else if (format === 'folio') data = toFolio(editor.getJSON(), page)
      else if (format === 'html') data = toHtmlPage(editor.getHTML(), name, page)
      else if (format === 'md') data = toMarkdown(editor.getHTML())
      else data = toPlainText(editor.getText({ blockSeparator: '\n\n' }))
      return await platform.save({ path: opts.path, format, data, encoding, suggestedName: `${name}.${format}`, saveAs: opts.saveAs })
    } catch (err) {
      console.error(err)
      toast(`Couldn't save: ${(err as Error).message}`, 'error')
      return null
    }
  }, [editor, meta.name, page, toast])

  const save = useCallback(async (saveAs = false) => {
    const format = meta.format && SAVEABLE.has(meta.format) ? meta.format : 'docx'
    const res = await writeFormat(format, { path: saveAs ? null : meta.path, saveAs: saveAs || !meta.path })
    if (!res) return false
    setMeta({ name: res.name, path: res.path || null, format })
    setDirty(false)
    void platform.clearRecovery()
    toast(`Saved ${res.name}`, 'ok')
    return true
  }, [meta, writeFormat, toast])

  const exportAs = useCallback(async (format: ExportFormat) => {
    const res = await writeFormat(format, { saveAs: true })
    if (res) toast(`Exported ${res.name}`, 'ok')
  }, [writeFormat, toast])

  const confirmDiscard = useCallback(() => !dirty || window.confirm(`Discard unsaved changes to “${meta.name}”?`), [dirty, meta.name])

  const actions: AppActions = useMemo(() => ({
    newDoc: () => { if (confirmDiscard()) { loadContent('<p></p>', { name: 'Untitled', path: null, format: null }); setWarnings(null); void platform.clearRecovery() } },
    open: async () => { if (!confirmDiscard()) return; const f = await platform.openDialog(); if (f) await loadFile(f) },
    save: () => void save(false),
    saveAs: () => void save(true),
    exportAs: (f) => void exportAs(f),
    print: () => void platform.print(),
    toggleFocus: () => setFocus((v) => !v),
    toggleTheme: () => setTheme((t) => (t === 'dark' ? 'light' : 'dark')),
    toggleOutline: () => setShowOutline((v) => !v),
    toggleInspector: () => setShowInspector((v) => !v),
    openFind: () => setFind(true),
    insertImage: () => {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = 'image/*'
      input.onchange = () => { const f = input.files?.[0]; if (f) readAsDataUrl(f).then((src) => editor?.chain().focus().setImage({ src }).run()) }
      input.click()
    },
    insertLink: () => setLinkOpen((editor?.getAttributes('link').href as string) || ''),
    pageSetup: () => { setShowInspector(true); toast('Page settings are in the panel on the right.') },
  }), [confirmDiscard, loadContent, loadFile, save, exportAs, editor, toast])

  // ---- Keyboard shortcuts (desktop menus already own some of these) ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey
      if (!mod || !editor) return
      const key = e.key.toLowerCase()
      const menuOwned = !!desktop && (['n', 'o', 's', 'p', 'k'].includes(key) || (e.shiftKey && key === 'f'))
      if (menuOwned) return
      const run = (fn: () => void) => { e.preventDefault(); fn() }
      if (key === 'k') run(() => setPalette(true))
      else if (key === 'f' && e.shiftKey) run(actions.toggleFocus)
      else if (key === 'f') run(actions.openFind)
      else if (key === 's' && e.shiftKey) run(actions.saveAs)
      else if (key === 's') run(actions.save)
      else if (key === 'o' && e.shiftKey) run(actions.toggleOutline)
      else if (key === 'o') run(actions.open)
      else if (key === 'i' && e.shiftKey) run(actions.toggleInspector)
      else if (key === 'n' && !e.shiftKey) run(actions.newDoc)
      else if (key === 'p') run(actions.print)
      else if (key === 'l' && !e.shiftKey) run(actions.insertLink)
      else if (e.altKey && /^Digit[0-4]$/.test(e.code)) {
        const n = +e.code.slice(-1)
        run(() => n === 0 ? editor.chain().focus().setParagraph().run() : editor.chain().focus().toggleHeading({ level: n as 1 | 2 | 3 | 4 }).run())
      }
      else if (key === '\\') run(() => editor.chain().focus().unsetAllMarks().run())
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [editor, actions])

  // ---- Desktop menu, file-open requests, close confirmation ----
  useEffect(() => {
    if (!desktop) return
    const offMenu = desktop.onMenu((id) => {
      if (id === 'palette') setPalette(true)
      else if (id === 'focus') actions.toggleFocus()
      else if (id === 'theme') actions.toggleTheme()
      else if (id.startsWith('export:')) actions.exportAs(id.slice(7) as ExportFormat)
      else if (id in actions) (actions as unknown as Record<string, () => void>)[id]()
    })
    const offOpen = desktop.onOpenPath(async (p) => { if (confirmDiscard()) loadFile(await desktop!.openPath(p)) })
    const offClose = desktop.onBeforeClose(async () => {
      const r = await desktop!.confirmClose({ dirty, name: meta.name })
      if (r === 'save' && (await save(false))) await desktop!.confirmClose({ dirty: false, name: meta.name })
    })
    return () => { offMenu(); offOpen(); offClose() }
  }, [actions, confirmDiscard, loadFile, dirty, meta.name, save])

  // ---- Startup: a file the OS asked us to open, or unsaved work to recover ----
  useEffect(() => {
    if (!editor) return
    void (async () => {
      const pending = desktop ? await desktop.pendingOpen() : null
      if (pending) { await loadFile(pending); return }
      const snap = await platform.readRecovery()
      if (snap?.doc) setRecovery(snap)
    })()
  }, [editor]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Crash recovery snapshots every 5 seconds while there are unsaved changes ----
  useEffect(() => {
    if (!dirty || !editor) return
    const t = setInterval(() => {
      void platform.writeRecovery({ savedAt: Date.now(), name: meta.name, path: meta.path, doc: { content: editor.getJSON(), page } })
    }, 5000)
    return () => clearInterval(t)
  }, [dirty, editor, meta.name, meta.path, page])

  useEffect(() => {
    if (desktop) return
    const warn = (e: BeforeUnloadEvent) => { if (dirty) { e.preventDefault() } }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const stats = useEditorState({
    editor,
    selector: ({ editor: e }) => e ? { words: e.storage.characterCount.words() as number, chars: e.storage.characterCount.characters() as number } : { words: 0, chars: 0 },
  }) || { words: 0, chars: 0 }

  if (!editor) return null

  const restore = () => {
    const d = recovery!.doc as { content: object; page: PageSetup }
    loadContent(d.content, { name: recovery!.name, path: null, format: null }, d.page)
    setDirty(true)
    setRecovery(null)
    toast('Recovered your unsaved work. Save it to keep it.', 'ok')
  }

  return (
    <div className={`app ${focus ? 'focus' : ''}`}>
      <header className="topbar">
        <div className="doc-name">
          <input
            aria-label="Document name"
            value={baseName(meta.name)}
            onChange={(e) => setMeta((m) => ({ ...m, name: e.target.value + (m.name.match(/\.[^.]+$/)?.[0] || '') }))}
            size={Math.max(8, baseName(meta.name).length)}
          />
          <span className={`save-state ${dirty ? 'dirty' : ''}`}>{dirty ? 'Unsaved changes' : meta.path ? 'Saved' : ''}</span>
        </div>
        <button className="palette-trigger" onClick={() => setPalette(true)}>
          <span>Search commands</span><kbd>{modKey}+K</kbd>
        </button>
        <div className="top-actions">
          <button onClick={actions.open} title={`Open (${modKey}+O)`}>Open</button>
          <button onClick={actions.save} title={`Save (${modKey}+S)`}>Save</button>
          <ExportMenu onExport={actions.exportAs} />
        </div>
      </header>

      {recovery && (
        <div className="banner">
          <span>Folio found unsaved work from {new Date(recovery.savedAt).toLocaleString()} (“{recovery.name}”).</span>
          <button className="primary" onClick={restore}>Restore it</button>
          <button onClick={() => { setRecovery(null); void platform.clearRecovery() }}>Discard</button>
        </div>
      )}
      {warnings && (
        <div className="banner warn">
          <div>
            <strong>Opened {meta.name}, with a few changes:</strong>
            <ul>{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
          </div>
          <button onClick={() => setWarnings(null)}>Got it</button>
        </div>
      )}
      {find && <FindBar editor={editor} onClose={() => setFind(false)} />}

      <div className="workspace">
        {showOutline && !focus && <Outline editor={editor} />}
        <main className="canvas" onMouseDown={(e) => { if (e.target === e.currentTarget) editor.commands.focus('end') }}>
          <div
            className="page"
            ref={pageRef}
            style={{
              width: pagePx.w,
              minHeight: pagePx.h,
              padding: pagePx.m,
              zoom,
              ['--page-h' as string]: `${pagePx.h}px`,
            }}
          >
            {Array.from({ length: pageCount - 1 }, (_, i) => (
              <div key={i} className="page-gap" style={{ top: pagePx.h * (i + 1) }}><span>Page {i + 2}</span></div>
            ))}
            <EditorContent editor={editor} />
          </div>
        </main>
        {showInspector && !focus && (
          <Inspector editor={editor} page={page} onPage={(p) => { setPage(p); setDirty(true) }} pasteKeeps={pasteKeeps} onPasteKeeps={setPasteKeeps} />
        )}
      </div>

      <footer className="statusbar">
        <span>{pageCount} {pageCount === 1 ? 'page' : 'pages'}</span>
        <span>{stats.words.toLocaleString()} words</span>
        <span>{stats.chars.toLocaleString()} characters</span>
        <span className="spacer" />
        <button onClick={actions.toggleFocus}>{focus ? 'Exit focus mode' : 'Focus mode'}</button>
        <button onClick={actions.toggleTheme}>{theme === 'dark' ? 'Light' : 'Dark'}</button>
        <span className="zoom">
          <button onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.1).toFixed(1)))} aria-label="Zoom out">−</button>
          <span>{Math.round(zoom * 100)}%</span>
          <button onClick={() => setZoom((z) => Math.min(2, +(z + 0.1).toFixed(1)))} aria-label="Zoom in">+</button>
        </span>
      </footer>

      <BubbleToolbar editor={editor} onLink={actions.insertLink} />
      {slash && <SlashMenu ref={slashRef} editor={editor} app={actions} state={slash} onClose={() => setSlash(null)} />}
      {palette && <CommandPalette editor={editor} app={actions} onClose={() => setPalette(false)} />}
      {linkOpen !== null && (
        <LinkDialog
          initial={linkOpen}
          onClose={() => { setLinkOpen(null); editor.commands.focus() }}
          onSubmit={(href) => {
            setLinkOpen(null)
            if (!href) editor.chain().focus().extendMarkRange('link').unsetLink().run()
            else {
              const url = /^(https?:|mailto:|#)/i.test(href) ? href : `https://${href}`
              if (editor.state.selection.empty && !editor.isActive('link')) editor.chain().focus().insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href: url } }] }).run()
              else editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run()
            }
          }}
        />
      )}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={`toast ${t.kind || ''}`}>{t.text}</div>)}
      </div>
    </div>
  )
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result as string)
    r.onerror = reject
    r.readAsDataURL(file)
  })
}

function ExportMenu({ onExport }: { onExport: (f: ExportFormat) => void }) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])
  const items: [ExportFormat, string][] = [
    ['pdf', 'PDF'], ['docx', 'Word (.docx)'], ['html', 'Web page (.html)'], ['md', 'Markdown (.md)'], ['txt', 'Plain text (.txt)'], ['folio', 'Folio document (.folio)'],
  ]
  return (
    <div className="menu-wrap">
      <button className="primary" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open}>Export</button>
      {open && (
        <div className="menu" role="menu" onMouseDown={(e) => e.stopPropagation()}>
          {items.map(([f, label]) => (
            <button key={f} role="menuitem" onClick={() => { setOpen(false); onExport(f) }}>{label}</button>
          ))}
        </div>
      )}
    </div>
  )
}

function LinkDialog({ initial, onSubmit, onClose }: { initial: string; onSubmit: (href: string) => void; onClose: () => void }) {
  const [href, setHref] = useState(initial)
  return (
    <div className="overlay" onMouseDown={onClose}>
      <form className="dialog" onMouseDown={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); onSubmit(href.trim()) }}>
        <label className="field stacked">
          <span>Link address</span>
          <input autoFocus value={href} placeholder="https://example.com" onChange={(e) => setHref(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') onClose() }} />
        </label>
        <div className="dialog-actions">
          {initial && <button type="button" onClick={() => onSubmit('')}>Remove link</button>}
          <span className="spacer" />
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary">Apply</button>
        </div>
      </form>
    </div>
  )
}

// Commands are also exported for tests and the palette.
export { COMMANDS }
