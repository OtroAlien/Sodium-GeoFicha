import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { dateTime } from '../lib/format';
import { Card, Empty, Loading, PageHead, SearchInput, Select, rowLink } from '../components/ui';

interface Log { id: string; action: string; entity: string; entityId: string | null; summary: string; before: unknown; after: unknown; ip: string | null; createdAt: string; user: { name: string; role: { name: string } } | null }

const GROUPS = [
  ['', 'Todas las acciones'], ['LOGIN', 'Ingresos'], ['INCIDENCIA', 'Incidencias'], ['FICHAJE', 'Fichajes y correcciones'], ['TURNO', 'Turnos'], ['SOLICITUD', 'Solicitudes'],
  ['CONFIGURACION', 'Configuración'], ['REGLA', 'Reglas de alerta'], ['PERMISOS', 'Usuarios y permisos'], ['EVIDENCIA', 'Acceso a evidencias'], ['EXPORTACION', 'Exportaciones'], ['SIMULACION', 'Simulador'], ['EMPLEADO', 'Empleados'], ['SEDE', 'Sedes'], ['CONTROL', 'Controles'],
];

function Json({ v }: { v: unknown }) {
  if (v == null || (typeof v === 'object' && !Object.keys(v as object).length)) return <span className="muted">—</span>;
  if (typeof v !== 'object') return <span>{String(v)}</span>;
  return (
    <div className="stack-sm" style={{ gap: 2 }}>
      {Object.entries(v as Record<string, unknown>).map(([k, x]) => (
        <div key={k} className="xs"><span className="muted">{k}:</span> {typeof x === 'object' && x !== null ? JSON.stringify(x) : String(x)}</div>
      ))}
    </div>
  );
}

export function Audit() {
  const [action, setAction] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const params = { action, q };
  const { data, isLoading } = useQuery({ queryKey: ['audit', params], queryFn: () => api.get<Log[]>('/audit', params) });
  return (
    <div>
      <PageHead title="Auditoría" subtitle="Bitácora inalterable: quién hizo qué, cuándo, y qué valores cambió. Incluye cada acceso a fotos de fichaje." />
      <Card pad={false}>
        <div className="filters" style={{ padding: 12, borderBottom: '1px solid var(--border)' }}>
          <SearchInput value={q} onChange={setQ} placeholder="Buscar en la descripción" />
          <Select label="Tipo de acción" value={action} onChange={setAction} options={GROUPS.map(([value, label]) => ({ value, label }))} />
        </div>
        {isLoading ? <Loading /> : !data?.length ? <Empty title="Sin registros" /> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Fecha</th><th>Usuario</th><th>Acción</th><th>Detalle</th></tr></thead>
              <tbody>
                {data.map((l) => (
                  <tr key={l.id} className="clickable" {...rowLink(() => setOpen(open === l.id ? null : l.id))}>
                    <td className="nowrap small">{dateTime(l.createdAt)}</td>
                    <td className="small">{l.user ? <><span className="strong">{l.user.name}</span><div className="xs muted">{l.user.role.name}</div></> : <span className="muted">Sistema</span>}</td>
                    <td className="small"><span className="mono xs">{l.action}</span><div className="xs muted">{l.entity}</div></td>
                    <td className="small" style={{ maxWidth: 520 }}>
                      {l.summary}
                      {open === l.id && (
                        <div className="compare" style={{ marginTop: 8 }}>
                          <div><div className="k">Antes</div><Json v={l.before} /></div>
                          <div><div className="k">Después</div><Json v={l.after} /></div>
                        </div>
                      )}
                      {open === l.id && l.ip && <div className="xs muted" style={{ marginTop: 4 }}>IP {l.ip}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
