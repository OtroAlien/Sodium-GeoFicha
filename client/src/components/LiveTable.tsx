import { useNavigate } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { time, minutes, relative } from '../lib/format';
import { attendanceStatus, checkStatus, incidentType } from '../lib/labels';
import { Badge, Empty, Person, StatusBadge, rowLink } from './ui';
import { useDrawers } from './GlobalDrawers';

export interface LiveRow {
  attendanceId: string;
  employee: { id: string; name: string; legajo: string; position: string; type: string; avatarColor: string };
  sector: { id: string; name: string };
  site: { id: string; name: string };
  supervisor: string | null;
  shift: { id: string; name: string; type: string; color: string };
  startAt: string;
  endAt: string;
  status: string;
  justified?: boolean;
  firstInAt: string | null;
  lastOutAt: string | null;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  overtimeMinutes: number;
  lastCheck: { id: string; at: string; status: string; dueAt: string } | null;
  openIncidents: { id: string; type: string; severity: string; number: number }[];
}

const SAME_AS_STATUS: Record<string, string> = {
  AUSENCIA: 'AUSENTE', TARDANZA: 'TARDE', FICHAJE_INCOMPLETO: 'INCOMPLETO', FUERA_DE_GEOCERCA: 'FUERA_DE_SEDE', FICHAJE_SOSPECHOSO: 'SOSPECHOSO', CONTROL_NO_RESPONDIDO: 'CONTROL_INCUMPLIDO',
};

export function displayStatus(r: LiveRow) {
  if (r.status === 'PROGRAMADO' && new Date(r.startAt).getTime() <= Date.now()) return 'NO_LLEGO';
  return r.status;
}

export function LiveTable({ rows, compact }: { rows: LiveRow[]; compact?: boolean }) {
  const { openIncident } = useDrawers();
  const nav = useNavigate();
  if (!rows.length) return <Empty title="No hay empleados para estos filtros" text="Probá cambiar la sede, el sector o el estado." />;
  return (
    <div className="table-wrap">
      <table className="table stack">
        <thead>
          <tr>
            <th>Empleado</th>
            <th>Estado</th>
            <th>Turno</th>
            <th>Entrada</th>
            <th>Sector</th>
            {!compact && <th className="hide-900">Sede</th>}
            <th className="hide-900">Último control</th>
            <th className="actions">Acción</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const top = r.openIncidents[0];
            const sev = top?.severity;
            const st = displayStatus(r);
            // La incidencia solo se muestra si agrega algo distinto del estado (evita "Ausente" + "Ausencia").
            const extra = top && SAME_AS_STATUS[top.type] !== r.status ? incidentType[top.type] : null;
            const open = () => (top ? openIncident(top.id) : nav(`/empleados/${r.employee.id}`));
            return (
              <tr
                key={r.attendanceId}
                className={`clickable ${sev === 'URGENTE' ? 'row-urgent' : sev === 'ALTA' ? 'row-high' : sev === 'ATENCION' ? 'row-attn' : ''}`}
                {...rowLink(open)}
              >
                <td className="primary"><Person id={r.employee.id} name={r.employee.name} color={r.employee.avatarColor} meta={`${r.employee.position} · ${r.employee.legajo}`} /></td>
                <td>
                  <div className="stack-sm" style={{ gap: 4, alignItems: 'flex-start' }}>
                    {r.justified ? <Badge tone="neutral" dot>Ausencia justificada</Badge> : <StatusBadge map={attendanceStatus} value={st} />}
                    {extra && (
                      <span className="xs" style={{ color: 'var(--danger)', display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                        <AlertTriangle size={12} /> {extra}{r.openIncidents.length > 1 ? ` +${r.openIncidents.length - 1}` : ''}
                      </span>
                    )}
                  </div>
                </td>
                <td className="small nowrap">
                  <span className="row" style={{ gap: 6 }}>
                    <span style={{ width: 8, height: 8, borderRadius: 2, background: r.shift.color }} />
                    {time(r.startAt)}–{time(r.endAt)}
                  </span>
                  <div className="xs muted hide-900">{r.shift.name}</div>
                </td>
                <td className="mono nowrap" data-label="Entrada">
                  {r.firstInAt ? time(r.firstInAt) : <span className="muted">—</span>}
                  {r.lateMinutes > 0 && <div className="xs" style={{ color: 'var(--warn)' }}>+{minutes(r.lateMinutes)}</div>}
                  {r.lastOutAt && <div className="xs muted">salida {time(r.lastOutAt)}</div>}
                </td>
                <td className="small">{r.sector.name}</td>
                {!compact && <td className="small hide-900">{r.site.name}</td>}
                <td className="small hide-900">
                  {r.lastCheck ? (
                    <span className="col" style={{ gap: 2 }}>
                      <StatusBadge map={checkStatus} value={r.lastCheck.status} dot={false} />
                      <span className="xs muted">{relative(r.lastCheck.at)}</span>
                    </span>
                  ) : (
                    <span className="muted">—</span>
                  )}
                </td>
                <td className="actions end">
                  {top ? (
                    <button className="btn btn-sm btn-primary" onClick={(e) => { e.stopPropagation(); openIncident(top.id); }}>Revisar</button>
                  ) : (
                    <button className="btn btn-sm" onClick={(e) => { e.stopPropagation(); nav(`/empleados/${r.employee.id}`); }}>Ver</button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
