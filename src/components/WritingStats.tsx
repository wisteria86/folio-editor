// The word count in the status bar opens writing tools: a word goal, a focus timer,
// and readability for the whole document and each section.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import { Target, Timer, X } from 'lucide-react'
import { minutes, readability } from '../lib/readability'

const FOCUS_LENGTHS = [15, 25, 45, 60]

export function WritingStats({ editor, docKey, words, chars, pages }: { editor: Editor; docKey: string; words: number; chars: number; pages: number }) {
  const [open, setOpen] = useState(false)
  const goalKey = `folio-goal:${docKey}`
  const [goal, setGoal] = useState<number>(() => +(localStorage.getItem(goalKey) || 0))
  useEffect(() => { setGoal(+(localStorage.getItem(goalKey) || 0)) }, [goalKey])
  const saveGoal = (n: number) => { setGoal(n); if (n) localStorage.setItem(goalKey, String(n)); else localStorage.removeItem(goalKey) }

  // Words written today, counted from the first time the document was seen today.
  const dayKey = `folio-day:${docKey}:${new Date().toDateString()}`
  const startWords = useRef<number | null>(null)
  useEffect(() => {
    const saved = localStorage.getItem(dayKey)
    if (saved != null) startWords.current = +saved
    else { startWords.current = words; localStorage.setItem(dayKey, String(words)) }
  }, [dayKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const today = Math.max(0, words - (startWords.current ?? words))

  // Focus timer.
  const [timerEnd, setTimerEnd] = useState<number | null>(null)
  const [timerWords, setTimerWords] = useState(0)
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!timerEnd) return
    const id = setInterval(() => {
      setNow(Date.now())
      if (Date.now() >= timerEnd) {
        setTimerEnd(null)
        window.dispatchEvent(new CustomEvent('folio:toast', { detail: `Focus session done: ${Math.max(0, words - timerWords)} words. Take a short break.` }))
      }
    }, 1000)
    return () => clearInterval(id)
  }, [timerEnd, timerWords, words])
  const left = timerEnd ? Math.max(0, timerEnd - now) : 0
  const mmss = `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, '0')}`

  const pct = goal ? Math.min(100, Math.round((words / goal) * 100)) : 0

  return (
    <span className="ws-wrap">
      <button className="ws-trigger" onClick={() => setOpen((v) => !v)} title="Writing goal, focus timer and readability" aria-expanded={open}>
        {goal > 0 && <span className="ws-ring" style={{ ['--p' as string]: `${pct}%` }} aria-hidden />}
        {words.toLocaleString()} words{goal > 0 ? ` of ${goal.toLocaleString()}` : ''}
      </button>
      {timerEnd && <button className="ws-timer" onClick={() => setOpen(true)} title="Focus timer"><Timer />{mmss}</button>}
      {open && <StatsPanel editor={editor} words={words} chars={chars} pages={pages} today={today} goal={goal} saveGoal={saveGoal} timerEnd={timerEnd} mmss={mmss}
        startTimer={(m) => { setTimerEnd(Date.now() + m * 60000); setTimerWords(words); setNow(Date.now()) }} stopTimer={() => setTimerEnd(null)} onClose={() => setOpen(false)} />}
    </span>
  )
}

function StatsPanel({ editor, words, chars, pages, today, goal, saveGoal, timerEnd, mmss, startTimer, stopTimer, onClose }: {
  editor: Editor; words: number; chars: number; pages: number; today: number; goal: number; saveGoal: (n: number) => void
  timerEnd: number | null; mmss: string; startTimer: (m: number) => void; stopTimer: () => void; onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest('.ws-trigger')) onClose() }
    window.addEventListener('mousedown', h)
    return () => window.removeEventListener('mousedown', h)
  }, [onClose])
  const doc = useEditorState({ editor, selector: ({ editor: e }) => e.state.doc })
  const { overall, sections } = useMemo(() => {
    const all = doc.textBetween(0, doc.content.size, '\n', ' ')
    const secs: { title: string; text: string; level: number }[] = []
    let cur: { title: string; text: string; level: number } | null = null
    doc.forEach((n) => {
      if (n.type.name === 'heading') { cur = { title: n.textContent || 'Untitled heading', text: '', level: n.attrs.level }; secs.push(cur) } else if (cur) cur.text += `${n.textBetween(0, n.content.size, '\n', ' ')}\n`
    })
    return { overall: readability(all), sections: secs.filter((s) => s.text.trim()).map((s) => ({ ...s, r: readability(s.text) })) }
  }, [doc])
  const [goalText, setGoalText] = useState(goal ? String(goal) : '')

  return (
    <div className="ws-panel" ref={ref} role="dialog" aria-label="Writing tools">
      <div className="ws-head"><strong>Writing</strong><button className="icon-btn" onClick={onClose} aria-label="Close"><X /></button></div>
      <div className="ws-grid">
        <div><b>{words.toLocaleString()}</b><span>words</span></div>
        <div><b>{chars.toLocaleString()}</b><span>characters</span></div>
        <div><b>{pages}</b><span>{pages === 1 ? 'page' : 'pages'}</span></div>
        <div><b>{today.toLocaleString()}</b><span>written today</span></div>
      </div>

      <div className="ws-section">
        <div className="ws-title"><Target />Word goal</div>
        {goal > 0 && (
          <div className="ws-progress"><i style={{ width: `${Math.min(100, (words / goal) * 100)}%` }} /><span>{Math.min(100, Math.round((words / goal) * 100))}%{words >= goal ? ' · reached!' : ` · ${(goal - words).toLocaleString()} to go`}</span></div>
        )}
        <div className="ws-row">
          <input type="number" min={0} step={100} placeholder="e.g. 1500" value={goalText} onChange={(e) => setGoalText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') saveGoal(+goalText || 0) }} aria-label="Word goal" />
          <button onClick={() => saveGoal(+goalText || 0)}>Set goal</button>
          {goal > 0 && <button className="quiet" onClick={() => { saveGoal(0); setGoalText('') }}>Clear</button>}
        </div>
      </div>

      <div className="ws-section">
        <div className="ws-title"><Timer />Focus timer</div>
        {timerEnd ? (
          <div className="ws-row"><span className="ws-countdown">{mmss}</span><button onClick={stopTimer}>Stop</button></div>
        ) : (
          <div className="ws-row">{FOCUS_LENGTHS.map((m) => <button key={m} onClick={() => startTimer(m)}>{m} min</button>)}</div>
        )}
      </div>

      <div className="ws-section">
        <div className="ws-title">Readability</div>
        <div className="ws-read">
          <div className="ws-score" style={{ ['--h' as string]: `${Math.round(overall.ease * 1.2)}` }}><b>{Math.round(overall.ease)}</b><span>{overall.label}</span></div>
          <ul>
            <li>School grade about <b>{Math.max(1, Math.round(overall.grade))}</b></li>
            <li><b>{Math.round(overall.avgSentence)}</b> words per sentence on average</li>
            <li>Reading time <b>{minutes(overall.readingMin)}</b>, speaking <b>{minutes(overall.speakingMin)}</b></li>
          </ul>
        </div>
        {overall.longSentences.length > 0 && (
          <details className="ws-long"><summary>{overall.longSentences.length} very long {overall.longSentences.length === 1 ? 'sentence' : 'sentences'} (over 30 words)</summary>
            {overall.longSentences.map((s, i) => <p key={i}>{s.length > 160 ? `${s.slice(0, 159)}…` : s}</p>)}
          </details>
        )}
        {sections.length > 1 && (
          <table className="ws-sections">
            <thead><tr><th>Section</th><th>Words</th><th>Ease</th></tr></thead>
            <tbody>{sections.map((s, i) => <tr key={i}><td style={{ paddingLeft: 4 + (s.level - 1) * 10 }}>{s.title}</td><td>{s.r.words}</td><td><span className={`ws-pill e${s.r.ease >= 65 ? 3 : s.r.ease >= 50 ? 2 : 1}`}>{Math.round(s.r.ease)}</span></td></tr>)}</tbody>
          </table>
        )}
      </div>
    </div>
  )
}
