import { TEMPLATES, type Template } from '../lib/templates'

export function TemplateDialog({ onPick, onClose }: { onPick: (t: Template) => void; onClose: () => void }) {
  const list = TEMPLATES()
  return (
    <div className="overlay" onMouseDown={onClose} onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}>
      <div className="dialog templates" role="dialog" aria-label="New document" onMouseDown={(e) => e.stopPropagation()}>
        <div className="dialog-title">New document</div>
        <div className="template-grid">
          {list.map((t, i) => (
            <button key={t.id} className="template" autoFocus={i === 0} onClick={() => onPick(t)}>
              <span className={`template-thumb thumb-${t.id}`} aria-hidden>
                <span /><span /><span /><span /><span />
              </span>
              <span className="template-name">{t.name}</span>
              <span className="template-desc">{t.description}</span>
            </button>
          ))}
        </div>
        <div className="dialog-actions">
          <span className="spacer" />
          <button onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  )
}
