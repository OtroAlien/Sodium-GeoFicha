import { cloneElement, isValidElement, useEffect, useId, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactElement, type ReactNode } from 'react';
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

/** Texto oscuro sobre fondos claros y blanco sobre oscuros, para que las iniciales siempre se lean. */
function inkFor(bg: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(bg.trim());
  if (!m) return '#fff';
  const n = parseInt(m[1], 16);
  const lin = (c: number) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return (1.05) / (L + 0.05) >= 4.5 ? '#fff' : '#0f172a';
}

export function Avatar({ name, color, size }: { name: string; color?: string; size?: 'sm' | 'lg' }) {
  const bg = color ?? '#475569';
  return (
    <span className={`avatar ${size ?? ''}`} style={{ background: bg, color: inkFor(bg) }} aria-hidden>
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

export function Select({ value, onChange, options, placeholder, label, style, id, 'aria-describedby': describedBy }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; placeholder?: string; label?: string; style?: React.CSSProperties; id?: string; 'aria-describedby'?: string }) {
  return (
    <select className="select" id={id} aria-describedby={describedBy} value={value} onChange={(e) => onChange(e.target.value)} aria-label={id ? undefined : label ?? placeholder} style={style}>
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
  const auto = useId();
  const el = isValidElement(children) ? (children as ReactElement<{ id?: string; 'aria-describedby'?: string }>) : null;
  const child = el && (el.type === Select || (typeof el.type === 'string' && ['input', 'select', 'textarea'].includes(el.type))) ? el : null;
  const id = child?.props.id ?? `f${auto}`;
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className="field">
      <label htmlFor={child ? id : undefined}>{label}</label>
      {child ? cloneElement(child, { id, 'aria-describedby': child.props['aria-describedby'] ?? hintId }) : children}
      {hint && <span className="hint" id={hintId}>{hint}</span>}
    </div>
  );
}

/** Props para que una fila clicable de tabla también se abra con teclado (Enter o Espacio). */
export function rowLink(open: () => void, label?: string) {
  return {
    tabIndex: 0,
    'aria-label': label,
    onClick: open,
    onKeyDown: (e: ReactKeyboardEvent) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
    },
  };
}

export function Modal({ title, subtitle, onClose, children, footer, width }: { title: string; subtitle?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayer(ref, onClose);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref} style={width ? { width: `min(${width}px, calc(100vw - 32px))` } : undefined}>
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
  const ref = useRef<HTMLDivElement>(null);
  useLayer(ref, onClose);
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

// Pila de capas abiertas (paneles y modales). Escape y Tab solo actúan sobre la de arriba.
const layers: { el: HTMLElement | null; close: () => void }[] = [];
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    const layer = layers[layers.length - 1];
    if (!layer?.el) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      layer.close();
      return;
    }
    if (e.key !== 'Tab') return;
    const items: HTMLElement[] = Array.from(layer.el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((x: HTMLElement) => x.offsetParent !== null);
    if (!items.length) { e.preventDefault(); layer.el.focus(); return; }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (!layer.el.contains(active)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && (active === first || active === layer.el)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
  });
}

function useLayer(ref: React.RefObject<HTMLElement>, onClose: () => void) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const entry = { el: ref.current, close: () => closeRef.current() };
    layers.push(entry);
    ref.current?.focus();
    return () => {
      const i = layers.indexOf(entry);
      if (i >= 0) layers.splice(i, 1);
      if (opener && document.contains(opener)) opener.focus();
    };
  }, [ref]);
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { key: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="tabs" role="tablist" onScroll={(e) => markTabScroll(e.currentTarget)} ref={(el) => el && markTabScroll(el)}>
      {tabs.map((t) => (
        <button key={t.key} role="tab" aria-selected={value === t.key} className={value === t.key ? 'on' : ''} onClick={() => onChange(t.key)}>
          {t.label}
          {t.count !== undefined && <span className="n">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

function markTabScroll(el: HTMLElement) {
  el.classList.toggle('more-right', el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  el.classList.toggle('more-left', el.scrollLeft > 2);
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
