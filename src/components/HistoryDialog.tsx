import { useEffect, useMemo, useState } from 'react'
import { generateHTML } from '@tiptap/core'
import type { JSONContent } from '@tiptap/react'
import { buildExtensions } from '../lib/extensions'
import { platform, type VersionEntry } from '../lib/platform'
import { compareDocs, type Piece } from '../lib/diff'

export interface VersionData { content: JSONContent; page: unknown; comments?: unknown }

export function HistoryDialog({ docKey, docName, current, onRestore, onSaveNamed, onClose }: {
  docKey: string
  current: JSONContent
  docName: string
  onRestore: (d: VersionData, label: string) => void
  onSaveNamed: (label: string) => Promise<void>
  onClose: () => void
}) {
  const [list, setList] = useState<VersionEntry[] | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [data, setData] = useState<VersionData | null>(null)
  const [name, setName] = useState('')
  const extensions = useMemo(buildExtensions, [])
  const [view, setView] = useState<'preview' | 'compare'>('preview')
  const [against, setAgainst] = useState<string>('current')
  const [otherData, setOtherData] = useState<VersionData | null>(null)
  const [layout, setLayout] = useState<'side' | 'inline'>('side')
  useEffect(() => {
    if (against === 'current') { setOtherData(null); return }
    platform.readVersion(docKey, against).then((d) => setOtherData(d as VersionData))
  }, [docKey, against])
  const comparison = useMemo(() => {
    if (view !== 'compare' || !data?.content) return null
    // Older on the left, newer on the right.
    const newer = against === 'current' ? current : otherData?.content
    if (!newer) return null
    const aIdx = list?.findIndex((v) => v.id === selected) ?? 0
    const bIdx = against === 'current' ? -1 : list?.findIndex((v) => v.id === against) ?? 0
    return aIdx > bIdx ? compareDocs(data.content, newer) : compareDocs(newer, data.content)
  }, [view, data, against, otherData, current, list, selected])

  const load = () => platform.listVersions(docKey).then((l) => { setList(l); if (l[0] && !selected) setSelected(l[0].id) })
  useEffect(() => { void load() }, [docKey]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!selected) { setData(null); return }
    platform.readVersion(docKey, selected).then((d) => setData(d as VersionData))
  }, [docKey, selected])

  const html = useMemo(() => {
    if (!data?.content) return ''
    try { return generateHTML(data.content, extensions) } catch { return '<p><em>This version could not be shown.</em></p>' }
  }, [data, extensions])
  const entry = list?.find((v) => v.id === selected)

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="dialog history" role="dialog" aria-label="Version history" onMouseDown={(e) => e.stopPropagation()}>
        <div className="history-side">
          <div className="dialog-title">Version history</div>
          <p className="muted small">{docName}. A version is kept each time you save, and you can name important ones.</p>
          <form className="name-version" onSubmit={async (e) => { e.preventDefault(); if (!name.trim()) return; await onSaveNamed(name.trim()); setName(''); setSelected(null); await load() }}>
            <input value={name} placeholder="Name this version, e.g. Draft 2" onChange={(e) => setName(e.target.value)} />
            <button type="submit" disabled={!name.trim()}>Save</button>
          </form>
          <div className="version-list">
            {list === null && <p className="muted small">Loading…</p>}
            {list?.length === 0 && <p className="muted small">No versions yet. Save the document to create the first one.</p>}
            {list?.map((v) => (
              <button key={v.id} className={`version ${v.id === selected ? 'on' : ''}`} onClick={() => setSelected(v.id)}>
                <span className={`version-label ${v.named ? 'named' : ''}`}>{v.label}</span>
                <span className="version-meta">{new Date(v.date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })} · {v.words.toLocaleString()} words</span>
              </button>
            ))}
          </div>
        </div>
        <div className="history-main">
          <div className="history-bar">
            <div className="seg-tabs" role="tablist">
              <button role="tab" aria-selected={view === 'preview'} className={view === 'preview' ? 'on' : ''} onClick={() => setView('preview')}>Preview</button>
              <button role="tab" aria-selected={view === 'compare'} className={view === 'compare' ? 'on' : ''} onClick={() => setView('compare')}>Compare</button>
            </div>
            {view === 'compare' && (
              <>
                <label className="compare-with">with
                  <select value={against} onChange={(e) => setAgainst(e.target.value)}>
                    <option value="current">the document now</option>
                    {list?.filter((v) => v.id !== selected).map((v) => <option key={v.id} value={v.id}>{v.label} · {new Date(v.date).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })}</option>)}
                  </select>
                </label>
                <div className="seg-tabs small">
                  <button className={layout === 'side' ? 'on' : ''} onClick={() => setLayout('side')}>Side by side</button>
                  <button className={layout === 'inline' ? 'on' : ''} onClick={() => setLayout('inline')}>Inline</button>
                </div>
              </>
            )}
          </div>
          {view === 'compare' && comparison && (
            <div className="compare-summary">
              <span className="ins">+{comparison.added.toLocaleString()} words</span>
              <span className="del">−{comparison.removed.toLocaleString()} words</span>
              <span>{comparison.changed} {comparison.changed === 1 ? 'paragraph' : 'paragraphs'} edited</span>
              {comparison.rows.every((r) => r.kind === 'same') && <span>No differences.</span>}
              <span className="spacer" />
              <button className="link-btn" onClick={() => document.querySelector('.cmp-row:not(.same)')?.scrollIntoView({ block: 'center', behavior: 'smooth' })}>First change</button>
            </div>
          )}
          <div className="history-preview">
            {view === 'compare' ? (
              comparison ? (
                <div className={`compare ${layout === 'side' ? 'sbs' : 'inline'}`}>
                  {layout === 'side' && <div className="cmp-head"><span>Older</span><span>Newer</span></div>}
                  {comparison.rows.map((r, i) => (
                    <div key={i} className={`cmp-row ${r.kind} tag-${r.tag}`}>
                      {layout === 'side' ? (
                        <>
                          <div className="cmp-cell">{r.left.length ? <Pieces p={r.left} /> : null}</div>
                          <div className="cmp-cell">{r.right.length ? <Pieces p={r.right} /> : null}</div>
                        </>
                      ) : (
                        <div className="cmp-cell"><Pieces p={mergeInline(r.left, r.right)} /></div>
                      )}
                    </div>
                  ))}
                </div>
              ) : <p className="muted">Pick a version to compare it.</p>
            ) : html ? <div className="doc preview" dangerouslySetInnerHTML={{ __html: html }} /> : <p className="muted">Pick a version to preview it.</p>}
          </div>
          <div className="dialog-actions">
            <span className="muted small">Restoring replaces the current text. You can undo it, and the current text is saved as a version first.</span>
            <span className="spacer" />
            <button onClick={onClose}>Close</button>
            <button className="primary" disabled={!data} onClick={() => data && onRestore(data, entry?.label || 'version')}>Restore this version</button>
          </div>
        </div>
      </div>
    </div>
  )
}

function Pieces({ p }: { p: Piece[] }) {
  return <>{p.map((x, i) => (x.kind === 'del' ? <del key={i}>{x.text}</del> : x.kind === 'ins' ? <ins key={i}>{x.text}</ins> : <span key={i}>{x.text}</span>))}</>
}

/** One line showing both sides: deletions struck through, insertions underlined. */
function mergeInline(left: Piece[], right: Piece[]): Piece[] {
  if (!left.length) return right
  if (!right.length) return left
  const out: Piece[] = []
  let i = 0
  let j = 0
  while (i < left.length || j < right.length) {
    const l = left[i]
    const r = right[j]
    if (l && l.kind === 'del') { out.push(l); i++; continue }
    if (r && r.kind === 'ins') { out.push(r); j++; continue }
    if (l) out.push(l)
    i++; j++
  }
  return out
}
