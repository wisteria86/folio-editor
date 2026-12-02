// Presentation mode: the PowerPoint-style editor shown when a .pptx is open or a new
// presentation is started. It owns its own top bar, ribbon, panes, shortcuts and file handling.
import { registerDeckFonts } from './fonts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ChevronDown, ClipboardPaste, Copy, CopyPlus, Download, FilePlus2, FolderOpen, LayoutGrid, Link, Minus, MonitorPlay, PanelLeft, Play, Plus, Redo2, Save, Scissors,
  Search, Square, StickyNote, Trash2, Undo2, BringToFront, SendToBack, Type, EyeOff, RotateCcw, Crop, Captions, Paintbrush,
} from 'lucide-react'
import { platform, desktop, base64ToBytes, bytesToBase64, modKey, BINARY, PRESENTATION_EXTS, type OpenedFile } from '../lib/platform'
import { activeAppThemeId, applyAppTheme, loadAppThemes } from '../lib/themes'
import { useFonts } from '../components/FormatDialogs'
import type { DialogKind, SlidesApi, TableOp, TextCmd, View } from './api'
import type { AnimClass, AnimEffect, ChartKind, Deck, Dir, El, Fill, ImageEl, LayoutId, ShapeEl, Slide, TableEl, Theme } from './model'
import { applyLayout, clone, defaultChart, defaultTable, deckText, layoutDef, newDeck, newId, newSlide, resolveColor, shapeEl, slideTitle, stripHtml, textBox, textToHtml } from './model'
import { useDeck, mapSlide, mapEls, type Editing } from './store'
import { Canvas, type DrawKind } from './Canvas'
import { SlideRibbon } from './SlideRibbon'
import { SlideShow, PresenterView } from './Show'
import { AltDialog, ChartDataDialog, CropDialog, HeaderFooterDialog, ImageUrlDialog, LinkDialog, NewDialog, ReplaceDialog, SizeDialog, SlidesPalette, type PaletteCmd } from './SlideDialogs'
import { AnimPane, ContextMenu, FormatPane, NotesPane, Preview, PrintPages, Sorter, ThumbsPane, type CtxItem } from './SlidePanes'
import { changeCase, editingBody, exec, onWhole, selectionState, setBlockStyle, setSelFontSize, stripInline, FONT_SIZES, type SelState } from './richtext'

const baseName = (n: string) => n.replace(/\.[^.]+$/, '')
const CLIP_TYPE = 'application/x-folio-slides'

interface Toast { id: number; text: string; kind?: 'error' | 'ok' }
interface Meta { name: string; path: string | null; format: 'pptx' | null }
export interface SlidesStart { deck?: Deck; file?: OpenedFile; name?: string; recovered?: boolean; chooser?: boolean }

const blankDeck = () => {
  const d = newDeck()
  return d
}

/** Copies slides with fresh ids for the slides, elements and animations. */
function cloneSlide(s: Slide): Slide {
  const map = new Map<string, string>()
  const elements = s.elements.map((e) => { const id = newId(); map.set(e.id, id); return { ...clone(e), id } })
  return { ...clone(s), id: newId('s'), elements, anims: s.anims.map((a) => ({ ...a, id: newId('a'), el: map.get(a.el) || a.el })) }
}

function loadImage(src: string): Promise<{ w: number; h: number }> {
  return new Promise((res) => { const i = new Image(); i.onload = () => res({ w: i.naturalWidth || 400, h: i.naturalHeight || 300 }); i.onerror = () => res({ w: 400, h: 300 }); i.src = src })
}
const readAsDataUrl = (f: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.onerror = () => rej(r.error); r.readAsDataURL(f) })

function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.onchange = () => resolve(input.files?.[0] || null)
    input.click()
  })
}

export default function SlidesApp({ start, onOpenDocument }: { start: SlidesStart; onOpenDocument: (f: OpenedFile | null) => void }) {
  const store = useDeck(start.deck || blankDeck())
  const { deck } = store
  registerDeckFonts(deck)
  const [meta, setMeta] = useState<Meta>({ name: start.name || (start.deck ? 'Presentation' : 'Presentation'), path: null, format: null })
  const [dirty, setDirty] = useState(!!start.recovered)
  const [cur, setCurRaw] = useState(0)
  const [picked, setPicked] = useState<number[]>([])
  const [sel, setSelRaw] = useState<string[]>([])
  const [editing, setEditingRaw] = useState<Editing | null>(null)
  const [tableSel, setTableSel] = useState<[number, number, number, number] | null>(null)
  const [draw, setDraw] = useState<DrawKind | null>(null)
  const [textState, setTextState] = useState<SelState | null>(null)
  const [dialog, setDialog] = useState<DialogKind | null>(null)
  const [newOpen, setNewOpen] = useState(!!start.chooser)
  const [ctx, setCtx] = useState<{ x: number; y: number; items: CtxItem[] } | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [warnings, setWarnings] = useState<string[] | null>(null)
  const [show, setShow] = useState<{ presenter: boolean; external: boolean; start: number; loop: boolean } | null>(null)
  const [preview, setPreview] = useState<'transition' | 'anims' | null>(null)
  const [printing, setPrinting] = useState<null | { notes: boolean }>(null)
  const [scale, setScale] = useState(1)
  const [zoomSetting, setZoomSetting] = useState<number | 'fit'>('fit')
  const [notesH, setNotesH] = useState(() => +(localStorage.getItem('folio-notes-h') || 110))
  const [dark, setDark] = useState(() => (loadAppThemes().find((t) => t.id === activeAppThemeId())?.base || 'light') === 'dark')
  const [panes, setPanes] = useState(() => {
    try { return { thumbs: true, notes: true, grid: false, ...JSON.parse(localStorage.getItem('folio-slides-view') || '{}') } as { thumbs: boolean; notes: boolean; grid: boolean } } catch { return { thumbs: true, notes: true, grid: false } }
  })
  const [side, setSide] = useState<View['side']>(null)
  const [sorter, setSorter] = useState(false)
  const sysFonts = useFonts()
  // Fonts embedded in an opened PowerPoint file show in the font list too.
  const fonts = useMemo(() => {
    const extra = [...new Set((deck.fonts || []).map((f) => f.family))].filter((f) => !sysFonts.some((v) => v.label === f))
    return extra.length ? [...sysFonts, ...extra.map((f) => ({ label: f, value: /\s/.test(f) ? `"${f}"` : f }))].sort((a, b) => a.label.localeCompare(b.label)) : sysFonts
  }, [sysFonts, deck.fonts])
  const clip = useRef<{ els?: El[]; slides?: Slide[] } | null>(null)
  useEffect(() => { localStorage.setItem('folio-slides-view', JSON.stringify(panes)) }, [panes])
  useEffect(() => { localStorage.setItem('folio-notes-h', String(notesH)) }, [notesH])

  const curIdx = Math.min(cur, deck.slides.length - 1)
  const slide = deck.slides[curIdx]
  const selected = useMemo(() => slide.elements.filter((e) => sel.includes(e.id)), [slide, sel])

  const toast = useCallback((text: string, kind?: Toast['kind']) => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t, { id, text, kind }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 3500)
  }, [])

  // ---- State changes ----
  const update = useCallback((fn: (d: Deck) => Deck, key?: string) => {
    const before = store.current.current
    store.update(fn, key)
    if (store.current.current !== before) setDirty(true)
  }, [store])
  const curRef = useRef(curIdx); curRef.current = curIdx
  const selRef = useRef(sel); selRef.current = sel
  const changeSlide = useCallback((fn: (s: Slide) => Slide, key?: string) => update((d) => mapSlide(d, curRef.current, fn), key), [update])
  const changeSel = useCallback((fn: (e: El) => El, key?: string) => changeSlide((s) => mapEls(s, selRef.current, fn), key), [changeSlide])
  const changeEls = useCallback((fn: (els: El[]) => El[], key?: string, silent?: boolean) => {
    const before = store.current.current
    store.update((d) => mapSlide(d, curRef.current, (s) => { const elements = fn(s.elements); return elements === s.elements ? s : { ...s, elements } }), key, silent)
    if (!silent && store.current.current !== before) setDirty(true)
  }, [store])

  const setEditing = useCallback((e: Editing | null) => { setEditingRaw(e); if (!e) { setTextState(null); setTableSel(null) } }, [])
  const setSel = useCallback((ids: string[]) => { setSelRaw(ids); setEditingRaw((e) => e && ids.includes(e.id) ? e : null) }, [])
  const setCur = useCallback((i: number) => { setCurRaw(i); setSelRaw([]); setEditingRaw(null); setTableSel(null); setPicked([]) }, [])

  // Keep the selection valid after undo, slide deletion and the like.
  useEffect(() => {
    if (cur > deck.slides.length - 1) setCurRaw(deck.slides.length - 1)
    const ids = new Set(slide.elements.map((e) => e.id))
    if (sel.some((id) => !ids.has(id))) setSelRaw(sel.filter((id) => ids.has(id)))
    if (editing && !ids.has(editing.id)) setEditingRaw(null)
  }, [deck, cur, slide, sel, editing])

  // Formatting state of the text being edited, for the ribbon.
  useEffect(() => {
    if (!editing) return
    const upd = () => setTextState(selectionState())
    document.addEventListener('selectionchange', upd)
    upd()
    return () => document.removeEventListener('selectionchange', upd)
  }, [editing])

  const targets = useCallback(() => picked.length > 1 && picked.includes(curRef.current) ? [...picked].sort((a, b) => a - b) : [curRef.current], [picked])

  // ---- Slides ----
  const newSlideAt = useCallback((layout?: LayoutId) => {
    const s = store.current.current.slides[curRef.current]
    const id: LayoutId = layout || (s.layout === 'title' ? 'content' : s.layout === 'blank' || s.layout === 'section' ? s.layout : s.layout)
    const fresh = newSlide(id, store.current.current)
    update((d) => { const slides = d.slides.slice(); slides.splice(curRef.current + 1, 0, fresh); return { ...d, slides } })
    setCur(curRef.current + 1)
  }, [store, update, setCur])

  const duplicateSlides = useCallback(() => {
    const t = targets()
    update((d) => { const slides = d.slides.slice(); const copies = t.map((i) => cloneSlide(d.slides[i])); slides.splice(t[t.length - 1] + 1, 0, ...copies); return { ...d, slides } })
    setCur(t[t.length - 1] + 1)
  }, [targets, update, setCur])

  const deleteSlides = useCallback(() => {
    const t = new Set(targets())
    update((d) => {
      const slides = d.slides.filter((_, i) => !t.has(i))
      return { ...d, slides: slides.length ? slides : [newSlide('title', d)] }
    })
    setCur(Math.max(0, Math.min(...t) - (Math.min(...t) > 0 ? 1 : 0)))
  }, [targets, update, setCur])

  const moveSlides = useCallback((from: number[], to: number) => {
    const set = new Set(from)
    update((d) => {
      const moving = d.slides.filter((_, i) => set.has(i))
      const rest = d.slides.filter((_, i) => !set.has(i))
      const at = to - from.filter((i) => i < to).length
      rest.splice(at, 0, ...moving)
      return { ...d, slides: rest }
    })
    const at = to - from.filter((i) => i < to).length
    setCurRaw(at); setPicked(from.length > 1 ? from.map((_, k) => at + k) : [])
  }, [update])

  const setLayout = useCallback((id: LayoutId) => {
    const t = new Set(targets())
    update((d) => ({ ...d, slides: d.slides.map((s, i) => t.has(i) ? applyLayout(s, id, d) : s) }))
  }, [targets, update])
  const resetSlide = useCallback(() => {
    const t = new Set(targets())
    update((d) => ({ ...d, slides: d.slides.map((s, i) => t.has(i) ? applyLayout(s, s.layout, d) : s) }))
    toast('Placeholders are back in their layout positions.')
  }, [targets, update, toast])
  const toggleHidden = useCallback(() => {
    const t = new Set(targets())
    const hide = !store.current.current.slides[curRef.current].hidden
    update((d) => ({ ...d, slides: d.slides.map((s, i) => t.has(i) ? { ...s, hidden: hide || undefined } : s) }))
  }, [targets, update, store])

  // ---- Objects ----
  const addEls = useCallback((els: El[], edit = false) => {
    changeEls((list) => [...list, ...els], 'insert')
    setSelRaw(els.map((e) => e.id))
    setEditingRaw(edit && els.length === 1 ? { id: els[0].id } : null)
    setDraw(null)
  }, [changeEls])

  const addImage = useCallback(async (src: string, at?: { x: number; y: number }, into?: string) => {
    const d = store.current.current
    const s = d.slides[curRef.current]
    const { w: nw, h: nh } = await loadImage(src)
    // Fill a picture placeholder (the selected one, or an empty one on the slide), like PowerPoint.
    const ph = s.elements.find((e) => e.id === into) || (!at ? s.elements.find((e) => e.type === 'shape' && e.ph?.type === 'pic' && !e.html && (selRef.current.includes(e.id) || true)) : undefined)
    if (ph && (ph.type === 'shape' && ph.ph?.type === 'pic' || ph.id === into)) {
      const r = nw / nh, br = ph.w / ph.h
      const crop = r > br ? { l: (1 - br / r) / 2, r: (1 - br / r) / 2, t: 0, b: 0 } : { t: (1 - r / br) / 2, b: (1 - r / br) / 2, l: 0, r: 0 }
      const img: ImageEl = { id: newId(), type: 'image', src, x: ph.x, y: ph.y, w: ph.w, h: ph.h, line: null, crop, name: 'Picture', ph: ph.type === 'shape' ? ph.ph : undefined }
      changeEls((list) => list.map((e) => e.id === ph.id ? img : e), 'insert')
      setSelRaw([img.id])
      return
    }
    const max = Math.min(d.w * 0.6, d.h * 0.7 * nw / nh, nw)
    const w = Math.max(20, max), h = w * nh / nw
    const cx = at ? at.x : d.w / 2, cy = at ? at.y : d.h / 2
    addEls([{ id: newId(), type: 'image', src, x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), w: Math.round(w), h: Math.round(h), line: null, name: 'Picture' }])
  }, [store, changeEls, addEls])

  const insertImage = useCallback(async () => {
    const f = await pickFile('image/*')
    if (f) await addImage(await readAsDataUrl(f))
  }, [addImage])

  const insertTable = useCallback((rows: number, cols: number) => {
    const d = store.current.current
    const w = Math.min(d.w * 0.84, cols * 200)
    const table = defaultTable(rows, cols, w)
    const h = rows * 40
    const el: TableEl = { id: newId(), type: 'table', x: Math.round((d.w - w) / 2), y: Math.round(Math.max(d.h * 0.25, (d.h - h) / 2)), w, h, table, name: 'Table' }
    // Into an empty content placeholder, as PowerPoint does.
    const ph = d.slides[curRef.current].elements.find((e) => e.type === 'shape' && (e.ph?.type === 'body' || e.ph?.type === 'obj') && !e.html && e.ph.idx != null)
    if (ph) { el.x = ph.x; el.y = ph.y; el.w = ph.w; el.table = defaultTable(rows, cols, ph.w); changeEls((list) => list.map((e) => e.id === ph.id ? el : e), 'insert'); setSelRaw([el.id]); setEditingRaw({ id: el.id, cell: [0, 0] }); return }
    addEls([el])
    setEditingRaw({ id: el.id, cell: [0, 0] })
  }, [store, changeEls, addEls])

  const insertChart = useCallback((kind: ChartKind) => {
    const d = store.current.current
    const ph = d.slides[curRef.current].elements.find((e) => e.type === 'shape' && (e.ph?.type === 'body' || e.ph?.type === 'obj') && !e.html && e.ph.idx != null)
    const box = ph ? { x: ph.x, y: ph.y, w: ph.w, h: ph.h } : { x: Math.round(d.w * 0.15), y: Math.round(d.h * 0.18), w: Math.round(d.w * 0.7), h: Math.round(d.h * 0.7) }
    const el: El = { id: newId(), type: 'chart', ...box, chart: defaultChart(kind), name: 'Chart' }
    if (ph) { changeEls((list) => list.map((e) => e.id === ph.id ? el : e), 'insert'); setSelRaw([el.id]) }
    else addEls([el])
    setDialog('chartData')
  }, [store, changeEls, addEls])

  const onDraw = useCallback((k: DrawKind, box: { x: number; y: number; w: number; h: number }) => {
    if (k.kind === 'text') {
      const small = box.w < 10
      const el = textBox(box.x, box.y, small ? 300 : box.w, small ? 40 : Math.max(40, box.h))
      if (!small) el.text = { ...el.text, autofit: 'resize' }
      addEls([el], true)
    } else {
      const tiny = box.w < 4 && box.h < 4
      const line = k.geom === 'line' || k.geom === 'arrowLine'
      const el = shapeEl(k.geom, box.x, box.y, tiny ? (line ? 160 : 120) : box.w, tiny ? (line ? 0 : 120) : box.h)
      addEls([el])
    }
  }, [addEls])

  const arrange = useCallback((op: 'front' | 'back' | 'forward' | 'backward') => {
    const ids = new Set(selRef.current)
    if (!ids.size) return
    changeEls((list) => {
      const mine = list.filter((e) => ids.has(e.id)), rest = list.filter((e) => !ids.has(e.id))
      if (op === 'front') return [...rest, ...mine]
      if (op === 'back') { const firstFree = rest.findIndex((e) => !e.locked); const at = firstFree < 0 ? rest.length : firstFree; return [...rest.slice(0, at), ...mine, ...rest.slice(at)] }
      const out = list.slice()
      if (op === 'forward') { for (let i = out.length - 2; i >= 0; i--) if (ids.has(out[i].id) && !ids.has(out[i + 1].id)) [out[i], out[i + 1]] = [out[i + 1], out[i]] }
      else { for (let i = 1; i < out.length; i++) if (ids.has(out[i].id) && !ids.has(out[i - 1].id) && !out[i - 1].locked) [out[i], out[i - 1]] = [out[i - 1], out[i]] }
      return out
    }, 'arrange')
  }, [changeEls])

  const align = useCallback((op: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'hdist' | 'vdist') => {
    const d = store.current.current
    const els = d.slides[curRef.current].elements.filter((e) => selRef.current.includes(e.id))
    if (!els.length) return
    const box = els.length === 1 ? { x: 0, y: 0, r: d.w, b: d.h } : { x: Math.min(...els.map((e) => e.x)), y: Math.min(...els.map((e) => e.y)), r: Math.max(...els.map((e) => e.x + e.w)), b: Math.max(...els.map((e) => e.y + e.h)) }
    const pos = new Map<string, Partial<El>>()
    if (op === 'hdist' || op === 'vdist') {
      const h = op === 'hdist'
      const sorted = [...els].sort((a, b) => h ? a.x + a.w / 2 - (b.x + b.w / 2) : a.y + a.h / 2 - (b.y + b.h / 2))
      const total = sorted.reduce((s, e) => s + (h ? e.w : e.h), 0)
      const gap = ((h ? box.r - box.x : box.b - box.y) - total) / Math.max(1, sorted.length - 1)
      let p = h ? box.x : box.y
      for (const e of sorted) { pos.set(e.id, h ? { x: Math.round(p) } : { y: Math.round(p) }); p += (h ? e.w : e.h) + gap }
    } else {
      for (const e of els) {
        pos.set(e.id, {
          left: { x: box.x }, center: { x: Math.round((box.x + box.r - e.w) / 2) }, right: { x: box.r - e.w },
          top: { y: box.y }, middle: { y: Math.round((box.y + box.b - e.h) / 2) }, bottom: { y: box.b - e.h },
        }[op])
      }
    }
    changeEls((list) => list.map((e) => pos.has(e.id) ? { ...e, ...pos.get(e.id) } as El : e), 'align')
  }, [store, changeEls])

  const deleteSel = useCallback(() => {
    const ids = new Set(selRef.current)
    if (!ids.size) return
    update((d) => mapSlide(d, curRef.current, (s) => ({ ...s, elements: s.elements.filter((e) => !ids.has(e.id)), anims: s.anims.filter((a) => !ids.has(a.el)) })))
    setSelRaw([]); setEditingRaw(null)
  }, [update])

  const pasteEls = useCallback((els: El[]) => {
    const existing = new Set(store.current.current.slides[curRef.current].elements.map((e) => e.id))
    const copies = els.map((e) => ({ ...clone(e), id: newId(), locked: undefined, ...(existing.has(e.id) || [...existing].length ? { x: e.x + (existing.has(e.id) ? 20 : 0), y: e.y + (existing.has(e.id) ? 20 : 0) } : {}) }) as El)
    addEls(copies)
  }, [store, addEls])

  const duplicateSel = useCallback(() => {
    if (!selRef.current.length) { duplicateSlides(); return }
    const els = store.current.current.slides[curRef.current].elements.filter((e) => selRef.current.includes(e.id))
    addEls(els.map((e) => ({ ...clone(e), id: newId(), x: e.x + 20, y: e.y + 20 }) as El))
  }, [store, addEls, duplicateSlides])

  const copySel = useCallback((cut: boolean) => {
    const s = store.current.current.slides[curRef.current]
    const els = s.elements.filter((e) => selRef.current.includes(e.id))
    if (els.length) {
      clip.current = { els: clone(els) }
      const text = els.map((e) => e.type === 'shape' ? stripHtml(e.html) : '').filter(Boolean).join('\n')
      void navigator.clipboard?.writeText(text || ' ').catch(() => {})
      if (cut) deleteSel()
      return true
    }
    if (document.activeElement?.closest('.sl-thumbs, .sl-sorter')) {
      const t = targets()
      clip.current = { slides: t.map((i) => clone(store.current.current.slides[i])) }
      if (cut) deleteSlides()
      return true
    }
    return false
  }, [store, deleteSel, deleteSlides, targets])

  const pasteSlides = useCallback((slides: Slide[]) => {
    const copies = slides.map(cloneSlide)
    update((d) => { const list = d.slides.slice(); list.splice(curRef.current + 1, 0, ...copies); return { ...d, slides: list } })
    setCur(curRef.current + 1)
  }, [update, setCur])

  const pasteText = useCallback((text: string) => {
    const d = store.current.current
    const el = textBox(Math.round(d.w * 0.2), Math.round(d.h * 0.4), Math.round(d.w * 0.6), 50)
    el.html = textToHtml(text)
    addEls([el])
  }, [store, addEls])

  const clipboard = useCallback((op: 'cut' | 'copy' | 'paste') => {
    if (editingBody()) { document.execCommand(op); if (op === 'paste') navigator.clipboard?.readText().then((t) => document.execCommand('insertText', false, t)).catch(() => {}); return }
    if (op !== 'paste') { if (!copySel(op === 'cut')) toast('Select something to copy first.'); return }
    const c = clip.current
    if (c?.els) pasteEls(c.els)
    else if (c?.slides) pasteSlides(c.slides)
    else navigator.clipboard?.readText().then((t) => { if (t.trim()) pasteText(t) }).catch(() => toast(`Use ${modKey}+V to paste from other apps.`))
  }, [copySel, pasteEls, pasteSlides, pasteText, toast])

  // ---- Text formatting ----
  const textCmd = useCallback((c: TextCmd) => {
    const d = store.current.current
    const theme = d.theme
    const famName = (v: string) => v.startsWith('+mj:') ? theme.fonts.major : v.startsWith('+mn:') ? theme.fonts.minor : v
    const famVal = (v: string) => v.startsWith('+mj:') ? '+mj' : v.startsWith('+mn:') ? '+mn' : v
    const body = editingBody()
    const stepSize = (cur: number, up: boolean) => up ? FONT_SIZES.find((n) => n > cur) ?? cur + 8 : [...FONT_SIZES].reverse().find((n) => n < cur) ?? Math.max(1, cur - 1)
    const onBody = (root: HTMLElement, whole: boolean, curSize: number) => {
      switch (c.k) {
        case 'bold': exec('bold'); break
        case 'italic': exec('italic'); break
        case 'underline': exec('underline'); break
        case 'strike': exec('strikeThrough'); break
        case 'sup': exec('superscript'); break
        case 'sub': exec('subscript'); break
        case 'ul': exec('insertUnorderedList'); break
        case 'ol': exec('insertOrderedList'); break
        case 'indent': exec('indent'); break
        case 'outdent': exec('outdent'); break
        case 'clear': exec('removeFormat'); break
        case 'grow': setSelFontSize(stepSize(curSize, true), root); break
        case 'shrink': setSelFontSize(stepSize(curSize, false), root); break
        case 'size': setSelFontSize(c.v, root); break
        case 'family': exec('fontName', famName(c.v)); break
        case 'color': exec('foreColor', c.v ? resolveColor(c.v, theme) : resolveColor('tx1', theme)); break
        case 'highlight': exec('hiliteColor', c.v || 'transparent'); break
        case 'align': exec({ left: 'justifyLeft', center: 'justifyCenter', right: 'justifyRight', justify: 'justifyFull' }[c.v]); break
        case 'lineSpacing': setBlockStyle(root, 'lineHeight', String(c.v)); break
        case 'case': changeCase(root, c.v, whole); break
        case 'olType': {
          const s = window.getSelection()
          let n: Node | null = s?.focusNode || null
          let ol = n ? (n.nodeType === 3 ? n.parentElement : n as HTMLElement)?.closest('ol') : null
          if (!ol || !root.contains(ol)) { exec('insertOrderedList'); n = window.getSelection()?.focusNode || null; ol = n ? (n.nodeType === 3 ? n.parentElement : n as HTMLElement)?.closest('ol') : null }
          if (whole) root.querySelectorAll('ol').forEach((o) => o.setAttribute('type', c.v))
          else if (ol) ol.setAttribute('type', c.v)
          break
        }
      }
    }
    if (body) {
      const sz = textState?.size || 18
      onBody(body, false, sz)
      body.dispatchEvent(new Event('input', { bubbles: true }))
      setTextState(selectionState())
      return
    }
    // A selected box, not being edited: the command applies to all of its text.
    const els = d.slides[curRef.current].elements.filter((e) => selRef.current.includes(e.id))
    if (!els.length) return
    const boxWide = ['bold', 'italic', 'size', 'grow', 'shrink', 'family', 'color', 'align', 'lineSpacing']
    changeEls((list) => list.map((e) => {
      if (!selRef.current.includes(e.id)) return e
      if (e.type === 'table' || e.type === 'chart') {
        if (!boxWide.includes(c.k)) return e
        const t = e.type === 'table' ? e.table.text : (e.chart.text || { size: 12 })
        const n = { ...t }
        if (c.k === 'bold') n.bold = !t.bold
        else if (c.k === 'italic') n.italic = !t.italic
        else if (c.k === 'size') n.size = c.v
        else if (c.k === 'grow' || c.k === 'shrink') n.size = stepSize(t.size || 18, c.k === 'grow')
        else if (c.k === 'family') n.family = famVal(c.v)
        else if (c.k === 'color') n.color = c.v || 'tx1'
        else if (c.k === 'align') n.align = c.v
        else if (c.k === 'lineSpacing') n.lineSpacing = c.v
        if (e.type === 'table') {
          const strip = c.k === 'size' || c.k === 'grow' || c.k === 'shrink' ? 'fontSize' : c.k === 'family' ? 'fontFamily' : c.k === 'color' ? 'color' : c.k === 'bold' ? 'fontWeight' : c.k === 'italic' ? 'fontStyle' : c.k === 'align' ? 'textAlign' : 'lineHeight'
          return { ...e, table: { ...e.table, text: n, rows: e.table.rows.map((r) => ({ ...r, cells: r.cells.map((cl) => ({ ...cl, html: stripInline(cl.html, strip) })) })) } }
        }
        return { ...e, chart: { ...e.chart, text: n } }
      }
      if (e.type !== 'shape') return e
      const t = e.text
      if (boxWide.includes(c.k)) {
        const n = { ...t }
        let html = e.html
        if (c.k === 'bold') { n.bold = !t.bold; html = stripInline(html, 'fontWeight') }
        else if (c.k === 'italic') { n.italic = !t.italic; html = stripInline(html, 'fontStyle') }
        else if (c.k === 'size') { n.size = c.v; html = stripInline(html, 'fontSize') }
        else if (c.k === 'grow' || c.k === 'shrink') { n.size = stepSize(t.size || 18, c.k === 'grow'); html = stripInline(html, 'fontSize') }
        else if (c.k === 'family') { n.family = famVal(c.v); html = stripInline(html, 'fontFamily') }
        else if (c.k === 'color') { n.color = c.v || 'tx1'; html = stripInline(html, 'color') }
        else if (c.k === 'align') { n.align = c.v; html = stripInline(html, 'textAlign') }
        else if (c.k === 'lineSpacing') { n.lineSpacing = c.v; html = stripInline(html, 'lineHeight') }
        return { ...e, text: n, html }
      }
      const node = document.querySelector<HTMLElement>(`.sl-scaled .txt-body[data-el="${e.id}"]`)
      if (!node || !e.html) return e
      const html = c.k === 'clear' ? (() => { const x = document.createElement('div'); x.innerHTML = e.html; x.querySelectorAll('[style]').forEach((q) => q.removeAttribute('style')); x.querySelectorAll('b,strong,i,em,u,s,strike,sup,sub,font').forEach((q) => q.replaceWith(...Array.from(q.childNodes))); return x.innerHTML })()
        : onWhole(node, () => onBody(node, true, t.size || 18))
      return { ...e, html, text: c.k === 'clear' ? { ...t, bold: undefined, italic: undefined } : t }
    }), 'fmt')
  }, [store, changeEls, textState])

  // ---- Design ----
  const applyTheme = useCallback((t: Theme, keepColors?: boolean) => {
    update((d) => ({ ...d, theme: keepColors ? t : { ...t, id: t.id } }))
  }, [update])
  const setBackground = useCallback((f: Fill | null, all?: boolean) => {
    const t = new Set(targets())
    update((d) => ({ ...d, slides: d.slides.map((s, i) => all || t.has(i) ? { ...s, background: f } : s) }), all ? undefined : 'bg')
  }, [targets, update])

  const previewSoon = useRef(0)
  const addAnim = useCallback((cls: AnimClass, effect: AnimEffect, dir?: Dir) => {
    const ids = selRef.current
    if (!ids.length) { toast('Select something on the slide first.'); return }
    const dur = effect === 'appear' ? 1 : effect === 'wheel' || effect === 'spin' ? 1000 : 500
    changeSlide((s) => ({ ...s, anims: [...s.anims, ...ids.map((el, i) => ({ id: newId('a'), el, cls, effect, start: i === 0 ? 'click' as const : 'with' as const, dur, delay: 0, dir: dir || (effect === 'fly' || effect === 'wipe' ? 'd' as Dir : undefined) }))] }))
    clearTimeout(previewSoon.current)
    previewSoon.current = window.setTimeout(() => setPreview('anims'), 60)
  }, [changeSlide, toast])

  // ---- Tables ----
  const tableOp = useCallback((op: TableOp) => {
    const s = store.current.current.slides[curRef.current]
    const el = s.elements.find((e) => e.type === 'table' && (selRef.current.includes(e.id))) as TableEl | undefined
    if (!el) return
    const [r, c] = (editing?.id === el.id && editing.cell) || [0, 0]
    const t = clone(el.table)
    const ncols = t.cols.length
    const blankRow = (h: number) => ({ h, cells: Array.from({ length: ncols }, () => ({ html: '' })) })
    let next: TableEl | null = el
    switch (op) {
      case 'rowAbove': t.rows.splice(r, 0, blankRow(t.rows[r].h)); break
      case 'rowBelow': t.rows.splice(r + 1, 0, blankRow(t.rows[r].h)); break
      case 'colLeft': case 'colRight': {
        const at = op === 'colLeft' ? c : c + 1
        t.cols.splice(at, 0, t.cols[c])
        t.rows.forEach((row) => row.cells.splice(at, 0, { html: '' }))
        const sum = t.cols.reduce((a, b) => a + b, 0)
        t.cols = t.cols.map((w) => w * el.w / sum)
        break
      }
      case 'delRow': if (t.rows.length <= 1) next = null; else t.rows.splice(r, 1); break
      case 'delCol': if (t.cols.length <= 1) next = null; else { const w = t.cols[c]; t.cols.splice(c, 1); t.rows.forEach((row) => row.cells.splice(c, 1)); t.cols = t.cols.map((x) => x + w / t.cols.length) } break
      case 'merge': {
        const ts = tableSel
        if (!ts) { toast('Shift+click another cell to choose the cells to merge.'); return }
        const [r0, c0, r1, c1] = ts
        const texts: string[] = []
        for (let i = r0; i <= r1; i++) for (let j = c0; j <= c1; j++) {
          const cell = t.rows[i].cells[j]
          if (cell.html && stripHtml(cell.html)) texts.push(cell.html)
          if (i !== r0 || j !== c0) t.rows[i].cells[j] = { ...cell, html: '', merged: true, colSpan: undefined, rowSpan: undefined }
        }
        t.rows[r0].cells[c0] = { ...t.rows[r0].cells[c0], html: texts.join(''), colSpan: c1 - c0 + 1 > 1 ? c1 - c0 + 1 : undefined, rowSpan: r1 - r0 + 1 > 1 ? r1 - r0 + 1 : undefined, merged: undefined }
        setTableSel(null)
        setEditingRaw({ id: el.id, cell: [r0, c0] })
        break
      }
      case 'split': {
        const cell = t.rows[r].cells[c]
        const rs = cell.rowSpan || 1, cs = cell.colSpan || 1
        if (rs === 1 && cs === 1) { toast('This cell isn’t merged.'); return }
        for (let i = r; i < r + rs; i++) for (let j = c; j < c + cs; j++) if (t.rows[i]?.cells[j]) t.rows[i].cells[j] = { ...t.rows[i].cells[j], merged: undefined, colSpan: undefined, rowSpan: undefined }
        break
      }
      case 'distCols': { const w = el.w / ncols; t.cols = t.cols.map(() => w); break }
      case 'distRows': { const h = t.rows.reduce((a, x) => a + x.h, 0) / t.rows.length; t.rows = t.rows.map((x) => ({ ...x, h })); break }
    }
    if (next) next = { ...el, table: t, h: t.rows.reduce((a, x) => a + x.h, 0), w: t.cols.reduce((a, b) => a + b, 0) }
    changeEls((list) => next ? list.map((e) => e.id === el.id ? next! : e) : list.filter((e) => e.id !== el.id), 'table')
    if (!next) { setSelRaw([]); setEditingRaw(null) }
    else if (editing?.id === el.id && editing.cell) {
      const [er, ec] = editing.cell
      if (op === 'delRow') setEditingRaw({ id: el.id, cell: [Math.min(er, t.rows.length - 1), ec] })
      if (op === 'delCol') setEditingRaw({ id: el.id, cell: [er, Math.min(ec, t.cols.length - 1)] })
    }
  }, [store, editing, tableSel, changeEls, toast])

  // ---- Files ----
  const loadPresentation = useCallback(async (f: OpenedFile) => {
    try {
      toast(`Opening ${f.name}…`)
      const { importPptx } = await import('./pptxImport')
      const res = await importPptx(base64ToBytes(f.base64!))
      store.reset(res.deck)
      setCur(0)
      const ext = f.ext.toLowerCase()
      setMeta({ name: ext === 'pptx' ? f.name : `${baseName(f.name)}.pptx`, path: ext === 'pptx' ? f.path || null : null, format: 'pptx' })
      setDirty(false)
      setWarnings(res.warnings.length ? res.warnings : null)
      if (!res.warnings.length) toast(`Opened ${f.name}`, 'ok')
      void platform.clearRecovery()
    } catch (err) {
      console.error(err)
      toast(`Couldn't open ${f.name}: ${(err as Error).message}`, 'error')
    }
  }, [store, setCur, toast])

  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    if (start.file) void loadPresentation(start.file)
    else if (start.recovered) toast('Recovered your unsaved presentation. Save it to keep it.', 'ok')
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const confirmDiscard = useCallback(() => !dirty || window.confirm(`Discard unsaved changes to “${baseName(meta.name)}”?`), [dirty, meta.name])

  const openAny = useCallback(async (f: OpenedFile) => {
    if (PRESENTATION_EXTS.has(f.ext.toLowerCase())) await loadPresentation(f)
    else onOpenDocument(f)
  }, [loadPresentation, onOpenDocument])

  const open = useCallback(async () => {
    if (!confirmDiscard()) return
    const f = await platform.openDialog()
    if (f) await openAny(f)
  }, [confirmDiscard, openAny])

  const writePptx = useCallback(async (saveAs: boolean) => {
    const name = baseName(meta.name) || 'Presentation'
    try {
      setEditing(null)
      const { exportPptx } = await import('./pptxExport')
      const bytes = await exportPptx({ ...store.current.current, title: store.current.current.title || name })
      return await platform.save({ path: saveAs ? null : meta.path, format: 'pptx', data: bytesToBase64(bytes), encoding: 'base64', suggestedName: `${name}.pptx`, saveAs: saveAs || !meta.path })
    } catch (err) {
      console.error(err)
      toast(`Couldn't save: ${(err as Error).message}`, 'error')
      return null
    }
  }, [meta, store, toast, setEditing])

  const save = useCallback(async (saveAs = false) => {
    const res = await writePptx(saveAs)
    if (!res) return false
    setMeta({ name: res.name, path: res.path || null, format: 'pptx' })
    setDirty(false)
    void platform.clearRecovery()
    toast(`Saved ${res.name}`, 'ok')
    return true
  }, [writePptx, toast])

  const printOrPdf = useCallback(async (kind: 'pdf' | 'print', notes = false) => {
    setEditing(null); setSel([])
    setPrinting({ notes })
    const d = store.current.current
    const style = document.createElement('style')
    style.id = 'slides-page-size'
    style.textContent = notes ? '@page { size: A4 portrait; margin: 14mm; }' : `@page { size: ${d.w}px ${d.h}px; margin: 0; }`
    document.head.appendChild(style)
    document.body.classList.add('printing-slides')
    try {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      await document.fonts?.ready
      await Promise.all(Array.from(document.querySelectorAll<HTMLImageElement>('.slides-print img')).map((i) => i.complete ? null : new Promise((r) => { i.onload = i.onerror = r })))
      if (kind === 'pdf') {
        const res = await platform.exportPdf(`${baseName(meta.name)}${notes ? " - notes" : ""}.pdf`, notes ? 'A4' : { width: d.w / 96, height: d.h / 96 })
        if (res) toast(`Exported ${res.name}`, 'ok')
      } else await platform.print()
    } catch (err) {
      toast(`Couldn't ${kind === 'pdf' ? 'export the PDF' : 'print'}: ${(err as Error).message}`, 'error')
    } finally {
      style.remove()
      document.body.classList.remove('printing-slides')
      setPrinting(null)
    }
  }, [store, meta.name, toast, setEditing, setSel])

  const exportAs = useCallback(async (f: string) => {
    if (f === 'pdf') return printOrPdf('pdf')
    if (f === 'notes') return printOrPdf('pdf', true)
    if (f === 'pptx') { const res = await writePptx(true); if (res) toast(`Exported ${res.name}`, 'ok'); return }
    if (f === 'outline') {
      const d = store.current.current
      const text = d.slides.map((s, i) => `Slide ${i + 1}${slideTitle(s) ? `: ${slideTitle(s)}` : ''}\n${s.elements.filter((e): e is ShapeEl => e.type === 'shape' && !(e.ph?.type === 'title' || e.ph?.type === 'ctrTitle')).map((e) => stripHtml(e.html)).filter(Boolean).join('\n')}${s.notes ? `\n\nNotes: ${s.notes}` : ''}`).join('\n\n---\n\n')
      await platform.save({ format: 'txt', data: text, encoding: 'utf8', suggestedName: `${baseName(meta.name)}.txt`, saveAs: true })
      return
    }
    if (f === 'png') {
      toast('Saving a picture of this slide…')
      const node = document.querySelector<HTMLElement>('.sl-scaled .slide-view')
      if (!node) return
      try {
        const png = await slideToPng(node, store.current.current)
        await platform.save({ format: 'png', data: png, encoding: 'base64', suggestedName: `${baseName(meta.name)} - slide ${curRef.current + 1}.png`, saveAs: true })
      } catch (err) { toast(`Couldn't save the picture: ${(err as Error).message}`, 'error') }
    }
  }, [printOrPdf, writePptx, toast, store, meta.name])

  // ---- Slide show ----
  const startShow = useCallback(async (from: 'start' | 'current', presenter?: boolean) => {
    setEditing(null)
    const startAt = from === 'start' ? 0 : curRef.current
    const loop = localStorage.getItem('folio-show-loop') === 'on'
    const wantPresenter = presenter ?? localStorage.getItem('folio-presenter') !== 'off'
    if (desktop?.showOpen && wantPresenter) {
      const displays = await desktop.showDisplays?.().catch(() => 1) ?? 1
      if (displays > 1) {
        const res = await desktop.showOpen(store.current.current, false).catch(() => null)
        if (res?.external) { setShow({ presenter: true, external: true, start: startAt, loop }); return }
      }
    }
    setShow({ presenter: !!presenter, external: false, start: startAt, loop })
  }, [store, setEditing])

  // ---- View ----
  const view: View = { thumbs: panes.thumbs, notes: panes.notes, grid: panes.grid, dark, zoom: zoomSetting === 'fit' ? scale : zoomSetting, fit: zoomSetting === 'fit', side, sorter }
  const setView = useCallback((p: Partial<View>) => {
    if (p.thumbs != null || p.notes != null || p.grid != null) setPanes((v) => ({ thumbs: p.thumbs ?? v.thumbs, notes: p.notes ?? v.notes, grid: p.grid ?? v.grid }))
    if (p.side !== undefined) setSide(p.side)
    if (p.sorter != null) { setSorter(p.sorter); setEditing(null) }
    if (p.dark != null) {
      const t = loadAppThemes().find((x) => x.id === (p.dark ? 'dark' : 'light')) || loadAppThemes().find((x) => x.base === (p.dark ? 'dark' : 'light'))
      if (t) { applyAppTheme(t); setDark(p.dark) }
    }
  }, [setEditing])
  const setZoom = useCallback((z: number | 'fit') => setZoomSetting(z), [])
  const selectAll = useCallback(() => { setEditing(null); setSelRaw(store.current.current.slides[curRef.current].elements.filter((e) => !e.locked).map((e) => e.id)) }, [store, setEditing])

  const api: SlidesApi = {
    deck, cur: curIdx, slide, sel, selected, editing, tableSel, textState, fonts, draw,
    update, changeSlide, changeSel, setSel, setEditing, setDraw, toast,
    newSlide: newSlideAt, duplicateSlides, deleteSlides, setLayout, resetSlide, toggleHidden,
    insertImage: () => void insertImage(), insertTable, insertChart, arrange, align, deleteSel, duplicateSel, clipboard, textCmd,
    applyTheme, setBackground, addAnim, preview: (k) => { setEditing(null); setPreview(k) }, startShow: (f, p) => void startShow(f, p),
    openDialog: (k) => k === 'palette' ? setPaletteOpen(true) : setDialog(k), view, setView, setZoom, selectAll, tableOp,
  }
  const [paletteOpen, setPaletteOpen] = useState(false)

  // ---- Title, recovery, close ----
  useEffect(() => {
    const t = `${baseName(meta.name)}${dirty ? ' •' : ''} — Folio`
    document.title = t
    desktop?.setTitle(t)
  }, [meta.name, dirty])

  useEffect(() => {
    if (!dirty) return
    const t = setInterval(() => {
      void platform.writeRecovery({ savedAt: Date.now(), name: meta.name, path: meta.path, doc: { deck: store.current.current } }).catch(() => {})
    }, 5000)
    return () => clearInterval(t)
  }, [dirty, meta.name, meta.path, store])

  useEffect(() => {
    if (desktop) return
    const warn = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const actionsRef = useRef<Record<string, () => void>>({})
  actionsRef.current = {
    new: () => { if (confirmDiscard()) setNewOpen(true) },
    newDoc: () => { if (confirmDiscard()) setNewOpen(true) },
    newPresentation: () => { if (confirmDiscard()) setNewOpen(true) },
    open: () => void open(),
    save: () => void save(false),
    saveAs: () => void save(true),
    print: () => void printOrPdf('print'),
    palette: () => setPaletteOpen(true),
    theme: () => setView({ dark: !dark }),
    toolbar: () => undefined,
    focus: () => setPanes((v) => ({ ...v, thumbs: !v.thumbs })),
    history: () => toast('Version history is available for documents.'),
    'show:start': () => void startShow('start'),
    'show:current': () => void startShow('current'),
  }
  useEffect(() => {
    if (!desktop) return
    const offMenu = desktop.onMenu((id) => {
      if (show) return
      if (id.startsWith('export:')) void exportAs(id.slice(7))
      else actionsRef.current[id]?.()
    })
    const offOpen = desktop.onOpenPath(async (p) => { if (confirmDiscard()) await openAny(await desktop!.openPath(p)) })
    const offClose = desktop.onBeforeClose(async () => {
      const r = await desktop!.confirmClose({ dirty, name: baseName(meta.name) })
      if (r === 'save' && (await save(false))) await desktop!.confirmClose({ dirty: false, name: meta.name })
    })
    return () => { offMenu(); offOpen(); offClose() }
  }, [show, exportAs, confirmDiscard, openAny, dirty, meta.name, save])

  // ---- Keyboard ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (show || dialog || paletteOpen || newOpen) return
      const t = e.target as HTMLElement
      const inField = (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') && !t.closest('.sl-canvas')
      const body = editingBody()
      const mod = e.ctrlKey || e.metaKey
      const key = e.key.toLowerCase()
      const run = (fn: () => void) => { e.preventDefault(); e.stopPropagation(); fn() }
      // Shortcuts that work everywhere
      if (e.key === 'F5' && !desktop) return run(() => void startShow(e.shiftKey ? 'current' : 'start', e.altKey || undefined))
      if (e.key === 'F5' && e.altKey) return run(() => void startShow('current', true))
      const menuOwned = !!desktop && ['n', 'o', 's', 'p', 'k'].includes(key) && !e.altKey
      if (mod && !menuOwned) {
        if (key === 's') return run(() => void save(e.shiftKey))
        if (key === 'o') return run(() => void open())
        if (key === 'n' && !e.shiftKey) return run(actionsRef.current.new)
        if (key === 'p') return run(() => void printOrPdf('print'))
        if (key === 'k') return run(() => setPaletteOpen(true))
      }
      if (inField) return
      if (mod && (key === 'h' || (key === 'f' && !e.shiftKey))) return run(() => setDialog('replace'))
      if (mod && key === 'z' && !e.shiftKey) return run(() => { setEditing(null); store.undo(); setDirty(true) })
      if (mod && (key === 'y' || (key === 'z' && e.shiftKey))) return run(() => { setEditing(null); store.redo(); setDirty(true) })
      if (mod && key === 'm') return run(() => newSlideAt())
      if (body) {
        // Typing in a box
        if (e.key === 'Escape') return run(() => { setEditing(null); (document.activeElement as HTMLElement)?.blur() })
        if (mod && (e.key === ']' || e.key === '[')) return run(() => textCmd({ k: e.key === ']' ? 'grow' : 'shrink' }))
        if (mod && ['l', 'e', 'r', 'j'].includes(key) && !e.shiftKey) return run(() => textCmd({ k: 'align', v: ({ l: 'left', e: 'center', r: 'right', j: 'justify' } as const)[key as 'l'] }))
        if (mod && key === 'b') return run(() => textCmd({ k: 'bold' }))
        if (mod && key === 'i') return run(() => textCmd({ k: 'italic' }))
        if (mod && key === 'u') return run(() => textCmd({ k: 'underline' }))
        if (mod && key === '=' ) return run(() => textCmd({ k: e.shiftKey ? 'sup' : 'sub' }))
        if (e.key === 'Tab') {
          if (body.classList.contains('cell-body') && editing?.cell) {
            const el = slide.elements.find((x) => x.id === editing.id)
            if (el?.type === 'table') {
              const rows = el.table.rows.length, cols = el.table.cols.length
              let [r, c] = editing.cell
              const step = () => { if (e.shiftKey) { c--; if (c < 0) { c = cols - 1; r-- } } else { c++; if (c >= cols) { c = 0; r++ } } }
              step(); while (r >= 0 && r < rows && el.table.rows[r].cells[c]?.merged) step()
              if (r >= rows && !e.shiftKey) return run(() => { tableOp('rowBelow'); setTimeout(() => setEditingRaw({ id: el.id, cell: [rows, 0] }), 0) })
              if (r < 0) return run(() => undefined)
              return run(() => setEditingRaw({ id: el.id, cell: [r, c] }))
            }
          }
          const s = window.getSelection()
          const inList = !!(s?.focusNode && (s.focusNode.nodeType === 3 ? s.focusNode.parentElement : s.focusNode as HTMLElement)?.closest('li'))
          if (inList) return run(() => textCmd({ k: e.shiftKey ? 'outdent' : 'indent' }))
          return run(() => document.execCommand('insertText', false, '\t'))
        }
        return
      }
      // Slide or objects selected
      const inThumbs = !!t.closest?.('.sl-thumbs, .sl-sorter')
      if (e.key === 'Escape') { if (draw) return run(() => setDraw(null)); if (sel.length) return run(() => setSel([])) ; return }
      if (mod && key === 'a') return run(() => inThumbs ? setPicked(deck.slides.map((_, i) => i)) : selectAll())
      if (mod && key === 'd') return run(() => inThumbs || !sel.length ? duplicateSlides() : duplicateSel())
      if (mod && key === 'g') return run(() => toast('Grouping isn’t available yet. Select several objects with Shift+click to move them together.'))
      if (mod && (e.key === ']' || e.key === '[') && sel.length) return run(() => arrange(e.key === ']' ? (e.shiftKey ? 'front' : 'forward') : (e.shiftKey ? 'back' : 'backward')))
      if (mod && (e.key === '}' || e.key === '{') && sel.length) return run(() => arrange(e.key === '}' ? 'front' : 'back'))
      if ((e.key === 'Delete' || e.key === 'Backspace')) {
        if (sel.length && !inThumbs) return run(deleteSel)
        if (inThumbs || !sel.length) return run(deleteSlides)
      }
      if (inThumbs && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        const d = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1
        return run(() => {
          if (mod && e.shiftKey) { moveSlides(targets(), d > 0 ? Math.max(...targets()) + 2 : Math.min(...targets()) - 1); return }
          setCur(Math.max(0, Math.min(deck.slides.length - 1, curIdx + d)))
        })
      }
      if (inThumbs && e.key === 'Enter') return run(() => newSlideAt())
      if (sel.length && e.key.startsWith('Arrow')) {
        const n = mod ? 1 : e.shiftKey ? 32 : 8
        const dx = e.key === 'ArrowLeft' ? -n : e.key === 'ArrowRight' ? n : 0, dy = e.key === 'ArrowUp' ? -n : e.key === 'ArrowDown' ? n : 0
        return run(() => changeSel((x) => ({ ...x, x: x.x + dx, y: x.y + dy }), 'nudge'))
      }
      if (!sel.length && !inThumbs && (e.key === 'PageDown' || e.key === 'PageUp' || e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        return run(() => setCur(Math.max(0, Math.min(deck.slides.length - 1, curIdx + (e.key === 'PageDown' || e.key === 'ArrowDown' ? 1 : -1)))))
      }
      if ((e.key === 'Enter' || e.key === 'F2') && sel.length === 1) {
        const el = selected[0]
        if (el.type === 'shape' && !el.connector && el.ph?.type !== 'pic') return run(() => setEditingRaw({ id: el.id }))
        if (el.type === 'table') return run(() => setEditingRaw({ id: el.id, cell: [0, 0] }))
      }
      if (mod && key === 'b' && sel.length) return run(() => textCmd({ k: 'bold' }))
      if (mod && key === 'i' && sel.length) return run(() => textCmd({ k: 'italic' }))
      if (mod && (e.key === ']' || e.key === '[')) return run(() => textCmd({ k: e.key === ']' ? 'grow' : 'shrink' }))
      // Typing with one text box selected starts typing in it, replacing nothing.
      if (sel.length === 1 && e.key.length === 1 && !mod && !e.altKey) {
        const el = selected[0]
        if (el.type === 'shape' && !el.connector && el.ph?.type !== 'pic') { setEditingRaw({ id: el.id }) }
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  // ---- Clipboard from the system (Ctrl+C/X/V) ----
  useEffect(() => {
    const busy = () => show || dialog || paletteOpen || newOpen
    const isField = (t: EventTarget | null) => { const n = t as HTMLElement | null; return !!n && (n.tagName === 'INPUT' || n.tagName === 'TEXTAREA' || n.isContentEditable) }
    const onCopy = (e: ClipboardEvent) => {
      if (busy() || isField(e.target) || editingBody()) return
      const s = store.current.current.slides[curRef.current]
      const els = s.elements.filter((x) => selRef.current.includes(x.id))
      const inThumbs = !!document.activeElement?.closest('.sl-thumbs, .sl-sorter')
      if (!els.length && !inThumbs) return
      e.preventDefault()
      const payload = els.length ? { els: clone(els) } : { slides: targets().map((i) => clone(store.current.current.slides[i])) }
      clip.current = payload
      e.clipboardData?.setData(CLIP_TYPE, JSON.stringify(payload))
      e.clipboardData?.setData('text/plain', els.map((x) => x.type === 'shape' ? stripHtml(x.html) : '').filter(Boolean).join('\n') || (payload.slides ? payload.slides.map(slideTitle).join('\n') : ''))
      if (e.type === 'cut') { if (els.length) deleteSel(); else deleteSlides() }
    }
    const onPaste = async (e: ClipboardEvent) => {
      if (busy() || isField(e.target) || editingBody()) return
      const dt = e.clipboardData
      if (!dt) return
      const mine = dt.getData(CLIP_TYPE)
      if (mine) {
        e.preventDefault()
        try { const p = JSON.parse(mine) as { els?: El[]; slides?: Slide[] }; if (p.els) pasteEls(p.els); else if (p.slides) pasteSlides(p.slides) } catch { /* not ours */ }
        return
      }
      const img = Array.from(dt.files).find((f) => f.type.startsWith('image/'))
      if (img) { e.preventDefault(); await addImage(await readAsDataUrl(img)); return }
      const html = dt.getData('text/html'), text = dt.getData('text/plain')
      if (text.trim()) {
        e.preventDefault()
        const d = store.current.current
        const el = textBox(Math.round(d.w * 0.2), Math.round(d.h * 0.4), Math.round(d.w * 0.6), 50)
        el.html = html && /<(p|li|div|br)/i.test(html) ? sanitize(html) : textToHtml(text)
        addEls([el])
      }
    }
    document.addEventListener('copy', onCopy)
    document.addEventListener('cut', onCopy)
    document.addEventListener('paste', onPaste)
    return () => { document.removeEventListener('copy', onCopy); document.removeEventListener('cut', onCopy); document.removeEventListener('paste', onPaste) }
  }, [show, dialog, paletteOpen, newOpen, store, targets, deleteSel, deleteSlides, pasteEls, pasteSlides, addImage, addEls])

  // Find and replace asks to show a slide.
  useEffect(() => {
    const go = (e: Event) => setCur((e as CustomEvent<number>).detail)
    window.addEventListener('folio:goto-slide', go)
    return () => window.removeEventListener('folio:goto-slide', go)
  }, [setCur])

  // ---- Slide picking in the thumbnails ----
  const pickSlide = useCallback((i: number, e: React.MouseEvent) => {
    if (e.shiftKey) { const a = Math.min(curIdx, i), b = Math.max(curIdx, i); setPicked(Array.from({ length: b - a + 1 }, (_, k) => a + k)); return }
    if (e.ctrlKey || e.metaKey) { setPicked((p) => { const base = p.length ? p : [curIdx]; return base.includes(i) ? base.filter((x) => x !== i) : [...base, i] }); setCurRaw(i); setSelRaw([]); setEditingRaw(null); return }
    setCur(i)
  }, [curIdx, setCur])

  const slideMenu = (e: React.MouseEvent, i: number) => {
    if (!picked.includes(i)) setCur(i)
    setCtx({ x: e.clientX, y: e.clientY, items: [
      { label: 'Cut', icon: <Scissors />, run: () => { clip.current = { slides: targets().map((k) => clone(store.current.current.slides[k])) }; deleteSlides() } },
      { label: 'Copy', icon: <Copy />, run: () => { clip.current = { slides: targets().map((k) => clone(store.current.current.slides[k])) } } },
      { label: 'Paste', icon: <ClipboardPaste />, disabled: !clip.current?.slides, run: () => clip.current?.slides && pasteSlides(clip.current.slides) },
      { sep: true },
      { label: 'New slide', icon: <Plus />, hint: `${modKey}+M`, run: () => newSlideAt() },
      { label: 'Duplicate slide', icon: <CopyPlus />, hint: `${modKey}+D`, run: duplicateSlides },
      { label: 'Delete slide', icon: <Trash2 />, run: deleteSlides },
      { sep: true },
      { label: 'Reset slide', icon: <RotateCcw />, run: resetSlide },
      { label: 'Format background…', icon: <Paintbrush />, run: () => { setSelRaw([]); setSide('format') } },
      { label: deck.slides[i]?.hidden ? 'Unhide slide' : 'Hide slide', icon: <EyeOff />, run: toggleHidden },
    ] })
  }

  const canvasMenu = (e: React.MouseEvent, id: string | null) => {
    const el = id ? slide.elements.find((x) => x.id === id) : null
    const items: CtxItem[] = el ? [
      { label: 'Cut', icon: <Scissors />, hint: `${modKey}+X`, run: () => copySel(true) },
      { label: 'Copy', icon: <Copy />, hint: `${modKey}+C`, run: () => copySel(false) },
      { label: 'Paste', icon: <ClipboardPaste />, hint: `${modKey}+V`, disabled: !clip.current, run: () => clipboard('paste') },
      { label: 'Duplicate', icon: <CopyPlus />, hint: `${modKey}+D`, run: duplicateSel },
      { label: 'Delete', icon: <Trash2 />, hint: 'Del', run: deleteSel },
      { sep: true },
      ...(el.type === 'shape' && !el.connector ? [{ label: 'Edit text', icon: <Type />, hint: 'F2', run: () => setEditingRaw({ id: el.id }) }] : []),
      ...(el.type === 'image' ? [{ label: 'Crop…', icon: <Crop />, run: () => setDialog('crop') }, { label: 'Alt text…', icon: <Captions />, run: () => setDialog('alt') }] : []),
      ...(el.type === 'chart' ? [{ label: 'Edit data…', icon: <LayoutGrid />, run: () => setDialog('chartData') }] : []),
      { label: 'Link…', icon: <Link />, run: () => setDialog('link') },
      { sep: true },
      { label: 'Bring to front', icon: <BringToFront />, run: () => arrange('front') },
      { label: 'Send to back', icon: <SendToBack />, run: () => arrange('back') },
      { sep: true },
      { label: 'Format…', icon: <Paintbrush />, run: () => setSide('format') },
    ] : [
      { label: 'Paste', icon: <ClipboardPaste />, disabled: !clip.current, run: () => clipboard('paste') },
      { label: 'Select all', hint: `${modKey}+A`, run: selectAll },
      { sep: true },
      { label: 'New slide', icon: <Plus />, hint: `${modKey}+M`, run: () => newSlideAt() },
      { label: 'Layout: ' + layoutDef(slide.layout).name, disabled: true },
      { label: 'Reset slide', icon: <RotateCcw />, run: resetSlide },
      { label: 'Format background…', icon: <Paintbrush />, run: () => setSide('format') },
      { label: panes.grid ? 'Hide gridlines' : 'Show gridlines', run: () => setPanes((v) => ({ ...v, grid: !v.grid })) },
    ]
    setCtx({ x: e.clientX, y: e.clientY, items })
  }

  const onDropFiles = useCallback(async (files: File[], at: { x: number; y: number }) => {
    for (const f of files) {
      const ext = f.name.split('.').pop()!.toLowerCase()
      if (f.type.startsWith('image/')) await addImage(await readAsDataUrl(f), at)
      else if (PRESENTATION_EXTS.has(ext) || BINARY.has(ext) || ['rtf', 'md', 'txt', 'html', 'htm', 'folio'].includes(ext)) {
        if (!confirmDiscard()) return
        const path = (f as File & { path?: string }).path
        if (desktop && path) { await openAny(await desktop.openPath(path)); return }
        const bytes = new Uint8Array(await f.arrayBuffer())
        await openAny(BINARY.has(ext) ? { name: f.name, ext, base64: bytesToBase64(bytes) } : { name: f.name, ext, text: new TextDecoder().decode(bytes) })
        return
      } else toast(`Folio can't place ${f.name} on a slide.`)
    }
  }, [addImage, confirmDiscard, openAny, toast])

  const paletteCmds: PaletteCmd[] = useMemo(() => [
    { id: 'new-slide', title: 'New slide', group: 'Slides', shortcut: `${modKey}+M`, run: () => newSlideAt() },
    { id: 'dup-slide', title: 'Duplicate slide', group: 'Slides', run: duplicateSlides },
    { id: 'del-slide', title: 'Delete slide', group: 'Slides', run: deleteSlides },
    { id: 'hide-slide', title: 'Hide or unhide slide', group: 'Slides', run: toggleHidden },
    { id: 'reset-slide', title: 'Reset slide', group: 'Slides', run: resetSlide },
    { id: 'textbox', title: 'Draw a text box', group: 'Insert', run: () => setDraw({ kind: 'text' }) },
    { id: 'picture', title: 'Insert picture', group: 'Insert', run: () => void insertImage() },
    { id: 'picture-url', title: 'Insert picture from the web', group: 'Insert', run: () => setDialog('imageUrl') },
    { id: 'table', title: 'Insert table (3 × 3)', group: 'Insert', run: () => insertTable(3, 3) },
    { id: 'chart', title: 'Insert column chart', group: 'Insert', run: () => insertChart('column') },
    { id: 'pie', title: 'Insert pie chart', group: 'Insert', run: () => insertChart('pie') },
    { id: 'rect', title: 'Draw a rectangle', group: 'Insert', run: () => setDraw({ kind: 'shape', geom: 'rect' }) },
    { id: 'hf', title: 'Header and footer, slide numbers', group: 'Insert', run: () => setDialog('headerFooter') },
    { id: 'size', title: 'Slide size', group: 'Design', run: () => setDialog('slideSize') },
    { id: 'format-bg', title: 'Format background', group: 'Design', run: () => { setSelRaw([]); setSide('format') } },
    { id: 'show', title: 'Start slide show from the beginning', group: 'Slide Show', shortcut: 'F5', run: () => void startShow('start') },
    { id: 'show-cur', title: 'Start slide show from this slide', group: 'Slide Show', shortcut: 'Shift+F5', run: () => void startShow('current') },
    { id: 'presenter', title: 'Presenter view', group: 'Slide Show', shortcut: 'Alt+F5', run: () => void startShow('current', true) },
    { id: 'anim-pane', title: 'Animation pane', group: 'Animations', run: () => setSide('anims') },
    { id: 'sorter', title: 'Slide sorter', group: 'View', run: () => setSorter((v) => !v) },
    { id: 'notes', title: 'Show or hide notes', group: 'View', run: () => setPanes((v) => ({ ...v, notes: !v.notes })) },
    { id: 'thumbs', title: 'Show or hide thumbnails', group: 'View', run: () => setPanes((v) => ({ ...v, thumbs: !v.thumbs })) },
    { id: 'grid', title: 'Show or hide gridlines', group: 'View', run: () => setPanes((v) => ({ ...v, grid: !v.grid })) },
    { id: 'replace', title: 'Find and replace', group: 'Edit', shortcut: `${modKey}+H`, run: () => setDialog('replace') },
    { id: 'save', title: 'Save', group: 'File', shortcut: `${modKey}+S`, run: () => void save(false) },
    { id: 'save-as', title: 'Save as…', group: 'File', run: () => void save(true) },
    { id: 'open', title: 'Open…', group: 'File', shortcut: `${modKey}+O`, run: () => void open() },
    { id: 'new', title: 'New presentation or document', group: 'File', run: actionsRef.current.new },
    { id: 'pdf', title: 'Export as PDF', group: 'File', run: () => void exportAs('pdf') },
    { id: 'notes-pdf', title: 'Export notes pages as PDF', group: 'File', run: () => void exportAs('notes') },
    { id: 'png', title: 'Save this slide as a picture (.png)', group: 'File', run: () => void exportAs('png') },
    { id: 'outline', title: 'Export outline as text', group: 'File', run: () => void exportAs('outline') },
    { id: 'print', title: 'Print', group: 'File', shortcut: `${modKey}+P`, run: () => void printOrPdf('print') },
  ], [newSlideAt, duplicateSlides, deleteSlides, toggleHidden, resetSlide, insertImage, insertTable, insertChart, startShow, save, open, exportAs, printOrPdf])

  // ---- Render ----
  if (show) {
    const exit = (i: number) => { setShow(null); setCur(i) }
    return show.presenter
      ? <PresenterView deck={deck} start={show.start} external={show.external} loop={show.loop} onExit={exit} />
      : <SlideShow deck={deck} start={show.start} loop={show.loop} onExit={exit} />
  }

  const words = deckText(deck).split(/\s+/).filter(Boolean).length
  return (
    <div className="app slides-app">
      <header className="topbar">
        <div className="doc-name">
          <input aria-label="Presentation name" value={baseName(meta.name)} size={Math.max(8, baseName(meta.name).length)}
            onChange={(e) => setMeta((m) => ({ ...m, name: e.target.value + '.pptx' }))} />
          <span className={`save-state ${dirty ? 'dirty' : ''}`}>{dirty ? 'Edited' : meta.path ? 'Saved' : ''}</span>
          <span className="undo-redo">
            <button className="ghost icon" title={`Undo (${modKey}+Z)`} disabled={!store.canUndo} onClick={() => { setEditing(null); store.undo(); setDirty(true) }}><Undo2 /></button>
            <button className="ghost icon" title={`Redo (${modKey}+Y)`} disabled={!store.canRedo} onClick={() => { setEditing(null); store.redo(); setDirty(true) }}><Redo2 /></button>
          </span>
        </div>
        <button className="palette-trigger" onClick={() => setPaletteOpen(true)}>
          <Search className="pt-ico" /><span>Search commands</span><kbd>{modKey}+K</kbd>
        </button>
        <div className="top-actions">
          <button className="ghost" onClick={actionsRef.current.new} title={`New (${modKey}+N)`}><FilePlus2 />New</button>
          <button className="ghost" onClick={() => void open()} title={`Open (${modKey}+O)`}><FolderOpen />Open</button>
          <button className="ghost" onClick={() => void save(false)} title={`Save (${modKey}+S)`}><Save />Save</button>
          <button className="ghost" onClick={() => void startShow('current')} title="Present from this slide (Shift+F5)"><Play />Present</button>
          <SlidesExportMenu onExport={(f) => void exportAs(f)} />
        </div>
      </header>

      {!sorter && <SlideRibbon api={api} />}
      {sorter && (
        <div className="ribbon sorter-bar"><div className="rb-body">
          <b className="sorter-title">Slide sorter</b><span className="muted">Drag slides to reorder. Double-click a slide to edit it.</span>
          <span className="spacer" />
          <button className="rb-btn labeled" onClick={() => newSlideAt()}><Plus />New slide</button>
          <button className="rb-btn labeled" onClick={duplicateSlides}><CopyPlus />Duplicate</button>
          <button className="rb-btn labeled" onClick={toggleHidden}><EyeOff />{slide.hidden ? 'Unhide' : 'Hide'}</button>
          <button className="rb-btn labeled" onClick={deleteSlides}><Trash2 />Delete</button>
          <button className="rb-btn labeled" onClick={() => setSorter(false)}><Square />Normal view</button>
        </div></div>
      )}

      {warnings && (
        <div className="banner warn">
          <div><b>Opened with a few changes.</b> Folio shows these parts of the file differently:<ul>{warnings.slice(0, 6).map((w, i) => <li key={i}>{w}</li>)}</ul></div>
          <button onClick={() => setWarnings(null)}>OK</button>
        </div>
      )}
      {draw && <div className="banner painter">{draw.kind === 'text' ? 'Click or drag on the slide to add a text box.' : 'Drag on the slide to draw the shape (Shift keeps it in proportion). Esc cancels.'}</div>}

      <div className="slides-work">
        {sorter ? (
          <Sorter deck={deck} cur={curIdx} picked={picked} onPick={pickSlide} onMove={moveSlides} onContext={slideMenu} onOpen={(i) => { setCur(i); setSorter(false) }} />
        ) : (
          <>
            {panes.thumbs && <ThumbsPane deck={deck} cur={curIdx} picked={picked} onPick={pickSlide} onMove={moveSlides} onContext={slideMenu} width={deck.w >= deck.h ? 168 : 96} />}
            <div className="slides-main">
              <div className="slides-canvas-wrap">
                <Canvas deck={deck} index={curIdx} sel={sel} setSel={setSel} editing={editing} setEditing={setEditing} tableSel={tableSel} setTableSel={setTableSel}
                  change={changeEls} draw={draw} onDraw={onDraw} zoom={zoomSetting} onScale={setScale} grid={panes.grid}
                  onContext={canvasMenu} onDblImage={() => setDialog('crop')} onDblChart={() => setDialog('chartData')}
                  onPicPlaceholder={(id) => void pickFile('image/*').then(async (f) => { if (f) await addImage(await readAsDataUrl(f), undefined, id) })}
                  onDropFiles={(f, at) => void onDropFiles(f, at)} />
                {preview && <Preview deck={deck} index={curIdx} kind={preview} onDone={() => setPreview(null)} />}
              </div>
              {panes.notes && <NotesPane slide={slide} height={notesH} onResize={setNotesH} onChange={(v) => changeSlide((s) => ({ ...s, notes: v }), `notes:${slide.id}`)} />}
            </div>
            {side === 'format' && <FormatPane api={api} onClose={() => setSide(null)} />}
            {side === 'anims' && <AnimPane api={api} onClose={() => setSide(null)} />}
          </>
        )}
      </div>

      <footer className="statusbar">
        <span>Slide {curIdx + 1} of {deck.slides.length}{slide.hidden ? ' (hidden)' : ''}</span>
        <span className="muted">{layoutDef(slide.layout).name}</span>
        <span>{words.toLocaleString()} words</span>
        <span className="spacer" />
        <button className={`sb-icon ${panes.notes ? 'on' : ''}`} title="Notes" onClick={() => setPanes((v) => ({ ...v, notes: !v.notes }))}><StickyNote /></button>
        <button className={`sb-icon ${panes.thumbs && !sorter ? 'on' : ''}`} title="Normal view" onClick={() => { setSorter(false); setPanes((v) => ({ ...v, thumbs: true })) }}><PanelLeft /></button>
        <button className={`sb-icon ${sorter ? 'on' : ''}`} title="Slide sorter" onClick={() => setSorter((v) => !v)}><LayoutGrid /></button>
        <button className="sb-icon" title="Slide show from this slide (Shift+F5)" onClick={() => void startShow('current')}><MonitorPlay /></button>
        <span className="zoom">
          <button className="sb-icon" title="Zoom out" onClick={() => setZoomSetting(Math.max(0.1, +((zoomSetting === 'fit' ? scale : zoomSetting) - 0.1).toFixed(2)))}><Minus /></button>
          <button className="zoom-value" title="Fit slide to window" onClick={() => setZoomSetting('fit')}>{Math.round(scale * 100)}%</button>
          <button className="sb-icon" title="Zoom in" onClick={() => setZoomSetting(Math.min(4, +((zoomSetting === 'fit' ? scale : zoomSetting) + 0.1).toFixed(2)))}><Plus /></button>
        </span>
      </footer>

      {ctx && <ContextMenu x={ctx.x} y={ctx.y} items={ctx.items} onClose={() => setCtx(null)} />}

      {dialog === 'chartData' && <ChartDataDialog api={api} onClose={() => setDialog(null)} />}
      {dialog === 'headerFooter' && <HeaderFooterDialog api={api} onClose={() => setDialog(null)} />}
      {dialog === 'crop' && <CropDialog api={api} onClose={() => setDialog(null)} />}
      {dialog === 'alt' && <AltDialog api={api} onClose={() => setDialog(null)} />}
      {dialog === 'link' && <LinkDialog api={api} onClose={() => setDialog(null)} onTextLink={(href) => {
        const body = document.querySelector<HTMLElement>(`.txt-body[contenteditable="true"], .cell-body[contenteditable="true"]`)
        if (body) { body.focus(); exec(href ? 'createLink' : 'unlink', href || undefined); body.dispatchEvent(new Event('input', { bubbles: true })) }
      }} />}
      {dialog === 'slideSize' && <SizeDialog api={api} onClose={() => setDialog(null)} />}
      {dialog === 'imageUrl' && <ImageUrlDialog onClose={() => setDialog(null)} onInsert={(url) => { setDialog(null); void addImage(/^(https?:|data:)/.test(url) ? url : `https://${url}`) }} />}
      {dialog === 'replace' && <ReplaceDialog api={api} onClose={() => setDialog(null)} />}
      {paletteOpen && <SlidesPalette cmds={paletteCmds} onClose={() => setPaletteOpen(false)} />}
      {newOpen && (
        <NewDialog onClose={() => setNewOpen(false)}
          onPresentation={(d) => { setNewOpen(false); store.reset(d); setCur(0); setMeta({ name: 'Presentation', path: null, format: null }); setDirty(false); setWarnings(null); void platform.clearRecovery() }}
          onDocument={() => { setNewOpen(false); onOpenDocument(null) }} />
      )}

      {toasts.length > 0 && <div className="toasts">{toasts.map((t) => <div key={t.id} className={`toast ${t.kind || ''}`}>{t.text}</div>)}</div>}
      {printing && createPortal(<PrintPages deck={deck} notes={printing.notes} />, document.body)}
    </div>
  )
}

function sanitize(html: string) {
  const d = document.createElement('div')
  d.innerHTML = html
  d.querySelectorAll('script, style, meta, link, title, img, iframe, object').forEach((n) => n.remove())
  d.querySelectorAll('*').forEach((n) => { for (const a of Array.from(n.attributes)) if (a.name.startsWith('on') || a.name === 'class' || a.name === 'id') n.removeAttribute(a.name) })
  return d.innerHTML
}

/** Draws the current slide into a PNG (base64) by rendering its HTML into an SVG foreignObject. */
async function slideToPng(node: HTMLElement, deck: Deck): Promise<string> {
  const clone = node.cloneNode(true) as HTMLElement
  clone.querySelectorAll('.txt-prompt, .pic-prompt').forEach((n) => n.remove())
  clone.style.transform = ''
  const css = Array.from(document.styleSheets).map((s) => { try { return Array.from(s.cssRules).map((r) => r.cssText).join('\n') } catch { return '' } }).join('\n')
  const xml = new XMLSerializer().serializeToString(clone)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${deck.w}" height="${deck.h}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml"><style>${css.replace(/</g, '\\3c ')}</style>${xml}</div></foreignObject></svg>`
  const img = new Image()
  const scale = 2
  await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('the slide could not be drawn')); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) })
  const c = document.createElement('canvas')
  c.width = deck.w * scale; c.height = deck.h * scale
  const g = c.getContext('2d')!
  g.scale(scale, scale)
  g.drawImage(img, 0, 0)
  return c.toDataURL('image/png').split(',')[1]
}

function SlidesExportMenu({ onExport }: { onExport: (f: string) => void }) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])
  const items: [string, string][] = [['pdf', 'PDF'], ['pptx', 'PowerPoint (.pptx)'], ['png', 'This slide as a picture (.png)'], ['notes', 'Notes pages (PDF)'], ['outline', 'Outline (.txt)']]
  return (
    <div className="menu-wrap">
      <button className="primary" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open}><Download />Export<ChevronDown className="caret" /></button>
      {open && (
        <div className="menu" role="menu" onMouseDown={(e) => e.stopPropagation()}>
          {items.map(([f, label]) => <button key={f} role="menuitem" onClick={() => { setOpen(false); onExport(f) }}>{label}</button>)}
        </div>
      )}
    </div>
  )
}
