import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { api } from '../lib/api';
import { Avatar } from './ui';

interface Hit { id: string; name: string; legajo: string; sector: string; avatarColor: string }

/** Buscador de personas en el encabezado: nombre, apellido, legajo o DNI, sin importar acentos. Atajo: "/". */
export function GlobalSearch() {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const nav = useNavigate();
  const term = q.trim();
  const { data, isFetching } = useQuery({
    queryKey: ['global-search', term],
    queryFn: () => api.get<{ rows: Hit[] }>('/employees', { q: term }),
    enabled: term.length >= 2,
    staleTime: 30_000,
  });
  const hits = (data?.rows ?? []).slice(0, 7);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) && !t.isContentEditable) {
        e.preventDefault();
        ref.current?.focus();
      }
    };
    const m = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('keydown', k);
    document.addEventListener('mousedown', m);
    return () => { window.removeEventListener('keydown', k); document.removeEventListener('mousedown', m); };
  }, []);
  useEffect(() => setActive(0), [term]);
  const go = (h: Hit) => { setOpen(false); setQ(''); ref.current?.blur(); nav(`/empleados/${h.id}`); };
  return (
    <div className="gsearch hide-sm" ref={box}>
      <Search size={16} aria-hidden />
      <input
        ref={ref}
        className="input"
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, hits.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          else if (e.key === 'Enter' && hits[active]) { e.preventDefault(); go(hits[active]); }
          else if (e.key === 'Escape') { setOpen(false); ref.current?.blur(); }
        }}
        placeholder="Buscar persona, legajo o DNI  ( / )"
        aria-label="Buscar persona por nombre, legajo o DNI"
        role="combobox"
        aria-expanded={open && term.length >= 2}
        aria-controls="gsearch-list"
        aria-autocomplete="list"
      />
      {open && term.length >= 2 && (
        <div className="gsearch-list" id="gsearch-list" role="listbox">
          {hits.map((h, i) => (
            <button key={h.id} type="button" role="option" aria-selected={i === active} className={i === active ? 'on' : ''} onMouseEnter={() => setActive(i)} onClick={() => go(h)}>
              <Avatar name={h.name} color={h.avatarColor} size="sm" />
              <span style={{ minWidth: 0 }}>
                <span className="strong truncate" style={{ display: 'block' }}>{h.name}</span>
                <span className="xs muted">Legajo {h.legajo} · {h.sector}</span>
              </span>
            </button>
          ))}
          {!hits.length && <div className="small muted" style={{ padding: 10 }}>{isFetching ? 'Buscando…' : `No encontramos a nadie con “${term}”.`}</div>}
        </div>
      )}
    </div>
  );
}
