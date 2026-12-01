// The panes around the slide: thumbnails, slide sorter, speaker notes, Format and Animation panes,
// the right-click menu, the in-place preview and the print/PDF pages.
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Play, Sparkles, Trash2, X } from 'lucide-react'
import type { SlidesApi } from './api'
import type { Anim, Deck, Dash, El, Fill, ImageEl, ShapeEl, Slide } from './model'
import { THEME_KEYS, resolveColor, stripHtml } from './model'
import { SlideThumb, SlideView } from './render'
import { ShowStage, timeline, type ShowState } from './Show'
import { ColorButton } from '../components/ColorPicker'
import { EFFECTS, Star, effectName } from './SlideRibbon'

// ---------------------------------------------------------------------------
// Thumbnails

const Thumb = memo(function Thumb({ deck, slide, index, width }: { deck: Pick<Deck, 'w' | 'h' | 'theme' | 'footer'>; slide: Slide; index: number; width: number }) {
  return <SlideThumb deck={deck as Deck} slide={slide} width={width} index={index} />
})

export function slideBadges(s: Slide) {
  return { anim: s.anims.length > 0 || (!!s.transition && s.transition.type !== 'none'), hidden: !!s.hidden }
}

export function ThumbsPane({ deck, cur, picked, onPick, onMove, onContext, width = 168 }: {
  deck: Deck; cur: number; picked: number[]
  onPick: (i: number, e: React.MouseEvent) => void
  onMove: (from: number[], to: number) => void
  onContext: (e: React.MouseEvent, i: number) => void
  width?: number
}) {
  const [drop, setDrop] = useState<number | null>(null)
  const dragFrom = useRef<number[] | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => { listRef.current?.querySelector(`[data-index="${cur}"]`)?.scrollIntoView({ block: 'nearest' }) }, [cur])
  const look = useMemo(() => ({ w: deck.w, h: deck.h, theme: deck.theme, footer: deck.footer }), [deck.w, deck.h, deck.theme, deck.footer])
  return (
    <nav className="sl-thumbs" ref={listRef} tabIndex={0} aria-label="Slides"
      onDragOver={(e) => { if (!dragFrom.current) return; e.preventDefault(); const items = Array.from(listRef.current!.querySelectorAll<HTMLElement>('.sl-thumb')); let at = items.length; for (const it of items) { const r = it.getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) { at = +it.dataset.index!; break } } setDrop(at) }}
      onDrop={(e) => { e.preventDefault(); if (dragFrom.current && drop != null) onMove(dragFrom.current, drop); dragFrom.current = null; setDrop(null) }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDrop(null) }}>
      {deck.slides.map((s, i) => {
        const b = slideBadges(s)
        return (
          <div key={s.id} data-index={i} className={`sl-thumb ${i === cur ? 'on' : ''} ${picked.includes(i) ? 'picked' : ''} ${b.hidden ? 'hidden-slide' : ''} ${drop === i ? 'drop-before' : ''} ${drop === deck.slides.length && i === deck.slides.length - 1 ? 'drop-after' : ''}`}
            draggable onDragStart={(e) => { dragFrom.current = picked.includes(i) ? picked : [i]; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)) }}
            onDragEnd={() => { dragFrom.current = null; setDrop(null) }}
            onMouseDown={(e) => { if (e.button === 0) onPick(i, e) }}
            onContextMenu={(e) => { e.preventDefault(); onContext(e, i) }}>
            <span className="sl-thumb-num">{i + 1}{b.anim && <Sparkles className="sl-thumb-badge" />}</span>
            <div className="sl-thumb-img"><Thumb deck={look as Deck} slide={s} index={i} width={width} /></div>
          </div>
        )
      })}
    </nav>
  )
}

export function Sorter({ deck, cur, picked, onPick, onOpen, onMove, onContext }: {
  deck: Deck; cur: number; picked: number[]
  onPick: (i: number, e: React.MouseEvent) => void
  onOpen: (i: number) => void
  onMove: (from: number[], to: number) => void
  onContext: (e: React.MouseEvent, i: number) => void
}) {
  const [drop, setDrop] = useState<number | null>(null)
  const dragFrom = useRef<number[] | null>(null)
  const look = useMemo(() => ({ w: deck.w, h: deck.h, theme: deck.theme, footer: deck.footer }), [deck.w, deck.h, deck.theme, deck.footer])
  const w = deck.w >= deck.h ? 230 : 140
  return (
    <div className="sl-sorter" tabIndex={0} aria-label="Slide sorter">
      {deck.slides.map((s, i) => {
        const b = slideBadges(s)
        return (
          <div key={s.id} className={`sl-sort-item ${i === cur ? 'on' : ''} ${picked.includes(i) ? 'picked' : ''} ${b.hidden ? 'hidden-slide' : ''} ${drop === i ? 'drop-before' : ''}`}
            draggable onDragStart={(e) => { dragFrom.current = picked.includes(i) ? picked : [i]; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)) }}
            onDragOver={(e) => { if (!dragFrom.current) return; e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setDrop(e.clientX < r.left + r.width / 2 ? i : i + 1) }}
            onDrop={(e) => { e.preventDefault(); if (dragFrom.current && drop != null) onMove(dragFrom.current, drop); dragFrom.current = null; setDrop(null) }}
            onDragEnd={() => { dragFrom.current = null; setDrop(null) }}
            onMouseDown={(e) => { if (e.button === 0) onPick(i, e) }} onDoubleClick={() => onOpen(i)}
            onContextMenu={(e) => { e.preventDefault(); onContext(e, i) }}>
            <Thumb deck={look as Deck} slide={s} index={i} width={w} />
            <span className="sl-sort-num">{i + 1}{b.anim && <Sparkles className="sl-thumb-badge" />}{s.transition?.advanceAfter != null && <em>{(s.transition.advanceAfter / 1000).toFixed(1)}s</em>}</span>
          </div>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Speaker notes

export function NotesPane({ slide, onChange, height, onResize }: { slide: Slide; onChange: (v: string) => void; height: number; onResize: (h: number) => void }) {
  const [v, setV] = useState(slide.notes)
  useEffect(() => setV(slide.notes), [slide.id, slide.notes])
  return (
    <div className="sl-notes" style={{ height }}>
      <div className="sl-notes-grip" onMouseDown={(e) => {
        e.preventDefault()
        const sy = e.clientY, sh = height
        const mv = (m: MouseEvent) => onResize(Math.max(60, Math.min(window.innerHeight * 0.6, sh - (m.clientY - sy))))
        const up = () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up) }
        window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up)
      }} />
      <textarea aria-label="Speaker notes" placeholder="Click to add notes" value={v} onChange={(e) => { setV(e.target.value); onChange(e.target.value) }} spellCheck />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Format pane

function Num({ label, value, onChange, step = 1, unit, min, max }: { label: string; value: number; onChange: (v: number) => void; step?: number; unit?: string; min?: number; max?: number }) {
  const [t, setT] = useState(String(value))
  useEffect(() => setT(String(+value.toFixed(2))), [value])
  const commit = () => { const n = parseFloat(t); if (!Number.isNaN(n)) onChange(Math.max(min ?? -1e9, Math.min(max ?? 1e9, n))); else setT(String(value)) }
  return (
    <label className="fp-num"><span>{label}</span>
      <input type="number" value={t} step={step} onChange={(e) => setT(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') commit(); e.stopPropagation() }} />
      {unit && <em>{unit}</em>}
    </label>
  )
}

const PX_PER_CM = 96 / 2.54

function Section({ title, children, open: initial = true }: { title: string; children: React.ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(initial)
  return (
    <section className={`fp-section ${open ? 'open' : ''}`}>
      <button className="fp-head" onClick={() => setOpen((o) => !o)}>{title}</button>
      {open && <div className="fp-body">{children}</div>}
    </section>
  )
}

function FillEditor({ fill, onChange, theme, allowNone = true, noneLabel = 'No fill' }: { fill: Fill | null; onChange: (f: Fill | null) => void; theme: Deck['theme']; allowNone?: boolean; noneLabel?: string }) {
  const kind = !fill ? 'none' : fill.type
  const solid = fill && fill.type === 'solid' ? fill.color : null
  return (
    <>
      <div className="fp-radios">
        {allowNone && <label><input type="radio" checked={kind === 'none'} onChange={() => onChange(null)} />{noneLabel}</label>}
        <label><input type="radio" checked={kind === 'solid'} onChange={() => onChange({ type: 'solid', color: solid || 'accent1' })} />Solid</label>
        <label><input type="radio" checked={kind === 'gradient'} onChange={() => onChange({ type: 'gradient', angle: 90, stops: [{ pos: 0, color: 'accent1/lm60/lo40' }, { pos: 1, color: 'accent1' }] })} />Gradient</label>
      </div>
      {fill?.type === 'solid' && (
        <div className="fp-row"><span>Colour</span>
          <div className="fp-theme-swatches">
            {THEME_KEYS.map((k) => <button key={k} title={k} className={fill.color === k ? 'on' : ''} style={{ background: resolveColor(k, theme) }} onClick={() => onChange({ type: 'solid', color: k })} />)}
          </div>
          <ColorButton title="More colours" icon={<span className="fp-swatch" style={{ background: resolveColor(fill.color, theme) }} />} value={resolveColor(fill.color, theme)} noneLabel={noneLabel} onPick={(c) => onChange(c ? { type: 'solid', color: c } : null)} />
        </div>
      )}
      {fill?.type === 'gradient' && (
        <>
          <div className="fp-row"><span>Stops</span>
            {fill.stops.map((s, i) => (
              <ColorButton key={i} title={`Stop ${i + 1}`} icon={<span className="fp-swatch" style={{ background: resolveColor(s.color, theme) }} />} value={resolveColor(s.color, theme)}
                onPick={(c) => c && onChange({ ...fill, stops: fill.stops.map((x, j) => j === i ? { ...x, color: c } : x) })} />
            ))}
          </div>
          <Num label="Angle" value={fill.angle} unit="°" onChange={(v) => onChange({ ...fill, angle: ((v % 360) + 360) % 360 })} />
        </>
      )}
    </>
  )
}

export function FormatPane({ api, onClose }: { api: SlidesApi; onClose: () => void }) {
  const sel = api.selected
  const theme = api.deck.theme
  const one = sel.length === 1 ? sel[0] : null
  const set = (p: Partial<El>, key = 'format') => api.changeSel((e) => ({ ...e, ...p }) as El, key)
  return (
    <aside className="sl-side">
      <header><b>{sel.length ? (one?.type === 'image' ? 'Format Picture' : one?.type === 'table' ? 'Format Table' : one?.type === 'chart' ? 'Format Chart' : 'Format Shape') : 'Format Background'}</b><button className="sb-icon" onClick={onClose} title="Close"><X /></button></header>
      <div className="sl-side-body">
        {!sel.length && (
          <Section title="Fill">
            <FillEditor fill={api.slide.background || null} theme={theme} noneLabel="Theme background" onChange={(f) => api.setBackground(f)} />
            <div className="fp-actions">
              <button onClick={() => api.setBackground(api.slide.background || null, true)}>Apply to all</button>
              <button onClick={() => api.setBackground(null)}>Reset background</button>
            </div>
          </Section>
        )}
        {one && one.type === 'shape' && !one.connector && (
          <Section title="Fill">
            <FillEditor fill={one.fill.type === 'none' ? null : one.fill} theme={theme} onChange={(f) => set({ fill: f || { type: 'none' } } as Partial<ShapeEl>)} />
          </Section>
        )}
        {one && (one.type === 'shape' || one.type === 'image') && (
          <Section title="Line">
            <div className="fp-radios">
              <label><input type="radio" checked={!one.line} onChange={() => set({ line: null } as Partial<ShapeEl>)} />No line</label>
              <label><input type="radio" checked={!!one.line} onChange={() => set({ line: { color: 'tx1', width: 1 } } as Partial<ShapeEl>)} />Solid line</label>
            </div>
            {one.line && (
              <>
                <div className="fp-row"><span>Colour</span>
                  <ColorButton title="Line colour" icon={<span className="fp-swatch" style={{ background: resolveColor(one.line.color, theme) }} />} value={resolveColor(one.line.color, theme)} noneLabel="No line"
                    onPick={(c) => set({ line: c ? { ...one.line!, color: c } : null } as Partial<ShapeEl>)} />
                </div>
                <Num label="Width" value={one.line.width} step={0.25} unit="pt" min={0.25} max={100} onChange={(v) => set({ line: { ...one.line!, width: v } } as Partial<ShapeEl>)} />
                <label className="fp-num"><span>Dash</span>
                  <select value={one.line.dash || 'solid'} onChange={(e) => set({ line: { ...one.line!, dash: e.target.value as Dash } } as Partial<ShapeEl>)}>
                    <option value="solid">Solid</option><option value="dash">Dash</option><option value="dot">Dot</option><option value="dashDot">Dash dot</option><option value="lgDash">Long dash</option>
                  </select>
                </label>
                {one.type === 'shape' && one.connector && (
                  <>
                    <label className="fp-num"><span>Start</span>
                      <select value={one.line.head || 'none'} onChange={(e) => set({ line: { ...one.line!, head: e.target.value as 'none' } } as Partial<ShapeEl>)}>
                        <option value="none">None</option><option value="arrow">Arrow</option><option value="triangle">Triangle</option><option value="oval">Oval</option>
                      </select>
                    </label>
                    <label className="fp-num"><span>End</span>
                      <select value={one.line.tail || 'none'} onChange={(e) => set({ line: { ...one.line!, tail: e.target.value as 'none' } } as Partial<ShapeEl>)}>
                        <option value="none">None</option><option value="arrow">Arrow</option><option value="triangle">Triangle</option><option value="oval">Oval</option>
                      </select>
                    </label>
                  </>
                )}
              </>
            )}
          </Section>
        )}
        {one && (one.type === 'shape' || one.type === 'image') && (
          <Section title="Effects" open={false}>
            <label className="fp-check"><input type="checkbox" checked={!!one.shadow} onChange={(e) => set({ shadow: e.target.checked || undefined } as Partial<ShapeEl>)} />Shadow</label>
            <label className="fp-num"><span>Transparency</span>
              <input type="range" min={0} max={100} value={Math.round((1 - (one.opacity ?? 1)) * 100)} onChange={(e) => set({ opacity: 1 - +e.target.value / 100 }, 'opacity')} />
              <em>{Math.round((1 - (one.opacity ?? 1)) * 100)}%</em>
            </label>
          </Section>
        )}
        {sel.length > 0 && (
          <Section title="Size and position">
            {one ? (
              <>
                <Num label="Width" value={+(one.w / PX_PER_CM).toFixed(2)} step={0.1} unit="cm" min={0.05} onChange={(v) => set({ w: v * PX_PER_CM }, 'size')} />
                <Num label="Height" value={+(one.h / PX_PER_CM).toFixed(2)} step={0.1} unit="cm" min={0.05} onChange={(v) => set({ h: v * PX_PER_CM }, 'size')} />
                <Num label="Rotation" value={one.rot || 0} unit="°" onChange={(v) => set({ rot: ((v % 360) + 360) % 360 || undefined }, 'size')} />
                <Num label="Left" value={+(one.x / PX_PER_CM).toFixed(2)} step={0.1} unit="cm" onChange={(v) => set({ x: v * PX_PER_CM }, 'size')} />
                <Num label="Top" value={+(one.y / PX_PER_CM).toFixed(2)} step={0.1} unit="cm" onChange={(v) => set({ y: v * PX_PER_CM }, 'size')} />
              </>
            ) : <p className="muted">{sel.length} objects selected. Use Arrange to align them.</p>}
          </Section>
        )}
        {one && one.type === 'shape' && !one.connector && (
          <Section title="Text box" open={false}>
            <label className="fp-num"><span>Vertical</span>
              <select value={one.text.anchor || 't'} onChange={(e) => set({ text: { ...one.text, anchor: e.target.value as 't' } } as Partial<ShapeEl>)}>
                <option value="t">Top</option><option value="ctr">Middle</option><option value="b">Bottom</option>
              </select>
            </label>
            <label className="fp-num"><span>Autofit</span>
              <select value={one.text.autofit || 'none'} onChange={(e) => set({ text: { ...one.text, autofit: e.target.value as 'none' } } as Partial<ShapeEl>)}>
                <option value="none">Do not autofit</option><option value="shrink">Shrink text on overflow</option><option value="resize">Resize shape to fit text</option>
              </select>
            </label>
            {(['Left', 'Top', 'Right', 'Bottom'] as const).map((l, i) => {
              const inset = one.text.inset || [9.6, 4.8, 9.6, 4.8]
              return <Num key={l} label={`${l} margin`} value={+(inset[i] / PX_PER_CM).toFixed(2)} step={0.05} unit="cm" min={0} onChange={(v) => { const n = [...inset] as typeof inset; n[i] = v * PX_PER_CM; set({ text: { ...one.text, inset: n } } as Partial<ShapeEl>) }} />
            })}
            <label className="fp-check"><input type="checkbox" checked={one.text.wrap !== false} onChange={(e) => set({ text: { ...one.text, wrap: e.target.checked ? undefined : false } } as Partial<ShapeEl>)} />Wrap text in shape</label>
          </Section>
        )}
        {one && one.type === 'image' && (
          <Section title="Picture">
            <div className="fp-actions">
              <button onClick={() => api.openDialog('crop')}>Crop…</button>
              <button onClick={() => api.openDialog('alt')}>Alt text…</button>
              <button onClick={() => set({ crop: undefined } as Partial<ImageEl>)} disabled={!one.crop}>Reset crop</button>
            </div>
          </Section>
        )}
        {one && (
          <Section title="Name" open={false}>
            <label className="fp-num"><span>Name</span><input value={one.name || ''} onChange={(e) => set({ name: e.target.value }, 'name')} onKeyDown={(e) => e.stopPropagation()} /></label>
          </Section>
        )}
      </div>
    </aside>
  )
}

// ---------------------------------------------------------------------------
// Animation pane

export function elLabel(el: El | undefined): string {
  if (!el) return 'Missing object'
  if (el.type === 'shape') { const t = stripHtml(el.html).split('\n')[0]; return t ? `${el.name || 'Shape'}: ${t.slice(0, 40)}` : el.name || 'Shape' }
  if (el.type === 'image') return el.name || 'Picture'
  if (el.type === 'table') return el.name || 'Table'
  return el.name || 'Chart'
}

export function AnimPane({ api, onClose }: { api: SlidesApi; onClose: () => void }) {
  const s = api.slide
  const byId = new Map(s.elements.map((e) => [e.id, e]))
  const [picked, setPicked] = useState<string | null>(null)
  const list = s.anims
  let click = 0
  const set = (id: string, p: Partial<Anim>) => api.changeSlide((sl) => ({ ...sl, anims: sl.anims.map((a) => a.id === id ? { ...a, ...p } : a) }), 'anim')
  const move = (id: string, d: -1 | 1) => api.changeSlide((sl) => {
    const i = sl.anims.findIndex((a) => a.id === id), j = i + d
    if (i < 0 || j < 0 || j >= sl.anims.length) return sl
    const anims = sl.anims.slice(); [anims[i], anims[j]] = [anims[j], anims[i]]
    return { ...sl, anims }
  })
  const cur = list.find((a) => a.id === picked)
  return (
    <aside className="sl-side">
      <header><b>Animation pane</b><button className="sb-icon" onClick={onClose} title="Close"><X /></button></header>
      <div className="sl-side-tools">
        <button onClick={() => api.preview('anims')} disabled={!list.length}><Play />Play all</button>
        <span className="spacer" />
        <button title="Move earlier" disabled={!cur} onClick={() => cur && move(cur.id, -1)}><ArrowUp /></button>
        <button title="Move later" disabled={!cur} onClick={() => cur && move(cur.id, 1)}><ArrowDown /></button>
        <button title="Remove" disabled={!cur} onClick={() => { if (cur) { api.changeSlide((sl) => ({ ...sl, anims: sl.anims.filter((a) => a.id !== cur.id) })); setPicked(null) } }}><Trash2 /></button>
      </div>
      <div className="sl-side-body">
        {!list.length && <p className="muted fp-empty">No animations on this slide. Select an object, then choose Animations › Add animation.</p>}
        <ol className="anim-list">
          {list.map((a, i) => {
            const n = a.start === 'click' || i === 0 ? ++click : null
            return (
              <li key={a.id} className={`${picked === a.id ? 'on' : ''}`} onClick={() => { setPicked(a.id); if (byId.get(a.el)) api.setSel([a.el]) }}>
                <span className="anim-n">{a.start === 'click' ? n : ''}</span>
                <Star cls={a.cls} />
                <span className="anim-name">{elLabel(byId.get(a.el))}<em>{effectName(a.cls, a.effect)}{a.start === 'with' ? ' · with previous' : a.start === 'after' ? ' · after previous' : ''}</em></span>
              </li>
            )
          })}
        </ol>
        {cur && (
          <div className="anim-edit">
            <label className="fp-num"><span>Effect</span>
              <select value={cur.effect} onChange={(e) => set(cur.id, { effect: e.target.value as Anim['effect'], preset: undefined })}>
                {EFFECTS[cur.cls].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            <label className="fp-num"><span>Start</span>
              <select value={cur.start} onChange={(e) => set(cur.id, { start: e.target.value as Anim['start'] })}>
                <option value="click">On click</option><option value="with">With previous</option><option value="after">After previous</option>
              </select>
            </label>
            <Num label="Duration" value={cur.dur / 1000} step={0.25} unit="s" min={0.01} onChange={(v) => set(cur.id, { dur: v * 1000 })} />
            <Num label="Delay" value={cur.delay / 1000} step={0.25} unit="s" min={0} onChange={(v) => set(cur.id, { delay: v * 1000 })} />
          </div>
        )}
      </div>
    </aside>
  )
}

// ---------------------------------------------------------------------------
// Right-click menu

export interface CtxItem { label?: string; hint?: string; run?: () => void; disabled?: boolean; sep?: boolean; icon?: React.ReactNode }
export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: CtxItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x, y })
  useEffect(() => {
    const r = ref.current?.getBoundingClientRect()
    if (r) setPos({ x: Math.min(x, window.innerWidth - r.width - 8), y: Math.min(y, window.innerHeight - r.height - 8) })
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) onClose() }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('mousedown', close, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('blur', onClose)
    return () => { window.removeEventListener('mousedown', close, true); window.removeEventListener('keydown', key, true); window.removeEventListener('blur', onClose) }
  }, [x, y, onClose])
  return (
    <div className="rb-pop sl-ctx" ref={ref} style={{ left: pos.x, top: pos.y }} role="menu" onContextMenu={(e) => e.preventDefault()}>
      {items.map((it, i) => it.sep ? <div key={i} className="rb-menu-sep" /> : (
        <button key={i} className="rb-item" role="menuitem" disabled={it.disabled} onMouseDown={(e) => e.preventDefault()} onClick={() => { onClose(); it.run?.() }}>
          <span className="rb-item-ico">{it.icon}</span><span className="rb-item-text">{it.label}</span>{it.hint && <span className="rb-item-hint">{it.hint}</span>}
        </button>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Preview of a transition or the slide's animations, over the editing area

export function Preview({ deck, index, kind, onDone }: { deck: Deck; index: number; kind: 'transition' | 'anims'; onDone: () => void }) {
  const slide = deck.slides[index]
  const tl = useMemo(() => timeline(slide), [slide])
  const pdeck = useMemo<Deck>(() => {
    if (kind === 'anims') return { ...deck, slides: [slide] }
    const before: Slide = index > 0 ? deck.slides[index - 1] : { id: 'blank', layout: 'blank', elements: [], notes: '', anims: [], background: { type: 'solid', color: '#000000' } }
    return { ...deck, slides: [{ ...before, transition: undefined }, slide] }
  }, [deck, slide, index, kind])
  const [st, setSt] = useState<ShowState>(() => kind === 'anims'
    ? { index: 0, step: tl.autoFirst ? 1 : 0, animate: 1, prev: null, screen: null }
    : { index: 1, step: tl.groups.length, animate: 0, prev: 0, screen: null })
  useEffect(() => {
    let t: number
    if (kind === 'transition') { t = window.setTimeout(onDone, (slide.transition?.duration || 700) + 500); return () => clearTimeout(t) }
    const groupLen = (g: number) => Math.max(0, ...(tl.groups[g] || []).map((a) => a.offset + a.delay + a.dur))
    const cur = st.step
    if (cur >= tl.groups.length) { t = window.setTimeout(onDone, (cur > 0 ? groupLen(cur - 1) : 0) + 600); return () => clearTimeout(t) }
    t = window.setTimeout(() => setSt((s) => ({ ...s, step: s.step + 1, animate: Date.now() })), (cur > 0 ? groupLen(cur - 1) : 0) + 250)
    return () => clearTimeout(t)
  }, [st.step]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="sl-preview" onMouseDown={onDone} title="Click to stop the preview">
      <ShowStage deck={pdeck} state={st} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Pages for printing and PDF export: one slide per page, at the slide's own size.

export function PrintPages({ deck, notes }: { deck: Deck; notes?: boolean }) {
  return (
    <div className="slides-print">
      {deck.slides.map((s, i) => s.hidden ? null : (
        <div key={s.id} className={`print-page ${notes ? 'notes-page' : ''}`} style={notes ? undefined : { width: deck.w, height: deck.h }}>
          {notes ? (
            <>
              <SlideThumb deck={deck} slide={s} width={640} index={i} />
              <div className="print-notes">{s.notes}</div>
            </>
          ) : <SlideView deck={deck} slide={s} mode="print" index={i} />}
        </div>
      ))}
    </div>
  )
}

