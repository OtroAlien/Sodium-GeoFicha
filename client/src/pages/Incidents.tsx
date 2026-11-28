import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api } from '../lib/api';
import { useAction, useMeta, useScope } from '../lib/app';
import { useAuth } from '../lib/auth';
import { dateTime } from '../lib/format';
import { incidentStatus, incidentType, OPEN_INCIDENT } from '../lib/labels';
import { Card, Empty, Field, Loading, Modal, PageHead, Person, SearchInput, Select, Severity, SimBadge, StatusBadge, Tabs, rowLink } from '../components/ui';
import { useDrawers } from '../components/GlobalDrawers';

interface Row {
  id: string; code: string; type: string; severity: string; status: string; title: string; description: string; occurredAt: string; isSimulated: boolean; escalated: boolean;
  assignedTo: { name: string } | null; employee: { id: string; name: string; legajo: string; avatarColor: string }; sector: string; site: string;
}

// Pestañas solo por estado o responsable; el tipo se elige con el filtro "Tipo".
const TABS: [string, string][] = [['pendientes', 'Pendientes'], ['mias', 'Mías'], ['sinAsignar', 'Sin asignar'], ['urgentes', 'Urgentes'], ['resueltas', 'Cerradas'], ['todas', 'Todas']];
const LEGACY: Record<string, string> = { nuevas: 'Nuevas', ausencias: 'Ausencias', incorrectos: 'Fichajes incorrectos', sospechosas: 'Sospechosas', justificadas: 'Justificadas' };

export function NewIncidentModal({ onClose, employeeId }: { onClose: () => void; employeeId?: string }) {
  const [emp, setEmp] = useState(employeeId ?? '');
  const [q, setQ] = useState('');
  const [type, setType] = useState('MANUAL');
  const [severity, setSeverity] = useState('ATENCION');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const emps = useQuery({ queryKey: ['employees', 'pick', q], queryFn: () => api.get<{ rows: { id: string; name: string; legajo: string; sector: string }[] }>('/employees', { q }), enabled: !employeeId });
  const m = useAction(() => api.post('/incidents', { employeeId: emp, type, severity, title, description }), { success: 'Incidencia registrada y notificada según las reglas', onDone: onClose });
  return (
    <Modal
      title="Registrar incidencia"
      subtitle="Para novedades que el sistema no detecta automáticamente."
      onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={!emp || title.length < 3 || description.length < 3 || m.isPending} onClick={() => m.mutate(undefined)}>Registrar</button></>}
    >
      {!employeeId && (
        <Field label="Empleado">
          <input className="input" placeholder="Buscar por nombre o legajo" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="select" size={5} value={emp} onChange={(e) => setEmp(e.target.value)} style={{ height: 'auto' }}>
            {(emps.data?.rows ?? []).slice(0, 30).map((e) => <option key={e.id} value={e.id}>{e.name} · {e.legajo} · {e.sector}</option>)}
          </select>
        </Field>
      )}
      <div className="grid-2">
        <Field label="Tipo">
          <Select value={type} onChange={setType} options={Object.entries(incidentType).map(([value, label]) => ({ value, label }))} />
        </Field>
        <Field label="Gravedad">
          <Select value={severity} onChange={setSeverity} options={[['INFORMATIVA', 'Informativa'], ['ATENCION', 'Atención'], ['ALTA', 'Alta'], ['URGENTE', 'Urgente']].map(([value, label]) => ({ value, label }))} />
        </Field>
      </div>
      <Field label="Título"><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Por ejemplo: se retiró sin avisar al supervisor" /></Field>
      <Field label="Descripción"><textarea className="textarea" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
    </Modal>
  );
}

export function Incidents() {
  const { id } = useParams();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const { can } = useAuth();
  const { data: meta } = useMeta();
  const scope = useScope();
  const { openIncident } = useDrawers();
  const [filtro, setFiltro] = useState(sp.get('filtro') ?? 'pendientes');
  const [type, setType] = useState(sp.get('type') ?? '');
  const [sectorId, setSectorId] = useState(scope.sectorId);
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    if (id) {
      openIncident(id);
      nav('/incidencias' + `?inc=${id}`, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => {
    const p = new URLSearchParams(sp);
    p.set('filtro', filtro);
    setSp(p, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtro]);
  const params = { filtro, type, sectorId, siteId: scope.siteId, q };
  const { data, isLoading } = useQuery({ queryKey: ['incidents', params], queryFn: () => api.get<{ counts: Record<string, number>; rows: Row[] }>('/incidents', params), refetchInterval: 20_000 });

  return (
    <div>
      <PageHead
        title="Incidencias"
        subtitle="Lo que requiere una decisión, con lo más urgente primero. Toda acción queda registrada."
        actions={can('incidents.manage') && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={16} /> Registrar incidencia</button>}
      />
      <Card pad={false}>
        <div style={{ padding: '0 12px' }}>
          <Tabs
            tabs={[...TABS, ...(LEGACY[filtro] ? [[filtro, LEGACY[filtro]] as [string, string]] : [])].map(([key, label]) => ({ key, label, count: key === 'todas' || key === 'resueltas' ? undefined : data?.counts[key] }))}
            value={filtro}
            onChange={setFiltro}
          />
        </div>
        <div className="filters" style={{ padding: 12, borderBottom: '1px solid var(--border)' }}>
          <SearchInput value={q} onChange={setQ} placeholder="Buscar por empleado, legajo o número" />
          <Select label="Tipo" value={type} onChange={setType} placeholder="Todos los tipos" options={Object.entries(incidentType).map(([value, label]) => ({ value, label }))} />
          <Select label="Sector" value={sectorId} onChange={setSectorId} placeholder="Todos los sectores" options={(meta?.sectors ?? []).map((s) => ({ value: s.id, label: s.name }))} />
        </div>
        {isLoading ? (
          <Loading />
        ) : !data?.rows.length ? (
          <Empty title="No hay incidencias en esta bandeja" text="Cuando el sistema detecte una situación, aparecerá aquí." />
        ) : (
          <div className="table-wrap">
            <table className="table stack">
              <thead>
                <tr>
                  <th>Incidencia</th>
                  <th>Empleado</th>
                  <th className="hide-sm">Sector</th>
                  <th>Fecha</th>
                  <th>Gravedad</th>
                  <th>Estado</th>
                  <th className="hide-sm">Responsable</th>
                  <th className="actions" />
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => {
                  const open = OPEN_INCIDENT.includes(r.status);
                  return (
                    <tr key={r.id} className={`clickable ${open && r.severity === 'URGENTE' ? 'row-urgent' : open && r.severity === 'ALTA' ? 'row-high' : ''}`} {...rowLink(() => openIncident(r.id))}>
                      <td className="primary" style={{ maxWidth: 360 }}>
                        <div className="row" style={{ gap: 6 }}>
                          <span className="strong">{incidentType[r.type]}</span>
                          {r.isSimulated && <SimBadge />}
                        </div>
                        <div className="xs muted truncate">{r.code} · {r.description}</div>
                      </td>
                      <td className="primary first"><Person id={r.employee.id} name={r.employee.name} color={r.employee.avatarColor} meta={`Legajo ${r.employee.legajo}`} /></td>
                      <td className="small hide-sm">{r.sector}<div className="xs muted">{r.site}</div></td>
                      <td className="small nowrap opt">{dateTime(r.occurredAt)}</td>
                      <td><Severity value={r.severity} /></td>
                      <td><StatusBadge map={incidentStatus} value={r.status} /></td>
                      <td className="small hide-sm">{r.assignedTo?.name ?? <span className="muted">Sin asignar</span>}</td>
                      <td className="actions end">
                        <button className={`btn btn-sm ${open ? 'btn-primary' : ''}`} onClick={(e) => { e.stopPropagation(); openIncident(r.id); }}>{open ? 'Revisar' : 'Ver'}</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {creating && <NewIncidentModal onClose={() => setCreating(false)} />}
    </div>
  );
}
