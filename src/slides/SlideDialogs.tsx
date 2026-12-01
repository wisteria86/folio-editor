// Dialogs for presentations: chart data, header and footer, crop, alt text, links, slide size,
// find and replace, the command list and the new-presentation picker.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { SlidesApi } from './api'
import type { ChartData, Deck, ImageEl, Theme } from './model'
import { THEMES, SLIDE_SIZES, clone, newDeck, resizeDeck, stripHtml } from './model'
import { SlideThumb } from './render'

function Shell({ title, children, onClose, wide, actions }: { title: string; children: React.ReactNode; onClose: () => void; wide?: boolean; actions?: React.ReactNode }) {
  return (
    <div className="overlay" onMouseDown={onClose} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }}>
      <div className={`dialog ${wide ? 'wide' : ''}`} role="dialog" aria-label={title} onMouseDown={(e) => e.stopPropagation()}>
        <div className="dialog-title">{title}</div>
        {children}
        <div className="dialog-actions"><span className="spacer" />{actions || <button onClick={onClose}>Close</button>}</div>
      </div>
    </div>
  )
}

export function ChartDataDialog({ api, onClose }: { api: SlidesApi; onClose: () => void }) {
  const el = api.selected.find((e) => e.type === 'chart')
  const [data, setData] = useState<ChartData | null>(el && el.type === 'chart' ? clone(el.chart) : null)
  if (!data || !el) return null
  const pie = data.kind === 'pie' || data.kind === 'doughnut'
  const setCell = (r: number, c: number, v: string) => setData((d) => {
    if (!d) return d
    const n = clone(d)
    if (r === -1 && c === -1) return n
    if (r === -1) n.series[c].name = v
    else if (c === -1) n.categories[r] = v
    else n.series[c].values[r] = v === '' ? 0 : parseFloat(v.replace(',', '.')) || 0
    return n
  })
  const onPaste = (e: React.ClipboardEvent) => {
    const text = e.clipboardData.getData('text/plain')
    if (!text.includes('\t') && !text.includes('\n')) return
    e.preventDefault()
    const rows = text.trim().split(/\r?\n/).map((l) => l.split('\t'))
    if (rows.length < 2) return
    const head = rows[0].slice(1)
    setData((d) => d && ({ ...d, categories: rows.slice(1).map((r) => r[0]), series: head.map((name, i) => ({ name, values: rows.slice(1).map((r) => parseFloat((r[i + 1] || '').replace(',', '.')) || 0), color: d.series[i]?.color })) }))
  }
  return (
    <Shell title="Chart data" onClose={onClose} wide actions={<><button onClick={onClose}>Cancel</button><button className="primary" onClick={() => { api.changeSel((e) => e.type === 'chart' ? { ...e, chart: data } : e); onClose() }}>Apply</button></>}>
      <p className="muted small">Type in the grid, or paste rows from Excel or Google Sheets (first row: series names, first column: categories).</p>
      <div className="chart-grid" onPaste={onPaste}>
        <table>
          <thead>
            <tr><th />{data.series.map((s, c) => <th key={c}><input value={s.name} onChange={(e) => setCell(-1, c, e.target.value)} aria-label={`Series ${c + 1} name`} /></th>)}</tr>
          </thead>
          <tbody>
            {data.categories.map((cat, r) => (
              <tr key={r}>
                <th><input value={cat} onChange={(e) => setCell(r, -1, e.target.value)} aria-label={`Category ${r + 1}`} /></th>
                {data.series.map((s, c) => <td key={c}><input inputMode="decimal" value={String(s.values[r] ?? 0)} onChange={(e) => setCell(r, c, e.target.value)} /></td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="dialog-row">
        <button onClick={() => setData({ ...data, categories: [...data.categories, `Category ${data.categories.length + 1}`], series: data.series.map((s) => ({ ...s, values: [...s.values, 0] })) })}>Add row</button>
        <button disabled={data.categories.length < 2} onClick={() => setData({ ...data, categories: data.categories.slice(0, -1), series: data.series.map((s) => ({ ...s, values: s.values.slice(0, -1) })) })}>Remove row</button>
        {!pie && <button onClick={() => setData({ ...data, series: [...data.series, { name: `Series ${data.series.length + 1}`, values: data.categories.map(() => 0) }] })}>Add series</button>}
        {!pie && <button disabled={data.series.length < 2} onClick={() => setData({ ...data, series: data.series.slice(0, -1) })}>Remove series</button>}
      </div>
    </Shell>
  )
}

export function HeaderFooterDialog({ api, onClose }: { api: SlidesApi; onClose: () => void }) {
  const [f, setF] = useState({ text: '', number: false, date: false, hideOnTitle: true, ...api.deck.footer })
  return (
    <Shell title="Header and footer" onClose={onClose} actions={<><button onClick={onClose}>Cancel</button><button className="primary" onClick={() => { api.update((d) => ({ ...d, footer: f })); onClose() }}>Apply to all</button></>}>
      <label className="check"><input type="checkbox" checked={f.date} onChange={(e) => setF({ ...f, date: e.target.checked })} />Date</label>
      <label className="check"><input type="checkbox" checked={f.number} onChange={(e) => setF({ ...f, number: e.target.checked })} />Slide number</label>
      <label className="check"><input type="checkbox" checked={!!f.text} onChange={(e) => setF({ ...f, text: e.target.checked ? 'Footer' : '' })} />Footer</label>
      {!!f.text && <label className="field stacked"><input value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} autoFocus /></label>}
      <label className="check"><input type="checkbox" checked={f.hideOnTitle} onChange={(e) => setF({ ...f, hideOnTitle: e.target.checked })} />Don't show on the title slide</label>
    </Shell>
  )
}

export function CropDialog({ api, onClose }: { api: SlidesApi; onClose: () => void }) {
  const el = api.selected.find((e): e is ImageEl => e.type === 'image')
  const [c, setC] = useState(el?.crop || { l: 0, t: 0, r: 0, b: 0 })
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null)
  useEffect(() => { if (!el) return; const i = new Image(); i.onload = () => setNat({ w: i.naturalWidth, h: i.naturalHeight }); i.src = el.src }, [el?.src]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!el) return null
  const ratio = (r: number | null) => {
    if (!nat) return
    if (r == null) { setC({ l: 0, t: 0, r: 0, b: 0 }); return }
    const ir = nat.w / nat.h
    if (ir > r) { const k = (1 - r / ir) / 2; setC({ l: k, r: k, t: 0, b: 0 }) } else { const k = (1 - ir / r) / 2; setC({ t: k, b: k, l: 0, r: 0 }) }
  }
  const apply = () => {
    api.changeSel((e) => {
      if (e.type !== 'image') return e
      // Keep the picture's scale: the box shrinks or grows with the crop.
      const old = e.crop || { l: 0, t: 0, r: 0, b: 0 }
      const fullW = e.w / Math.max(0.01, 1 - old.l - old.r), fullH = e.h / Math.max(0.01, 1 - old.t - old.b)
      const w = fullW * (1 - c.l - c.r), h = fullH * (1 - c.t - c.b)
      return { ...e, crop: c.l || c.t || c.r || c.b ? c : undefined, x: e.x + (e.w - w) / 2, y: e.y + (e.h - h) / 2, w, h }
    })
    onClose()
  }
  const S = ({ k, label }: { k: keyof typeof c; label: string }) => (
    <label className="field"><span>{label}</span><input type="range" min={0} max={45} value={Math.round(c[k] * 100)} onChange={(e) => setC({ ...c, [k]: +e.target.value / 100 })} /><span className="muted small">{Math.round(c[k] * 100)}%</span></label>
  )
  return (
    <Shell title="Crop picture" onClose={onClose} actions={<><button onClick={onClose}>Cancel</button><button className="primary" onClick={apply}>Crop</button></>}>
      <div className="crop-preview">
        <img src={el.src} alt="" />
        <div className="crop-mask" style={{ left: `${c.l * 100}%`, top: `${c.t * 100}%`, right: `${c.r * 100}%`, bottom: `${c.b * 100}%` }} />
      </div>
      <S k="l" label="Left" /><S k="r" label="Right" /><S k="t" label="Top" /><S k="b" label="Bottom" />
      <div className="dialog-row">
        <span className="muted small">Aspect ratio</span>
        {[[1, '1:1'], [4 / 3, '4:3'], [16 / 9, '16:9'], [3 / 4, '3:4']].map(([r, l]) => <button key={l as string} onClick={() => ratio(r as number)}>{l}</button>)}
        <button onClick={() => ratio(null)}>None</button>
      </div>
    </Shell>
  )
}

export function AltDialog({ api, onClose }: { api: SlidesApi; onClose: () => void }) {
  const el = api.selected.find((e): e is ImageEl => e.type === 'image')
  const [v, setV] = useState(el?.alt || '')
  return (
    <Shell title="Alt text" onClose={onClose} actions={<><button onClick={onClose}>Cancel</button><button className="primary" onClick={() => { api.changeSel((e) => e.type === 'image' ? { ...e, alt: v } : e); onClose() }}>Save</button></>}>
      <p className="muted small">Describe the picture for people who use a screen reader.</p>
      <textarea className="dlg-textarea" value={v} onChange={(e) => setV(e.target.value)} autoFocus rows={4} />
    </Shell>
  )
}

export function LinkDialog({ api, onClose, onTextLink }: { api: SlidesApi; onClose: () => void; onTextLink: (href: string | null) => void }) {
  const el = api.selected[0]
  const [v, setV] = useState(el?.link || '')
  const editingText = !!api.editing && !api.editing.cell
  const submit = (href: string) => {
    const url = !href ? '' : /^(https?:|mailto:|#)/i.test(href) ? href : `https://${href}`
    if (editingText) onTextLink(url || null)
    else api.changeSel((e) => ({ ...e, link: url || undefined }))
    onClose()
  }
  return (
    <div className="overlay" onMouseDown={onClose}>
      <form className="dialog" onMouseDown={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); submit(v.trim()) }}>
        <div className="dialog-title">{editingText ? 'Link the selected text' : 'Link this object'}</div>
        <label className="field stacked"><span>Web address</span><input autoFocus value={v} placeholder="https://example.com" onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') onClose() }} /></label>
        <div className="dialog-actions">
          {(el?.link || editingText) && <button type="button" onClick={() => submit('')}>Remove link</button>}
          <span className="spacer" /><button type="button" onClick={onClose}>Cancel</button><button type="submit" className="primary">Apply</button>
        </div>
      </form>
    </div>
  )
}

export function SizeDialog({ api, onClose }: { api: SlidesApi; onClose: () => void }) {
  const cm = (px: number) => +(px / 37.795).toFixed(2)
  const [w, setW] = useState(cm(api.deck.w))
  const [h, setH] = useState(cm(api.deck.h))
  const [mode, setMode] = useState<'fit' | 'scale'>('fit')
  return (
    <Shell title="Slide size" onClose={onClose} actions={<><button onClick={onClose}>Cancel</button><button className="primary" onClick={() => { api.update((d) => resizeDeck(d, Math.round(w * 37.795), Math.round(h * 37.795), mode)); onClose() }}>Apply</button></>}>
      <label className="field"><span>Width</span><input type="number" step={0.1} value={w} onChange={(e) => setW(+e.target.value)} /> cm</label>
      <label className="field"><span>Height</span><input type="number" step={0.1} value={h} onChange={(e) => setH(+e.target.value)} /> cm</label>
      <div className="seg"><button className={mode === 'fit' ? 'on' : ''} onClick={() => setMode('fit')}>Ensure fit</button><button className={mode === 'scale' ? 'on' : ''} onClick={() => setMode('scale')}>Keep positions</button></div>
      <p className="muted small">{SLIDE_SIZES.map((s) => `${s.name}: ${cm(s.w)} × ${cm(s.h)} cm`).join(' · ')}</p>
    </Shell>
  )
}

export function ImageUrlDialog({ onInsert, onClose }: { onInsert: (url: string) => void; onClose: () => void }) {
  const [v, setV] = useState('')
  return (
    <div className="overlay" onMouseDown={onClose}>
      <form className="dialog" onMouseDown={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); if (v.trim()) onInsert(/^(https?:|data:)/.test(v.trim()) ? v.trim() : `https://${v.trim()}`); onClose() }}>
        <div className="dialog-title">Picture from a link</div>
        <label className="field stacked"><span>Picture address</span><input autoFocus value={v} placeholder="https://…/picture.png" onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') onClose() }} /></label>
        <p className="muted small">Folio downloads the picture into the presentation, so it keeps working offline.</p>
        <div className="dialog-actions"><span className="spacer" /><button type="button" onClick={onClose}>Cancel</button><button type="submit" className="primary">Insert</button></div>
      </form>
    </div>
  )
}

export function ReplaceDialog({ api, onClose }: { api: SlidesApi; onClose: () => void }) {
  const [find, setFind] = useState('')
  const [rep, setRep] = useState('')
  const [matchCase, setMatchCase] = useState(false)
  const hits = useMemo(() => {
    if (!find) return [] as { slide: number; text: string }[]
    const out: { slide: number; text: string }[] = []
    const f = matchCase ? find : find.toLowerCase()
    api.deck.slides.forEach((s, i) => {
      const t = s.elements.map((e) => e.type === 'shape' ? stripHtml(e.html) : e.type === 'table' ? e.table.rows.map((r) => r.cells.map((c) => stripHtml(c.html)).join(' ')).join(' ') : '').join(' ') + ' ' + s.notes
      const hay = matchCase ? t : t.toLowerCase()
      let k = hay.indexOf(f)
      while (k >= 0) { out.push({ slide: i, text: t.slice(Math.max(0, k - 24), k + f.length + 24) }); k = hay.indexOf(f, k + f.length) }
    })
    return out
  }, [api.deck, find, matchCase])
  const replaceAll = () => {
    if (!find) return
    const re = new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), matchCase ? 'g' : 'gi')
    const inHtml = (html: string) => {
      const d = document.createElement('div'); d.innerHTML = html
      const w = document.createTreeWalker(d, NodeFilter.SHOW_TEXT)
      for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) n.data = n.data.replace(re, rep)
      return d.innerHTML
    }
    const n = hits.length
    api.update((d) => ({ ...d, slides: d.slides.map((s) => ({ ...s, notes: s.notes.replace(re, rep), elements: s.elements.map((e) => e.type === 'shape' ? { ...e, html: inHtml(e.html) } : e.type === 'table' ? { ...e, table: { ...e.table, rows: e.table.rows.map((r) => ({ ...r, cells: r.cells.map((c) => ({ ...c, html: inHtml(c.html) })) })) } } : e) })) }))
    api.toast(`Replaced ${n} ${n === 1 ? 'match' : 'matches'}.`)
  }
  return (
    <Shell title="Find and replace" onClose={onClose} wide>
      <label className="field stacked"><span>Find</span><input autoFocus value={find} onChange={(e) => setFind(e.target.value)} /></label>
      <label className="field stacked"><span>Replace with</span><input value={rep} onChange={(e) => setRep(e.target.value)} /></label>
      <div className="dialog-row">
        <label className="check"><input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} />Match case</label>
        <span className="spacer" />
        <button disabled={!hits.length} onClick={replaceAll}>Replace all</button>
      </div>
      <div className="find-hits">
        {find && !hits.length && <p className="muted">No matches.</p>}
        {hits.slice(0, 60).map((h, i) => <button key={i} className="find-hit" onMouseDown={() => window.dispatchEvent(new CustomEvent('folio:goto-slide', { detail: h.slide }))}><b>Slide {h.slide + 1}</b> …{h.text}…</button>)}
      </div>
    </Shell>
  )
}

export interface PaletteCmd { id: string; title: string; group: string; shortcut?: string; run: () => void }
export function SlidesPalette({ cmds, onClose }: { cmds: PaletteCmd[]; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [i, setI] = useState(0)
  const list = useMemo(() => { const s = q.toLowerCase().trim(); return s ? cmds.filter((c) => (c.title + ' ' + c.group).toLowerCase().includes(s)) : cmds }, [cmds, q])
  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => setI(0), [q])
  useEffect(() => { listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' }) }, [i])
  const run = (k: number) => { const c = list[k]; if (!c) return; onClose(); requestAnimationFrame(c.run) }
  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="palette" role="dialog" aria-label="Command palette" onMouseDown={(e) => e.stopPropagation()}>
        <input autoFocus className="palette-input" placeholder="Type a command, like “new slide”, “chart” or “present”" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setI((v) => Math.min(v + 1, list.length - 1)) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setI((v) => Math.max(v - 1, 0)) }
            else if (e.key === 'Enter') { e.preventDefault(); run(i) }
            else if (e.key === 'Escape') { e.preventDefault(); onClose() }
          }} />
        <div className="palette-list" ref={listRef}>
          {!list.length && <div className="palette-empty">No command matches “{q}”.</div>}
          {list.map((c, k) => (
            <button key={c.id} className="palette-item" data-active={k === i} onMouseEnter={() => setI(k)} onClick={() => run(k)}>
              <span className="palette-group">{c.group}</span><span className="palette-title">{c.title}</span>{c.shortcut && <kbd>{c.shortcut}</kbd>}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

/** "New": a presentation in one of the themes, or a document. */
export function NewDialog({ onPresentation, onDocument, onClose }: { onPresentation: (d: Deck) => void; onDocument?: () => void; onClose: () => void }) {
  const [size, setSize] = useState(SLIDE_SIZES[0])
  const sample = (t: Theme) => {
    const d = newDeck(t, size.w, size.h)
    d.slides[0].elements = d.slides[0].elements.map((e, i) => e.type === 'shape' ? { ...e, html: i === 0 ? `<p>${t.name}</p>` : '<p>Presentation subtitle</p>' } : e)
    return d
  }
  return (
    <div className="overlay" onMouseDown={onClose} onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}>
      <div className="dialog templates new-deck" role="dialog" aria-label="New" onMouseDown={(e) => e.stopPropagation()}>
        <div className="dialog-title">New presentation</div>
        <div className="new-deck-grid">
          {THEMES.map((t, i) => { const d = sample(t); return (
            <button key={t.id} className="theme-tile big" autoFocus={i === 0} onClick={() => { const fresh = newDeck(clone(t), size.w, size.h); onPresentation(fresh) }}>
              <SlideThumb deck={d} slide={d.slides[0]} width={176} />
              <span>{t.name}</span>
            </button>
          ) })}
        </div>
        <div className="dialog-actions">
          <div className="seg slim">{SLIDE_SIZES.slice(0, 2).map((s) => <button key={s.id} className={size.id === s.id ? 'on' : ''} onClick={() => setSize(s)}>{s.id}</button>)}</div>
          <span className="spacer" />
          {onDocument && <button onClick={onDocument}>New document instead…</button>}
          <button onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  )
}
