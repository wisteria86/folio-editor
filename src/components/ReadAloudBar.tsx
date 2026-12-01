import { useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { Pause, Play, Square, X, SkipForward, SkipBack } from 'lucide-react'
import { readAloudKey, sentencesFrom, voices, type Sentence } from '../lib/readAloud'

export function ReadAloudBar({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const [list, setList] = useState<Sentence[]>([])
  const [idx, setIdx] = useState(0)
  const [state, setState] = useState<'idle' | 'playing' | 'paused'>('idle')
  const [rate, setRate] = useState(() => +(localStorage.getItem('folio-read-rate') || 1))
  const [voiceName, setVoiceName] = useState(() => localStorage.getItem('folio-read-voice') || '')
  const [all, setAll] = useState<SpeechSynthesisVoice[]>(voices())
  const run = useRef(0)
  const supported = typeof speechSynthesis !== 'undefined'

  useEffect(() => {
    if (!supported) return
    const load = () => setAll(voices())
    speechSynthesis.addEventListener('voiceschanged', load)
    return () => speechSynthesis.removeEventListener('voiceschanged', load)
  }, [supported])
  useEffect(() => { localStorage.setItem('folio-read-rate', String(rate)) }, [rate])
  useEffect(() => { localStorage.setItem('folio-read-voice', voiceName) }, [voiceName])
  useEffect(() => () => { run.current++; if (supported) speechSynthesis.cancel(); mark(null) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const mark = (s: Sentence | null) => {
    if (editor.isDestroyed) return
    editor.view.dispatch(editor.state.tr.setMeta(readAloudKey, s ? { from: s.from, to: s.to } : null).setMeta('addToHistory', false))
    if (s) { const dom = editor.view.domAtPos(s.from).node as HTMLElement; (dom.nodeType === 1 ? dom : dom.parentElement)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }
  }

  const speak = (items: Sentence[], i: number) => {
    const token = ++run.current
    speechSynthesis.cancel()
    const next = (k: number) => {
      if (token !== run.current) return
      if (k >= items.length) { setState('idle'); mark(null); return }
      setIdx(k)
      mark(items[k])
      const u = new SpeechSynthesisUtterance(items[k].text)
      u.rate = rate
      const v = all.find((x) => x.name === voiceName)
      if (v) u.voice = v
      u.onend = () => next(k + 1)
      u.onerror = () => { if (token === run.current) next(k + 1) }
      speechSynthesis.speak(u)
    }
    setState('playing')
    next(i)
  }

  const start = () => {
    const { from, to, empty } = editor.state.selection
    const items = empty ? sentencesFrom(editor.state.doc, from) : sentencesFrom(editor.state.doc, from, to)
    const fromStart = items.length ? items : sentencesFrom(editor.state.doc, 0)
    setList(fromStart)
    speak(fromStart, 0)
  }
  const toggle = () => {
    if (state === 'idle') start()
    else if (state === 'playing') { speechSynthesis.pause(); setState('paused') }
    else { speechSynthesis.resume(); setState('playing') }
  }
  const stop = () => { run.current++; speechSynthesis.cancel(); setState('idle'); mark(null) }
  const jump = (d: number) => { if (list.length) speak(list, Math.max(0, Math.min(list.length - 1, idx + d))) }

  if (!supported) return <div className="read-bar"><span>Read aloud isn’t available on this computer.</span><button className="icon-btn" onClick={onClose} aria-label="Close"><X /></button></div>
  return (
    <div className="read-bar" role="toolbar" aria-label="Read aloud">
      <span className="read-title">Read aloud</span>
      <button className="icon-btn" title="Previous sentence" aria-label="Previous sentence" disabled={state === 'idle'} onClick={() => jump(-1)}><SkipBack /></button>
      <button className="icon-btn play" title={state === 'playing' ? 'Pause' : 'Read from the cursor'} aria-label={state === 'playing' ? 'Pause' : 'Play'} onClick={toggle}>{state === 'playing' ? <Pause /> : <Play />}</button>
      <button className="icon-btn" title="Next sentence" aria-label="Next sentence" disabled={state === 'idle'} onClick={() => jump(1)}><SkipForward /></button>
      <button className="icon-btn" title="Stop" aria-label="Stop" disabled={state === 'idle'} onClick={stop}><Square /></button>
      <select value={rate} onChange={(e) => setRate(+e.target.value)} title="Speed" aria-label="Speed">
        {[0.75, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2].map((r) => <option key={r} value={r}>{r}×</option>)}
      </select>
      <select value={voiceName} onChange={(e) => setVoiceName(e.target.value)} title="Voice" aria-label="Voice" className="voice">
        <option value="">Default voice</option>
        {all.map((v) => <option key={v.name} value={v.name}>{v.name.replace(/^Microsoft /, '')}</option>)}
      </select>
      {state !== 'idle' && <span className="read-pos">{idx + 1} / {list.length}</span>}
      <button className="icon-btn" title="Close" aria-label="Close read aloud" onClick={() => { stop(); onClose() }}><X /></button>
    </div>
  )
}
