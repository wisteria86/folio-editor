// Slide show: full-screen slides with transitions and click-by-click animations, a presenter view
// (current and next slide, notes, timer), and the audience window used on a second screen.
import { registerDeckFonts } from './fonts'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ChevronLeft, ChevronRight, Clock, Minus, MonitorUp, Pause, Play, Plus, RotateCcw, X, Pointer, Grid3x3 } from 'lucide-react'
import type { Anim, Deck, Slide } from './model'
import { ElementView, SlideThumb, SlideView } from './render'
import { desktop } from '../lib/platform'

// ---------------------------------------------------------------------------
// Animation timeline

interface Timed extends Anim { offset: number }
export interface Timeline { groups: Timed[][]; autoFirst: boolean; startHidden: Set<string> }

export function timeline(slide: Slide): Timeline {
  const ids = new Set(slide.elements.map((e) => e.id))
  const list = slide.anims.filter((a) => ids.has(a.el))
  const groups: Timed[][] = []
  let offset = 0, stepStart = 0, stepEnd = 0
  list.forEach((a, i) => {
    if (a.start === 'click' || i === 0) { groups.push([]); offset = 0; stepStart = 0; stepEnd = 0 }
    if (a.start === 'after' && i > 0 && groups[groups.length - 1].length) { stepStart = stepEnd; offset = stepStart }
    const t: Timed = { ...a, offset: stepStart }
    groups[groups.length - 1].push(t)
    stepEnd = Math.max(stepEnd, stepStart + a.delay + a.dur)
    void offset
  })
  const startHidden = new Set<string>()
  const seen = new Set<string>()
  for (const a of list) { if (seen.has(a.el)) continue; seen.add(a.el); if (a.cls === 'entr') startHidden.add(a.el) }
  return { groups, autoFirst: !!list.length && list[0].start !== 'click', startHidden }
}

/** How each element looks after `step` click groups; the last group animates when `animate`. */
function elementStyles(slide: Slide, tl: Timeline, step: number, animate: boolean): Map<string, CSSProperties> {
  const out = new Map<string, CSSProperties>()
  const state = new Map<string, 'shown' | 'hidden'>()
  for (const id of tl.startHidden) state.set(id, 'hidden')
  for (let g = 0; g < Math.min(step, tl.groups.length); g++) {
    const playing = animate && g === step - 1
    for (const a of tl.groups[g]) {
      if (a.cls === 'entr') state.set(a.el, 'shown')
      if (a.cls === 'exit') state.set(a.el, 'hidden')
      if (playing) {
        const name = a.effect === 'appear' ? (a.cls === 'exit' ? 'fx-disappear' : 'fx-appear') : `fx-${a.effect}-${a.cls}${a.dir && (a.effect === 'fly' || a.effect === 'wipe') ? `-${a.dir}` : ''}`
        out.set(a.el, { animation: `${name} ${Math.max(1, a.dur)}ms ${a.effect === 'pulse' ? 'ease-in-out' : 'ease-out'} ${a.offset + a.delay}ms both` })
      }
    }
  }
  for (const [id, s] of state) if (s === 'hidden' && !out.has(id)) out.set(id, { visibility: 'hidden' })
  void slide
  return out
}

const visibleSlides = (deck: Deck) => deck.slides.map((s, i) => ({ s, i })).filter((x) => !x.s.hidden)

// ---------------------------------------------------------------------------
// The stage: a slide filling the screen, with the transition from the previous one.

export interface ShowState { index: number; step: number; animate: number; prev: number | null; screen: 'black' | 'white' | null }

export function ShowStage({ deck, state, className }: { deck: Deck; state: ShowState; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const scale = Math.min(size.w / deck.w, size.h / deck.h)
  const slide = deck.slides[state.index]
  const tl = useMemo(() => slide ? timeline(slide) : null, [slide])
  const styles = useMemo(() => slide && tl ? elementStyles(slide, tl, state.step, state.animate > 0) : new Map(), [slide, tl, state.step, state.animate]) // eslint-disable-line react-hooks/exhaustive-deps
  const tr = slide?.transition
  const showPrev = state.prev != null && state.prev !== state.index && tr && tr.type !== 'none' && tr.type !== 'cut' && deck.slides[state.prev]
  const dir = tr?.dir || 'l'
  const inName = showPrev ? `tin-${tr!.type}${['push', 'wipe', 'cover', 'flip'].includes(tr!.type) ? `-${dir}` : ''}` : ''
  const outName = showPrev && ['push', 'uncover', 'flip'].includes(tr!.type) ? `tout-${tr!.type}-${dir}` : ''
  const stageStyle: CSSProperties = { width: deck.w * scale, height: deck.h * scale }
  const layer = (s: Slide, i: number, anim: string, z: number, els?: Map<string, CSSProperties>) => (
    <div className="show-layer" style={{ zIndex: z, animation: anim ? `${anim} ${tr!.duration}ms ease-in-out both` : undefined }}>
      <SlideView deck={deck} slide={s} mode="show" index={i} style={{ transform: `scale(${scale})`, transformOrigin: '0 0' }}
        renderEl={(el) => <ElementView key={el.id} el={el} theme={deck.theme} mode="show" layout={s.layout} style={els?.get(el.id)} />} />
    </div>
  )
  return (
    <div className={`show-stage ${className || ''}`} ref={ref}>
      <div className="show-frame" style={stageStyle} key={`${state.index}:${state.prev}`}>
        {showPrev && layer(deck.slides[state.prev!], state.prev!, outName, 1, elementStyles(deck.slides[state.prev!], timeline(deck.slides[state.prev!]), 999, false))}
        {slide && layer(slide, state.index, inName, 2, styles)}
      </div>
      {state.screen && <div className={`show-screen ${state.screen}`} />}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Navigation shared by the in-window show and the presenter view

function useShowNav(deck: Deck, startIndex: number, onEnd: () => void, loop: boolean) {
  const order = useMemo(() => visibleSlides(deck).map((x) => x.i), [deck])
  const first = order.includes(startIndex) ? startIndex : order.find((i) => i >= startIndex) ?? order[0] ?? 0
  const initStep = (i: number) => { const t = timeline(deck.slides[i]); return t.autoFirst ? 1 : 0 }
  const [st, setSt] = useState<ShowState>(() => ({ index: first, step: initStep(first), animate: 1, prev: null, screen: null }))
  const [ended, setEnded] = useState(false)
  const stRef = useRef(st); stRef.current = st

  const goto = useCallback((i: number, from: number | null = stRef.current.index) => {
    setEnded(false)
    setSt({ index: i, step: initStep(i), animate: Date.now(), prev: from, screen: null })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const next = useCallback(() => {
    const s = stRef.current
    if (s.screen) { setSt({ ...s, screen: null }); return }
    if (ended) { onEnd(); return }
    const tl = timeline(deck.slides[s.index])
    if (s.step < tl.groups.length) { setSt({ ...s, step: s.step + 1, animate: Date.now(), prev: null }); return }
    const pos = order.indexOf(s.index)
    if (pos < order.length - 1) goto(order[pos + 1])
    else if (loop) goto(order[0])
    else setEnded(true)
  }, [deck, order, ended, onEnd, goto, loop])

  const prev = useCallback(() => {
    const s = stRef.current
    if (ended) { setEnded(false); return }
    const tl = timeline(deck.slides[s.index])
    if (s.step > (tl.autoFirst ? 1 : 0)) { setSt({ ...s, step: s.step - 1, animate: 0, prev: null }); return }
    const pos = order.indexOf(s.index)
    if (pos > 0) { const i = order[pos - 1]; setSt({ index: i, step: timeline(deck.slides[i]).groups.length, animate: 0, prev: null, screen: null }) }
  }, [deck, order, ended])

  // Automatic advance after the set time, once the slide's animations are done.
  useEffect(() => {
    const s = deck.slides[st.index]
    const t = s?.transition?.advanceAfter
    if (t == null || ended) return
    const tl = timeline(s)
    if (st.step < tl.groups.length) return
    const id = setTimeout(next, Math.max(0, t))
    return () => clearTimeout(id)
  }, [st, deck, next, ended])

  return { st, setSt, next, prev, goto, order, ended }
}

function useShowKeys(nav: ReturnType<typeof useShowNav>, end: () => void, extra?: (e: KeyboardEvent) => boolean) {
  const typed = useRef('')
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (extra?.(e)) return
      const k = e.key
      if (/^[0-9]$/.test(k)) { typed.current += k; return }
      if (k === 'Enter' && typed.current) { const n = parseInt(typed.current) - 1; typed.current = ''; if (nav.order.includes(n)) nav.goto(n); e.preventDefault(); return }
      typed.current = ''
      if (['ArrowRight', 'ArrowDown', ' ', 'PageDown', 'Enter', 'n', 'N'].includes(k)) { e.preventDefault(); nav.next() }
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p', 'P'].includes(k)) { e.preventDefault(); nav.prev() }
      else if (k === 'Home') nav.goto(nav.order[0])
      else if (k === 'End') nav.goto(nav.order[nav.order.length - 1])
      else if (k === 'Escape' || k === '-') { e.preventDefault(); end() }
      else if (k === 'b' || k === 'B' || k === '.') nav.setSt((s) => ({ ...s, screen: s.screen === 'black' ? null : 'black' }))
      else if (k === 'w' || k === 'W' || k === ',') nav.setSt((s) => ({ ...s, screen: s.screen === 'white' ? null : 'white' }))
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [nav, end, extra])
}

// ---------------------------------------------------------------------------
// In-window full-screen show

export function SlideShow({ deck, start, onExit, loop }: { deck: Deck; start: number; onExit: (index: number) => void; loop?: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null)
  const exitRef = useRef<() => void>(() => {})
  const nav = useShowNav(deck, start, () => exitRef.current(), !!loop)
  const end = useCallback(() => { if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); onExit(nav.st.index) }, [onExit, nav.st.index])
  exitRef.current = end
  const [laser, setLaser] = useState(false)
  const [mouse, setMouse] = useState<{ x: number; y: number } | null>(null)
  const [bar, setBar] = useState(false)
  const [grid, setGrid] = useState(false)
  const hideT = useRef<number>(0)
  useShowKeys(nav, end, (e) => { if (e.key === 'l' || e.key === 'L') { setLaser((v) => !v); return true } if (e.key === 'g' || e.key === 'G') { setGrid((v) => !v); return true } return grid && e.key !== 'Escape' })
  useEffect(() => {
    const el = rootRef.current
    if (el && !document.fullscreenElement) void el.requestFullscreen?.().catch(() => {})
    const onFs = () => { if (!document.fullscreenElement) onExit(nav.st.index) }
    // Leaving full screen (Esc in the browser) ends the show.
    const t = setTimeout(() => document.addEventListener('fullscreenchange', onFs), 500)
    return () => { clearTimeout(t); document.removeEventListener('fullscreenchange', onFs) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={`slideshow ${laser ? 'laser' : ''}`} ref={rootRef}
      onClick={(e) => { if ((e.target as HTMLElement).closest('.show-bar, .show-grid')) return; if (deck.slides[nav.st.index]?.transition?.advanceOnClick === false) return; nav.next() }}
      onContextMenu={(e) => { e.preventDefault(); nav.prev() }}
      onMouseMove={(e) => { setMouse({ x: e.clientX, y: e.clientY }); setBar(true); clearTimeout(hideT.current); hideT.current = window.setTimeout(() => setBar(false), 2200) }}>
      <ShowStage deck={deck} state={nav.st} />
      {nav.ended && <div className="show-end">End of slide show. Click to exit.</div>}
      {laser && mouse && <div className="laser-dot" style={{ left: mouse.x, top: mouse.y }} />}
      <div className={`show-bar ${bar ? 'on' : ''}`}>
        <button onClick={nav.prev} title="Previous (←)"><ChevronLeft /></button>
        <span>{nav.st.index + 1} / {deck.slides.length}</span>
        <button onClick={nav.next} title="Next (→ or Space)"><ChevronRight /></button>
        <button onClick={() => setLaser((v) => !v)} className={laser ? 'on' : ''} title="Laser pointer (L)"><Pointer /></button>
        <button onClick={() => setGrid(true)} title="See all slides (G)"><Grid3x3 /></button>
        <button onClick={end} title="End show (Esc)"><X /></button>
      </div>
      {grid && <SlideGrid deck={deck} current={nav.st.index} onPick={(i) => { setGrid(false); nav.goto(i) }} onClose={() => setGrid(false)} />}
    </div>
  )
}

function SlideGrid({ deck, current, onPick, onClose }: { deck: Deck; current: number; onPick: (i: number) => void; onClose: () => void }) {
  return (
    <div className="show-grid" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      {deck.slides.map((s, i) => s.hidden ? null : (
        <button key={s.id} className={i === current ? 'on' : ''} onClick={() => onPick(i)}>
          <SlideThumb deck={deck} slide={s} width={220} index={i} /><span>{i + 1}</span>
        </button>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Presenter view

export function PresenterView({ deck, start, onExit, external, loop }: { deck: Deck; start: number; onExit: (index: number) => void; external: boolean; loop?: boolean }) {
  const exitRef = useRef<() => void>(() => {})
  const nav = useShowNav(deck, start, () => exitRef.current(), !!loop)
  const end = useCallback(() => { if (external) void desktop?.showClose?.(); onExit(nav.st.index) }, [external, onExit, nav.st.index])
  exitRef.current = end
  useShowKeys(nav, end)
  const [notesSize, setNotesSize] = useState(() => +(localStorage.getItem('folio-notes-size') || 20))
  useEffect(() => { localStorage.setItem('folio-notes-size', String(notesSize)) }, [notesSize])
  const [elapsed, setElapsed] = useState(0)
  const [running, setRunning] = useState(true)
  const [now, setNow] = useState(new Date())
  useEffect(() => { const t = setInterval(() => { setNow(new Date()); if (running) setElapsed((e) => e + 1) }, 1000); return () => clearInterval(t) }, [running])
  const [grid, setGrid] = useState(false)

  // Keep the audience screen in step.
  useEffect(() => { if (external) void desktop?.showSend?.({ type: 'state', state: nav.st }) }, [external, nav.st])
  useEffect(() => {
    if (!external || !desktop?.onShowInput) return
    return desktop.onShowInput((m: { type: string }) => {
      if (m.type === 'next') nav.next()
      else if (m.type === 'prev') nav.prev()
      else if (m.type === 'end' || m.type === 'closed') onExit(nav.st.index)
    })
  }, [external, nav, onExit])

  const pos = nav.order.indexOf(nav.st.index)
  const nextIdx = nav.order[pos + 1]
  const tl = timeline(deck.slides[nav.st.index])
  const clicksLeft = tl.groups.length - nav.st.step
  const fmt = (s: number) => `${Math.floor(s / 3600) ? `${Math.floor(s / 3600)}:` : ''}${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
  return (
    <div className="presenter">
      <header className="pv-top">
        <span className="pv-timer"><Clock /> {fmt(elapsed)}
          <button onClick={() => setRunning((r) => !r)} title={running ? 'Pause timer' : 'Resume timer'}>{running ? <Pause /> : <Play />}</button>
          <button onClick={() => setElapsed(0)} title="Restart timer"><RotateCcw /></button>
        </span>
        <span className="pv-clock">{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
        <span className="spacer" />
        {!external && <span className="pv-note"><MonitorUp /> Connect a second screen to show the slides to your audience. This view is for rehearsing.</span>}
        <button className="pv-end" onClick={end}>End show</button>
      </header>
      <div className="pv-main">
        <div className="pv-current">
          <ShowStage deck={deck} state={nav.st} className="pv-stage" />
          {nav.ended && <div className="show-end small">End of slide show</div>}
          <div className="pv-nav">
            <button onClick={nav.prev} title="Previous"><ChevronLeft /></button>
            <span>Slide {nav.st.index + 1} of {deck.slides.length}{clicksLeft > 0 ? ` · ${clicksLeft} animation${clicksLeft > 1 ? 's' : ''} to go` : ''}</span>
            <button onClick={nav.next} title="Next"><ChevronRight /></button>
            <button onClick={() => nav.setSt((s) => ({ ...s, screen: s.screen === 'black' ? null : 'black' }))} className={nav.st.screen === 'black' ? 'on' : ''} title="Black screen (B)">Black screen</button>
            <button onClick={() => setGrid(true)} title="See all slides"><Grid3x3 /></button>
          </div>
        </div>
        <aside className="pv-side">
          <div className="pv-label">Next</div>
          {nextIdx != null ? <div className="pv-next"><SlideThumb deck={deck} slide={deck.slides[nextIdx]} width={360} index={nextIdx} /></div> : <div className="pv-next empty">End of slide show</div>}
          <div className="pv-label pv-notes-head">Notes
            <span className="spacer" />
            <button onClick={() => setNotesSize((s) => Math.max(12, s - 2))} title="Smaller notes"><Minus /></button>
            <button onClick={() => setNotesSize((s) => Math.min(48, s + 2))} title="Larger notes"><Plus /></button>
          </div>
          <div className="pv-notes" style={{ fontSize: notesSize }}>{deck.slides[nav.st.index]?.notes || <span className="muted">No notes for this slide.</span>}</div>
        </aside>
      </div>
      {grid && <SlideGrid deck={deck} current={nav.st.index} onPick={(i) => { setGrid(false); nav.goto(i) }} onClose={() => setGrid(false)} />}
    </div>
  )
}

// ---------------------------------------------------------------------------
// The audience window (second screen), driven by the presenter view.

export function AudienceWindow() {
  const [deck, setDeck] = useState<Deck | null>(null)
  const [st, setSt] = useState<ShowState | null>(null)
  registerDeckFonts(deck)
  useEffect(() => {
    if (!desktop?.onShowMsg) return
    const off = desktop.onShowMsg((m: { type: string; deck?: Deck; state?: ShowState }) => {
      if (m.type === 'deck' && m.deck) setDeck(m.deck)
      if (m.type === 'state' && m.state) setSt(m.state)
    })
    void desktop.showReady?.()
    const onKey = (e: KeyboardEvent) => {
      if (['ArrowRight', 'ArrowDown', ' ', 'PageDown', 'Enter'].includes(e.key)) desktop?.showInput?.({ type: 'next' })
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) desktop?.showInput?.({ type: 'prev' })
      else if (e.key === 'Escape') desktop?.showInput?.({ type: 'end' })
    }
    window.addEventListener('keydown', onKey)
    document.body.classList.add('audience')
    return () => { off(); window.removeEventListener('keydown', onKey) }
  }, [])
  return (
    <div className="slideshow audience" onClick={() => desktop?.showInput?.({ type: 'next' })} onContextMenu={(e) => { e.preventDefault(); desktop?.showInput?.({ type: 'prev' }) }}>
      {deck && st ? <ShowStage deck={deck} state={st} /> : <div className="show-end">Waiting for the presenter…</div>}
    </div>
  )
}
