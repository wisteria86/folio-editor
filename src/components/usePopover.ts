// Open/close state for a dropdown anchored to a button. The popup is positioned with
// `position: fixed` so the ribbon can scroll sideways without clipping it.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

export function usePopover<T extends HTMLElement = HTMLSpanElement>(width = 240) {
  const [open, setOpen] = useState(false)
  const ref = useRef<T>(null)
  const [style, setStyle] = useState<React.CSSProperties>({})
  useLayoutEffect(() => {
    if (!open || !ref.current) return
    // Measure the anchor buttons, not the wrapper, which also holds the popup.
    const btns = ref.current.querySelectorAll(':scope > button')
    const r = (btns[0] ?? ref.current).getBoundingClientRect()
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 16))
    setStyle({ position: 'fixed', top: r.bottom + 4, left, maxHeight: `calc(100vh - ${Math.round(r.bottom) + 16}px)` })
  }, [open, width])
  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    const close = () => setOpen(false)
    window.addEventListener('mousedown', h)
    window.addEventListener('keydown', k)
    window.addEventListener('resize', close)
    return () => { window.removeEventListener('mousedown', h); window.removeEventListener('keydown', k); window.removeEventListener('resize', close) }
  }, [open])
  return { open, setOpen, ref, style }
}
