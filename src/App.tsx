import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { EditorContent, useEditor, useEditorState, type Editor, type JSONContent } from '@tiptap/react'
import { getHTMLFromFragment, getText, getTextSerializersFromSchema } from '@tiptap/core'
import { Node as PMNode } from '@tiptap/pm/model'
import { buildExtensions } from './lib/extensions'
import { COMMANDS, type AppActions, type ExportFormat } from './lib/commands'
import { platform, desktop, base64ToBytes, modKey, BINARY, PRESENTATION_EXTS, type OpenedFile } from './lib/platform'
import type { SlidesStart } from './slides/SlidesApp'
import { DEFAULT_PAGE, MM_TO_PX, fillTokens, marginsOf, normalizePage, pageDims, tokensToCssContent, type PageSetup } from './lib/page'
import { importDocx } from './lib/docxImport'
import { exportDocx } from './lib/docxExport'
import { exportOdt } from './lib/odtExport'
import { importOdt } from './lib/odtImport'
import { exportRtf } from './lib/rtfExport'
import { exportEpub } from './lib/epubExport'
import { importRtf } from './lib/rtfImport'
import { cleanHtml, expandForExport, fromFolio, markdownToHtml, textToHtml, toFolio, toHtmlPage, toMarkdown, toPlainText } from './lib/formats'
import { WELCOME_HTML } from './lib/welcome'
import { fieldsToText } from './lib/merge'
import { rememberDoc, storedDoc, type LibraryEntry } from './lib/library'
import { Library } from './components/Library'
import { MergeDialog, type ManyFormat } from './components/MergeDialog'
import { CommandPalette } from './components/CommandPalette'
import { SlashMenu, type SlashHandle, type SlashState } from './components/SlashMenu'
import { BubbleToolbar } from './components/BubbleToolbar'
import { Outline } from './components/Outline'
import { Inspector } from './components/Inspector'
import { FindBar } from './components/FindBar'
import { ChevronDown, Download, FolderOpen, LibraryBig, Focus, Minus, Moon, PanelLeft, PanelRight, Plus, Save, Search, Sun, X } from 'lucide-react'
import { CheckPanel } from './components/CheckPanel'
import { PasteOptions } from './components/PasteOptions'
import { ReadAloudBar } from './components/ReadAloudBar'
import { WritingStats } from './components/WritingStats'
import { UndoRedo, Ribbon, type DialogReq } from './components/Ribbon'
import { FontDialog, ParagraphDialog, StyleDialog, ManageStylesDialog, PageSetupDialog, MediaDialog, BookmarkDialog, CrossRefDialog, AskDialog, ShowDialog, useFonts, applyStyle as applyStyleTo, styleFromSelection, saveStyle } from './components/FormatDialogs'
import { AddonsDialog } from './components/AddonsDialog'
import { ThemesDialog } from './components/ThemesDialog'
import { allStyles, loadMyStyles, newStyleId, stylesheetCss, type StyleDef, type StyleSheet } from './lib/styles'
import { tableStylesCss } from './lib/blocks'
import { LIST_CSS } from './lib/lists'
import { loadAddons, saveAddons, runAddon as runAddonImpl, makeApi, matchesShortcut, type Addon } from './lib/addons'
import { activeAppThemeId, applyAppTheme, loadAppThemes, themeStyles, type DocTheme } from './lib/themes'
import type { Command } from './lib/commands'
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
// How the newer blocks look in exported web pages
const EXPORT_CSS = `
.textbox { padding: 8px 12px; margin: 4px 0 8px; box-sizing: border-box; max-width: 100%; }
.textbox.float-left { float: left; margin-right: 16px; } .textbox.float-right { float: right; margin-left: 16px; } .textbox.float-center { margin-left: auto; margin-right: auto; }
.shape { display: inline-block; vertical-align: middle; } .shape.float-left { float: left; margin-right: 12px; } .shape.float-right { float: right; margin-left: 12px; }
figure.media { margin: .8em 0; text-align: center; } figure.media iframe, figure.media video { max-width: 100%; } figure.media iframe { aspect-ratio: 16 / 9; height: auto; }
figure.media .media-print { display: none; } @media print { figure.media iframe, figure.media video, figure.media audio { display: none; } figure.media .media-print { display: block; } }
.columns { column-gap: 1.25cm; } .columns[data-rule] { column-rule: 1px solid #ccc; }
[data-dropcap]::first-letter { float: left; font-size: 3.3em; line-height: .85; padding: .06em .08em 0 0; font-weight: 600; }
a.xref { color: #1f5fbf; } table[data-table-align="center"] { margin-left: auto; margin-right: auto; } table[data-table-align="right"] { margin-left: auto; }
body { tab-size: 1.27cm; }
`

export default function App({ initialFile, onPresentation }: { initialFile?: OpenedFile | null; onPresentation?: (s: SlidesStart) => void } = {}) {
  const [meta, setMeta] = useState<DocMeta>({ name: 'Untitled', path: null, format: null })
  const [dirty, setDirty] = useState(false)
  const [page, setPage] = useState<PageSetup>(DEFAULT_PAGE)
  const [zoomSetting, setZoom] = useState<number | 'fit'>('fit')
  const [canvasW, setCanvasW] = useState(0)
  const canvasRef = useRef<HTMLElement>(null)
  const [focus, setFocus] = useState(false)
  const [appThemeId, setAppThemeId] = useState(activeAppThemeId)
  const appTheme = loadAppThemes().find((t) => t.id === appThemeId) || loadAppThemes()[0]
  const theme = appTheme.base
  const [docStyles, setDocStylesRaw] = useState<StyleSheet>({})
  const setDocStyles = useCallback((s: StyleSheet) => { setDocStylesRaw(s); setDirty(true) }, [])
  const [dialog, setDialog] = useState<DialogReq | null>(null)
  const [addons, setAddonsRaw] = useState<Addon[]>(loadAddons)
  const setAddons = useCallback((a: Addon[]) => { setAddonsRaw(a); saveAddons(a) }, [])
  const [showMarks, setShowMarks] = useState(false)
  const [ask, setAsk] = useState<{ question: string; initial?: string; resolve: (v: string | null) => void } | null>(null)
  const fonts = useFonts()
  // Pane visibility is remembered. The side pane starts closed: the ribbon has every format
  // command, and comments or changes open it when needed.
  const [showOutline, setShowOutline] = useState(() => localStorage.getItem('folio-outline') !== 'off')
  const [showInspector, setShowInspector] = useState(() => localStorage.getItem('folio-side') === 'on')
  useEffect(() => { localStorage.setItem('folio-outline', showOutline ? 'on' : 'off') }, [showOutline])
  useEffect(() => { localStorage.setItem('folio-side', showInspector ? 'on' : 'off') }, [showInspector])
  const [palette, setPalette] = useState(false)
  const [find, setFind] = useState(false)
  const [slash, setSlash] = useState<SlashState | null>(null)
  const [warnings, setWarnings] = useState<string[] | null>(null)
  const [recovery, setRecovery] = useState<{ savedAt: number; name: string; doc: unknown } | null>(null)
  const [linkOpen, setLinkOpen] = useState<string | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [reading, setReading] = useState(false)
  const [pasteKeeps, setPasteKeeps] = useState(() => localStorage.getItem('folio-paste') !== 'match')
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
  const [sideTab, setSideTab] = useState<'format' | 'comments' | 'changes' | 'check'>('format')
  const [author, setAuthor] = useState(() => localStorage.getItem('folio-author') || '')
  const [historyOpen, setHistoryOpen] = useState(false)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [mergeOpen, setMergeOpen] = useState<'fill' | 'merge' | null>(null)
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
        const docs = files.filter((f) => /\.(docx|odt|pdf|pptx|ppsx|potx|pptm|rtf|folio|md|markdown|txt|html?)$/i.test(f.name))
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
  const mg = marginsOf(page)
  const cmPx = 10 * MM_TO_PX
  const pagePx = { w: dims.w * MM_TO_PX, h: dims.h * MM_TO_PX, m: mg.top * cmPx, mt: mg.top * cmPx, mr: mg.right * cmPx, mb: mg.bottom * cmPx, ml: mg.left * cmPx }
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
    pageLayout.set({ h: pagePx.h, mt: pagePx.mt, mb: pagePx.mb, gap: PAGE_GAP, zoom })
  }, [pagePx.h, pagePx.mt, pagePx.mb, zoom, editor])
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
    style.textContent = `@page { size: ${dims.w}mm ${dims.h}mm; margin: ${mg.top}cm ${mg.right}cm ${mg.bottom}cm ${mg.left}cm; ${box(page.header, 'top')} ${box(page.footer, 'bottom')} }` +
      (page.pageColor ? ` @media print { html, body, .page { background: ${page.pageColor} !important; } }` : '') +
      (page.differentFirst ? ' @page :first { @top-left { content: none } @top-center { content: none } @top-right { content: none } @bottom-left { content: none } @bottom-center { content: none } @bottom-right { content: none } }' : '')
  }, [dims.w, dims.h, mg.top, mg.right, mg.bottom, mg.left, page.pageColor, page.header, page.footer, page.differentFirst, meta.name])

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

  useEffect(() => { applyAppTheme(appTheme) }, [appTheme])

  // Document styles, table styles and list numbering, live in the editor.
  useEffect(() => {
    let style = document.getElementById('doc-styles') as HTMLStyleElement | null
    if (!style) { style = document.createElement('style'); style.id = 'doc-styles'; document.head.appendChild(style) }
    style.textContent = stylesheetCss(docStyles) + tableStylesCss() + LIST_CSS
  }, [docStyles])

  useEffect(() => { editor?.commands.setPasteKeepsFormatting(pasteKeeps); localStorage.setItem('folio-paste', pasteKeeps ? 'keep' : 'match') }, [editor, pasteKeeps])

  useEffect(() => {
    const t = `${meta.name}${dirty ? ' •' : ''} — Folio`
    document.title = t
    desktop?.setTitle(t)
  }, [meta.name, dirty])

  // ---- Loading documents ----
  const loadContent = useCallback((content: string | object, next: DocMeta, nextPage?: Partial<PageSetup>, nextComments: Comments = {}, nextStyles: StyleSheet = {}) => {
    if (!editor) return
    loading.current = true
    editor.commands.setTrackChanges(false)
    editor.commands.setContent(content as string, { emitUpdate: false })
    loading.current = false
    setCommentsRaw(nextComments)
    setDocStylesRaw(nextStyles)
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
      if (PRESENTATION_EXTS.has(f.ext.toLowerCase()) && onPresentation) { onPresentation({ file: f }); return }
      if (f.ext === 'docx') {
        const res = await importDocx(base64ToBytes(f.base64!))
        loadContent(res.html, { name: f.name, path: f.path || null, format: 'docx' }, res.page, res.comments, res.styles)
        if (res.warnings.length) setWarnings(res.warnings)
        else toast(`Opened ${f.name}`, 'ok')
      } else if (f.ext === 'pdf') {
        toast(`Opening ${f.name}…`)
        const { importPdf } = await import('./lib/pdfImport')
        const res = await importPdf(base64ToBytes(f.base64!))
        // Saving goes to Word by default; Export → PDF makes a new PDF.
        loadContent(res.html, { name: baseName(f.name), path: null, format: null }, res.page)
        setDirty(true)
        setWarnings(res.warnings)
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
        const { content, page: p, comments: c, styles: st } = fromFolio(f.text!)
        loadContent(content, { name: f.name, path: f.path || null, format: 'folio' }, p, c, st)
      } else if (f.ext === 'md' || f.ext === 'markdown') {
        loadContent(markdownToHtml(f.text!), { name: baseName(f.name), path: null, format: null })
      } else if (f.ext === 'html' || f.ext === 'htm') {
        loadContent(cleanHtml(f.text!), { name: baseName(f.name), path: null, format: null })
      } else {
        loadContent(textToHtml(f.text || ''), { name: baseName(f.name), path: null, format: null })
      }
      if (!desktop && editor) void rememberDoc(`unsaved:${baseName(f.name)}`, { name: baseName(f.name), mtime: Date.now(), json: editor.getJSON(), text: editor.getText() })
    } catch (err) {
      console.error(err)
      toast(`Couldn't open ${f.name}: ${(err as Error).message}`, 'error')
    }
  }, [loadContent, toast, editor, onPresentation])

  const openBrowserFile = useCallback(async (file: File) => {
    const ext = file.name.split('.').pop()!.toLowerCase()
    const path = (file as File & { path?: string }).path
    if (desktop && path) return loadFile(await desktop.openPath(path))
    if (BINARY.has(ext)) {
      const bytes = new Uint8Array(await file.arrayBuffer())
      let b64 = ''
      for (let i = 0; i < bytes.length; i += 0x8000) b64 += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
      return loadFile({ name: file.name, ext, base64: btoa(b64) })
    }
    return loadFile({ name: file.name, ext, text: await file.text() })
  }, [loadFile])
  openFileRef.current = openBrowserFile

  // ---- Saving and exporting ----
  // Turns a document into the bytes of a file format (everything but PDF).
  const serialize = useCallback(async (source: JSONContent, format: Exclude<ExportFormat, 'pdf'>, name: string) => {
    if (!editor) throw new Error('No editor')
    let data: string
    let encoding: 'utf8' | 'base64' = 'utf8'
    {
      // Fields survive only in .folio; other formats get "{{name}}" text, which still merges later.
      const json = format === 'folio' ? source : fieldsToText(source)
      const tracked = hasChanges(json)
      const finalJson = tracked ? acceptAllJSON(json) : json
      const finalDoc = () => PMNode.fromJSON(editor.schema, finalJson)
      const finalHtml = () => getHTMLFromFragment(finalDoc().content, editor.schema)
      const finalText = () => getText(finalDoc(), { blockSeparator: '\n\n', textSerializers: getTextSerializersFromSchema(editor.schema) })
      if (format === 'docx') { data = await exportDocx(json, page, name, comments, docStyles); encoding = 'base64' }
      else if (format === 'odt') { data = await exportOdt(finalJson, page, name, comments, docStyles); encoding = 'base64' }
      else if (format === 'epub') { data = await exportEpub(finalHtml(), name, author, stylesheetCss(docStyles, 'body') + tableStylesCss('body') + LIST_CSS + '.hidden-text { display: none } .media-print { font-style: italic } [data-dropcap]::first-letter { float: left; font-size: 3.3em; line-height: .85; padding-right: .08em }'); encoding = 'base64' }
      else if (format === 'rtf') data = await exportRtf(finalJson, page, name, comments, docStyles)
      else if (format === 'folio') data = toFolio(json, page, comments, docStyles)
      else if (format === 'html') data = toHtmlPage(expandForExport(finalHtml()), name, page, stylesheetCss(docStyles, 'body') + tableStylesCss('body') + LIST_CSS + EXPORT_CSS)
      else if (format === 'md') data = toMarkdown(finalHtml())
      else data = toPlainText(finalText())
    }
    return { data, encoding }
  }, [editor, page, comments, author, docStyles])

  const writeFormat = useCallback(async (format: ExportFormat, opts: { path?: string | null; saveAs?: boolean } = {}) => {
    if (!editor) return null
    const name = baseName(meta.name)
    try {
      if (format === 'pdf') return await platform.exportPdf(`${name}.pdf`, page.size)
      const { data, encoding } = await serialize(editor.getJSON(), format, name)
      return await platform.save({ path: opts.path, format, data, encoding, suggestedName: `${name}.${format}`, saveAs: opts.saveAs })
    } catch (err) {
      console.error(err)
      toast(`Couldn't save: ${(err as Error).message}`, 'error')
      return null
    }
  }, [editor, meta.name, page.size, toast, serialize])

  // ---- Version history ----
  const docKey = meta.path || `unsaved:${baseName(meta.name)}`
  const snapshot = useCallback((): VersionData => ({ content: editor!.getJSON(), page, comments, styles: docStyles } as VersionData), [editor, page, comments, docStyles])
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
    if (editor) void rememberDoc(`unsaved:${baseName(res.name)}`, { name: baseName(res.name), mtime: Date.now(), json: editor.getJSON(), text: editor.getText(), page, styles: docStyles })
    toast(`Saved ${res.name}`, 'ok')
    return true
  }, [meta, writeFormat, toast, saveVersion, editor, page, docStyles])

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
    toggleTheme: () => setAppThemeId((id) => ((loadAppThemes().find((t) => t.id === id)?.base || 'light') === 'dark' ? 'light' : 'dark')),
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
    pageSetup: () => setDialog({ kind: 'pageSetup' }),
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
    showCheck: () => { setShowInspector(true); setSideTab('check') },
    readAloud: () => setReading(true),
    fillFields: () => setMergeOpen('fill'),
    mailMerge: () => setMergeOpen('merge'),
    library: () => setLibraryOpen(true),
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
      else if (id === 'newPresentation') { if (confirmDiscard()) onPresentation?.({ chooser: true }) }
      else if (id.startsWith('show:')) toast('Open or create a presentation to start a slide show.')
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
  }, [actions, confirmDiscard, loadFile, dirty, meta.name, save, onPresentation, toast])

  // ---- Startup: a file the OS asked us to open, or unsaved work to recover ----
  useEffect(() => {
    if (!editor) return
    void (async () => {
      // Coming back from a presentation: open what was asked for, or offer a new document.
      if (initialFile) { await loadFile(initialFile); return }
      if (initialFile === null) { setTemplatesOpen(true); return }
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
      void platform.writeRecovery({ savedAt: Date.now(), name: meta.name, path: meta.path, doc: { content: editor.getJSON(), page, comments, styles: docStyles } })
      void rememberDoc(docKey, { name: baseName(meta.name), mtime: Date.now(), json: editor.getJSON(), text: editor.getText(), page, styles: docStyles })
    }, 5000)
    return () => clearInterval(t)
  }, [dirty, editor, meta.name, meta.path, page, comments, docStyles, docKey])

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

  // ---- Add-ons ----
  const askUser = useCallback((question: string, initial?: string) => new Promise<string | null>((resolve) => setAsk({ question, initial, resolve })), [])
  const runAddon = useCallback(async (a: Addon) => {
    if (!editor) return
    try {
      await runAddonImpl(a, makeApi(editor, { toast: (m) => toast(m), ask: askUser, show: (title, text) => setDialog({ kind: 'show', title, text }) }))
    } catch (err) {
      console.error(err)
      toast(`Add-on “${a.name}” failed: ${(err as Error).message}`, 'error')
    }
  }, [editor, toast, askUser])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const a = addons.find((x) => x.enabled && matchesShortcut(e, x.shortcut))
      if (a) { e.preventDefault(); e.stopPropagation(); void runAddon(a) }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [addons, runAddon])
  const addonCommands: Command[] = useMemo(() => addons.filter((a) => a.enabled).map((a): Command => ({
    id: `addon:${a.id}`, title: `${a.icon ? a.icon + ' ' : ''}${a.name}`, group: 'Insert' as const, keywords: `add-on addon ${a.description || ''}`, shortcut: a.shortcut,
    run: () => { void runAddon(a) },
  })).concat(([
    { id: 'new-presentation', title: 'New presentation (slides)', group: 'File' as const, keywords: 'powerpoint pptx slides deck presentation slideshow', shortcut: undefined, run: () => { if (confirmDiscard()) onPresentation?.({ chooser: true }) } },
    { id: 'addons:manage', title: 'Manage add-ons', group: 'View' as const, keywords: 'addon plugin extension customize', shortcut: undefined, run: () => setDialog({ kind: 'addons' }) },
    { id: 'themes:app', title: 'App theme: create or switch', group: 'View' as const, keywords: 'theme colours look dark light customize', shortcut: undefined, run: () => setDialog({ kind: 'themes', tab: 'app' }) },
    { id: 'themes:doc', title: 'Document themes', group: 'Format' as const, keywords: 'theme fonts colours design', shortcut: undefined, run: () => setDialog({ kind: 'themes', tab: 'doc' }) },
    { id: 'font-dialog', title: 'Font…', group: 'Format' as const, keywords: 'font dialog underline spacing effects small caps', shortcut: undefined, run: () => setDialog({ kind: 'font' }) },
    { id: 'para-dialog', title: 'Paragraph…', group: 'Format' as const, keywords: 'paragraph indent spacing borders shading keep', shortcut: undefined, run: () => setDialog({ kind: 'paragraph' }) },
    { id: 'styles-manage', title: 'Manage styles', group: 'Format' as const, keywords: 'styles create modify', shortcut: undefined, run: () => setDialog({ kind: 'manageStyles' }) },
    { id: 'insert-video', title: 'Insert video', group: 'Insert' as const, keywords: 'video youtube vimeo media movie', shortcut: undefined, run: () => setDialog({ kind: 'media', mediaKind: 'video' }) },
    { id: 'insert-audio', title: 'Insert audio', group: 'Insert' as const, keywords: 'audio sound mp3 media', shortcut: undefined, run: () => setDialog({ kind: 'media', mediaKind: 'audio' }) },
  ] as Command[])), [addons, runAddon, confirmDiscard, onPresentation])

  // Small requests from components that don't own dialogs.
  useEffect(() => {
    const onToast = (e: Event) => toast((e as CustomEvent).detail as string)
    const onImageUrl = async () => {
      const url = await askUser('Picture web address (https://…)')
      if (url) editorRef.current?.chain().focus().setImage({ src: /^(https?:|data:)/.test(url) ? url : `https://${url}` }).run()
    }
    window.addEventListener('folio:toast', onToast)
    window.addEventListener('folio:image-url', onImageUrl)
    return () => { window.removeEventListener('folio:toast', onToast); window.removeEventListener('folio:image-url', onImageUrl) }
  }, [toast, askUser])

  // eslint-disable-next-line react-hooks/rules-of-hooks
  if (!editor) return null

  const applyStyle = (st: StyleDef) => {
    // A style from "My styles" travels with the document once used.
    if (!st.builtIn && !docStyles[st.id] && loadMyStyles().some((m) => m.id === st.id)) setDocStyles({ ...docStyles, [st.id]: st })
    applyStyleTo(editor, st)
  }
  const applyDocTheme = (t: DocTheme) => { setDocStyles(themeStyles(t, docStyles)); toast(`Applied the ${t.name} theme.`, 'ok') }
  const closeDialog = () => { setDialog(null); editor.commands.focus() }

  const restore = () => {
    const saved = recovery!.doc as { deck?: SlidesStart['deck'] }
    if (saved.deck && onPresentation) { setRecovery(null); onPresentation({ deck: saved.deck, name: recovery!.name, recovered: true }); return }
    const d = recovery!.doc as { content: object; page: PageSetup; comments?: Comments; styles?: StyleSheet }
    loadContent(d.content, { name: recovery!.name, path: null, format: null }, d.page, d.comments || {}, d.styles || {})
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
          <span className={`save-state ${dirty ? 'dirty' : ''}`}>{dirty ? 'Edited' : meta.path ? 'Saved' : ''}</span>
          <UndoRedo editor={editor} />
        </div>
        <button className="palette-trigger" onClick={() => setPalette(true)}>
          <Search className="pt-ico" /><span>Search commands</span><kbd>{modKey}+K</kbd>
        </button>
        <div className="top-actions">
          <button className="ghost" onClick={actions.library} title="Library: all your documents, searchable"><LibraryBig />Library</button>
          <button className="ghost" onClick={actions.open} title={`Open (${modKey}+O)`}><FolderOpen />Open</button>
          <button className="ghost" onClick={actions.save} title={`Save (${modKey}+S)`}><Save />Save</button>
          <ExportMenu onExport={actions.exportAs} />
        </div>
      </header>

      {showToolbar && !focus && (
        <Ribbon editor={editor} app={actions} painter={!!painter} page={page} setPage={(p) => { setPage(p); setDirty(true) }}
          docStyles={docStyles} fonts={fonts} addons={addons} runAddon={(a) => void runAddon(a)} openDialog={setDialog}
          newStyleFromSelection={() => setDialog({ kind: 'style', style: styleFromSelection(editor, ''), isNew: true })}
          applyStyle={applyStyle} toast={toast} applyDocTheme={applyDocTheme}
          appThemeId={appTheme.id} useAppTheme={(t) => setAppThemeId(t.id)}
          view={{ outline: showOutline, side: showInspector, focus, dark: theme === 'dark', marks: showMarks, zoom, fit: zoomSetting === 'fit' }}
          setView={(k) => { if (k === 'outline') setShowOutline((v) => !v); else if (k === 'side') setShowInspector((v) => !v); else if (k === 'focus') setFocus((v) => !v); else if (k === 'dark') actions.toggleTheme(); else setShowMarks((v) => !v) }}
          setZoom={setZoom} />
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
        {showOutline && !focus && <Outline editor={editor} onClose={() => setShowOutline(false)} />}
        <main className="canvas" ref={canvasRef} onMouseDown={(e) => { if (e.target === e.currentTarget) editor.commands.focus('end') }}>
          <div
            className={`page ${showMarks ? 'show-marks' : ''}`}
            ref={pageRef}
            style={{
              width: pagePx.w,
              minHeight: pageCount * pitch - PAGE_GAP,
              padding: `${pagePx.mt}px ${pagePx.mr}px ${pagePx.mb}px ${pagePx.ml}px`,
              ['--sheet-bg' as string]: page.pageColor || undefined,
              ['--pg-body' as string]: `${Math.floor(pagePx.h - pagePx.mt - pagePx.mb - 24)}px`,
              zoom,
            }}
          >
            {Array.from({ length: pageCount }, (_, i) => (
              <div key={`s${i}`} className="sheet" style={{ top: pitch * i, height: pagePx.h, background: page.pageColor || undefined }} aria-hidden="true">
                {page.pageBorder && <div className="sheet-border" style={{ border: `${page.pageBorder.width}pt ${page.pageBorder.style} ${page.pageBorder.color}`, inset: Math.max(12, Math.min(pagePx.mt, pagePx.ml) / 2) }} />}
                {page.watermark?.text && <div className={`watermark ${page.watermark.diagonal ? 'diagonal' : ''}`} style={{ color: page.watermark.color, opacity: page.watermark.opacity }}>{page.watermark.text}</div>}
                {pageCount > 1 && <span className="sheet-number">{i + 1}</span>}
              </div>
            ))}
            {Array.from({ length: pageCount }, (_, i) => (page.differentFirst && i === 0) ? null : (
              <div key={`hf${i}`}>
                {page.header.text && (
                  <div className={`hf-preview header align-${page.header.align}`} style={{ top: pitch * i + pagePx.mt / 2 - 8, left: pagePx.ml, right: pagePx.mr }}>
                    {fillTokens(page.header.text, i + 1, pageCount, baseName(meta.name))}
                  </div>
                )}
                {page.footer.text && (
                  <div className={`hf-preview footer align-${page.footer.align}`} style={{ top: pitch * i + pagePx.h - pagePx.mb / 2 - 8, left: pagePx.ml, right: pagePx.mr }}>
                    {fillTokens(page.footer.text, i + 1, pageCount, baseName(meta.name))}
                  </div>
                )}
              </div>
            ))}
            {page.watermark?.text && <div className={`print-watermark watermark ${page.watermark.diagonal ? 'diagonal' : ''}`} style={{ color: page.watermark.color, opacity: page.watermark.opacity }} aria-hidden="true">{page.watermark.text}</div>}
            {page.pageBorder && <div className="print-border" style={{ border: `${page.pageBorder.width}pt ${page.pageBorder.style} ${page.pageBorder.color}` }} aria-hidden="true" />}
            <EditorContent editor={editor} />
            <Footnotes editor={editor} focusPos={footnoteFocus} onFocused={clearFootnoteFocus} />
          </div>
        </main>
        {showInspector && !focus && (
          <div className="side">
            <div className="side-tabs" role="tablist">
              <button role="tab" aria-selected={sideTab === 'format'} className={sideTab === 'format' ? 'on' : ''} onClick={() => setSideTab('format')}>Format</button>
              <button role="tab" aria-selected={sideTab === 'comments'} className={sideTab === 'comments' ? 'on' : ''} onClick={() => setSideTab('comments')}>
                Comments{Object.values(comments).filter((c) => !c.resolved).length ? <span className="count">{Object.values(comments).filter((c) => !c.resolved).length}</span> : null}
              </button>
              <button role="tab" aria-selected={sideTab === 'changes'} className={sideTab === 'changes' ? 'on' : ''} onClick={() => setSideTab('changes')}>
                Changes{changeCount ? <span className="count">{changeCount}</span> : null}
              </button>
              <button role="tab" aria-selected={sideTab === 'check'} className={sideTab === 'check' ? 'on' : ''} onClick={() => setSideTab('check')}>Check</button>
              <button className="side-close" title="Close the side pane" aria-label="Close the side pane" onClick={() => setShowInspector(false)}><X /></button>
            </div>
            {sideTab === 'format'
              ? <Inspector editor={editor} page={page} onPage={(p) => { setPage(p); setDirty(true) }} pasteKeeps={pasteKeeps} onPasteKeeps={setPasteKeeps} />
              : sideTab === 'check' ? <CheckPanel editor={editor} toast={(m) => toast(m, 'ok')} />
              : sideTab === 'changes' ? <ChangesPanel editor={editor} author={author} setAuthor={setAuthor} />
              : <CommentsPanel editor={editor} comments={comments} setComments={setComments} active={activeComment} setActive={setActiveComment} author={author} setAuthor={setAuthor} />}
          </div>
        )}
      </div>

      {reading && <ReadAloudBar editor={editor} onClose={() => setReading(false)} />}
      <footer className="statusbar">
        <span>{pageCount} {pageCount === 1 ? 'page' : 'pages'}</span>
        <WritingStats editor={editor} docKey={docKey} words={stats.words} chars={stats.chars} pages={pageCount} />
        {tracking && <button className="tracking-on" onClick={actions.showChanges} title="Your edits are being tracked">● Tracking changes</button>}
        <span className="spacer" />
        <button className={`sb-icon ${showOutline ? 'on' : ''}`} onClick={() => setShowOutline((v) => !v)} title="Outline pane" aria-label="Outline pane"><PanelLeft /></button>
        <button className={`sb-icon ${showInspector ? 'on' : ''}`} onClick={() => setShowInspector((v) => !v)} title="Side pane" aria-label="Side pane"><PanelRight /></button>
        <button className={`sb-icon ${focus ? 'on' : ''}`} onClick={actions.toggleFocus} title={focus ? 'Exit focus mode' : 'Focus mode'} aria-label="Focus mode"><Focus /></button>
        <button className="sb-icon" onClick={actions.toggleTheme} title={theme === 'dark' ? 'Light theme' : 'Dark theme'} aria-label="Toggle dark theme">{theme === 'dark' ? <Sun /> : <Moon />}</button>
        <span className="zoom">
          <button className="sb-icon" onClick={() => setZoom(Math.max(0.5, +(zoom - 0.1).toFixed(1)))} aria-label="Zoom out" title="Zoom out"><Minus /></button>
          <button className="zoom-value" title="Fit page to window" onClick={() => setZoom('fit')}>{zoomSetting === 'fit' ? 'Fit' : `${Math.round(zoom * 100)}%`}</button>
          <button className="sb-icon" onClick={() => setZoom(Math.min(2, +(zoom + 0.1).toFixed(1)))} aria-label="Zoom in" title="Zoom in"><Plus /></button>
        </span>
      </footer>

      <PasteOptions editor={editor} />
      <BubbleToolbar editor={editor} onLink={actions.insertLink} onComment={actions.addComment} />
      {slash && <SlashMenu ref={slashRef} editor={editor} app={actions} state={slash} onClose={() => setSlash(null)} />}
      {templatesOpen && (
        <TemplateDialog
          onClose={() => setTemplatesOpen(false)}
          onPresentation={onPresentation ? () => { setTemplatesOpen(false); onPresentation({ chooser: true }) } : undefined}
          onPick={(t) => {
            setTemplatesOpen(false)
            loadContent(t.html, { name: t.id === 'blank' ? 'Untitled' : t.name, path: null, format: null }, t.page)
            setWarnings(null)
            void platform.clearRecovery()
          }}
        />
      )}
      {libraryOpen && (
        <Library
          onClose={() => setLibraryOpen(false)}
          onNew={() => { setLibraryOpen(false); actions.newDoc() }}
          onOpenOther={() => { setLibraryOpen(false); actions.open() }}
          onOpen={async (e: LibraryEntry) => {
            if (!confirmDiscard()) return
            setLibraryOpen(false)
            try {
              if (e.path.startsWith('browser:')) {
                const d = await storedDoc(e.path.slice(8))
                if (d) loadContent(d.json, { name: d.name, path: null, format: null }, (d.page as Partial<PageSetup>) || undefined, {}, (d.styles as StyleSheet) || {})
              } else if (desktop) await loadFile(await desktop.openPath(e.path))
            } catch (err) { toast(`Couldn't open ${e.name}: ${(err as Error).message}`, 'error') }
          }}
        />
      )}
      {mergeOpen && editor && (
        <MergeDialog
          editor={editor}
          docName={baseName(meta.name)}
          initialTab={mergeOpen}
          onClose={() => setMergeOpen(null)}
          onNewDocument={(json, name) => {
            if (!confirmDiscard()) return
            loadContent(json, { name, path: null, format: null }, page, {}, docStyles)
            setDirty(true)
            toast(`Made ${name}. Export it as PDF or Word when you're ready.`, 'ok')
          }}
          onSaveMany={async (items, format: ManyFormat) => {
            try {
              const files = []
              for (const it of items) files.push({ name: `${it.name}.${format}`, ...(await serialize(it.json, format, it.name)) })
              const res = await platform.saveMany(files)
              if (res) { toast(`Saved ${res.written} files${res.dir ? ` in ${res.dir}` : ''}`, 'ok'); setMergeOpen(null) }
            } catch (err) { toast(`Couldn't save: ${(err as Error).message}`, 'error') }
          }}
        />
      )}
      {historyOpen && (
        <HistoryDialog
          docKey={docKey}
          docName={meta.name}
          current={editor.getJSON()}
          onClose={() => setHistoryOpen(false)}
          onSaveNamed={(label) => saveVersion(label, true)}
          onRestore={async (d, label) => {
            await saveVersion('Before restoring', false)
            editor.chain().setTrackChanges(false).setContent(d.content).run() // undoable
            setPage(normalizePage(d.page as Partial<PageSetup>))
            setCommentsRaw((d.comments as Comments) || {})
            setDocStylesRaw(((d as { styles?: StyleSheet }).styles) || {})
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
      {palette && <CommandPalette editor={editor} app={actions} extra={addonCommands} onClose={() => setPalette(false)} />}
      {dialog?.kind === 'font' && <FontDialog editor={editor} onClose={closeDialog} />}
      {dialog?.kind === 'paragraph' && <ParagraphDialog editor={editor} onClose={closeDialog} />}
      {dialog?.kind === 'style' && (
        <StyleDialog initial={dialog.style} isNew={dialog.isNew} fonts={fonts} onClose={closeDialog}
          onSave={(saved, everywhere) => {
            const st = dialog.isNew ? { ...saved, id: newStyleId(saved.name) } : saved
            setDocStyles(saveStyle(docStyles, st, everywhere))
            if (dialog.isNew) applyStyleTo(editor, st)
            closeDialog()
            toast(dialog.isNew ? `Created the style “${st.name}”.` : `Updated “${st.name}”.`, 'ok')
          }} />
      )}
      {dialog?.kind === 'manageStyles' && (
        <ManageStylesDialog docStyles={docStyles} onChange={setDocStyles} onClose={closeDialog}
          onEdit={(st) => setDialog({ kind: 'style', style: st, isNew: false })} onApply={(st) => applyStyle(st)} />
      )}
      {dialog?.kind === 'pageSetup' && <PageSetupDialog page={page} initialTab={dialog.tab} onClose={closeDialog} onSave={(p) => { setPage(p); setDirty(true) }} />}
      {dialog?.kind === 'media' && <MediaDialog kind={dialog.mediaKind} onClose={closeDialog} onInsert={(a) => editor.chain().focus().insertMedia(a).run()} />}
      {dialog?.kind === 'bookmark' && <BookmarkDialog editor={editor} onClose={closeDialog} />}
      {dialog?.kind === 'crossref' && <CrossRefDialog editor={editor} onClose={closeDialog} />}
      {dialog?.kind === 'show' && <ShowDialog title={dialog.title} text={dialog.text} onClose={closeDialog} />}
      {dialog?.kind === 'addons' && (
        <AddonsDialog addons={addons} onChange={setAddons} onClose={closeDialog} editId={dialog.editId}
          onRun={(a) => { setDialog(null); void runAddon(a) }} styles={allStyles(docStyles)} fonts={fonts} />
      )}
      {dialog?.kind === 'themes' && (
        <ThemesDialog initialTab={dialog.tab} docStyles={docStyles} fonts={fonts} onClose={closeDialog}
          onApplyDoc={applyDocTheme} onAppTheme={(t) => setAppThemeId(t.id)} />
      )}
      {ask && <AskDialog question={ask.question} initial={ask.initial} onDone={(v) => { ask.resolve(v); setAsk(null) }} />}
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
      <button className="primary" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open}><Download />Export<ChevronDown className="caret" /></button>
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
