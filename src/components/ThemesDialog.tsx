// Themes: the look of Folio itself, and document themes (fonts, colours, styles) to reuse.
import { useState } from 'react'
import { Modal } from './Dialogs'
import { ColorButton } from './ColorPicker'
import {
  activeAppThemeId, applyAppTheme, loadAppThemes, loadDocThemes, newThemeId, saveCustomAppThemes, saveCustomDocThemes, themeFromStyles,
  type AppTheme, type DocTheme,
} from '../lib/themes'
import type { StyleSheet } from '../lib/styles'
import { fontLabel } from './FormatDialogs'

const COLOR_LABELS: [keyof AppTheme['colors'], string][] = [
  ['bg', 'Window background'], ['panel', 'Panels and ribbon'], ['page', 'Page'], ['ink', 'Text'], ['ink2', 'Secondary text'], ['ink3', 'Faint text'],
  ['line', 'Lines and borders'], ['hover', 'Hover'], ['accent', 'Accent'], ['accentSoft', 'Accent (soft)'],
]

function download(name: string, text: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  a.download = name
  a.click()
}
function pickFile(onText: (t: string) => void) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.folio-theme,.json'
  input.onchange = async () => { const f = input.files?.[0]; if (f) onText(await f.text()) }
  input.click()
}

export function ThemesDialog({ initialTab = 'app', docStyles, onApplyDoc, onClose, fonts, onAppTheme }: {
  initialTab?: 'app' | 'doc'; docStyles: StyleSheet; onApplyDoc: (t: DocTheme) => void; onClose: () => void
  fonts: { label: string; value: string }[]; onAppTheme: (t: AppTheme) => void
}) {
  const [tab, setTab] = useState(initialTab)
  const [appThemes, setAppThemes] = useState(loadAppThemes)
  const [docThemes, setDocThemes] = useState(loadDocThemes)
  const [active, setActive] = useState(activeAppThemeId)
  const [editApp, setEditApp] = useState<AppTheme | null>(null)
  const [editDoc, setEditDoc] = useState<DocTheme | null>(null)
  const [err, setErr] = useState('')

  const useApp = (t: AppTheme) => { applyAppTheme(t); setActive(t.id); onAppTheme(t) }
  const storeApp = (list: AppTheme[]) => { setAppThemes(list); saveCustomAppThemes(list) }
  const storeDoc = (list: DocTheme[]) => { setDocThemes(list); saveCustomDocThemes(list) }

  if (editApp) {
    const t = editApp
    const live = (n: AppTheme) => { setEditApp(n); applyAppTheme(n) }
    return (
      <Modal title={t.name ? `Edit theme: ${t.name}` : 'New app theme'} onClose={() => { setEditApp(null); const a = appThemes.find((x) => x.id === active); if (a) applyAppTheme(a) }} wide>
        <div className="fd-grid">
          <label className="fd-row"><span>Name</span><input autoFocus value={t.name} onChange={(e) => setEditApp({ ...t, name: e.target.value })} /></label>
          <label className="fd-row"><span>Based on</span>
            <select value={t.base} onChange={(e) => live({ ...t, base: e.target.value as 'light' })}><option value="light">Light</option><option value="dark">Dark</option></select>
          </label>
          {COLOR_LABELS.map(([k, label]) => (
            <label key={k} className="fd-row"><span>{label}</span>
              <ColorButton title={label} icon={<span className="theme-dot" style={{ background: t.colors[k] }} />} value={t.colors[k]} onPick={(c) => c && live({ ...t, colors: { ...t.colors, [k]: c } })} />
            </label>
          ))}
          <label className="fd-row"><span>Interface font</span>
            <select value={t.uiFont || ''} onChange={(e) => live({ ...t, uiFont: e.target.value || undefined })}>
              <option value="">Default (Segoe UI)</option>{fonts.map((f) => <option key={f.label} value={f.value}>{f.label}</option>)}
            </select>
          </label>
          <label className="fd-row"><span>Corner roundness</span><input type="range" min={0} max={14} value={t.radius ?? 7} onChange={(e) => live({ ...t, radius: +e.target.value })} /></label>
        </div>
        <p className="muted small">Changes show live behind this window.</p>
        <div className="dialog-actions">
          <span className="spacer" />
          <button onClick={() => { setEditApp(null); const a = appThemes.find((x) => x.id === active); if (a) applyAppTheme(a) }}>Cancel</button>
          <button className="primary" disabled={!t.name.trim()} onClick={() => {
            const n = { ...t, name: t.name.trim(), builtIn: undefined }
            storeApp(appThemes.some((x) => x.id === n.id) ? appThemes.map((x) => (x.id === n.id ? n : x)) : [...appThemes, n])
            useApp(n)
            setEditApp(null)
          }}>Save and use</button>
        </div>
      </Modal>
    )
  }

  if (editDoc) {
    const t = editDoc
    return (
      <Modal title={t.name ? `Edit document theme: ${t.name}` : 'New document theme'} onClose={() => setEditDoc(null)} wide>
        <div className="fd-grid">
          <label className="fd-row"><span>Name</span><input autoFocus value={t.name} onChange={(e) => setEditDoc({ ...t, name: e.target.value })} /></label>
          <span />
          <label className="fd-row"><span>Heading font</span>
            <select value={t.headingFont} onChange={(e) => setEditDoc({ ...t, headingFont: e.target.value })}>
              {!fonts.some((f) => f.value === t.headingFont) && <option value={t.headingFont}>{fontLabel(t.headingFont)}</option>}
              {fonts.map((f) => <option key={f.label} value={f.value}>{f.label}</option>)}
            </select>
          </label>
          <label className="fd-row"><span>Body font</span>
            <select value={t.bodyFont} onChange={(e) => setEditDoc({ ...t, bodyFont: e.target.value })}>
              {!fonts.some((f) => f.value === t.bodyFont) && <option value={t.bodyFont}>{fontLabel(t.bodyFont)}</option>}
              {fonts.map((f) => <option key={f.label} value={f.value}>{f.label}</option>)}
            </select>
          </label>
          <label className="fd-row"><span>Text colour</span><ColorButton title="Text colour" icon={<b>A</b>} value={t.text} onPick={(c) => c && setEditDoc({ ...t, text: c })} /></label>
          <label className="fd-row"><span>Heading colour</span><ColorButton title="Heading colour" icon={<b>H</b>} value={t.heading} onPick={(c) => c && setEditDoc({ ...t, heading: c })} /></label>
          <label className="fd-row"><span>Accent colour</span><ColorButton title="Accent colour" icon={<span>◆</span>} value={t.accent} onPick={(c) => c && setEditDoc({ ...t, accent: c })} /></label>
        </div>
        <DocPreview t={t} />
        <div className="dialog-actions">
          <span className="spacer" />
          <button onClick={() => setEditDoc(null)}>Cancel</button>
          <button className="primary" disabled={!t.name.trim()} onClick={() => {
            const n = { ...t, name: t.name.trim(), builtIn: undefined }
            storeDoc(docThemes.some((x) => x.id === n.id) ? docThemes.map((x) => (x.id === n.id ? n : x)) : [...docThemes, n])
            setEditDoc(null)
          }}>Save</button>
        </div>
      </Modal>
    )
  }

  return (
    <Modal title="Themes" onClose={onClose} wide>
      <div className="fd-tabs" role="tablist">
        <button role="tab" className={tab === 'app' ? 'on' : ''} onClick={() => setTab('app')}>Folio's look</button>
        <button role="tab" className={tab === 'doc' ? 'on' : ''} onClick={() => setTab('doc')}>Document themes</button>
      </div>
      {tab === 'app' ? (
        <>
          <div className="theme-grid">
            {appThemes.map((t) => (
              <div key={t.id} className={`theme-card ${active === t.id ? 'on' : ''}`}>
                <button className="theme-swatch" onClick={() => useApp(t)} title={`Use ${t.name}`} style={{ background: t.colors.bg }}>
                  <span style={{ background: t.colors.panel, borderColor: t.colors.line }} className="ts-bar" />
                  <span style={{ background: t.colors.page, color: t.colors.ink }} className="ts-page">Aa<i style={{ background: t.colors.accent }} /></span>
                </button>
                <div className="theme-name">{t.name}</div>
                <div className="theme-actions">
                  <button onClick={() => setEditApp({ ...t, id: t.builtIn ? newThemeId('u') : t.id, name: t.builtIn ? `${t.name} (mine)` : t.name, builtIn: undefined })}>{t.builtIn ? 'Customize' : 'Edit'}</button>
                  {!t.builtIn && <button onClick={() => download(`${t.name}.folio-theme`, JSON.stringify({ format: 'folio-theme', kind: 'app', theme: t }, null, 2))}>Share</button>}
                  {!t.builtIn && <button onClick={() => { storeApp(appThemes.filter((x) => x.id !== t.id)); if (active === t.id) useApp(appThemes[0]) }}>✕</button>}
                </div>
              </div>
            ))}
          </div>
          <div className="dialog-actions">
            <button onClick={() => { const cur = appThemes.find((x) => x.id === active) || appThemes[0]; setEditApp({ ...cur, id: newThemeId('u'), name: '', builtIn: undefined }) }}>New theme</button>
            <button onClick={() => pickFile((txt) => {
              try {
                const f = JSON.parse(txt)
                if (f.format !== 'folio-theme' || !f.theme) throw new Error('This is not a Folio theme file.')
                const t = { ...f.theme, id: newThemeId(f.kind === 'doc' ? 't' : 'u'), builtIn: undefined }
                if (f.kind === 'doc') storeDoc([...docThemes, t]); else storeApp([...appThemes, t])
                setErr('')
              } catch (e) { setErr((e as Error).message) }
            })}>Import…</button>
            {err && <span className="error small">{err}</span>}
            <span className="spacer" />
            <button className="primary" onClick={onClose}>Done</button>
          </div>
        </>
      ) : (
        <>
          <div className="theme-grid">
            {docThemes.map((t) => (
              <div key={t.id} className="theme-card">
                <button className="doc-theme" onClick={() => onApplyDoc(t)} title={`Apply ${t.name} to this document`}>
                  <span style={{ fontFamily: t.headingFont, color: t.heading }} className="dt-h">Aa</span>
                  <span style={{ fontFamily: t.bodyFont, color: t.text }} className="dt-b">Body text</span>
                  <span className="dt-colors">{[t.heading, t.accent, t.text].map((c, i) => <i key={i} style={{ background: c }} />)}</span>
                </button>
                <div className="theme-name">{t.name}</div>
                <div className="theme-actions">
                  <button onClick={() => setEditDoc({ ...t, id: t.builtIn ? newThemeId('t') : t.id, name: t.builtIn ? `${t.name} (mine)` : t.name, builtIn: undefined })}>{t.builtIn ? 'Customize' : 'Edit'}</button>
                  {!t.builtIn && <button onClick={() => download(`${t.name}.folio-theme`, JSON.stringify({ format: 'folio-theme', kind: 'doc', theme: t }, null, 2))}>Share</button>}
                  {!t.builtIn && <button onClick={() => storeDoc(docThemes.filter((x) => x.id !== t.id))}>✕</button>}
                </div>
              </div>
            ))}
          </div>
          <p className="muted small">Applying a theme changes the fonts and colours of Normal text, headings, Title, Subtitle, quotes and captions. Text you formatted by hand keeps its formatting.</p>
          <div className="dialog-actions">
            <button onClick={() => { const name = `My theme ${docThemes.filter((t) => !t.builtIn).length + 1}`; setEditDoc(themeFromStyles(name, docStyles)) }}>Save this document's look as a theme…</button>
            <button onClick={() => setEditDoc({ ...docThemes[0], id: newThemeId('t'), name: '', builtIn: undefined })}>New theme</button>
            <span className="spacer" />
            <button className="primary" onClick={onClose}>Done</button>
          </div>
        </>
      )}
    </Modal>
  )
}

function DocPreview({ t }: { t: DocTheme }) {
  return (
    <div className="fd-preview para" style={{ textAlign: 'left' }}>
      <div style={{ fontFamily: t.headingFont, color: t.heading, fontSize: 20 }}>Heading in this theme</div>
      <p style={{ fontFamily: t.bodyFont, color: t.text, margin: '4px 0' }}>Body text looks like this, with an <span style={{ color: t.accent, fontWeight: 600 }}>accent colour</span> for quotes and notes.</p>
    </div>
  )
}
