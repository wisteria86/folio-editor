// Manage add-ons: turn them on and off, edit them, write new ones, and share them as files.
import { useState } from 'react'
import { Modal } from './Dialogs'
import { ColorButton } from './ColorPicker'
import { addonFile, newAddonId, parseAddonFile, SAMPLE_ADDONS, type Addon } from '../lib/addons'
import type { StyleDef } from '../lib/styles'

function download(name: string, text: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

const KIND_LABEL = { format: 'Quick format', snippet: 'Snippet', script: 'Script' }

export function AddonsDialog({ addons, onChange, onRun, onClose, styles, fonts, editId }: {
  addons: Addon[]; onChange: (a: Addon[]) => void; onRun: (a: Addon) => void; onClose: () => void
  styles: StyleDef[]; fonts: { label: string; value: string }[]; editId?: string | 'new'
}) {
  const [editing, setEditing] = useState<Addon | null>(() => editId === 'new' ? blank('format') : addons.find((a) => a.id === editId) || null)
  const [err, setErr] = useState('')

  const importFile = () => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.folio-addon,.json'
    input.onchange = async () => {
      const f = input.files?.[0]
      if (!f) return
      try { const list = parseAddonFile(await f.text()); onChange([...addons, ...list]); setErr('') }
      catch (e) { setErr((e as Error).message) }
    }
    input.click()
  }

  if (editing) {
    return <AddonEditor initial={editing} styles={styles} fonts={fonts} onClose={() => (editId ? onClose() : setEditing(null))}
      onSave={(a) => { onChange(addons.some((x) => x.id === a.id) ? addons.map((x) => (x.id === a.id ? a : x)) : [...addons, a]); if (editId) onClose(); else setEditing(null) }} />
  }

  return (
    <Modal title="Add-ons" onClose={onClose} wide>
      <p className="muted small" style={{ marginTop: 0 }}>Add-ons are your own tools. A <b>quick format</b> applies a set of formatting in one click, a <b>snippet</b> inserts ready-made text, and a <b>script</b> runs a little JavaScript on your document. They show on the Add-ons tab, in the command palette ({'Ctrl+K'}) and on their shortcuts.</p>
      <div className="addon-list">
        {addons.length === 0 && <p className="muted">No add-ons yet.</p>}
        {addons.map((a) => (
          <div key={a.id} className={`addon-item ${a.enabled ? '' : 'off'}`}>
            <input type="checkbox" checked={a.enabled} title={a.enabled ? 'Turn off' : 'Turn on'} onChange={(e) => onChange(addons.map((x) => (x.id === a.id ? { ...x, enabled: e.target.checked } : x)))} />
            <span className="addon-icon">{a.icon || '★'}</span>
            <span className="addon-text">
              <b>{a.name}</b> <span className="muted small">{KIND_LABEL[a.kind]}{a.shortcut ? ` · ${a.shortcut}` : ''}</span>
              {a.description && <span className="muted small">{a.description}</span>}
            </span>
            <button onClick={() => onRun(a)} disabled={!a.enabled}>Run</button>
            <button onClick={() => setEditing(a)}>Edit</button>
            <button onClick={() => download(`${a.name.replace(/[^\w-]+/g, '-')}.folio-addon`, addonFile([a]))} title="Save as a file to share">Share</button>
            <button onClick={() => onChange(addons.filter((x) => x.id !== a.id))} title="Delete">✕</button>
          </div>
        ))}
      </div>
      {err && <p className="error small">{err}</p>}
      <div className="dialog-actions">
        <button onClick={() => setEditing(blank('format'))}>New quick format</button>
        <button onClick={() => setEditing(blank('snippet'))}>New snippet</button>
        <button onClick={() => setEditing(blank('script'))}>New script</button>
        <span className="spacer" />
        <button onClick={importFile}>Import…</button>
        <button onClick={() => download('my-folio-addons.folio-addon', addonFile(addons))} disabled={!addons.length}>Export all</button>
        <button onClick={() => onChange([...addons, ...SAMPLE_ADDONS.filter((s) => !addons.some((a) => a.id === s.id))])} title="Bring back the examples">Examples</button>
        <button className="primary" onClick={onClose}>Done</button>
      </div>
    </Modal>
  )
}

function blank(kind: Addon['kind']): Addon {
  return {
    id: newAddonId(), kind, enabled: true, icon: kind === 'format' ? '🖍' : kind === 'snippet' ? '📋' : '⚙',
    name: '', format: kind === 'format' ? { bold: true } : undefined,
    html: kind === 'snippet' ? '<p>Your text here</p>' : undefined,
    code: kind === 'script' ? "// api.selection(), api.replaceSelection(text), api.insertText(text), api.insertHTML(html),\n// api.getText(), api.getHTML(), api.setHTML(html), api.toast(msg), await api.ask(question), api.show(title, text)\n// api.editor is the full editor (https://tiptap.dev/docs/editor/api/commands)\nconst text = api.selection()\nif (!text) { api.toast('Select some text first.'); return }\napi.replaceSelection(text.split('').reverse().join(''))" : undefined,
  }
}

function AddonEditor({ initial, onSave, onClose, styles, fonts }: { initial: Addon; onSave: (a: Addon) => void; onClose: () => void; styles: StyleDef[]; fonts: { label: string; value: string }[] }) {
  const [a, setA] = useState<Addon>(initial)
  const f = a.format || {}
  const setF = (k: string, v: unknown) => setA({ ...a, format: { ...f, [k]: v || undefined } })
  const [recording, setRecording] = useState(false)
  return (
    <Modal title={initial.name ? `Edit “${initial.name}”` : `New ${KIND_LABEL[a.kind].toLowerCase()}`} onClose={onClose} wide>
      <div className="fd-grid">
        <label className="fd-row"><span>Name</span><input autoFocus value={a.name} onChange={(e) => setA({ ...a, name: e.target.value })} /></label>
        <label className="fd-row"><span>Icon (an emoji or a letter)</span><input value={a.icon || ''} maxLength={4} onChange={(e) => setA({ ...a, icon: e.target.value })} /></label>
        <label className="fd-row"><span>Description</span><input value={a.description || ''} onChange={(e) => setA({ ...a, description: e.target.value })} /></label>
        <label className="fd-row"><span>Shortcut</span>
          <input value={recording ? 'Press keys…' : a.shortcut || ''} readOnly placeholder="Click, then press keys"
            onFocus={() => setRecording(true)} onBlur={() => setRecording(false)}
            onKeyDown={(e) => {
              e.preventDefault()
              if (e.key === 'Backspace' || e.key === 'Delete') { setA({ ...a, shortcut: undefined }); return }
              if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return
              const key = e.code.startsWith('Key') ? e.code.slice(3) : e.code.startsWith('Digit') ? e.code.slice(5) : e.key
              setA({ ...a, shortcut: [(e.ctrlKey || e.metaKey) && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', key].filter(Boolean).join('+') })
              ;(e.target as HTMLInputElement).blur()
            }} />
        </label>
      </div>
      {a.kind === 'format' && (
        <div className="fd-grid">
          <div className="fd-toggles">
            <button type="button" className={f.bold ? 'on' : ''} onClick={() => setF('bold', !f.bold)}><b>B</b></button>
            <button type="button" className={f.italic ? 'on' : ''} onClick={() => setF('italic', !f.italic)}><i>I</i></button>
            <button type="button" className={f.underline ? 'on' : ''} onClick={() => setF('underline', !f.underline)}><u>U</u></button>
            <button type="button" className={f.strike ? 'on' : ''} onClick={() => setF('strike', !f.strike)}><s>S</s></button>
            <button type="button" className={f.smallCaps ? 'on' : ''} onClick={() => setF('smallCaps', !f.smallCaps)}>Sᴍᴀʟʟ</button>
            <button type="button" className={f.allCaps ? 'on' : ''} onClick={() => setF('allCaps', !f.allCaps)}>AA</button>
          </div>
          <label className="fd-check"><input type="checkbox" checked={!!f.clearFirst} onChange={(e) => setF('clearFirst', e.target.checked)} /> Clear other formatting first</label>
          <label className="fd-row"><span>Text colour</span><ColorButton title="Text colour" icon={<b>A</b>} value={f.color} onPick={(c) => setF('color', c)} /></label>
          <label className="fd-row"><span>Highlight</span><ColorButton title="Highlight" icon={<span>ab</span>} highlight noneLabel="No highlight" value={f.highlight} onPick={(c) => setF('highlight', c)} /></label>
          <label className="fd-row"><span>Font</span>
            <select value={f.font || ''} onChange={(e) => setF('font', e.target.value)}><option value="">(unchanged)</option>{fonts.map((x) => <option key={x.label} value={x.value}>{x.label}</option>)}</select>
          </label>
          <label className="fd-row"><span>Size (pt)</span><input type="number" value={f.size ? parseFloat(f.size) : ''} onChange={(e) => setF('size', e.target.value ? `${e.target.value}pt` : '')} /></label>
          <label className="fd-row"><span>Letter spacing (pt)</span><input type="number" step={0.5} value={f.letterSpacing ?? ''} onChange={(e) => setF('letterSpacing', e.target.value ? +e.target.value : undefined)} /></label>
          <label className="fd-row"><span>Paragraph style</span>
            <select value={f.styleId || ''} onChange={(e) => setF('styleId', e.target.value)}><option value="">(unchanged)</option>{styles.filter((s) => !(s.builtIn && (s.id === 'normal' || /^h\d$/.test(s.id)))).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          </label>
        </div>
      )}
      {a.kind === 'snippet' && (
        <label className="field stacked"><span>Text or HTML to insert</span>
          <textarea className="code" rows={8} value={a.html || ''} onChange={(e) => setA({ ...a, html: e.target.value })} />
        </label>
      )}
      {a.kind === 'script' && (
        <label className="field stacked"><span>Script (JavaScript; <code>api</code> is the document)</span>
          <textarea className="code" rows={14} spellCheck={false} value={a.code || ''} onChange={(e) => setA({ ...a, code: e.target.value })}
            onKeyDown={(e) => { if (e.key === 'Tab') { e.preventDefault(); const t = e.currentTarget; const s = t.selectionStart; const v = t.value; setA({ ...a, code: v.slice(0, s) + '  ' + v.slice(t.selectionEnd) }); requestAnimationFrame(() => { t.selectionStart = t.selectionEnd = s + 2 }) } }} />
        </label>
      )}
      {a.kind === 'script' && <p className="muted small">Scripts run on this computer with full access to the document. Only import scripts you trust.</p>}
      <div className="dialog-actions">
        <span className="spacer" />
        <button onClick={onClose}>Cancel</button>
        <button className="primary" disabled={!a.name.trim()} onClick={() => onSave({ ...a, name: a.name.trim() })}>Save</button>
      </div>
    </Modal>
  )
}
