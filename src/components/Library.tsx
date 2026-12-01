import { useEffect, useMemo, useRef, useState } from 'react'
import { Clock, FileText, FolderPlus, Folder, FolderOpen, Library as LibraryIcon, Pin, Plus, RefreshCw, Search, Star, X } from 'lucide-react'
import { desktop } from '../lib/platform'
import { folders as folderStore, pins as pinStore, scan, search, sizeLabel, textFor, when, type LibraryEntry } from '../lib/library'

const EXT_LABEL: Record<string, string> = { docx: 'Word', odt: 'ODT', rtf: 'RTF', folio: 'Folio', md: 'Markdown', markdown: 'Markdown', txt: 'Text', html: 'Web', htm: 'Web', pdf: 'PDF' }
type Scope = 'all' | 'pinned' | string

export function Library({ onOpen, onNew, onOpenOther, onClose }: {
  onOpen: (e: LibraryEntry) => void
  onNew: () => void
  onOpenOther: () => void
  onClose: () => void
}) {
  const [entries, setEntries] = useState<LibraryEntry[] | null>(null)
  const [dirs, setDirs] = useState<string[]>(folderStore.list)
  const [pinned, setPinned] = useState<string[]>(pinStore.list)
  const [scope, setScope] = useState<Scope>('all')
  const [q, setQ] = useState('')
  const [texts, setTexts] = useState<Map<string, string>>(new Map())
  const [indexing, setIndexing] = useState<{ done: number; total: number } | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const gen = useRef(0)

  const refresh = async () => {
    const list = await scan()
    setEntries(list)
    // Index text in the background, newest first, a few files at a time.
    const g = ++gen.current
    const map = new Map<string, string>()
    setIndexing({ done: 0, total: list.length })
    for (let i = 0; i < list.length; i += 4) {
      if (g !== gen.current) return
      const batch = list.slice(i, i + 4)
      const got = await Promise.all(batch.map((e) => textFor(e).catch(() => '')))
      batch.forEach((e, j) => map.set(e.path, got[j]))
      setIndexing({ done: Math.min(i + 4, list.length), total: list.length })
      if (i % 40 === 0 || i + 4 >= list.length) setTexts(new Map(map))
    }
    setIndexing(null)
  }
  useEffect(() => { void refresh(); input.current?.focus(); return () => { gen.current++ } }, [dirs]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])

  const inScope = useMemo(() => (entries || []).filter((e) => (
    scope === 'all' ? true : scope === 'pinned' ? pinned.includes(e.path) : e.path.startsWith(scope)
  )), [entries, scope, pinned])
  const hits = useMemo(() => (q.trim() ? search(q, inScope, texts) : null), [q, inScope, texts])
  const pinnedList = (entries || []).filter((e) => pinned.includes(e.path))

  const addFolder = async () => {
    const d = await desktop?.libraryPickFolder()
    if (!d || dirs.includes(d)) return
    const next = [...dirs, d]
    folderStore.save(next)
    setDirs(next)
    setScope(d)
  }
  const removeFolder = (d: string) => {
    const next = dirs.filter((x) => x !== d)
    folderStore.save(next)
    setDirs(next)
    if (scope === d) setScope('all')
  }
  const short = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() || p

  const row = (e: LibraryEntry, extra?: React.ReactNode) => (
    <div key={e.path} className="lib-row" role="button" tabIndex={0} onClick={() => onOpen(e)} onKeyDown={(k) => { if (k.key === 'Enter') onOpen(e) }} title={e.path.startsWith('browser:') ? e.name : e.path}>
      <span className={`lib-ext ext-${e.ext}`}><FileText size={16} /></span>
      <span className="lib-main">
        <span className="lib-name">{e.name.replace(/\.(docx|odt|pdf|rtf|folio|md|markdown|txt|html?)$/i, '')}</span>
        {extra || <span className="lib-sub">{EXT_LABEL[e.ext] || e.ext} · {short(e.folder)}</span>}
      </span>
      <span className="lib-when">{when(e.mtime)}</span>
      <span className="lib-size">{sizeLabel(e.size)}</span>
      <button className={`icon-btn lib-pin${pinned.includes(e.path) ? ' on' : ''}`} title={pinned.includes(e.path) ? 'Unpin' : 'Pin to the top'} onClick={(ev) => { ev.stopPropagation(); setPinned(pinStore.toggle(e.path)) }}>
        <Pin size={14} />
      </button>
    </div>
  )

  return (
    <div className="library" role="dialog" aria-label="Library">
      <aside className="lib-side">
        <div className="lib-brand"><LibraryIcon size={18} /> Library</div>
        <button className="lib-new primary" onClick={onNew}><Plus size={15} /> New document</button>
        <button className="lib-open" onClick={onOpenOther}><FolderOpen size={15} /> Open a file…</button>
        <nav>
          <button className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}><Clock size={15} /> {desktop ? 'All documents' : 'Recent in this browser'}</button>
          <button className={scope === 'pinned' ? 'on' : ''} onClick={() => setScope('pinned')}><Star size={15} /> Pinned {pinnedList.length > 0 && <span className="count">{pinnedList.length}</span>}</button>
          {desktop && <div className="lib-label">Folders</div>}
          {dirs.map((d) => (
            <div key={d} className={`lib-folder${scope === d ? ' on' : ''}`}>
              <button onClick={() => setScope(d)} title={d}><Folder size={15} /> {short(d)}</button>
              <button className="icon-btn" title="Remove from library (files stay on disk)" onClick={() => removeFolder(d)}><X size={13} /></button>
            </div>
          ))}
          {desktop && <button className="lib-add" onClick={addFolder}><FolderPlus size={15} /> Add a folder…</button>}
        </nav>
        {!desktop && <p className="muted small lib-note">In the desktop app, the library also searches the folders you choose.</p>}
      </aside>
      <main className="lib-content">
        <div className="lib-top">
          <div className="lib-search">
            <Search size={16} />
            <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search inside all your documents" aria-label="Search documents" />
            {q && <button className="icon-btn" title="Clear" onClick={() => setQ('')}><X size={14} /></button>}
          </div>
          <button className="icon-btn" title="Look again for new and changed files" onClick={() => void refresh()}><RefreshCw size={15} /></button>
          <button className="icon-btn" title="Close library (Esc)" onClick={onClose}><X size={17} /></button>
        </div>
        <div className="lib-status muted small">
          {entries === null ? 'Looking for documents…'
            : hits ? `${hits.length} ${hits.length === 1 ? 'document matches' : 'documents match'} “${q.trim()}”`
              : `${inScope.length} ${inScope.length === 1 ? 'document' : 'documents'}`}
          {indexing && indexing.total > 0 && <span className="lib-indexing"> · Reading {indexing.done} of {indexing.total} for search</span>}
        </div>
        <div className="lib-list">
          {hits ? hits.map((h) => row(h.entry, (
            <span className="lib-sub lib-snippet">
              {h.snippet ? <>{h.snippet.before}<mark>{h.snippet.match}</mark>{h.snippet.after}</> : <>Name matches · {short(h.entry.folder)}</>}
              {h.count > 1 && <span className="lib-count">{h.count} matches</span>}
            </span>
          )))
            : (
              <>
                {scope === 'all' && pinnedList.length > 0 && <><div className="lib-label">Pinned</div>{pinnedList.map((e) => row(e))}<div className="lib-label">Recent</div></>}
                {inScope.filter((e) => scope !== 'all' || !pinned.includes(e.path)).slice(0, 300).map((e) => row(e))}
              </>
            )}
          {entries && !inScope.length && !hits && (
            <div className="lib-empty">
              <LibraryIcon size={28} />
              <p>{scope === 'pinned' ? 'Pin documents you use often and they stay here.' : desktop ? 'Add a folder, like Documents, and every Word, ODT, RTF and Folio file in it shows up here, searchable.' : 'Documents you open or save in this browser show up here, searchable.'}</p>
              {desktop && scope !== 'pinned' && <button className="primary" onClick={addFolder}><FolderPlus size={15} /> Add a folder…</button>}
            </div>
          )}
          {hits && !hits.length && <div className="lib-empty"><Search size={26} /><p>Nothing matches. Try fewer words{indexing ? ', or wait a moment while Folio reads your files' : ''}.</p></div>}
        </div>
      </main>
    </div>
  )
}
