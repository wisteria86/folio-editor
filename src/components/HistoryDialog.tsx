import { useEffect, useMemo, useState } from 'react'
import { generateHTML } from '@tiptap/core'
import type { JSONContent } from '@tiptap/react'
import { buildExtensions } from '../lib/extensions'
import { platform, type VersionEntry } from '../lib/platform'

export interface VersionData { content: JSONContent; page: unknown; comments?: unknown }

export function HistoryDialog({ docKey, docName, onRestore, onSaveNamed, onClose }: {
  docKey: string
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
          <div className="history-preview">
            {html ? <div className="doc preview" dangerouslySetInnerHTML={{ __html: html }} /> : <p className="muted">Pick a version to preview it.</p>}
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
