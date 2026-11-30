import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Paperclip, Plus } from 'lucide-react';
import { api } from '../lib/api';
import { useAction } from '../lib/app';
import { useAuth } from '../lib/auth';
import { dateTime, todayIso, workDay } from '../lib/format';
import { incidentType, requestStatus, requestType } from '../lib/labels';
import { Card, Empty, Field, Loading, Modal, PageHead, Person, Select, StatusBadge, Tabs } from '../components/ui';
import { Attachment, useDrawers } from '../components/GlobalDrawers';

interface Req {
  id: string; type: string; status: string; reason: string; startDate: string; endDate: string; createdAt: string; reviewComment: string | null; reviewedAt: string | null;
  employee: { id: string; name: string; legajo: string; avatarColor: string; sector: string };
  reviewer: { name: string } | null; incident: { id: string; number: number; type: string } | null; evidence: { id: string } | null;
}
const LEAVE = ['LICENCIA', 'ENFERMEDAD', 'VACACIONES', 'PERMISO'];
type TabKey = 'PENDIENTE' | 'REQUIERE_INFO' | 'APROBADA' | 'RECHAZADA' | 'all';

export function Requests() {
  const { can, session } = useAuth();
  const { openIncident } = useDrawers();
  const [tab, setTab] = useState<TabKey>('PENDIENTE');
  const [type, setType] = useState('');
  const [reviewing, setReviewing] = useState<Req | null>(null);
  const [creating, setCreating] = useState(false);
  const [viewing, setViewing] = useState<Req | null>(null);
  const params = { status: tab, type };
  const { data, isLoading } = useQuery({ queryKey: ['requests', params], queryFn: () => api.get<{ rows: Req[]; counts: Record<string, number> }>('/requests', params) });
  const c = data?.counts ?? {};
  const isSup = session?.user.role === 'SUPERVISOR';

  return (
    <div>
      <PageHead
        title="Solicitudes y licencias"
        subtitle="Justificaciones, licencias, vacaciones y pedidos de corrección. Las licencias las aprueba Recursos Humanos."
        actions={can('requests.review') && !isSup && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={16} /> Registrar licencia</button>}
      />
      <Card pad={false}>
        <div style={{ padding: '0 12px' }}>
          <Tabs<TabKey>
            value={tab}
            onChange={setTab}
            tabs={[
              { key: 'PENDIENTE', label: 'Pendientes', count: c.PENDIENTE ?? 0 },
              { key: 'REQUIERE_INFO', label: 'Requieren información', count: c.REQUIERE_INFO ?? 0 },
              { key: 'APROBADA', label: 'Aprobadas', count: c.APROBADA ?? 0 },
              { key: 'RECHAZADA', label: 'Rechazadas', count: c.RECHAZADA ?? 0 },
              { key: 'all', label: 'Todas' },
            ]}
          />
        </div>
        <div className="filters" style={{ padding: 12, borderBottom: '1px solid var(--border)' }}>
          <Select value={type} onChange={setType} placeholder="Todos los tipos" options={Object.entries(requestType).map(([value, label]) => ({ value, label }))} />
        </div>
        {isLoading ? <Loading /> : !data?.rows.length ? <Empty title="No hay solicitudes en esta bandeja" /> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Empleado</th><th>Tipo</th><th>Período</th><th>Motivo</th><th>Estado</th><th className="actions" /></tr></thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id}>
                    <td><Person id={r.employee.id} name={r.employee.name} color={r.employee.avatarColor} meta={r.employee.sector} /></td>
                    <td>
                      <span className="strong">{requestType[r.type]}</span>
                      {r.incident && <div><button type="button" className="link-btn xs" onClick={() => openIncident(r.incident!.id)}>Por {incidentType[r.incident.type]?.toLowerCase()}</button></div>}
                    </td>
                    <td className="small nowrap">{workDay(r.startDate, 'dd/MM')}{r.endDate.slice(0, 10) !== r.startDate.slice(0, 10) && ` al ${workDay(r.endDate, 'dd/MM')}`}<div className="xs muted">enviada {dateTime(r.createdAt)}</div></td>
                    <td className="small" style={{ maxWidth: 340 }}>
                      {r.reason}
                      {r.evidence && <button type="button" className="link-btn xs row" style={{ gap: 4 }} onClick={() => setViewing(r)}><Paperclip size={12} /> Ver certificado adjunto</button>}
                      {r.reviewComment && <div className="xs muted">{r.reviewer?.name}: {r.reviewComment}</div>}
                    </td>
                    <td><StatusBadge map={requestStatus} value={r.status} /></td>
                    <td className="actions">
                      {can('requests.review') && ['PENDIENTE', 'REQUIERE_INFO'].includes(r.status) && <button className="btn btn-sm btn-primary" onClick={() => setReviewing(r)}>Revisar</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {viewing?.evidence && (
        <Modal title="Certificado adjunto" subtitle={`${viewing.employee.name} · ${requestType[viewing.type]}`} onClose={() => setViewing(null)} width={560}>
          <div className="attachment-full"><img src={`/api/evidence/${viewing.evidence.id}`} alt={`Certificado de ${viewing.employee.name}`} /></div>
        </Modal>
      )}
      {reviewing && <ReviewModal r={reviewing} supervisor={isSup} onClose={() => setReviewing(null)} />}
      {creating && <NewLeaveModal onClose={() => setCreating(false)} />}
    </div>
  );
}

function ReviewModal({ r, supervisor, onClose }: { r: Req; supervisor: boolean; onClose: () => void }) {
  const [comment, setComment] = useState('');
  const m = useAction((decision: string) => api.post(`/requests/${r.id}/review`, { decision, comment }), { success: 'Respuesta registrada. Se notificó al empleado en la app.', onDone: onClose });
  const leave = LEAVE.includes(r.type);
  const blocked = supervisor && leave;
  return (
    <Modal
      title={`${requestType[r.type]} de ${r.employee.name}`}
      subtitle={`${workDay(r.startDate, 'dd/MM/yyyy')}${r.endDate.slice(0, 10) !== r.startDate.slice(0, 10) ? ` al ${workDay(r.endDate, 'dd/MM/yyyy')}` : ''}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn" disabled={blocked || comment.trim().length < 3 || m.isPending} onClick={() => m.mutate('REQUIERE_INFO')}>Pedir más información</button>
          <button className="btn btn-danger" disabled={blocked || comment.trim().length < 3 || m.isPending} onClick={() => m.mutate('RECHAZADA')}>Rechazar</button>
          <button className="btn btn-primary" disabled={blocked || m.isPending} onClick={() => m.mutate('APROBADA')}>Aprobar</button>
        </>
      }
    >
      <div className="callout info" style={{ marginBottom: 12 }}><div>{r.reason}</div></div>
      {r.evidence ? (
        <div style={{ marginBottom: 12 }}><Attachment id={r.evidence.id} title="Certificado adjunto" employee={r.employee.name} /></div>
      ) : (
        <p className="small muted">El empleado no adjuntó documentación.</p>
      )}
      {r.incident && <p className="small">Esta solicitud justifica una incidencia de {incidentType[r.incident.type]?.toLowerCase()}. Si la aprobás, la incidencia queda como justificada.</p>}
      {blocked && <div className="callout warn" style={{ marginBottom: 12 }}><div>Las licencias y vacaciones las aprueba Recursos Humanos.</div></div>}
      <Field label="Comentario para el empleado" hint="Obligatorio si rechazás o pedís más información."><textarea className="textarea" value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
    </Modal>
  );
}

function NewLeaveModal({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState('');
  const [emp, setEmp] = useState('');
  const [type, setType] = useState('LICENCIA');
  const [start, setStart] = useState(todayIso());
  const [end, setEnd] = useState(todayIso());
  const [reason, setReason] = useState('');
  const emps = useQuery({ queryKey: ['employees', 'pick', q], queryFn: () => api.get<{ rows: { id: string; name: string; legajo: string; sector: string }[] }>('/employees', { q }) });
  const m = useAction(() => api.post('/requests', { employeeId: emp, type, startDate: start, endDate: end, reason, approve: true }), { success: 'Licencia registrada. Los turnos del período quedan como “En licencia”.', onDone: onClose });
  return (
    <Modal title="Registrar licencia" subtitle="Se registra aprobada. Los turnos del período dejan de contar como ausencia." onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={!emp || reason.length < 3 || end < start || m.isPending} onClick={() => m.mutate(undefined)}>Registrar</button></>}>
      <Field label="Empleado">
        <input className="input" aria-label="Buscar empleado" placeholder="Buscar por nombre o legajo" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="select" aria-label="Empleado" size={5} value={emp} onChange={(e) => setEmp(e.target.value)} style={{ height: 'auto' }}>
          {(emps.data?.rows ?? []).slice(0, 30).map((e) => <option key={e.id} value={e.id}>{e.name} · {e.legajo} · {e.sector}</option>)}
        </select>
      </Field>
      <div className="grid-3">
        <Field label="Tipo"><Select value={type} onChange={setType} options={['LICENCIA', 'ENFERMEDAD', 'VACACIONES', 'PERMISO', 'AUSENCIA_JUSTIFICADA'].map((v) => ({ value: v, label: requestType[v] }))} /></Field>
        <Field label="Desde"><input type="date" className="input" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
        <Field label="Hasta"><input type="date" className="input" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
      </div>
      <Field label="Motivo"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Por ejemplo: licencia por enfermedad con certificado" /></Field>
    </Modal>
  );
}
