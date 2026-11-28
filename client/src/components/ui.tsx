import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Inbox, Search, X } from 'lucide-react';
import { initials } from '../lib/format';
import type { Tone } from '../lib/labels';

export function Badge({ tone = 'neutral', children, dot, title }: { tone?: Tone | 'sim'; children: ReactNode; dot?: boolean; title?: string }) {
  return (
    <span className={`badge ${tone}`} title={title}>
      {dot && <span className="dot" />}
      {children}
    </span>
  );
}

export function StatusBadge({ map, value, dot = true }: { map: Record<string, { label: string; tone: Tone }>; value?: string | null; dot?: boolean }) {
  if (!value) return <span className="muted">—</span>;
  const m = map[value] ?? { label: value, tone: 'neutral' as Tone };
  return (
    <Badge tone={m.tone} dot={dot}>
      {m.label}
    </Badge>
  );
}

export function Severity({ value }: { value: string }) {
  const labels: Record<string, string> = { URGENTE: 'Urgente', ALTA: 'Alta', ATENCION: 'Atención', INFORMATIVA: 'Informativa' };
  return (
    <span className={`sev ${value}`}>
      <i />
      {labels[value] ?? value}
    </span>
  );
}

export function SimBadge() {
  return (
    <Badge tone="sim" title="Generado por el simulador de demostración">
      Simulado
    </Badge>
  );
}

export function Avatar({ name, color, size }: { name: string; color?: string; size?: 'sm' | 'lg' }) {
  return (
    <span className={`avatar ${size ?? ''}`} style={{ background: color ?? '#64748b' }} aria-hidden>
      {initials(name)}
    </span>
  );
}

export function Person({ id, name, color, meta, size }: { id?: string; name: string; color?: string; meta?: ReactNode; size?: 'sm' | 'lg' }) {
  const inner = (
    <>
      <Avatar name={name} color={color} size={size} />
      <span style={{ minWidth: 0 }}>
        <div className="name truncate">{name}</div>
        {meta && <div className="meta truncate">{meta}</div>}
      </span>
    </>
  );
  return id ? (
    <Link to={`/empleados/${id}`} className="person" onClick={(e) => e.stopPropagation()}>
      {inner}
    </Link>
  ) : (
    <span className="person">{inner}</span>
  );
}

export function Card({ title, actions, children, foot, pad = true, icon }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; foot?: ReactNode; pad?: boolean; icon?: ReactNode }) {
  return (
    <section className="card">
      {(title || actions) && (
        <div className="card-head">
          {icon}
          {title && <h2>{title}</h2>}
          <div className="spacer" />
          {actions}
        </div>
      )}
      {pad ? <div className="card-body">{children}</div> : children}
      {foot && <div className="card-foot">{foot}</div>}
    </section>
  );
}

export function PageHead({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div className="row-wrap">{actions}</div>}
    </div>
  );
}

export function Empty({ title, text, icon }: { title: string; text?: string; icon?: ReactNode }) {
  return (
    <div className="empty">
      {icon ?? <Inbox size={28} />}
      <div className="t">{title}</div>
      {text && <div className="small">{text}</div>}
    </div>
  );
}

export function Loading() {
  return (
    <div className="loading">
      <div className="spinner" aria-label="Cargando" />
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder = 'Buscar por nombre o legajo' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div className="search">
      <Search size={16} />
      <input className="input" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
    </div>
  );
}

export function Select({ value, onChange, options, placeholder, label, style }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; placeholder?: string; label?: string; style?: React.CSSProperties }) {
  return (
    <select className="select" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label ?? placeholder} style={style}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

export function Modal({ title, subtitle, onClose, children, footer, width }: { title: string; subtitle?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number }) {
  useEsc(onClose);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} style={width ? { width: `min(${width}px, calc(100vw - 32px))` } : undefined}>
        <div className="modal-head">
          <div style={{ flex: 1 }}>
            <h2>{title}</h2>
            {subtitle && <p className="muted small" style={{ marginTop: 4 }}>{subtitle}</p>}
          </div>
          <button className="btn btn-ghost btn-sm btn-icon" onClick={onClose} aria-label="Cerrar">
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Drawer({ onClose, head, children, foot }: { onClose: () => void; head: ReactNode; children: ReactNode; foot?: ReactNode }) {
  useEsc(onClose);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-modal="true" tabIndex={-1} ref={ref}>
        <div className="drawer-head">
          <div style={{ flex: 1, minWidth: 0 }}>{head}</div>
          <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Cerrar">
            <X size={20} />
          </button>
        </div>
        <div className="drawer-body">{children}</div>
        {foot && <div className="drawer-foot">{foot}</div>}
      </aside>
    </div>
  );
}

function useEsc(fn: () => void) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && fn();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [fn]);
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { key: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.key} role="tab" aria-selected={value === t.key} className={value === t.key ? 'on' : ''} onClick={() => onChange(t.key)}>
          {t.label}
          {t.count !== undefined && <span className="n">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <label className="switch" aria-label={label}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span />
    </label>
  );
}

export function Kv({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="kv">
      {items.map(([k, v]) => (
        <div key={k} style={{ display: 'contents' }}>
          <dt>{k}</dt>
          <dd>{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}
