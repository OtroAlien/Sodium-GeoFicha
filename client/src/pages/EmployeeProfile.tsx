import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, CalendarPlus, Pencil, Plus, ScanFace, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import { useAction, useMeta } from '../lib/app';
import { useAuth } from '../lib/auth';
import { date, dateTime, minutes, relative, time, todayIso, workDay } from '../lib/format';
import { attendanceStatus, bio, checkStatus, clockStatus, employeeStatus, employeeType, geofence, incidentStatus, incidentType, requestStatus, requestType } from '../lib/labels';
import { Avatar, Badge, Card, Empty, Field, Kv, Loading, Modal, Select, Severity, SimBadge, StatusBadge, Switch, Tabs, rowLink } from '../components/ui';
import { useDrawers } from '../components/GlobalDrawers';
import { NewIncidentModal } from './Incidents';

interface Shift { id: string; name: string; color: string; startTime: string; durationMinutes: number }
interface Assignment { id: string; date: string; startAt: string; endAt: string; status: string; shift: Shift; sector: { name: string } }
interface Profile {
  employee: {
    id: string; name: string; legajo: string; dni: string; position: string; type: string; status: string; avatarColor: string; hireDate: string; email: string | null; phone: string | null; usesKiosk: boolean;
    sector: { id: string; name: string; building: string | null; department: string | null; phoneRestricted: boolean };
    site: { id: string; name: string }; authorizedSites: { id: string; name: string }[]; supervisor: { id: string; name: string } | null; usualShift: Shift | null;
    user: { email: string; role: string } | null;
  };
  today: { id: string; status: string; lateMinutes: number; firstInAt: string | null; lastOutAt: string | null; assignment: Assignment } | null;
  upcoming: Assignment[];
  attendances: { id: string; date: string; status: string; lateMinutes: number; workedMinutes: number; overtimeMinutes: number; firstInAt: string | null; lastOutAt: string | null; assignment: Assignment }[];
  clockEvents: { id: string; type: string; timestamp: string; correctedTimestamp: string | null; source: string; geofenceStatus: string; distanceMeters: number | null; faceResult: string; riskScore: number; status: string; isSimulated: boolean; site: { name: string } | null }[];
  incidents: { id: string; code: string; type: string; severity: string; status: string; description: string; occurredAt: string; isSimulated: boolean }[];
  checks: { id: string; requestedAt: string; dueAt: string; respondedAt: string | null; status: string; trigger: string; distanceMeters: number | null }[];
  requests: { id: string; type: string; status: string; reason: string; startDate: string; endDate: string; createdAt: string; reviewer: { name: string } | null }[];
  devices: { id: string; model: string; platform: string; kind: string; trusted: boolean }[];
  enrollments: { id: string; status: string; provider: string; consentAt: string | null; createdAt: string; approvedAt: string | null; notes: string | null; supervisedBy: { name: string } | null }[];
  stats: Record<string, number>;
  timeline: { at: string; kind: string; title: string; detail?: string; tone?: string; link?: string }[];
}

const enrollmentStatus = {
  PENDIENTE: { label: 'Pendiente de aprobación', tone: 'warn' as const },
  APROBADO: { label: 'Enrolado', tone: 'ok' as const },
  RECHAZADO: { label: 'Rechazado', tone: 'danger' as const },
  REENROLAMIENTO_SOLICITADO: { label: 'Reenrolamiento solicitado', tone: 'info' as const },
};

type TabKey = 'resumen' | 'turnos' | 'fichajes' | 'incidencias' | 'controles' | 'solicitudes' | 'historial';

export function EmployeeProfile() {
  const { id } = useParams();
  const { can } = useAuth();
  const { openIncident, openClock } = useDrawers();
  const [tab, setTab] = useState<TabKey>('resumen');
  const [modal, setModal] = useState<'' | 'edit' | 'assign' | 'incident' | 'enroll'>('');
  const { data, isLoading } = useQuery({ queryKey: ['employee', id], queryFn: () => api.get<Profile>(`/employees/${id}`) });
  if (isLoading || !data) return <Loading />;
  const e = data.employee;
  const s = data.stats;
  const enr = data.enrollments[0];

  return (
    <div className="stack">
      <div>
        <Link to="/empleados" className="small muted row" style={{ gap: 4, marginBottom: 10 }}><ArrowLeft size={14} /> Empleados</Link>
        <Card>
          <div className="row-wrap" style={{ alignItems: 'center', gap: 16 }}>
            <Avatar name={e.name} color={e.avatarColor} size="lg" />
            <div style={{ flex: 1, minWidth: 220 }}>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <h1 style={{ fontSize: 22, margin: 0 }}>{e.name}</h1>
                <StatusBadge map={employeeStatus} value={e.status} />
                {data.today && <StatusBadge map={attendanceStatus} value={data.today.status} />}
              </div>
              <div className="muted small" style={{ marginTop: 4 }}>
                {e.position} · {e.sector.name} · {e.site.name} · Legajo {e.legajo}
              </div>
            </div>
            <div className="row-wrap">
              {can('employees.edit') && <button className="btn" onClick={() => setModal('edit')}><Pencil size={15} /> Editar</button>}
              {can('shifts.manage') && <button className="btn" onClick={() => setModal('assign')}><CalendarPlus size={15} /> Asignar turno</button>}
              {can('incidents.manage') && <button className="btn" onClick={() => setModal('incident')}><Plus size={15} /> Registrar incidencia</button>}
              {can('employees.edit') && <button className="btn" onClick={() => setModal('enroll')}><ScanFace size={15} /> Rostro</button>}
            </div>
          </div>
        </Card>
      </div>

      <div className="stats">
        <div className="stat"><div className="label">Turnos (30 días)</div><div className="value">{s.turnos}</div><div className="hint">{minutes(s.horasTrabajadasMin)} trabajadas</div></div>
        <div className={`stat ${s.tardanzas ? 'tone-warn' : 'zero'}`}><div className="label">Tardanzas</div><div className="value">{s.tardanzas}</div><div className="hint">{minutes(s.minutosTarde)} acumulados</div></div>
        <div className={`stat ${s.ausencias ? 'tone-danger' : 'zero'}`}><div className="label">Ausencias</div><div className="value">{s.ausencias}</div><div className="hint">{s.incidenciasAbiertas} incidencias abiertas</div></div>
        <div className={`stat ${s.controlesIncumplidos ? 'tone-danger' : 'zero'}`}><div className="label">Controles</div><div className="value">{s.controles}</div><div className="hint">{s.controlesIncumplidos} sin responder · {minutes(s.horasExtraMin)} extra</div></div>
      </div>

      <Card pad={false}>
        <div style={{ padding: '0 12px' }}>
          <Tabs<TabKey>
            value={tab}
            onChange={setTab}
            tabs={[
              { key: 'resumen', label: 'Resumen' },
              { key: 'turnos', label: 'Turnos', count: data.upcoming.length },
              { key: 'fichajes', label: 'Fichajes', count: data.clockEvents.length },
              { key: 'incidencias', label: 'Incidencias', count: data.incidents.length },
              { key: 'controles', label: 'Controles', count: data.checks.length },
              { key: 'solicitudes', label: 'Solicitudes', count: data.requests.length },
              { key: 'historial', label: 'Historial' },
            ]}
          />
        </div>
        <div className="card-body">
          {tab === 'resumen' && (
            <div className="grid-2">
              <div className="stack">
                <div>
                  <div className="section-title"><h3>Datos laborales</h3></div>
                  <Kv
                    items={[
                      ['Tipo', employeeType[e.type]],
                      ['Cargo', e.position],
                      ['Sector', `${e.sector.name}${e.sector.building ? ` · ${e.sector.building}` : ''}`],
                      ['Área', e.sector.department],
                      ['Sede principal', e.site.name],
                      ['Sedes autorizadas', e.authorizedSites.map((x) => x.name).join(', ') || e.site.name],
                      ['Supervisor', e.supervisor?.name],
                      ['Turno habitual', e.usualShift ? `${e.usualShift.name} (${e.usualShift.startTime})` : null],
                      ['Ingreso', date(e.hireDate)],
                      ['Fichaje', e.usesKiosk || e.sector.phoneRestricted ? 'Kiosco del sector (uso de celular restringido)' : 'App del empleado'],
                    ]}
                  />
                </div>
                <div>
                  <div className="section-title"><h3>Contacto y cuenta</h3></div>
                  <Kv items={[['DNI', e.dni], ['Email', e.email], ['Teléfono', e.phone], ['Usuario', e.user ? `${e.user.email} · ${e.user.role}` : 'Sin acceso al sistema']]} />
                </div>
              </div>
              <div className="stack">
                <div>
                  <div className="section-title"><h3>Jornada de hoy</h3></div>
                  {data.today ? (
                    <div className="callout info" style={{ display: 'block' }}>
                      <div className="strong">{data.today.assignment.shift.name} · {time(data.today.assignment.startAt)} a {time(data.today.assignment.endAt)}</div>
                      <div className="small">
                        Entrada {time(data.today.firstInAt)} · Salida {time(data.today.lastOutAt)}
                        {data.today.lateMinutes > 0 && ` · ${data.today.lateMinutes} min tarde`}
                      </div>
                    </div>
                  ) : <p className="muted small">No tiene turno en la jornada actual.</p>}
                </div>
                <div>
                  <div className="section-title"><h3>Verificación de identidad</h3></div>
                  <div className="stack-sm small">
                    <div className="row" style={{ gap: 8 }}><ShieldCheck size={16} /> Rostro: {enr ? <StatusBadge map={enrollmentStatus} value={enr.status} /> : <Badge>Sin enrolar</Badge>}</div>
                    {enr && <div className="muted xs">Consentimiento {enr.consentAt ? date(enr.consentAt) : 'pendiente'} · proveedor {enr.provider === 'SIMULADO' ? 'simulado (demo)' : enr.provider}{enr.supervisedBy ? ` · supervisó ${enr.supervisedBy.name}` : ''}</div>}
                    <div className="muted xs">Dispositivos: {data.devices.length ? data.devices.map((d) => `${d.model} (${d.platform}${d.trusted ? ', confiable' : ''})`).join(', ') : 'ninguno registrado'}</div>
                  </div>
                </div>
                <div>
                  <div className="section-title"><h3>Últimas novedades</h3></div>
                  <Timeline items={data.timeline.slice(0, 6)} />
                </div>
              </div>
            </div>
          )}

          {tab === 'turnos' && (
            <div className="stack">
              <div>
                <div className="section-title"><h3>Próximos turnos</h3></div>
                {data.upcoming.length ? (
                  <div className="table-wrap">
                    <table className="table">
                      <thead><tr><th>Fecha</th><th>Turno</th><th>Horario</th><th>Sector</th><th>Estado</th></tr></thead>
                      <tbody>
                        {data.upcoming.map((a) => (
                          <tr key={a.id}>
                            <td className="nowrap">{workDay(a.date)}</td>
                            <td><span className="chip" style={{ background: a.shift.color + '22', color: a.shift.color, display: 'inline-block', margin: 0 }}>{a.shift.name}</span></td>
                            <td className="small">{time(a.startAt)} – {time(a.endAt)}</td>
                            <td className="small">{a.sector.name}</td>
                            <td className="small">{({ REEMPLAZO: 'Reemplazo', CAMBIO_TURNO: 'Cambio de turno', SIN_CUBRIR: 'Sin cubrir', CANCELADO: 'Cancelado' } as Record<string, string>)[a.status] ?? 'Programado'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <Empty title="Sin turnos próximos" />}
              </div>
              <div>
                <div className="section-title"><h3>Asistencia de los últimos 30 días</h3></div>
                <div className="table-wrap">
                  <table className="table">
                    <thead><tr><th>Fecha</th><th>Turno</th><th>Entrada</th><th>Salida</th><th>Trabajado</th><th>Estado</th></tr></thead>
                    <tbody>
                      {data.attendances.filter((a) => a.date.slice(0, 10) <= todayIso()).map((a) => (
                        <tr key={a.id}>
                          <td className="nowrap">{workDay(a.date)}</td>
                          <td className="small">{a.assignment?.shift.name}</td>
                          <td className="small">{time(a.firstInAt)}{a.lateMinutes > 0 && <span className="xs" style={{ color: 'var(--warn)' }}> +{a.lateMinutes}′</span>}</td>
                          <td className="small">{time(a.lastOutAt)}</td>
                          <td className="small">{a.workedMinutes ? minutes(a.workedMinutes) : '—'}{a.overtimeMinutes > 0 && <span className="xs muted"> ({minutes(a.overtimeMinutes)} extra)</span>}</td>
                          <td><StatusBadge map={attendanceStatus} value={a.status} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {tab === 'fichajes' && (
            data.clockEvents.length ? (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Fecha y hora</th><th>Tipo</th><th>Origen</th><th>Ubicación</th><th>Rostro</th><th>Riesgo</th><th>Estado</th></tr></thead>
                  <tbody>
                    {data.clockEvents.map((c) => (
                      <tr key={c.id} className="clickable" {...rowLink(() => openClock(c.id))}>
                        <td className="nowrap">{dateTime(c.correctedTimestamp ?? c.timestamp)}{c.correctedTimestamp && <div className="xs muted">original {time(c.timestamp)}</div>}</td>
                        <td>{c.type === 'ENTRADA' ? 'Entrada' : 'Salida'} {c.isSimulated && <SimBadge />}</td>
                        <td className="small">{c.source === 'KIOSCO' ? 'Kiosco' : c.source === 'MANUAL' ? 'Manual' : 'App'}</td>
                        <td><StatusBadge map={geofence} value={c.geofenceStatus} dot={false} /></td>
                        <td><StatusBadge map={bio} value={c.faceResult} dot={false} /></td>
                        <td className="small">{c.riskScore}</td>
                        <td><StatusBadge map={clockStatus} value={c.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <Empty title="Sin fichajes en los últimos 30 días" />
          )}

          {tab === 'incidencias' && (
            data.incidents.length ? (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Incidencia</th><th>Fecha</th><th>Gravedad</th><th>Estado</th></tr></thead>
                  <tbody>
                    {data.incidents.map((i) => (
                      <tr key={i.id} className="clickable" {...rowLink(() => openIncident(i.id))}>
                        <td><span className="strong">{incidentType[i.type]}</span> {i.isSimulated && <SimBadge />}<div className="xs muted truncate" style={{ maxWidth: 420 }}>{i.code} · {i.description}</div></td>
                        <td className="small nowrap">{dateTime(i.occurredAt)}</td>
                        <td><Severity value={i.severity} /></td>
                        <td><StatusBadge map={incidentStatus} value={i.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <Empty title="Sin incidencias registradas" />
          )}

          {tab === 'controles' && (
            data.checks.length ? (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Solicitado</th><th>Origen</th><th>Vencimiento</th><th>Respuesta</th><th>Estado</th></tr></thead>
                  <tbody>
                    {data.checks.map((c) => (
                      <tr key={c.id}>
                        <td className="nowrap">{dateTime(c.requestedAt)}</td>
                        <td className="small">{c.trigger === 'MANUAL' ? 'Manual' : c.trigger === 'SIMULADOR' ? 'Simulador' : 'Automático'}</td>
                        <td className="small">{time(c.dueAt)}</td>
                        <td className="small">{c.respondedAt ? time(c.respondedAt) : '—'}</td>
                        <td><StatusBadge map={checkStatus} value={c.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <Empty title="Sin controles de presencia recientes" />
          )}

          {tab === 'solicitudes' && (
            data.requests.length ? (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Tipo</th><th>Período</th><th>Motivo</th><th>Estado</th><th>Revisó</th></tr></thead>
                  <tbody>
                    {data.requests.map((r) => (
                      <tr key={r.id}>
                        <td className="strong">{requestType[r.type]}</td>
                        <td className="small nowrap">{workDay(r.startDate, 'dd/MM')}{r.endDate !== r.startDate && ` al ${workDay(r.endDate, 'dd/MM')}`}</td>
                        <td className="small truncate" style={{ maxWidth: 320 }}>{r.reason}</td>
                        <td><StatusBadge map={requestStatus} value={r.status} /></td>
                        <td className="small">{r.reviewer?.name ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <Empty title="Sin solicitudes" />
          )}

          {tab === 'historial' && <Timeline items={data.timeline} />}
        </div>
      </Card>

      {modal === 'edit' && <EditEmployeeModal p={data} onClose={() => setModal('')} />}
      {modal === 'assign' && <AssignShiftModal employeeId={e.id} sectorId={e.sector.id} onClose={() => setModal('')} />}
      {modal === 'incident' && <NewIncidentModal employeeId={e.id} onClose={() => setModal('')} />}
      {modal === 'enroll' && <EnrollmentModal employeeId={e.id} name={e.name} current={enr} onClose={() => setModal('')} />}
    </div>
  );
}

export function Timeline({ items }: { items: Profile['timeline'] }) {
  const { openIncident } = useDrawers();
  if (!items.length) return <p className="muted small">Sin movimientos.</p>;
  return (
    <div className="timeline">
      {items.map((t, i) => (
        <div key={i} className={`tl-item ${t.tone ?? ''}`}>
          <div className="tl-when">{relative(t.at)}</div>
          <div className="tl-title">
            {t.link ? <button type="button" className="link-btn" onClick={() => openIncident(t.link!.split('/').pop()!)}>{t.title}</button> : t.title}
          </div>
          {t.detail && <div className="tl-detail">{t.detail}</div>}
        </div>
      ))}
    </div>
  );
}

function EditEmployeeModal({ p, onClose }: { p: Profile; onClose: () => void }) {
  const { data: meta } = useMeta();
  const e = p.employee;
  const [position, setPosition] = useState(e.position);
  const [sectorId, setSectorId] = useState(e.sector.id);
  const [phone, setPhone] = useState(e.phone ?? '');
  const [status, setStatus] = useState(e.status);
  const [usualShiftId, setUsualShiftId] = useState(e.usualShift?.id ?? '');
  const [usesKiosk, setUsesKiosk] = useState(e.usesKiosk);
  const [reason, setReason] = useState('');
  const m = useAction(
    () => api.patch(`/employees/${e.id}`, { position, sectorId, phone: phone || undefined, status, usualShiftId: usualShiftId || null, usesKiosk, reason: reason || undefined }),
    { success: 'Datos actualizados. El cambio quedó en la auditoría.', onDone: onClose },
  );
  return (
    <Modal title={`Editar a ${e.name}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={m.isPending} onClick={() => m.mutate(undefined)}>Guardar cambios</button></>}>
      <div className="grid-2">
        <Field label="Cargo"><input className="input" value={position} onChange={(ev) => setPosition(ev.target.value)} /></Field>
        <Field label="Teléfono"><input className="input" value={phone} onChange={(ev) => setPhone(ev.target.value)} /></Field>
        <Field label="Sector" hint={sectorId !== e.sector.id ? 'Cambiar de sector también cambia su supervisor.' : undefined}>
          <Select value={sectorId} onChange={setSectorId} options={(meta?.sectors ?? []).map((s) => ({ value: s.id, label: s.name }))} />
        </Field>
        <Field label="Turno habitual"><Select value={usualShiftId} onChange={setUsualShiftId} placeholder="Sin turno habitual" options={(meta?.shifts ?? []).map((s) => ({ value: s.id, label: s.name }))} /></Field>
        <Field label="Estado"><Select value={status} onChange={setStatus} options={Object.entries(employeeStatus).map(([value, v]) => ({ value, label: v.label }))} /></Field>
        <Field label="Ficha por kiosco"><div style={{ paddingTop: 6 }}><Switch checked={usesKiosk} onChange={setUsesKiosk} label="Ficha por kiosco" /></div></Field>
      </div>
      <Field label="Motivo del cambio (opcional)"><input className="input" value={reason} onChange={(ev) => setReason(ev.target.value)} placeholder="Queda registrado en la auditoría" /></Field>
    </Modal>
  );
}

export function AssignShiftModal({ employeeId, sectorId, onClose, defaultDate }: { employeeId: string; sectorId: string; onClose: () => void; defaultDate?: string }) {
  const { data: meta } = useMeta();
  const [shiftId, setShiftId] = useState('');
  const [day, setDay] = useState(defaultDate ?? todayIso());
  const [sector, setSector] = useState(sectorId);
  const [notes, setNotes] = useState('');
  const m = useAction(() => api.post(`/employees/${employeeId}/assignments`, { shiftId, date: day, sectorId: sector, notes: notes || undefined }), { success: 'Turno asignado', onDone: onClose });
  const sh = meta?.shifts.find((s) => s.id === shiftId);
  return (
    <Modal title="Asignar turno" subtitle="El sistema avisa si se superpone con otro turno del empleado." onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={!shiftId || m.isPending} onClick={() => m.mutate(undefined)}>Asignar</button></>}>
      <div className="grid-2">
        <Field label="Fecha"><input type="date" className="input" value={day} onChange={(ev) => setDay(ev.target.value)} /></Field>
        <Field label="Turno" hint={sh ? `Desde las ${sh.startTime}, ${minutes(sh.durationMinutes)}` : undefined}>
          <Select value={shiftId} onChange={setShiftId} placeholder="Elegí un turno" options={(meta?.shifts ?? []).map((s) => ({ value: s.id, label: s.name }))} />
        </Field>
      </div>
      <Field label="Sector"><Select value={sector} onChange={setSector} options={(meta?.sectors ?? []).map((s) => ({ value: s.id, label: s.name }))} /></Field>
      <Field label="Notas"><input className="input" value={notes} onChange={(ev) => setNotes(ev.target.value)} /></Field>
    </Modal>
  );
}

function EnrollmentModal({ employeeId, name, current, onClose }: { employeeId: string; name: string; current?: Profile['enrollments'][number]; onClose: () => void }) {
  const [consent, setConsent] = useState(false);
  const m = useAction((action: string) => api.post(`/admin/employees/${employeeId}/enrollment`, { action, consent }), { success: 'Enrolamiento actualizado', onDone: onClose });
  return (
    <Modal title={`Enrolamiento facial · ${name}`} subtitle="Demo: la captura y la comparación facial son simuladas. No se procesa ninguna imagen real." onClose={onClose}>
      {current && (
        <div className="callout info" style={{ marginBottom: 14 }}>
          <div>
            Estado actual: <strong>{enrollmentStatus[current.status as keyof typeof enrollmentStatus]?.label ?? current.status}</strong>
            <div className="xs">Creado {dateTime(current.createdAt)}{current.approvedAt ? ` · aprobado ${dateTime(current.approvedAt)}` : ''}</div>
          </div>
        </div>
      )}
      <div className="stack-sm">
        <label className="check">
          <input type="checkbox" checked={consent} onChange={(ev) => setConsent(ev.target.checked)} />
          <span>El empleado firmó el consentimiento informado para el uso de su rostro con fines de verificación de asistencia.</span>
        </label>
        <div className="row-wrap" style={{ marginTop: 8 }}>
          <button className="btn btn-primary" disabled={!consent || m.isPending} onClick={() => m.mutate('INICIAR')}>Nueva captura supervisada</button>
          {current?.status === 'PENDIENTE' && <button className="btn" disabled={m.isPending} onClick={() => m.mutate('APROBAR')}>Aprobar enrolamiento</button>}
          {current?.status === 'PENDIENTE' && <button className="btn" disabled={m.isPending} onClick={() => m.mutate('RECHAZAR')}>Rechazar</button>}
          {current?.status === 'APROBADO' && <button className="btn" disabled={m.isPending} onClick={() => m.mutate('SOLICITAR_REENROLAMIENTO')}>Solicitar reenrolamiento</button>}
        </div>
      </div>
    </Modal>
  );
}
