import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useMeta, useScope } from '../lib/app';
import { relative } from '../lib/format';
import { attendanceStatus, employeeStatus, employeeType } from '../lib/labels';
import { Badge, Card, Empty, Loading, PageHead, Person, SearchInput, Select, StatusBadge, rowLink } from '../components/ui';

export interface EmployeeRow {
  id: string; name: string; legajo: string; dni: string; position: string; type: string; status: string; avatarColor: string;
  sector: string; sectorId: string; site: string; supervisor: string | null; usualShift: { name: string; color: string } | null;
  todayStatus: string | null; lastClock: { at: string; type: string } | null; openIncidents: number;
}

export function Employees() {
  const nav = useNavigate();
  const { data: meta } = useMeta();
  const scope = useScope();
  const [q, setQ] = useState('');
  const [sectorId, setSectorId] = useState(scope.sectorId);
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [shiftId, setShiftId] = useState('');
  const [position, setPosition] = useState('');
  const [supervisorId, setSupervisorId] = useState('');
  const params = { q, sectorId, siteId: scope.siteId, type, status, shiftId, position, supervisorId };
  const { data, isLoading } = useQuery({ queryKey: ['employees', params], queryFn: () => api.get<{ rows: EmployeeRow[]; positions: string[] }>('/employees', params) });
  const sectors = (meta?.sectors ?? []).filter((s) => !scope.siteId || s.siteId === scope.siteId);

  return (
    <div>
      <PageHead title="Empleados" subtitle={data ? `${data.rows.length} personas en tu alcance` : 'Personal del hospital'} />
      <Card pad={false}>
        <div className="filters" style={{ padding: 12, borderBottom: '1px solid var(--border)' }}>
          <SearchInput value={q} onChange={setQ} placeholder="Buscar por nombre, legajo, DNI o cargo" />
          <Select value={sectorId} onChange={setSectorId} placeholder="Todos los sectores" options={sectors.map((s) => ({ value: s.id, label: s.name }))} />
          <Select value={type} onChange={setType} placeholder="Todos los tipos" options={Object.entries(employeeType).map(([value, label]) => ({ value, label }))} />
          <Select value={position} onChange={setPosition} placeholder="Todos los cargos" options={(data?.positions ?? []).map((p) => ({ value: p, label: p }))} />
          <Select value={shiftId} onChange={setShiftId} placeholder="Todos los turnos" options={(meta?.shifts ?? []).map((s) => ({ value: s.id, label: s.name }))} />
          <Select value={supervisorId} onChange={setSupervisorId} placeholder="Todos los supervisores" options={(meta?.supervisors ?? []).map((s) => ({ value: s.id, label: s.name }))} />
          <Select value={status} onChange={setStatus} placeholder="Todos los estados" options={Object.entries(employeeStatus).map(([value, v]) => ({ value, label: v.label }))} />
        </div>
        {isLoading ? (
          <Loading />
        ) : !data?.rows.length ? (
          <Empty title="No encontramos empleados" text="Probá con otro filtro o búsqueda." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Empleado</th>
                  <th className="hide-sm">Cargo</th>
                  <th>Sector</th>
                  <th className="hide-sm">Turno habitual</th>
                  <th>Hoy</th>
                  <th className="hide-sm">Último fichaje</th>
                  <th>Alertas</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id} className="clickable" {...rowLink(() => nav(`/empleados/${r.id}`))}>
                    <td><Person id={r.id} name={r.name} color={r.avatarColor} meta={`Legajo ${r.legajo} · DNI ${r.dni}`} /></td>
                    <td className="small hide-sm">{r.position}<div className="xs muted">{employeeType[r.type]}</div></td>
                    <td className="small">{r.sector}<div className="xs muted">{r.site}{r.supervisor ? ` · ${r.supervisor}` : ''}</div></td>
                    <td className="small hide-sm">
                      {r.usualShift ? (
                        <span className="row" style={{ gap: 6 }}><i style={{ width: 8, height: 8, borderRadius: 2, background: r.usualShift.color, display: 'inline-block' }} />{r.usualShift.name}</span>
                      ) : <span className="muted">—</span>}
                    </td>
                    <td>
                      {r.status !== 'ACTIVO' ? <StatusBadge map={employeeStatus} value={r.status} /> : r.todayStatus ? <StatusBadge map={attendanceStatus} value={r.todayStatus} /> : <span className="muted small">Sin turno hoy</span>}
                    </td>
                    <td className="small hide-sm nowrap">{r.lastClock ? `${r.lastClock.type === 'ENTRADA' ? 'Entrada' : 'Salida'} ${relative(r.lastClock.at)}` : <span className="muted">—</span>}</td>
                    <td>{r.openIncidents ? <Badge tone="warn">{r.openIncidents} abierta{r.openIncidents > 1 ? 's' : ''}</Badge> : <span className="muted small">—</span>}</td>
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
