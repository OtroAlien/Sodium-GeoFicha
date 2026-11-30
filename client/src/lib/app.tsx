import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';

export interface Meta {
  company: { id: string; name: string };
  sites: { id: string; name: string; code: string; buildings: { id: string; name: string }[] }[];
  sectors: { id: string; name: string; siteId: string; buildingId: string | null; departmentId: string | null; supervisor: { id: string; name: string } | null }[];
  departments: { id: string; name: string }[];
  shifts: { id: string; name: string; code: string; type: string; startTime: string; durationMinutes: number; color: string }[];
  supervisors: { id: string; name: string }[];
}

export function useMeta() {
  return useQuery({ queryKey: ['meta'], queryFn: () => api.get<Meta>('/meta'), staleTime: 5 * 60_000 });
}

// ── Filtro global de sede / sector (encabezado)
interface ScopeCtx {
  siteId: string;
  sectorId: string;
  setSite: (v: string) => void;
  setSector: (v: string) => void;
}
const Scope = createContext<ScopeCtx>(null as unknown as ScopeCtx);
const read = (k: string) => {
  try {
    return localStorage.getItem(k) ?? '';
  } catch {
    return '';
  }
};
export function ScopeProvider({ children }: { children: ReactNode }) {
  // El filtro global de sede/sector del encabezado se quitó (cada pantalla tiene el suyo).
  // Se mantiene el contexto vacío para no romper las pantallas que lo leen.
  const [siteId, setSiteId] = useState('');
  const [sectorId, setSectorId] = useState('');
  void read;
  const save = (k: string, v: string) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* sin almacenamiento */
    }
  };
  return (
    <Scope.Provider
      value={{
        siteId,
        sectorId,
        setSite: (v) => {
          setSiteId(v);
          setSectorId('');
          save('gf.site', v);
          save('gf.sector', '');
        },
        setSector: (v) => {
          setSectorId(v);
          save('gf.sector', v);
        },
      }}
    >
      {children}
    </Scope.Provider>
  );
}
export const useScope = () => useContext(Scope);

// ── Toasts
interface Toast { id: number; text: string; kind: 'ok' | 'error' }
const ToastCtx = createContext<{ toast: (text: string, kind?: 'ok' | 'error') => void; toasts: Toast[] }>(null as never);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toast = useCallback((text: string, kind: 'ok' | 'error' = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);
  return (
    <ToastCtx.Provider value={{ toast, toasts }}>
      {children}
      <div className="toast-wrap" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind === 'error' ? 'error' : ''}`}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx).toast;

/** Mutación que, al terminar, refresca todos los datos visibles (la demo muestra cambios en todas las pantallas). */
export function useAction<TVars, TRes = unknown>(fn: (v: TVars) => Promise<TRes>, opts: { success?: string | ((r: TRes) => string); onDone?: (r: TRes) => void } = {}) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => {
      qc.invalidateQueries();
      if (opts.success) toast(typeof opts.success === 'function' ? opts.success(r) : opts.success);
      opts.onDone?.(r);
    },
    onError: (e: Error) => toast(e.message, 'error'),
  });
}
