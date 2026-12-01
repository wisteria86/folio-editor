// The slide being edited: click to select, drag to move (with smart guides), handles to resize
// and rotate, double-click to type, draw new shapes and text boxes, and marquee selection.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Deck, El, ShapeEl } from './model'
import { isLineGeom } from './shapes'
import { ElementView, SlideView } from './render'
import type { Editing } from './store'

export type DrawKind = { kind: 'shape'; geom: string } | { kind: 'text' }

interface Props {
  deck: Deck
  index: number
  sel: string[]
  setSel: (ids: string[]) => void
  editing: Editing | null
  setEditing: (e: Editing | null) => void
  tableSel: [number, number, number, number] | null
  setTableSel: (s: [number, number, number, number] | null) => void
  change: (fn: (els: El[]) => El[], key?: string, silent?: boolean) => void
  draw: DrawKind | null
  onDraw: (k: DrawKind, box: { x: number; y: number; w: number; h: number }) => void
  zoom: number | 'fit'
  onScale: (s: number) => void
  grid: boolean
  onContext: (e: React.MouseEvent, id: string | null) => void
  onDblImage: (id: string) => void
  onDblChart: (id: string) => void
  onPicPlaceholder: (id: string) => void
  onDropFiles: (files: File[], at: { x: number; y: number }) => void
}

type Drag =
  | { t: 'move'; sx: number; sy: number; start: Map<string, El>; moved: boolean; clickEdit?: string; cx: number; cy: number }
  | { t: 'resize'; id: string; hx: number; hy: number; start: El; sx: number; sy: number }
  | { t: 'rotate'; id: string; start: El; cx: number; cy: number }
  | { t: 'end'; id: string; which: 0 | 1; start: El }
  | { t: 'marquee'; sx: number; sy: number; x: number; y: number; add: boolean; base: string[] }
  | { t: 'draw'; sx: number; sy: number; x: number; y: number; kind: DrawKind }

const HANDLES: [number, number][] = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]]
const CURSORS = ['nwse-resize', 'ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize', 'ew-resize']

const isLine = (e: El) => e.type === 'shape' && (e.connector || isLineGeom(e.geom))
const canType = (e: El) => e.type === 'shape' && !isLine(e) && e.ph?.type !== 'pic'

export function Canvas(p: Props) {
  const { deck, index, sel, editing } = p
  const slide = deck.slides[index]
  const wrapRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 800, h: 500 })
  const [drag, setDrag] = useState<Drag | null>(null)
  const [guides, setGuides] = useState<{ x: number[]; y: number[] }>({ x: [], y: [] })
  const caretAt = useRef<{ x: number; y: number } | null>(null)
  const W = deck.w, H = deck.h

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const fit = Math.max(0.05, Math.min((box.w - 56) / W, (box.h - 56) / H))
  const scale = p.zoom === 'fit' ? fit : p.zoom
  useEffect(() => { p.onScale(scale) }, [scale]) // eslint-disable-line react-hooks/exhaustive-deps

  const toSlide = useCallback((e: { clientX: number; clientY: number }) => {
    const r = stageRef.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale }
  }, [scale])

  // Put the caret where the person clicked when typing starts.
  useLayoutEffect(() => {
    if (!editing || editing.cell) return
    const body = stageRef.current?.querySelector<HTMLElement>(`.txt-body[data-el="${editing.id}"]`)
    if (!body) return
    body.focus({ preventScroll: true })
    const s = window.getSelection()
    let r: Range | null = null
    if (caretAt.current) {
      const pt = caretAt.current
      r = document.caretRangeFromPoint?.(pt.x, pt.y) || null
      if (r && !body.contains(r.startContainer)) r = null
    }
    if (!r) { r = document.createRange(); r.selectNodeContents(body); r.collapse(false) }
    s?.removeAllRanges(); s?.addRange(r)
    caretAt.current = null
  }, [editing?.id, editing?.cell]) // eslint-disable-line react-hooks/exhaustive-deps

  const startEdit = (id: string, at?: { x: number; y: number }) => {
    caretAt.current = at || null
    const live = stageRef.current?.querySelector<HTMLElement>(`.txt-body[data-el="${id}"][contenteditable="true"]`)
    if (live && document.activeElement !== live) live.focus({ preventScroll: true })
    p.setSel([id])
    p.setEditing({ id })
  }

  const onMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return
    const pt = toSlide(e)
    const target = e.target as HTMLElement
    if (p.draw) {
      e.preventDefault()
      setDrag({ t: 'draw', sx: pt.x, sy: pt.y, x: pt.x, y: pt.y, kind: p.draw })
      return
    }
    const handle = target.closest<HTMLElement>('[data-handle]')
    if (handle) {
      e.preventDefault()
      e.stopPropagation()
      const id = handle.dataset.for!
      const el = slide.elements.find((x) => x.id === id)
      if (!el) return
      const h = handle.dataset.handle!
      if (h === 'rot') setDrag({ t: 'rotate', id, start: el, cx: el.x + el.w / 2, cy: el.y + el.h / 2 })
      else if (h === 'p0' || h === 'p1') setDrag({ t: 'end', id, which: h === 'p0' ? 0 : 1, start: el })
      else { const [hx, hy] = h.split(',').map(Number); setDrag({ t: 'resize', id, hx, hy, start: el, sx: pt.x, sy: pt.y }) }
      return
    }
    const elNode = target.closest<HTMLElement>('.sl-el[data-id]')
    const id = elNode?.dataset.id
    const el = id ? slide.elements.find((x) => x.id === id) : null
    // Clicks inside the text being edited place the caret; elsewhere in its box they keep focus.
    if (el && editing?.id === el.id) { if (!target.closest('[contenteditable="true"]')) e.preventDefault(); return }
    if (target.closest('[contenteditable="true"]')) return
    if (editing) p.setEditing(null)
    if (!el || el.locked) {
      e.preventDefault()
      ;(document.activeElement as HTMLElement | null)?.blur?.()
      setDrag({ t: 'marquee', sx: pt.x, sy: pt.y, x: pt.x, y: pt.y, add: e.shiftKey || e.ctrlKey || e.metaKey, base: e.shiftKey || e.ctrlKey || e.metaKey ? sel : [] })
      if (!(e.shiftKey || e.ctrlKey || e.metaKey)) p.setSel([])
      return
    }
    e.preventDefault()
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    let next = sel
    if (e.shiftKey || e.ctrlKey || e.metaKey) next = sel.includes(el.id) ? sel.filter((s) => s !== el.id) : [...sel, el.id]
    else if (!sel.includes(el.id)) next = [el.id]
    p.setSel(next)
    if (el.type === 'shape' && el.ph?.type === 'pic' && !e.shiftKey) { p.onPicPlaceholder(el.id); return }
    // Clicking an empty placeholder, or the text of an already-selected box, starts typing.
    const wasOnly = sel.length === 1 && sel[0] === el.id
    const clickEdit = canType(el) && !e.shiftKey && (wasOnly || ((el as ShapeEl).ph && !(el as ShapeEl).html)) ? el.id : undefined
    const start = new Map(slide.elements.filter((x) => next.includes(x.id) && !x.locked).map((x) => [x.id, x]))
    setDrag({ t: 'move', sx: pt.x, sy: pt.y, start, moved: false, clickEdit, cx: e.clientX, cy: e.clientY })
  }

  const onDoubleClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement
    const id = target.closest<HTMLElement>('.sl-el[data-id]')?.dataset.id
    const el = id ? slide.elements.find((x) => x.id === id) : null
    if (!el || el.locked) return
    if (canType(el)) { if (editing?.id !== el.id) startEdit(el.id, { x: e.clientX, y: e.clientY }) }
    else if (el.type === 'table') {
      const td = target.closest('td')
      const tr = td?.closest('tr')
      if (td && tr) {
        const r = Array.from(tr.parentElement!.children).indexOf(tr)
        const cells = el.table.rows[r].cells
        let visible = -1, c = 0
        for (; c < cells.length; c++) { if (!cells[c].merged) visible++; if (visible === Array.from(tr.children).indexOf(td)) break }
        p.setSel([el.id]); p.setTableSel(null); p.setEditing({ id: el.id, cell: [r, Math.min(c, cells.length - 1)] })
      }
    } else if (el.type === 'chart') p.onDblChart(el.id)
    else if (el.type === 'image') p.onDblImage(el.id)
  }

  // Snap lines from the slide and the other elements.
  const snapTargets = useCallback((exclude: Set<string>) => {
    const xs = [0, W / 2, W], ys = [0, H / 2, H]
    for (const o of slide.elements) {
      if (exclude.has(o.id) || o.hidden) continue
      xs.push(o.x, o.x + o.w / 2, o.x + o.w)
      ys.push(o.y, o.y + o.h / 2, o.y + o.h)
    }
    return { xs, ys }
  }, [slide, W, H])

  useEffect(() => {
    if (!drag) return
    const tol = 6 / scale
    const move = (e: MouseEvent) => {
      const pt = toSlide(e)
      const noSnap = e.altKey
      if (drag.t === 'move') {
        if (!drag.moved && Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) < 3) return
        let dx = pt.x - drag.sx, dy = pt.y - drag.sy
        if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0 }
        const els = [...drag.start.values()]
        if (!els.length) return
        const bb = { x: Math.min(...els.map((q) => q.x)) + dx, y: Math.min(...els.map((q) => q.y)) + dy, r: Math.max(...els.map((q) => q.x + q.w)) + dx, b: Math.max(...els.map((q) => q.y + q.h)) + dy }
        const gx: number[] = [], gy: number[] = []
        if (!noSnap) {
          const { xs, ys } = snapTargets(new Set(drag.start.keys()))
          const cand = [bb.x, (bb.x + bb.r) / 2, bb.r]
          let best = tol + 1, off = 0
          for (const c of cand) for (const t of xs) if (Math.abs(t - c) < best) { best = Math.abs(t - c); off = t - c }
          if (best <= tol) { dx += off; for (const c of cand) for (const t of xs) if (Math.abs(t - (c + off)) < 0.5) gx.push(t) }
          const candY = [bb.y, (bb.y + bb.b) / 2, bb.b]
          best = tol + 1; off = 0
          for (const c of candY) for (const t of ys) if (Math.abs(t - c) < best) { best = Math.abs(t - c); off = t - c }
          if (best <= tol) { dy += off; for (const c of candY) for (const t of ys) if (Math.abs(t - (c + off)) < 0.5) gy.push(t) }
        }
        setGuides({ x: gx, y: gy })
        drag.moved = true
        p.change((list) => list.map((q) => { const s = drag.start.get(q.id); return s ? { ...q, x: Math.round(s.x + dx), y: Math.round(s.y + dy) } as El : q }), `move:${[...drag.start.keys()].join()}:${drag.sx}`)
      } else if (drag.t === 'resize') {
        const s = drag.start
        const th = ((s.rot || 0) * Math.PI) / 180
        const wx = pt.x - drag.sx, wy = pt.y - drag.sy
        const lx = wx * Math.cos(th) + wy * Math.sin(th), ly = -wx * Math.sin(th) + wy * Math.cos(th)
        let w = drag.hx ? s.w + drag.hx * lx : s.w
        let h = drag.hy ? s.h + drag.hy * ly : s.h
        const keepAspect = (e.shiftKey || (s.type === 'image' && !e.ctrlKey)) && drag.hx && drag.hy
        if (keepAspect && s.w && s.h) { const k = Math.max(Math.abs(w) / s.w, Math.abs(h) / s.h); w = Math.sign(w || 1) * s.w * k; h = Math.sign(h || 1) * s.h * k }
        if (e.ctrlKey && !keepAspect) { /* from centre */ }
        // Snap the moving edges.
        if (!noSnap && !s.rot) {
          const { xs, ys } = snapTargets(new Set([s.id]))
          const gx: number[] = [], gy: number[] = []
          if (drag.hx === 1) { const edge = s.x + w; const t = xs.find((v) => Math.abs(v - edge) < tol); if (t != null) { w = t - s.x; gx.push(t) } }
          if (drag.hx === -1) { const edge = s.x + s.w - w; const t = xs.find((v) => Math.abs(v - edge) < tol); if (t != null) { w = s.x + s.w - t; gx.push(t) } }
          if (drag.hy === 1) { const edge = s.y + h; const t = ys.find((v) => Math.abs(v - edge) < tol); if (t != null) { h = t - s.y; gy.push(t) } }
          if (drag.hy === -1) { const edge = s.y + s.h - h; const t = ys.find((v) => Math.abs(v - edge) < tol); if (t != null) { h = s.y + s.h - t; gy.push(t) } }
          setGuides({ x: gx, y: gy })
        }
        const flipH = w < 0, flipV = h < 0
        const aw = Math.max(4, Math.abs(w)), ah = Math.max(4, Math.abs(h))
        // Keep the opposite handle where it was.
        const lcx = drag.hx ? (-drag.hx * s.w / 2) + (drag.hx * (flipH ? -aw : aw) / 2) : 0
        const lcy = drag.hy ? (-drag.hy * s.h / 2) + (drag.hy * (flipV ? -ah : ah) / 2) : 0
        const cx = s.x + s.w / 2 + lcx * Math.cos(th) - lcy * Math.sin(th)
        const cy = s.y + s.h / 2 + lcx * Math.sin(th) + lcy * Math.cos(th)
        const nx = Math.round(cx - aw / 2), ny = Math.round(cy - ah / 2)
        p.change((list) => list.map((q) => {
          if (q.id !== s.id) return q
          const n = { ...q, x: nx, y: ny, w: Math.round(aw), h: Math.round(ah) } as El
          if (flipH) n.flipH = !s.flipH
          if (flipV) n.flipV = !s.flipV
          if (n.type === 'table' && s.type === 'table') {
            const tw = s.table.cols.reduce((a, b) => a + b, 0) || s.w
            const th0 = s.table.rows.reduce((a, b) => a + b.h, 0) || s.h
            n.table = { ...s.table, cols: s.table.cols.map((c) => (c * aw) / tw), rows: s.table.rows.map((r) => ({ ...r, h: (r.h * ah) / th0 })) }
          }
          if (n.type === 'shape' && n.text.autofit === 'resize' && drag.hy) n.text = { ...n.text, autofit: 'none' }
          return n
        }), `resize:${s.id}:${drag.sx}`)
      } else if (drag.t === 'rotate') {
        let a = (Math.atan2(pt.y - drag.cy, pt.x - drag.cx) * 180) / Math.PI + 90
        if (e.shiftKey) a = Math.round(a / 15) * 15
        else if (!noSnap) { const r = Math.round(a / 90) * 90; if (Math.abs(r - a) < 4) a = r }
        a = ((a % 360) + 360) % 360
        p.change((list) => list.map((q) => q.id === drag.id ? { ...q, rot: Math.round(a * 10) / 10 || undefined } as El : q), `rot:${drag.id}`)
      } else if (drag.t === 'end') {
        const s = drag.start
        const p0 = { x: s.flipH ? s.x + s.w : s.x, y: s.flipV ? s.y + s.h : s.y }
        const p1 = { x: s.flipH ? s.x : s.x + s.w, y: s.flipV ? s.y : s.y + s.h }
        let q = { ...pt }
        const other = drag.which === 0 ? p1 : p0
        if (e.shiftKey) { const dx = q.x - other.x, dy = q.y - other.y; const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4); const len = Math.hypot(dx, dy); q = { x: other.x + Math.cos(ang) * len, y: other.y + Math.sin(ang) * len } }
        const a = drag.which === 0 ? q : p0, b = drag.which === 0 ? p1 : q
        p.change((list) => list.map((el) => el.id === s.id ? { ...el, x: Math.round(Math.min(a.x, b.x)), y: Math.round(Math.min(a.y, b.y)), w: Math.round(Math.abs(b.x - a.x)), h: Math.round(Math.abs(b.y - a.y)), flipH: b.x < a.x || undefined, flipV: b.y < a.y || undefined } as El : el), `end:${s.id}`)
      } else if (drag.t === 'marquee') {
        setDrag({ ...drag, x: pt.x, y: pt.y })
        const x0 = Math.min(drag.sx, pt.x), x1 = Math.max(drag.sx, pt.x), y0 = Math.min(drag.sy, pt.y), y1 = Math.max(drag.sy, pt.y)
        const hit = slide.elements.filter((q) => !q.locked && q.x >= x0 && q.y >= y0 && q.x + q.w <= x1 && q.y + q.h <= y1).map((q) => q.id)
        p.setSel([...new Set([...drag.base, ...hit])])
      } else if (drag.t === 'draw') setDrag({ ...drag, x: pt.x, y: pt.y })
    }
    const up = (e: MouseEvent) => {
      setGuides({ x: [], y: [] })
      if (drag.t === 'move' && !drag.moved && drag.clickEdit) startEdit(drag.clickEdit, { x: e.clientX, y: e.clientY })
      if (drag.t === 'draw') {
        const x0 = Math.min(drag.sx, drag.x), y0 = Math.min(drag.sy, drag.y)
        let w = Math.abs(drag.x - drag.sx), h = Math.abs(drag.y - drag.sy)
        const tiny = w < 5 && h < 5
        if (drag.kind.kind === 'shape' && (drag.kind.geom === 'line' || drag.kind.geom === 'arrowLine')) {
          if (tiny) { w = 200; h = 0 }
          p.onDraw(drag.kind, { x: tiny ? drag.sx : x0, y: tiny ? drag.sy : y0, w, h: tiny ? 0 : h })
          if (!tiny && (drag.x < drag.sx || drag.y < drag.sy)) {
            // A line drawn up or left keeps its direction.
            p.change((list) => { const last = list[list.length - 1]; return list.slice(0, -1).concat({ ...last, flipH: drag.x < drag.sx || undefined, flipV: drag.y < drag.sy || undefined } as El) }, undefined, true)
          }
        } else if (drag.kind.kind === 'text') p.onDraw(drag.kind, tiny ? { x: drag.sx, y: drag.sy, w: 360, h: 48 } : { x: x0, y: y0, w: Math.max(40, w), h: Math.max(30, h) })
        else {
          if (e.shiftKey && !tiny) { const m = Math.max(w, h); w = m; h = m }
          p.onDraw(drag.kind, tiny ? { x: drag.sx - 80, y: drag.sy - 80, w: 160, h: 160 } : { x: x0, y: y0, w, h })
        }
      }
      setDrag(null)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
    return () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up) }
  }, [drag, scale, toSlide, slide, snapTargets]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!slide) return <div className="sl-canvas" ref={wrapRef} />

  const hs = 8 / scale // handle size in slide px
  const selected = slide.elements.filter((e) => sel.includes(e.id))
  const editEl = editing ? slide.elements.find((e) => e.id === editing.id) : null

  return (
    <div className={`sl-canvas ${p.draw ? 'drawing' : ''}`} ref={wrapRef}
      onMouseDown={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains('sl-stage-wrap')) { if (editing) p.setEditing(null); p.setSel([]) } }}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() }}
      onDrop={(e) => { const files = Array.from(e.dataTransfer.files); if (!files.length) return; e.preventDefault(); p.onDropFiles(files, stageRef.current ? toSlide(e) : { x: W / 2, y: H / 2 }) }}>
      <div className="sl-stage-wrap" style={{ minWidth: W * scale + 56, minHeight: H * scale + 56 }}>
        <div className="sl-stage" style={{ width: W * scale, height: H * scale }}>
          <div ref={stageRef} className="sl-scaled" style={{ width: W, height: H, transform: `scale(${scale})` }}
            onMouseDown={onMouseDown} onDoubleClick={onDoubleClick}
            onContextMenu={(e) => { e.preventDefault(); const id = (e.target as HTMLElement).closest<HTMLElement>('.sl-el[data-id]')?.dataset.id || null; const el = id ? slide.elements.find((x) => x.id === id) : null; if (el && !el.locked && !sel.includes(el.id)) p.setSel([el.id]); p.onContext(e, el && !el.locked ? el.id : null) }}>
            <SlideView deck={deck} slide={slide} mode="edit" index={index} renderEl={(el) => (
              <ElementView key={el.id} el={el} theme={deck.theme} mode="edit" layout={slide.layout}
                className={`${el.locked ? 'locked' : ''} ${sel.includes(el.id) ? 'selected' : ''} ${editing?.id === el.id ? 'editing' : ''}`}
                editing={editing?.id === el.id}
                onInput={(html) => p.change((list) => list.map((q) => q.id === el.id && q.type === 'shape' ? { ...q, html: cleanHtml(html) } : q), `text:${el.id}`)}
                onHeight={el.type === 'shape' && el.text.autofit === 'resize' ? (h) => p.change((list) => list.map((q) => q.id === el.id ? { ...q, h } : q), undefined, true) : undefined}
                table={el.type === 'table' ? {
                  active: editing?.id === el.id ? editing.cell || null : null,
                  sel: editing?.id === el.id ? p.tableSel : null,
                  onCellInput: (r, c, html) => p.change((list) => list.map((q) => {
                    if (q.id !== el.id || q.type !== 'table') return q
                    const rows = q.table.rows.map((row, ri) => ri !== r ? row : { ...row, cells: row.cells.map((cell, ci) => ci !== c ? cell : { ...cell, html: cleanHtml(html) }) })
                    return { ...q, table: { ...q.table, rows } }
                  }), `cell:${el.id}:${r}:${c}`),
                  onCellDown: (r, c, e) => {
                    if (editing?.id !== el.id) return
                    e.stopPropagation()
                    if (e.shiftKey && editing.cell) { e.preventDefault(); const [r0, c0] = editing.cell; p.setTableSel([Math.min(r0, r), Math.min(c0, c), Math.max(r0, r), Math.max(c0, c)]) }
                    else { p.setTableSel(null); if (editing.cell?.[0] !== r || editing.cell?.[1] !== c) p.setEditing({ id: el.id, cell: [r, c] }) }
                  },
                } : undefined}
              />
            )} />
            {p.grid && <div className="sl-grid" />}
            {/* Selection frames and handles */}
            <div className="sl-overlay">
              {selected.map((el) => isLine(el) ? (
                <div key={el.id}>
                  {[0, 1].map((w) => {
                    const px = (w === 0) !== !!el.flipH ? el.x : el.x + el.w
                    const py = (w === 0) !== !!el.flipV ? el.y : el.y + el.h
                    return <div key={w} className="sl-handle round" data-handle={`p${w}`} data-for={el.id} style={{ left: px - hs / 2, top: py - hs / 2, width: hs, height: hs, borderWidth: 1 / scale }} />
                  })}
                </div>
              ) : (
                <div key={el.id} className={`sl-frame ${editEl?.id === el.id ? 'editing' : ''}`} style={{ left: el.x, top: el.y, width: el.w, height: el.h, transform: el.rot ? `rotate(${el.rot}deg)` : undefined, borderWidth: 1.25 / scale }}>
                  {sel.length === 1 && !(editing && editing.cell) && HANDLES.map(([hx, hy], i) => (
                    <div key={i} className="sl-handle" data-handle={`${hx},${hy}`} data-for={el.id}
                      style={{ left: (hx + 1) / 2 * el.w - hs / 2, top: (hy + 1) / 2 * el.h - hs / 2, width: hs, height: hs, cursor: CURSORS[i], borderWidth: 1 / scale }} />
                  ))}
                  {sel.length === 1 && !editing && el.type !== 'table' && (
                    <>
                      <div className="sl-rot-stem" style={{ left: el.w / 2, top: -22 / scale, height: 22 / scale, width: 1 / scale }} />
                      <div className="sl-handle round rot" data-handle="rot" data-for={el.id} title="Rotate (Shift snaps to 15°)" style={{ left: el.w / 2 - hs * 0.65, top: -22 / scale - hs * 0.65, width: hs * 1.3, height: hs * 1.3, borderWidth: 1 / scale }} />
                    </>
                  )}
                </div>
              ))}
              {guides.x.map((g, i) => <div key={`gx${i}`} className="sl-guide v" style={{ left: g, width: 1 / scale }} />)}
              {guides.y.map((g, i) => <div key={`gy${i}`} className="sl-guide h" style={{ top: g, height: 1 / scale }} />)}
              {drag?.t === 'marquee' && <div className="sl-marquee" style={{ left: Math.min(drag.sx, drag.x), top: Math.min(drag.sy, drag.y), width: Math.abs(drag.x - drag.sx), height: Math.abs(drag.y - drag.sy), borderWidth: 1 / scale }} />}
              {drag?.t === 'draw' && <div className="sl-marquee draw" style={{ left: Math.min(drag.sx, drag.x), top: Math.min(drag.sy, drag.y), width: Math.abs(drag.x - drag.sx), height: Math.abs(drag.y - drag.sy), borderWidth: 1.5 / scale }} />}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Tidies what contentEditable produces: an empty box is ''. */
export function cleanHtml(html: string) {
  const t = html.replace(/<[^>]*>|&nbsp;|\s/g, '')
  return t ? html : ''
}
