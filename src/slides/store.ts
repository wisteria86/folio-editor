// Deck state with undo/redo. Every change goes through `update`; quick runs of the same kind of
// change (typing in one box, nudging) merge into one undo step.
import { useCallback, useRef, useState } from 'react'
import type { Deck, El, Slide } from './model'

export interface Editing { id: string; cell?: [number, number] }

export function useDeck(initial: Deck) {
  const [deck, setDeckRaw] = useState(initial)
  const past = useRef<Deck[]>([])
  const future = useRef<Deck[]>([])
  const last = useRef<{ key?: string; t: number }>({ t: 0 })
  const [, force] = useState(0)
  const cur = useRef(deck)
  cur.current = deck

  const update = useCallback((fn: (d: Deck) => Deck, key?: string, silent = false) => {
    const prev = cur.current
    const next = fn(prev)
    if (next === prev) return
    const now = Date.now()
    if (!silent && !(key && last.current.key === key && now - last.current.t < 1500)) {
      past.current.push(prev)
      if (past.current.length > 150) past.current.shift()
      future.current = []
    }
    if (!silent) last.current = { key, t: now }
    cur.current = next
    setDeckRaw(next)
    force((n) => n + 1)
  }, [])

  const reset = useCallback((d: Deck) => { past.current = []; future.current = []; last.current = { t: 0 }; cur.current = d; setDeckRaw(d) }, [])
  const undo = useCallback(() => {
    const p = past.current.pop()
    if (!p) return false
    future.current.push(cur.current)
    cur.current = p
    setDeckRaw(p)
    last.current = { t: 0 }
    return true
  }, [])
  const redo = useCallback(() => {
    const n = future.current.pop()
    if (!n) return false
    past.current.push(cur.current)
    cur.current = n
    setDeckRaw(n)
    last.current = { t: 0 }
    return true
  }, [])
  return { deck, update, reset, undo, redo, canUndo: past.current.length > 0, canRedo: future.current.length > 0, current: cur }
}

export const mapSlide = (d: Deck, i: number, fn: (s: Slide) => Slide): Deck => {
  const s = d.slides[i]
  if (!s) return d
  const n = fn(s)
  if (n === s) return d
  const slides = d.slides.slice()
  slides[i] = n
  return { ...d, slides }
}

export const mapEls = (s: Slide, ids: string[] | Set<string>, fn: (e: El) => El): Slide => {
  const set = ids instanceof Set ? ids : new Set(ids)
  let changed = false
  const elements = s.elements.map((e) => { if (!set.has(e.id)) return e; const n = fn(e); if (n !== e) changed = true; return n })
  return changed ? { ...s, elements } : s
}
