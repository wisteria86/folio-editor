import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react'
import { getHTMLFromFragment, getText, getTextSerializersFromSchema } from '@tiptap/core'
import { Node as PMNode } from '@tiptap/pm/model'
import { buildExtensions } from './lib/extensions'
import { COMMANDS, type AppActions, type ExportFormat } from './lib/commands'
import { platform, desktop, base64ToBytes, modKey, type OpenedFile } from './lib/platform'
import { DEFAULT_PAGE, MM_TO_PX, fillTokens, normalizePage, pageDims, tokensToCssContent, type PageSetup } from './lib/page'
import { importDocx } from './lib/docxImport'
import { exportDocx } from './lib/docxExport'
import { exportOdt } from './lib/odtExport'
import { importOdt } from './lib/odtImport'
import { exportRtf } from './lib/rtfExport'
import { exportEpub } from './lib/epubExport'
import { importRtf } from './lib/rtfImport'
import { cleanHtml, expandForExport, fromFolio, markdownToHtml, textToHtml, toFolio, toHtmlPage, toMarkdown, toPlainText } from './lib/formats'
import { WELCOME_HTML } from './lib/welcome'
import { CommandPalette } from './components/CommandPalette'
import { SlashMenu, type SlashHandle, type SlashState } from './components/SlashMenu'
import { BubbleToolbar } from './components/BubbleToolbar'
import { Outline } from './components/Outline'
import { Inspector } from './components/Inspector'
import { FindBar } from './components/FindBar'
import { Toolbar } from './components/Toolbar'
import { TableDialog, SymbolDialog, EquationDialog } from './components/Dialogs'
import 'katex/dist/katex.min.css'
import { Footnotes } from './components/Footnotes'
import type { Mark } from '@tiptap/pm/model'
import { CommentsPanel } from './components/CommentsPanel'
import { pageLayout } from './lib/pagination'

const PAGE_GAP = 28
import { ChangesPanel } from './components/ChangesPanel'
import { isTracking, listChanges, acceptAllJSON, hasChanges } from './lib/track'
import { HistoryDialog, type VersionData } from './components/HistoryDialog'
import { TemplateDialog } from './components/TemplateDialog'
import { newId, type Comments } from './lib/formatting'

interface DocMeta { name: string; path: string | null; format: 'folio' | 'docx' | 'odt' | 'rtf' | null }
interface Toast { id: number; text: string; kind?: 'error' | 'ok' }

const baseName = (name: string) => name.replace(/\.[^.]+$/, '')
const SAVEABLE = new Set(['folio', 'docx', 'odt', 'rtf'])

export default function App() {
  const [meta, setMeta] = useState<DocMeta>({ name: 'Untitled', path: null, format: null })
  const [dirty, setDirty] = useState(false)
  const [page, setPage] = useState<PageSetup>(DEFAULT_PAGE)
  const [zoomSetting, setZoom] = useState<number | 'fit'>('fit')
  const [canvasW, setCanvasW] = useState(0)
  const canvasRef = useRef<HTMLElement>(null)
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
  const [showToolbar, setShowToolbar] = useState(() => localStorage.getItem('folio-toolbar') !== 'off')
  const [tableDialog, setTableDialog] = useState(false)
  const [symbolDialog, setSymbolDialog] = useState(false)
  const [mathEdit, setMathEdit] = useState<{ pos: number | null; latex: string; display: boolean } | null>(null)
  useEffect(() => {
    const onEdit = (e: Event) => setMathEdit((e as CustomEvent).detail)
    window.addEventListener('folio:edit-math', onEdit)
    return () => window.removeEventListener('folio:edit-math', onEdit)
  }, [])
  const [painter, setPainter] = useState<{ marks: readonly Mark[]; para: Record<string, unknown> } | null>(null)
  const [footnoteFocus, setFootnoteFocus] = useState<number | null>(null)
  const footnoteClick = useRef<(pos: number) => void>(() => {})
  const [comments, setCommentsRaw] = useState<Comments>({})
  const [activeComment, setActiveComment] = useState<string | null>(null)
  const [sideTab, setSideTab] = useState<'format' | 'comments' | 'changes'>('format')
  const [author, setAuthor] = useState(() => localStorage.getItem('folio-author') || '')
  const [historyOpen, setHistoryOpen] = useState(false)
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const commentClick = useRef<(id: string) => void>(() => {})
  const setComments = useCallback((fn: (c: Comments) => Comments) => { setCommentsRaw(fn); setDirty(true) }, [])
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
      handleClickOn: (_view, _pos, node, nodePos) => {
        if (node.type.name === 'footnote') { footnoteClick.current(nodePos); return true }
        return false
      },
      handleClick: (view, pos) => {
        const $pos = view.state.doc.resolve(pos)
        const marks = [...$pos.marks(), ...($pos.nodeAfter?.marks || [])]
        const c = marks.find((m) => m.type.name === 'comment')
        if (c) commentClick.current(c.attrs.commentId)
        return false
      },
      handleDrop: (view, event) => {
        const files = Array.from(event.dataTransfer?.files || [])
        if (!files.length) return false
        const imgs = files.filter((f) => f.type.startsWith('image/'))
        const docs = files.filter((f) => /\.(docx|odt|rtf|folio|md|markdown|txt|html?)$/i.test(f.name))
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
  // "Fit" shrinks the page to the window when the side panels leave too little room.
  const zoom = zoomSetting === 'fit' ? (canvasW ? Math.min(1, Math.floor(((canvasW - 32) / pagePx.w) * 100) / 100) : 1) : zoomSetting
  useEffect(() => {
    const el = canvasRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setCanvasW(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [editor])
  // Page-by-page layout: the pagination plugin pushes content onto the next sheet.
  const pitch = pagePx.h + PAGE_GAP
  useEffect(() => {
    pageLayout.set({ h: pagePx.h, m: pagePx.m, gap: PAGE_GAP, zoom })
  }, [pagePx.h, pagePx.m, zoom, editor])
  useEffect(() => {
    const fn = (n: number) => setPageCount(n)
    pageLayout.listeners.add(fn)
    return () => { pageLayout.listeners.delete(fn) }
  }, [])

  // ---- Print setup follows page setup ----
  useEffect(() => {
    let style = document.getElementById('print-page') as HTMLStyleElement | null
    if (!style) { style = document.createElement('style'); style.id = 'print-page'; document.head.appendChild(style) }
    // Header and footer go in the page margin boxes, so print and PDF get real page numbers.
    const box = (hf: PageSetup['header'], where: 'top' | 'bottom') => hf.text
      ? `@${where}-${hf.align === 'center' ? 'center' : hf.align === 'right' ? 'right' : 'left'} { content: ${tokensToCssContent(hf.text, baseName(meta.name))}; font: 9pt Calibri, Carlito, sans-serif; color: #666; }`
      : ''
    style.textContent = `@page { size: ${dims.w}mm ${dims.h}mm; margin: ${page.marginCm}cm; ${box(page.header, 'top')} ${box(page.footer, 'bottom')} }` +
      (page.differentFirst ? ' @page :first { @top-left { content: none } @top-center { content: none } @top-right { content: none } @bottom-left { content: none } @bottom-center { content: none } @bottom-right { content: none } }' : '')
  }, [dims.w, dims.h, page.marginCm, page.header, page.footer, page.differentFirst, meta.name])

  useEffect(() => { localStorage.setItem('folio-toolbar', showToolbar ? 'on' : 'off') }, [showToolbar])

  footnoteClick.current = (pos) => setFootnoteFocus(pos)

  // ---- Format painter: copy the formatting at the cursor, apply it to the next selection ----
  useEffect(() => {
    if (!painter || !editor) return
    const apply = () => {
      if (editor.state.selection.empty) return
      let chain = editor.chain().focus().unsetAllMarks()
      for (const m of painter.marks) chain = chain.setMark(m.type.name, m.attrs)
      chain.setParagraphFormat(painter.para).run()
      if (painter.para.textAlign) editor.commands.setTextAlign(painter.para.textAlign as string)
      setPainter(null)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPainter(null) }
    const dom = editor.view.dom
    dom.addEventListener('mouseup', apply)
    window.addEventListener('keydown', onKey)
    dom.classList.add('painting')
    return () => { dom.removeEventListener('mouseup', apply); window.removeEventListener('keydown', onKey); dom.classList.remove('painting') }
  }, [painter, editor])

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
  const loadContent = useCallback((content: string | object, next: DocMeta, nextPage?: Partial<PageSetup>, nextComments: Comments = {}) => {
    if (!editor) return
    loading.current = true
    editor.commands.setTrackChanges(false)
    editor.commands.setContent(content as string, { emitUpdate: false })
    loading.current = false
    setCommentsRaw(nextComments)
    setActiveComment(null)
    setSideTab(Object.keys(nextComments).length ? 'comments' : 'format')
    editor.commands.focus('start')
    setPage(normalizePage(nextPage))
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
        loadContent(res.html, { name: f.name, path: f.path || null, format: 'docx' }, res.page, res.comments)
        if (res.warnings.length) setWarnings(res.warnings)
        else toast(`Opened ${f.name}`, 'ok')
      } else if (f.ext === 'odt') {
        const res = await importOdt(base64ToBytes(f.base64!))
        loadContent(res.html, { name: f.name, path: f.path || null, format: 'odt' }, res.page, res.comments)
        if (res.warnings.length) setWarnings(res.warnings)
        else toast(`Opened ${f.name}`, 'ok')
      } else if (f.ext === 'rtf') {
        const res = importRtf(f.text!)
        loadContent(res.html, { name: f.name, path: f.path || null, format: 'rtf' }, res.page)
        if (res.warnings.length) setWarnings(res.warnings)
        else toast(`Opened ${f.name}`, 'ok')
      } else if (f.ext === 'folio') {
        const { content, page: p, comments: c } = fromFolio(f.text!)
        loadContent(content, { name: f.name, path: f.path || null, format: 'folio' }, p, c)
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
    if (ext === 'docx' || ext === 'odt') {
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
      // Word and .folio keep tracked changes; other formats get the text with every change accepted.
      const json = editor.getJSON()
      const tracked = hasChanges(json)
      const finalJson = tracked ? acceptAllJSON(json) : json
      const finalDoc = () => PMNode.fromJSON(editor.schema, finalJson)
      const finalHtml = () => (tracked ? getHTMLFromFragment(finalDoc().content, editor.schema) : editor.getHTML())
      const finalText = () => (tracked
        ? getText(finalDoc(), { blockSeparator: '\n\n', textSerializers: getTextSerializersFromSchema(editor.schema) })
        : editor.getText({ blockSeparator: '\n\n' }))
      if (format === 'docx') { data = await exportDocx(json, page, name, comments); encoding = 'base64' }
      else if (format === 'odt') { data = await exportOdt(finalJson, page, name, comments); encoding = 'base64' }
      else if (format === 'epub') { data = await exportEpub(finalHtml(), name, author); encoding = 'base64' }
      else if (format === 'rtf') data = await exportRtf(finalJson, page, name, comments)
      else if (format === 'folio') data = toFolio(json, page, comments)
      else if (format === 'html') data = toHtmlPage(expandForExport(finalHtml()), name, page)
      else if (format === 'md') data = toMarkdown(finalHtml())
      else data = toPlainText(finalText())
      return await platform.save({ path: opts.path, format, data, encoding, suggestedName: `${name}.${format}`, saveAs: opts.saveAs })
    } catch (err) {
      console.error(err)
      toast(`Couldn't save: ${(err as Error).message}`, 'error')
      return null
    }
  }, [editor, meta.name, page, toast, comments, author])

  // ---- Version history ----
  const docKey = meta.path || `unsaved:${baseName(meta.name)}`
  const snapshot = useCallback((): VersionData => ({ content: editor!.getJSON(), page, comments }), [editor, page, comments])
  const saveVersion = useCallback(async (label: string, named: boolean, key = docKey) => {
    if (!editor) return
    await platform.saveVersion(key, { label, named, words: editor.storage.characterCount.words() as number }, snapshot())
  }, [editor, docKey, snapshot])

  const save = useCallback(async (saveAs = false) => {
    const format = meta.format && SAVEABLE.has(meta.format) ? meta.format : 'docx'
    const res = await writeFormat(format, { path: saveAs ? null : meta.path, saveAs: saveAs || !meta.path })
    if (!res) return false
    setMeta({ name: res.name, path: res.path || null, format })
    setDirty(false)
    void platform.clearRecovery()
    void saveVersion('Saved', false, res.path || `unsaved:${baseName(res.name)}`)
    toast(`Saved ${res.name}`, 'ok')
    return true
  }, [meta, writeFormat, toast, saveVersion])

  const exportAs = useCallback(async (format: ExportFormat) => {
    const res = await writeFormat(format, { saveAs: true })
    if (res) toast(`Exported ${res.name}`, 'ok')
  }, [writeFormat, toast])

  const confirmDiscard = useCallback(() => !dirty || window.confirm(`Discard unsaved changes to “${meta.name}”?`), [dirty, meta.name])

  const actions: AppActions = useMemo(() => ({
    newDoc: () => { if (confirmDiscard()) setTemplatesOpen(true) },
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
    pageSetup: () => { setShowInspector(true); setSideTab('format'); toast('Page settings are in the panel on the right.') },
    addComment: () => {
      if (!editor || editor.state.selection.empty) { toast('Select some text to comment on.'); return }
      const id = newId()
      editor.chain().focus().setComment(id).run()
      setComments((c) => ({ ...c, [id]: { id, author: author || 'Me', date: new Date().toISOString(), text: '', replies: [] } }))
      setShowInspector(true)
      setSideTab('comments')
      setActiveComment(id)
    },
    showHistory: () => setHistoryOpen(true),
    showComments: () => { setShowInspector(true); setSideTab('comments') },
    showChanges: () => { setShowInspector(true); setSideTab('changes') },
    insertTable: () => setTableDialog(true),
    insertSymbol: () => setSymbolDialog(true),
    insertEquation: (display = false) => setMathEdit({ pos: null, latex: '', display }),
    toggleToolbar: () => setShowToolbar((v) => !v),
    addPageNumbers: () => { setPage((p) => ({ ...p, footer: { text: 'Page {page} of {pages}', align: 'center' } })); setDirty(true); toast('Page numbers added to the footer.', 'ok') },
    formatPainter: () => {
      if (!editor) return
      const { $from } = editor.state.selection
      const para = $from.parent.attrs as Record<string, unknown>
      setPainter((p) => p ? null : {
        marks: editor.state.storedMarks || $from.marks(),
        para: { indent: para.indent, firstLine: para.firstLine, spaceBefore: para.spaceBefore, spaceAfter: para.spaceAfter, lineHeight: para.lineHeight, textAlign: para.textAlign },
      })
    },
  }), [confirmDiscard, loadContent, loadFile, save, exportAs, editor, toast, author, setComments])

  commentClick.current = (id) => { setActiveComment(id); setShowInspector(true); setSideTab('comments') }
  useEffect(() => { localStorage.setItem('folio-author', author) }, [author])

  // Highlight the active comment; hide resolved ones.
  useEffect(() => {
    let style = document.getElementById('comment-style') as HTMLStyleElement | null
    if (!style) { style = document.createElement('style'); style.id = 'comment-style'; document.head.appendChild(style) }
    const resolved = Object.values(comments).filter((c) => c.resolved).map((c) => `.comment-mark[data-comment-id="${c.id}"]`)
    style.textContent = (resolved.length ? `${resolved.join(',')} { background: none !important; border-bottom: 0 !important; }` : '') +
      (activeComment ? ` .comment-mark[data-comment-id="${activeComment}"] { background: var(--comment-active) !important; }` : '')
  }, [comments, activeComment])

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
      else if (key === 't' && e.shiftKey) run(actions.toggleToolbar)
      else if (key === 'm' && e.altKey) run(actions.addComment)
      else if (key === 'h' && e.altKey && e.shiftKey) run(actions.showHistory)
      else if (key === 'c' && e.shiftKey && e.altKey) run(actions.formatPainter)
      else if (key === 'n' && !e.shiftKey) run(actions.newDoc)
      else if (key === 'p') run(actions.print)
      else if (key === 'l' && !e.shiftKey) run(actions.insertLink)
      else if (e.altKey && /^Digit[0-4]$/.test(e.code)) {
        const n = +e.code.slice(-1)
        run(() => n === 0 ? editor.chain().focus().setParagraph().run() : editor.chain().focus().toggleHeading({ level: n as 1 | 2 | 3 | 4 }).run())
      }
      else if (key === '\\') run(() => editor.chain().focus().unsetAllMarks().run())
    }
    // Alt+= inserts an equation, as in Word.
    const onAltKey = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'Equal' && editor?.isFocused) { e.preventDefault(); actions.insertEquation(false) }
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('keydown', onAltKey)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keydown', onAltKey) }
  }, [editor, actions])

  // ---- Desktop menu, file-open requests, close confirmation ----
  useEffect(() => {
    if (!desktop) return
    const offMenu = desktop.onMenu((id) => {
      if (id === 'palette') setPalette(true)
      else if (id === 'focus') actions.toggleFocus()
      else if (id === 'theme') actions.toggleTheme()
      else if (id === 'toolbar') actions.toggleToolbar()
      else if (id === 'history') actions.showHistory()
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
      void platform.writeRecovery({ savedAt: Date.now(), name: meta.name, path: meta.path, doc: { content: editor.getJSON(), page, comments } })
    }, 5000)
    return () => clearInterval(t)
  }, [dirty, editor, meta.name, meta.path, page])

  useEffect(() => {
    if (desktop) return
    const warn = (e: BeforeUnloadEvent) => { if (dirty) { e.preventDefault() } }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const clearFootnoteFocus = useCallback(() => setFootnoteFocus(null), [])

  const stats = useEditorState({
    editor,
    selector: ({ editor: e }) => e ? { words: e.storage.characterCount.words() as number, chars: e.storage.characterCount.characters() as number } : { words: 0, chars: 0 },
  }) || { words: 0, chars: 0 }

  const { tracking, changeCount } = useEditorState({
    editor,
    selector: ({ editor: e }) => e ? { tracking: isTracking(e.state), changeCount: listChanges(e.state.doc).length } : { tracking: false, changeCount: 0 },
  }) || { tracking: false, changeCount: 0 }

  // eslint-disable-next-line react-hooks/rules-of-hooks
  if (!editor) return null

  const restore = () => {
    const d = recovery!.doc as { content: object; page: PageSetup; comments?: Comments }
    loadContent(d.content, { name: recovery!.name, path: null, format: null }, d.page, d.comments || {})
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

      {showToolbar && !focus && (
        <Toolbar editor={editor} app={actions} painter={!!painter} onPainter={actions.formatPainter} />
      )}
      {painter && <div className="banner painter">Format painter is on: select the text to format, or press Esc to cancel.</div>}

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
        <main className="canvas" ref={canvasRef} onMouseDown={(e) => { if (e.target === e.currentTarget) editor.commands.focus('end') }}>
          <div
            className="page"
            ref={pageRef}
            style={{
              width: pagePx.w,
              minHeight: pageCount * pitch - PAGE_GAP,
              padding: pagePx.m,
              zoom,
            }}
          >
            {Array.from({ length: pageCount }, (_, i) => (
              <div key={`s${i}`} className="sheet" style={{ top: pitch * i, height: pagePx.h }} aria-hidden="true">
                {pageCount > 1 && <span className="sheet-number">{i + 1}</span>}
              </div>
            ))}
            {Array.from({ length: pageCount }, (_, i) => (page.differentFirst && i === 0) ? null : (
              <div key={`hf${i}`}>
                {page.header.text && (
                  <div className={`hf-preview header align-${page.header.align}`} style={{ top: pitch * i + pagePx.m / 2 - 8, left: pagePx.m, right: pagePx.m }}>
                    {fillTokens(page.header.text, i + 1, pageCount, baseName(meta.name))}
                  </div>
                )}
                {page.footer.text && (
                  <div className={`hf-preview footer align-${page.footer.align}`} style={{ top: pitch * i + pagePx.h - pagePx.m / 2 - 8, left: pagePx.m, right: pagePx.m }}>
                    {fillTokens(page.footer.text, i + 1, pageCount, baseName(meta.name))}
                  </div>
                )}
              </div>
            ))}
            <EditorContent editor={editor} />
            <Footnotes editor={editor} focusPos={footnoteFocus} onFocused={clearFootnoteFocus} />
          </div>
        </main>
        {showInspector && !focus && (
          <div className="side">
            <div className="side-tabs" role="tablist">
              <button role="tab" aria-selected={sideTab === 'format'} className={sideTab === 'format' ? 'on' : ''} onClick={() => setSideTab('format')}>Format</button>
              <button role="tab" aria-selected={sideTab === 'comments'} className={sideTab === 'comments' ? 'on' : ''} onClick={() => setSideTab('comments')}>
                Comments{Object.values(comments).filter((c) => !c.resolved).length ? ` (${Object.values(comments).filter((c) => !c.resolved).length})` : ''}
              </button>
              <button role="tab" aria-selected={sideTab === 'changes'} className={sideTab === 'changes' ? 'on' : ''} onClick={() => setSideTab('changes')}>
                Changes{changeCount ? ` (${changeCount})` : ''}
              </button>
            </div>
            {sideTab === 'format'
              ? <Inspector editor={editor} page={page} onPage={(p) => { setPage(p); setDirty(true) }} pasteKeeps={pasteKeeps} onPasteKeeps={setPasteKeeps} />
              : sideTab === 'changes' ? <ChangesPanel editor={editor} author={author} setAuthor={setAuthor} />
              : <CommentsPanel editor={editor} comments={comments} setComments={setComments} active={activeComment} setActive={setActiveComment} author={author} setAuthor={setAuthor} />}
          </div>
        )}
      </div>

      <footer className="statusbar">
        <span>{pageCount} {pageCount === 1 ? 'page' : 'pages'}</span>
        <span>{stats.words.toLocaleString()} words</span>
        <span>{stats.chars.toLocaleString()} characters</span>
        {tracking && <button className="tracking-on" onClick={actions.showChanges} title="Your edits are being tracked">● Tracking changes</button>}
        <span className="spacer" />
        <button onClick={actions.toggleFocus}>{focus ? 'Exit focus mode' : 'Focus mode'}</button>
        <button onClick={actions.toggleTheme}>{theme === 'dark' ? 'Light' : 'Dark'}</button>
        <span className="zoom">
          <button onClick={() => setZoom(Math.max(0.5, +(zoom - 0.1).toFixed(1)))} aria-label="Zoom out">−</button>
          <button className="zoom-value" title="Fit page to window" onClick={() => setZoom('fit')}>{zoomSetting === 'fit' ? 'Fit' : `${Math.round(zoom * 100)}%`}</button>
          <button onClick={() => setZoom(Math.min(2, +(zoom + 0.1).toFixed(1)))} aria-label="Zoom in">+</button>
        </span>
      </footer>

      <BubbleToolbar editor={editor} onLink={actions.insertLink} onComment={actions.addComment} />
      {slash && <SlashMenu ref={slashRef} editor={editor} app={actions} state={slash} onClose={() => setSlash(null)} />}
      {templatesOpen && (
        <TemplateDialog
          onClose={() => setTemplatesOpen(false)}
          onPick={(t) => {
            setTemplatesOpen(false)
            loadContent(t.html, { name: t.id === 'blank' ? 'Untitled' : t.name, path: null, format: null }, t.page)
            setWarnings(null)
            void platform.clearRecovery()
          }}
        />
      )}
      {historyOpen && (
        <HistoryDialog
          docKey={docKey}
          docName={meta.name}
          onClose={() => setHistoryOpen(false)}
          onSaveNamed={(label) => saveVersion(label, true)}
          onRestore={async (d, label) => {
            await saveVersion('Before restoring', false)
            editor.chain().setTrackChanges(false).setContent(d.content).run() // undoable
            setPage(normalizePage(d.page as Partial<PageSetup>))
            setCommentsRaw((d.comments as Comments) || {})
            setDirty(true)
            setHistoryOpen(false)
            toast(`Restored “${label}”. Save to keep it.`, 'ok')
          }}
        />
      )}
      {tableDialog && <TableDialog editor={editor} onClose={() => setTableDialog(false)} />}
      {symbolDialog && <SymbolDialog editor={editor} onClose={() => setSymbolDialog(false)} />}
      {mathEdit && (
        <EquationDialog
          initial={mathEdit.latex}
          display={mathEdit.display}
          isNew={mathEdit.pos == null}
          onClose={() => { setMathEdit(null); editor.commands.focus() }}
          onRemove={mathEdit.pos != null ? () => {
            const pos = mathEdit.pos!
            const node = editor.state.doc.nodeAt(pos)
            if (node) editor.chain().focus().deleteRange({ from: pos, to: pos + node.nodeSize }).run()
            setMathEdit(null)
          } : undefined}
          onSave={(latex, display) => {
            const type = display ? 'mathBlock' : 'mathInline'
            if (mathEdit.pos == null) editor.chain().focus().insertMath(latex, display).run()
            else {
              const pos = mathEdit.pos
              const node = editor.state.doc.nodeAt(pos)
              if (node && node.type.name === type) editor.chain().focus().command(({ tr }) => { tr.setNodeMarkup(pos, undefined, { latex }); return true }).run()
              else if (node) editor.chain().focus().insertContentAt({ from: pos, to: pos + node.nodeSize }, { type, attrs: { latex } }).run()
            }
            setMathEdit(null)
          }}
        />
      )}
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
    ['pdf', 'PDF'], ['docx', 'Word (.docx)'], ['odt', 'OpenDocument (.odt)'], ['rtf', 'Rich Text (.rtf)'], ['epub', 'E-book (.epub)'], ['html', 'Web page (.html)'], ['md', 'Markdown (.md)'], ['txt', 'Plain text (.txt)'], ['folio', 'Folio document (.folio)'],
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
