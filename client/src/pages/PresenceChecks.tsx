import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { RefreshCw, Send } from 'lucide-react';
import { api } from '../lib/api';
import { useAction, useMeta, useScope } from '../lib/app';
import { useAuth } from '../lib/auth';
import { dateTime, meters, relative, time } from '../lib/format';
import { attendanceStatus, checkStatus } from '../lib/labels';
import { Card, Empty, Field, Loading, Modal, PageHead, Person, SearchInput, Select, SimBadge, StatusBadge } from '../components/ui';
import { useDrawers } from '../components/GlobalDrawers';
import type { LiveRow } from '../components/LiveTable';

interface Row {
  id: string; requestedAt: string; dueAt: string; respondedAt: string | null; status: string; triggeredBy: string; attempt: number;
  distanceMeters: number | null; geofenceStatus: string | null; faceResult: string | null; isSimulated: boolean;
  employee: { id: string; name: string; legajo: string; avatarColor: string }; sector: string; site: string;
  incident: { id: string; number: number; status: string } | null;
}
interface PresenceCfg { enabled: boolean; perShift: number; responseMinutes: number; retries: number; mode: string; randomWindow: { fromMinutesAfterStart: number; untilMinutesBeforeEnd: number } }

export function PresenceChecks() {
  const [sp] = useSearchParams();
  const { data: meta } = useMeta();
  const scope = useScope();
  const { can } = useAuth();
  const { openIncident } = useDrawers();
  const [status, setStatus] = useState(sp.get('status') ?? '');
  const [sectorId, setSectorId] = useState(scope.sectorId);
  const [periodo, setPeriodo] = useState('hoy');
  const [manual, setManual] = useState(false);
  const params = { status, sectorId, periodo };
  const { data, isLoading } = useQuery({ queryKey: ['checks', params], queryFn: () => api.get<{ rows: Row[]; summary: Record<string, number> }>('/presence-checks', params), refetchInterval: 15_000 });
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api.get<{ settings: { presenceChecks: PresenceCfg } }>('/settings'), enabled: can('settings.view') });
  const retry = useAction((id: string) => api.post(`/presence-checks/${id}/retry`), { success: 'Se envió un nuevo control al empleado' });
  const sim = useAction((v: { id: string; location: 'DENTRO' | 'FUERA' }) => api.post(`/presence-checks/${v.id}/simulate-response`, { location: v.location }), { success: 'Respuesta simulada registrada' });
  const cfg = settings.data?.settings.presenceChecks;
  const s = data?.summary ?? {};

  return (
    <div className="stack">
      <PageHead
        title="Controles de presencia"
        subtitle="Durante el turno se pide al empleado confirmar que sigue en la sede (selfie + ubicación). Si no responde, se avisa al supervisor."
        actions={can('checks.run') && <button className="btn btn-primary" onClick={() => setManual(true)}><Send size={16} /> Solicitar control ahora</button>}
      />
      <div className="stats">
        <div className="stat tone-info"><div className="label">Esperando respuesta</div><div className="value">{s.PENDIENTE ?? 0}</div><div className="hint">hoy</div></div>
        <div className="stat tone-ok"><div className="label">Respondidos</div><div className="value">{s.RESPONDIDO ?? 0}</div><div className="hint">hoy</div></div>
        <div className={`stat ${s.NO_RESPONDIDO ? 'tone-danger' : 'zero'}`}><div className="label">No respondidos</div><div className="value">{s.NO_RESPONDIDO ?? 0}</div><div className="hint">generan incidencia</div></div>
        <div className={`stat ${(s.FUERA_DE_SEDE ?? 0) + (s.FALLIDO ?? 0) ? 'tone-danger' : 'zero'}`}><div className="label">Fuera de sede o fallidos</div><div className="value">{(s.FUERA_DE_SEDE ?? 0) + (s.FALLIDO ?? 0)}</div><div className="hint">hoy</div></div>
      </div>
      {cfg && (
        <div className="callout info">
          <div>
            {cfg.enabled ? (
              <>Controles automáticos <strong>activos</strong>: {cfg.perShift} por turno, en momentos aleatorios entre {cfg.randomWindow.fromMinutesAfterStart} min después del inicio y {cfg.randomWindow.untilMinutesBeforeEnd} min antes del fin. El empleado tiene {cfg.responseMinutes} min para responder y se reintenta {cfg.retries} vez{cfg.retries === 1 ? '' : 'es'}.</>
            ) : <>Los controles automáticos están <strong>desactivados</strong>. Podés solicitarlos manualmente.</>}
            {can('settings.manage') && <> <Link to="/configuracion?tab=controles">Cambiar configuración</Link></>}
          </div>
        </div>
      )}
      <Card pad={false}>
        <div className="filters" style={{ padding: 12, borderBottom: '1px solid var(--border)' }}>
          <Select value={status} onChange={setStatus} placeholder="Todos los estados" options={Object.entries(checkStatus).map(([value, v]) => ({ value, label: v.label }))} />
          <Select value={sectorId} onChange={setSectorId} placeholder="Todos los sectores" options={(meta?.sectors ?? []).map((x) => ({ value: x.id, label: x.name }))} />
          <Select value={periodo} onChange={setPeriodo} label="Período" options={[{ value: 'hoy', label: 'Hoy y ayer' }, { value: 'todos', label: 'Todo el historial' }]} />
        </div>
        {isLoading ? <Loading /> : !data?.rows.length ? <Empty title="No hay controles con estos filtros" /> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Empleado</th><th>Solicitado</th><th>Origen</th><th>Respuesta</th><th>Estado</th><th className="actions" /></tr></thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id} className={r.status === 'NO_RESPONDIDO' ? 'row-urgent' : ''}>
                    <td><Person id={r.employee.id} name={r.employee.name} color={r.employee.avatarColor} meta={`${r.sector} · ${r.site}`} /></td>
                    <td className="nowrap small">{dateTime(r.requestedAt)}<div className="xs muted">vence {time(r.dueAt)}{r.attempt > 1 ? ` · intento ${r.attempt}` : ''}</div></td>
                    <td className="small">{r.triggeredBy === 'MANUAL' ? 'Manual' : r.triggeredBy === 'SIMULADOR' ? 'Simulador' : 'Automático'} {r.isSimulated && <SimBadge />}</td>
                    <td className="small">
                      {r.respondedAt ? <>{relative(r.respondedAt)}{r.distanceMeters != null && <div className="xs muted">a {meters(r.distanceMeters)} de la sede</div>}</> : r.status === 'PENDIENTE' ? <span className="muted">Esperando…</span> : '—'}
                    </td>
                    <td>
                      <StatusBadge map={checkStatus} value={r.status} />
                      {r.incident && <div><button type="button" className="link-btn xs" onClick={() => openIncident(r.incident!.id)}>Ver incidencia</button></div>}
                    </td>
                    <td className="actions nowrap">
                      {can('checks.run') && ['NO_RESPONDIDO', 'FALLIDO'].includes(r.status) && <button className="btn btn-sm" disabled={retry.isPending} onClick={() => retry.mutate(r.id)}><RefreshCw size={14} /> Reintentar</button>}
                      {can('demo.run') && r.status === 'PENDIENTE' && (
                        <span className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>
                          <button className="btn btn-sm" title="Demo: simula que el empleado responde dentro de la sede" onClick={() => sim.mutate({ id: r.id, location: 'DENTRO' })}>Demo: responde</button>
                          <button className="btn btn-sm btn-ghost" title="Demo: simula una respuesta desde fuera de la sede" onClick={() => sim.mutate({ id: r.id, location: 'FUERA' })}>Demo: fuera</button>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {manual && <ManualCheckModal onClose={() => setManual(false)} />}
    </div>
  );
}

export function ManualCheckModal({ onClose, employeeId }: { onClose: () => void; employeeId?: string }) {
  const [q, setQ] = useState('');
  const [emp, setEmp] = useState(employeeId ?? '');
  const [mins, setMins] = useState(10);
  const live = useQuery({ queryKey: ['live', 'pick'], queryFn: () => api.get<{ rows: LiveRow[] }>('/attendance/live') });
  const onSite = (live.data?.rows ?? []).filter((r) => ['PRESENTE', 'TARDE', 'CONTROL_PENDIENTE', 'SOSPECHOSO', 'FUERA_DE_SEDE'].includes(r.status) && !r.lastOutAt);
  const filtered = onSite.filter((r) => !q || r.employee.name.toLowerCase().includes(q.toLowerCase()) || r.employee.legajo.includes(q));
  const m = useAction(() => api.post('/presence-checks', { employeeId: emp, responseMinutes: mins }), { success: 'Control enviado. El empleado lo verá en su app.', onDone: onClose });
  return (
    <Modal title="Solicitar control de presencia" subtitle="Solo se puede pedir a personas que están trabajando ahora." onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={!emp || m.isPending} onClick={() => m.mutate(undefined)}>Enviar control</button></>}>
      {!employeeId && (
        <Field label="Empleado en turno">
          <SearchInput value={q} onChange={setQ} />
          <select className="select" aria-label="Empleado" size={7} value={emp} onChange={(e) => setEmp(e.target.value)} style={{ height: 'auto', marginTop: 6 }}>
            {filtered.map((r) => <option key={r.employee.id} value={r.employee.id}>{r.employee.name} · {r.sector.name} · {attendanceStatus[r.status]?.label ?? r.status}</option>)}
          </select>
        </Field>
      )}
      <Field label="Tiempo para responder"><Select value={String(mins)} onChange={(v) => setMins(Number(v))} options={[5, 10, 15, 20].map((n) => ({ value: String(n), label: `${n} minutos` }))} /></Field>
    </Modal>
  );
}
