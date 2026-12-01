import { useEffect, useMemo, useRef, useState } from 'react'
import { generateHTML } from '@tiptap/core'
import type { Editor, JSONContent } from '@tiptap/react'
import { Braces, ChevronLeft, ChevronRight, FileSpreadsheet, FilePlus2, Files, X } from 'lucide-react'
import { buildExtensions } from '../lib/extensions'
import { fieldsIn, fillJSON, combineJSON, parseTable, lookup, fileNameFor, type Table } from '../lib/merge'

export type ManyFormat = 'docx' | 'odt' | 'rtf' | 'html' | 'md' | 'txt'
const FORMATS: [ManyFormat, string][] = [['docx', 'Word (.docx)'], ['odt', 'OpenDocument (.odt)'], ['rtf', 'Rich Text (.rtf)'], ['html', 'Web page (.html)'], ['md', 'Markdown (.md)'], ['txt', 'Plain text (.txt)']]
const VALUES_KEY = 'folio-field-values'

export function MergeDialog({ editor, docName, initialTab = 'fill', onNewDocument, onSaveMany, onClose }: {
  editor: Editor
  docName: string
  initialTab?: 'fill' | 'merge'
  onNewDocument: (json: JSONContent, name: string) => void
  onSaveMany: (items: { json: JSONContent; name: string }[], format: ManyFormat) => Promise<void>
  onClose: () => void
}) {
  const [tab, setTab] = useState<'fill' | 'merge'>(initialTab)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const bump = () => setVersion((v) => v + 1)
    editor.on('update', bump)
    return () => { editor.off('update', bump) }
  }, [editor])
  const fields = useMemo(() => fieldsIn(editor.state.doc), [editor, version]) // eslint-disable-line react-hooks/exhaustive-deps
  const [newField, setNewField] = useState('')

  // ---- Fill in once ----
  const [values, setValues] = useState<Record<string, string>>(() => { try { return JSON.parse(localStorage.getItem(VALUES_KEY) || '{}') } catch { return {} } })
  const fillIn = () => {
    localStorage.setItem(VALUES_KEY, JSON.stringify(values))
    const filled = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== ''))
    editor.chain().setContent(fillJSON(editor.getJSON(), filled, true)).run() // undoable; blank answers stay as fields
    onClose()
  }

  // ---- Mail merge ----
  const [raw, setRaw] = useState('')
  const [sourceName, setSourceName] = useState('')
  const table: Table = useMemo(() => parseTable(raw), [raw])
  const [skip, setSkip] = useState<Set<number>>(new Set())
  useEffect(() => setSkip(new Set()), [raw])
  const chosen = table.rows.filter((_, i) => !skip.has(i))
  const [at, setAt] = useState(0)
  useEffect(() => { if (at >= chosen.length) setAt(Math.max(0, chosen.length - 1)) }, [chosen.length, at])
  const missing = fields.filter((f) => table.headers.length && !table.headers.some((h) => lookup({ [h]: '' }, f) !== undefined))
  const [format, setFormat] = useState<ManyFormat>(() => (localStorage.getItem('folio-merge-format') as ManyFormat) || 'docx')
  const [pattern, setPattern] = useState('')
  const defaultPattern = `${docName} - ${table.headers[0] ? `{{${table.headers[0]}}}` : '#'}`
  const [busy, setBusy] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const extensions = useMemo(buildExtensions, [])
  const previewHtml = useMemo(() => {
    const doc = editor.getJSON()
    const rec = tab === 'merge' ? chosen[at] : Object.fromEntries(Object.entries(values).filter(([, v]) => v !== ''))
    if (!rec) return ''
    try { return generateHTML(fillJSON(doc, rec, true), extensions) } catch { return '' }
  }, [editor, tab, chosen, at, values, extensions, version]) // eslint-disable-line react-hooks/exhaustive-deps

  const loadFile = async (f: File) => { setSourceName(f.name); setRaw(await f.text()) }
  const items = () => {
    const doc = editor.getJSON()
    return chosen.map((r, i) => ({ json: fillJSON(doc, r), name: fileNameFor(pattern || defaultPattern, r, i) }))
  }

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="dialog merge" role="dialog" aria-label="Fill-in fields and mail merge" onMouseDown={(e) => e.stopPropagation()}>
        <div className="merge-head">
          <div className="dialog-title">Fields and mail merge</div>
          <div className="seg-tabs">
            <button className={tab === 'fill' ? 'on' : ''} onClick={() => setTab('fill')}>Fill in once</button>
            <button className={tab === 'merge' ? 'on' : ''} onClick={() => setTab('merge')}>Mail merge</button>
          </div>
          <button className="icon-btn" title="Close" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="merge-body">
          <div className="merge-left">
            <div className="merge-section">
              <div className="label">Fields in this document</div>
              {fields.length ? (
                <div className="field-chips">
                  {fields.map((f) => <button key={f} className="field-chip" title="Insert this field at the cursor" onClick={() => editor.chain().focus().insertField(f).run()}>«{f}»</button>)}
                </div>
              ) : <p className="muted small">No fields yet. Type <code>{'{{Name}}'}</code> anywhere in the document, or add one here.</p>}
              <form className="field-add" onSubmit={(e) => { e.preventDefault(); if (!newField.trim()) return; editor.chain().focus().insertField(newField).run(); setNewField('') }}>
                <input value={newField} onChange={(e) => setNewField(e.target.value)} placeholder="New field, like First name" aria-label="New field name" />
                <button type="submit" disabled={!newField.trim()}><Braces size={14} /> Insert</button>
              </form>
            </div>

            {tab === 'fill' ? (
              <div className="merge-section">
                <div className="label">Your answers</div>
                {fields.length === 0 && <p className="muted small">Add fields first, then fill them in here. Folio remembers your answers for next time.</p>}
                <div className="fill-form">
                  {fields.map((f) => (
                    <label key={f}>
                      <span>{f}</span>
                      <input value={values[f] ?? ''} onChange={(e) => setValues({ ...values, [f]: e.target.value })} placeholder={f} />
                    </label>
                  ))}
                </div>
                <div className="dialog-actions">
                  <button className="primary" disabled={!fields.length} onClick={fillIn}>Fill in document</button>
                  <span className="muted small">Blank answers stay as fields. Undo brings every field back.</span>
                </div>
              </div>
            ) : (
              <div className="merge-section">
                <div className="label">Data</div>
                <div className="merge-source">
                  <button onClick={() => fileInput.current?.click()}><FileSpreadsheet size={14} /> Open CSV…</button>
                  <input ref={fileInput} type="file" accept=".csv,.tsv,.txt" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void loadFile(f); e.target.value = '' }} />
                  <span className="muted small">{sourceName || 'or paste rows copied from Excel or Google Sheets below'}</span>
                </div>
                <textarea className="merge-paste" value={raw} onChange={(e) => { setRaw(e.target.value); setSourceName('') }} placeholder={'Name, Email, Amount\nAyesha Khan, ayesha@example.com, 1200'} spellCheck={false} />
                {table.rows.length > 0 && (
                  <>
                    <div className="merge-table">
                      <table>
                        <thead><tr><th /> {table.headers.map((h) => <th key={h}>{h}</th>)}</tr></thead>
                        <tbody>
                          {table.rows.slice(0, 200).map((r, i) => (
                            <tr key={i} className={skip.has(i) ? 'off' : ''}>
                              <td><input type="checkbox" checked={!skip.has(i)} aria-label={`Include row ${i + 1}`} onChange={() => { const s = new Set(skip); if (s.has(i)) s.delete(i); else s.add(i); setSkip(s) }} /></td>
                              {table.headers.map((h) => <td key={h}>{r[h]}</td>)}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="muted small">{chosen.length} of {table.rows.length} rows included.{missing.length ? ` No column for: ${missing.join(', ')}. Those fields will be left blank.` : ' Every field has a column.'}</p>
                    <div className="label">Make</div>
                    <div className="merge-out">
                      <button className="primary" disabled={!chosen.length} onClick={() => { onNewDocument(combineJSON(editor.getJSON(), chosen), `${docName} (merged)`); onClose() }}>
                        <FilePlus2 size={14} /> One document, a page each
                      </button>
                      <span className="muted small">Then export it as PDF or Word to print or send.</span>
                    </div>
                    <p className="muted small merge-or">Or save each one as its own file, named by the pattern (use {'{{Column}}'} or # for the row number):</p>
                    <div className="merge-out">
                      <select value={format} onChange={(e) => { setFormat(e.target.value as ManyFormat); localStorage.setItem('folio-merge-format', e.target.value) }} aria-label="File format">
                        {FORMATS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select>
                      <input className="merge-pattern" value={pattern} onChange={(e) => setPattern(e.target.value)} placeholder={defaultPattern} aria-label="File name pattern" title="File names. Use {{Column}} for a value and # for the row number." />
                      <button disabled={!chosen.length || busy} onClick={async () => { setBusy(true); try { await onSaveMany(items(), format) } finally { setBusy(false) } }}>
                        <Files size={14} /> {busy ? 'Saving…' : `Save ${chosen.length} files…`}
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
          <div className="merge-preview">
            <div className="merge-preview-head">
              <span className="label">Preview</span>
              {tab === 'merge' && chosen.length > 0 && (
                <span className="rec-nav">
                  <button className="icon-btn" disabled={at === 0} onClick={() => setAt(at - 1)} title="Previous record"><ChevronLeft size={15} /></button>
                  <span>{at + 1} of {chosen.length}</span>
                  <button className="icon-btn" disabled={at >= chosen.length - 1} onClick={() => setAt(at + 1)} title="Next record"><ChevronRight size={15} /></button>
                </span>
              )}
            </div>
            {previewHtml
              ? <div className="merge-page doc-preview" dangerouslySetInnerHTML={{ __html: previewHtml }} />
              : <p className="muted small merge-empty">{tab === 'merge' ? 'Add your data to see each letter, label or certificate before you make them.' : 'Type your answers to see the filled-in document.'}</p>}
          </div>
        </div>
      </div>
    </div>
  )
}
