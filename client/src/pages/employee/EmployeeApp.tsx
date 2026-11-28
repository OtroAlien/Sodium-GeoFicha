import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { Bell, CalendarDays, Check, CircleUser, FileText, Home, Loader2, LogOut, MapPin, ScanFace, ShieldCheck, TriangleAlert, X } from 'lucide-react';
import { api } from '../../lib/api';
import { useToast } from '../../lib/app';
import { useAuth } from '../../lib/auth';
import { TZ, dateTime, minutes, relative, time, todayIso, workDay } from '../../lib/format';
import { attendanceStatus, checkStatus, incidentStatus, incidentType, requestStatus, requestType } from '../../lib/labels';
import { Avatar, Badge, Field, Select, StatusBadge } from '../../components/ui';
import type { Notif } from '../Notifications';

interface Shift { name: string; color: string }
interface Today {
  employee: { id: string; name: string; legajo: string; position: string; sector: string; site: string; avatarColor: string };
  enrollment: { status: string } | null;
  attendance: { id: string; status: string; lateMinutes: number; firstInAt: string | null; lastOutAt: string | null; assignment: { startAt: string; endAt: string; shift: Shift; sector: { name: string } }; clockEvents: { id: string; type: string; timestamp: string; status: string }[] } | null;
  nextAction: 'ENTRADA' | 'SALIDA' | null;
  pendingCheck: { id: string; requestedAt: string; dueAt: string } | null;
  upcoming: { id: string; startAt: string; endAt: string; shift: Shift; sector: { name: string } }[];
  openIncidents: { id: string; code: string; type: string; title: string; description: string; status: string; occurredAt: string }[];
  unread: number;
  privacy: { retentionDays: number; locationOnlyDuringShift: boolean };
  demoTools: boolean;
}
type Tab = 'hoy' | 'historial' | 'solicitudes' | 'cuenta' | 'avisos';
type Loc = 'DENTRO' | 'FUERA' | 'IMPRECISA' | 'SIN_UBICACION' | 'GPS_FALSO';
type Face = 'APROBADO' | 'FALLIDO' | 'SOSPECHOSO';

export function EmployeeApp() {
  const { session, logout } = useAuth();
  const nav = useNavigate();
  const [tab, setTab] = useState<Tab>('hoy');
  const [flow, setFlow] = useState<null | { kind: 'clock'; type: 'ENTRADA' | 'SALIDA' } | { kind: 'check'; id: string }>(null);
  const [justify, setJustify] = useState<Today['openIncidents'][number] | null | 'new'>(null);
  const { data, isLoading } = useQuery({ queryKey: ['me', 'today'], queryFn: () => api.get<Today>('/me/today'), refetchInterval: 15_000, enabled: !!session?.user.employeeId });

  if (!session?.user.employeeId) {
    return (
      <div className="phone-shell"><div className="phone"><div className="phone-body" style={{ justifyContent: 'center', textAlign: 'center' }}>
        <p>Tu usuario no está vinculado a un legajo de empleado.</p>
        <button className="btn" onClick={() => nav('/')}>Volver al panel</button>
      </div></div></div>
    );
  }
  const isStaff = session.user.role !== 'EMPLEADO';

  return (
    <div className="phone-shell">
      <div className="phone">
        <div className="phone-head">
          <div className="row" style={{ gap: 12 }}>
            <Avatar name={session.user.name} color="rgba(255,255,255,.2)" />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600 }}>Hola, {session.user.name.split(' ')[0]}</div>
              <div style={{ opacity: 0.8, fontSize: 13 }}>{data ? `${data.employee.position} · ${data.employee.sector}` : session.company.name}</div>
            </div>
            <button className="btn btn-ghost btn-icon" style={{ color: '#fff', position: 'relative' }} aria-label="Avisos" onClick={() => setTab('avisos')}>
              <Bell size={20} />
              {!!data?.unread && <span style={{ position: 'absolute', top: 2, right: 2, background: '#ef4444', color: '#fff', borderRadius: 99, fontSize: 10, padding: '0 5px', fontWeight: 700 }}>{data.unread}</span>}
            </button>
          </div>
        </div>
        <div className="phone-body">
          {isLoading || !data ? <div className="loading"><div className="spinner" /></div> : (
            <>
              {tab === 'hoy' && <TodayTab d={data} onClock={(type) => setFlow({ kind: 'clock', type })} onCheck={(id) => setFlow({ kind: 'check', id })} onJustify={setJustify} />}
              {tab === 'historial' && <HistoryTab />}
              {tab === 'solicitudes' && <RequestsTab onNew={() => setJustify('new')} />}
              {tab === 'avisos' && <NotificationsTab />}
              {tab === 'cuenta' && (
                <div className="stack">
                  <div className="card card-body stack-sm">
                    <div className="strong">{data.employee.name}</div>
                    <div className="small muted">Legajo {data.employee.legajo} · {data.employee.site}</div>
                    <div className="small row" style={{ gap: 6 }}><ShieldCheck size={15} /> Rostro: {data.enrollment?.status === 'APROBADO' ? 'enrolado' : data.enrollment ? 'pendiente de aprobación' : 'sin enrolar'}</div>
                  </div>
                  <div className="card card-body stack-sm small">
                    <div className="strong">Tu privacidad</div>
                    <p style={{ margin: 0 }}>Tomamos tu ubicación solo cuando fichás o respondés un control{data.privacy.locationOnlyDuringShift ? ', y nunca fuera de tu turno' : ''}.</p>
                    <p style={{ margin: 0 }}>Las fotos se usan solo para confirmar tu identidad, se guardan en forma privada durante {data.privacy.retentionDays} días y cada acceso queda registrado.</p>
                    <p style={{ margin: 0 }}>Un fichaje con observaciones nunca es una sanción: lo revisa una persona y podés justificarlo desde la app.</p>
                  </div>
                  {isStaff && <button className="btn" onClick={() => nav('/')}>Volver al panel de gestión</button>}
                  <button className="btn" onClick={async () => { await logout(); nav('/'); }}><LogOut size={16} /> Cerrar sesión</button>
                </div>
              )}
            </>
          )}
        </div>
        <nav className="phone-nav">
          {([['hoy', 'Hoy', Home], ['historial', 'Historial', CalendarDays], ['solicitudes', 'Solicitudes', FileText], ['cuenta', 'Cuenta', CircleUser]] as const).map(([k, l, Icon]) => (
            <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><Icon size={20} />{l}</button>
          ))}
        </nav>
      </div>
      {flow && data && <VerifyFlow flow={flow} demo={data.demoTools} site={data.employee.site} onClose={() => setFlow(null)} />}
      {justify && <JustifyForm incident={justify === 'new' ? null : justify} onClose={() => setJustify(null)} />}
    </div>
  );
}

function TodayTab({ d, onClock, onCheck, onJustify }: { d: Today; onClock: (t: 'ENTRADA' | 'SALIDA') => void; onCheck: (id: string) => void; onJustify: (i: Today['openIncidents'][number]) => void }) {
  const a = d.attendance;
  const dueIn = d.pendingCheck ? Math.max(0, Math.round((new Date(d.pendingCheck.dueAt).getTime() - Date.now()) / 60000)) : 0;
  return (
    <>
      {d.pendingCheck && (
        <div className="callout info" style={{ display: 'block' }}>
          <div className="strong">Control de presencia</div>
          <div className="small" style={{ margin: '4px 0 10px' }}>Confirmá que seguís en {d.employee.site}. Te quedan {dueIn} min.</div>
          <button className="btn btn-primary btn-block" onClick={() => onCheck(d.pendingCheck!.id)}>Responder ahora</button>
        </div>
      )}
      <div className="card card-body stack-sm">
        <div className="xs muted">{(() => { const t = DateTime.now().setZone(TZ).setLocale('es').toFormat("cccc d 'de' LLLL"); return t[0].toUpperCase() + t.slice(1); })()}</div>
        {a ? (
          <>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div>
                <div className="strong" style={{ fontSize: 18 }}>{a.assignment.shift.name}</div>
                <div className="small muted">{time(a.assignment.startAt)} a {time(a.assignment.endAt)} · {a.assignment.sector.name}</div>
              </div>
              <StatusBadge map={attendanceStatus} value={a.status} />
            </div>
            <div className="compare">
              <div><div className="k">Entrada</div><div className="v">{time(a.firstInAt)}</div></div>
              <div><div className="k">Salida</div><div className="v">{time(a.lastOutAt)}</div></div>
            </div>
            {a.lateMinutes > 0 && <div className="small" style={{ color: 'var(--warn)' }}>Llegaste {a.lateMinutes} min tarde.</div>}
          </>
        ) : <div className="muted">No tenés turno en este momento.</div>}
      </div>
      {d.nextAction ? (
        <button className={`btn btn-block big-action ${d.nextAction === 'ENTRADA' ? 'btn-primary' : ''}`} onClick={() => onClock(d.nextAction!)}>
          {d.nextAction === 'ENTRADA' ? 'Registrar entrada' : 'Registrar salida'}
        </button>
      ) : (
        <button className="btn btn-block big-action" onClick={() => onClock('ENTRADA')}>Fichar fuera de turno</button>
      )}
      {d.openIncidents.length > 0 && (
        <div className="stack-sm">
          <div className="strong">Para revisar</div>
          {d.openIncidents.map((i) => (
            <div key={i.id} className="card card-body stack-sm">
              <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
                <span className="strong small">{incidentType[i.type]}</span>
                <StatusBadge map={incidentStatus} value={i.status} />
              </div>
              <div className="small muted">{i.description}</div>
              {i.status !== 'EN_REVISION' && <button className="btn btn-sm" onClick={() => onJustify(i)}>Justificar o explicar</button>}
              {i.status === 'EN_REVISION' && <div className="xs muted">Recibimos tu justificación. RRHH la está revisando.</div>}
            </div>
          ))}
        </div>
      )}
      {d.upcoming.length > 0 && (
        <div className="stack-sm">
          <div className="strong">Próximos turnos</div>
          {d.upcoming.map((u) => (
            <div key={u.id} className="row small" style={{ gap: 10, padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
              <i style={{ width: 8, height: 30, borderRadius: 3, background: u.shift.color, display: 'inline-block' }} />
              <div style={{ flex: 1 }}><div className="strong" style={{ textTransform: 'capitalize' }}>{DateTime.fromISO(u.startAt).setZone(TZ).setLocale('es').toFormat('cccc dd/MM')}</div><div className="muted">{u.shift.name} · {u.sector.name}</div></div>
              <div>{time(u.startAt)}–{time(u.endAt)}</div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function VerifyFlow({ flow, demo, site, onClose }: { flow: { kind: 'clock'; type: 'ENTRADA' | 'SALIDA' } | { kind: 'check'; id: string }; demo: boolean; site: string; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [loc, setLoc] = useState<Loc>('DENTRO');
  const [face, setFace] = useState<Face>('APROBADO');
  const [phase, setPhase] = useState<'prep' | 'run' | 'done'>('prep');
  const [step, setStep] = useState(0);
  const [msg, setMsg] = useState<{ ok: boolean; lines: string[] } | null>(null);
  const title = flow.kind === 'clock' ? (flow.type === 'ENTRADA' ? 'Registrar entrada' : 'Registrar salida') : 'Control de presencia';

  const start = async () => {
    setPhase('run');
    for (let i = 1; i <= 3; i++) {
      setStep(i);
      await new Promise((r) => setTimeout(r, 900));
    }
    try {
      const simulation = demo ? { location: loc, face } : undefined;
      if (flow.kind === 'clock') {
        const r = await api.post<{ status: string; messages: string[] }>('/me/clock', { type: flow.type, simulation });
        setMsg({ ok: ['CORRECTO', 'APROBADO'].includes(r.status), lines: r.messages });
      } else {
        const r = await api.post<{ status: string }>(`/me/checks/${flow.id}/respond`, { simulation: simulation && { location: loc === 'FUERA' ? 'FUERA' : 'DENTRO', face } });
        setMsg({ ok: r.status === 'RESPONDIDO', lines: [r.status === 'RESPONDIDO' ? '¡Gracias! Confirmamos que estás en la sede.' : r.status === 'FUERA_DE_SEDE' ? 'Tu ubicación no coincide con la sede. Avisamos a tu supervisor para que lo revise.' : 'No pudimos validar tu rostro. Quedó pendiente de revisión; no tenés que hacer nada más.'] });
      }
      qc.invalidateQueries();
    } catch (e) {
      toast((e as Error).message, 'error');
      setMsg({ ok: false, lines: [(e as Error).message] });
    }
    setStep(4);
    setPhase('done');
  };

  const steps = [
    { label: 'Ubicación', detail: `Comparando con ${site}`, icon: MapPin },
    { label: 'Prueba de vida', detail: 'Parpadeá y girá un poco la cabeza', icon: ScanFace },
    { label: 'Identidad', detail: 'Comparando con tu foto enrolada', icon: ShieldCheck },
  ];

  return (
    <div className="overlay" style={{ alignItems: 'flex-end' }}>
      <div className="modal" style={{ width: 'min(440px, 100vw)', borderRadius: '18px 18px 0 0', margin: 0 }}>
        <div className="modal-head">
          <h2 style={{ flex: 1 }}>{title}</h2>
          <button className="btn btn-ghost btn-icon" aria-label="Cerrar" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="modal-body stack">
          {phase !== 'done' && <div className={`camera ${phase === 'run' ? 'scan' : ''}`} style={{ maxHeight: 220 }}><ScanFace size={54} strokeWidth={1.2} /></div>}
          {phase === 'prep' && (
            <>
              <p className="small muted" style={{ margin: 0, textAlign: 'center' }}>Ubicate con buena luz y mirá a la cámara. Solo tomamos tu ubicación en este momento.</p>
              {demo && (
                <div className="demo-banner" style={{ display: 'block' }}>
                  <div className="strong xs" style={{ marginBottom: 6 }}>Demo · simular situación</div>
                  <div className="grid-2" style={{ gap: 8 }}>
                    <Field label="Ubicación">
                      <Select value={loc} onChange={(v) => setLoc(v as Loc)} options={flow.kind === 'check' ? [{ value: 'DENTRO', label: 'En la sede' }, { value: 'FUERA', label: 'Fuera de la sede' }] : [{ value: 'DENTRO', label: 'En la sede' }, { value: 'FUERA', label: 'Fuera de la sede' }, { value: 'IMPRECISA', label: 'GPS impreciso' }, { value: 'SIN_UBICACION', label: 'Sin ubicación' }, { value: 'GPS_FALSO', label: 'GPS falso' }]} />
                    </Field>
                    <Field label="Rostro">
                      <Select value={face} onChange={(v) => setFace(v as Face)} options={[{ value: 'APROBADO', label: 'Coincide' }, { value: 'FALLIDO', label: 'No coincide' }, { value: 'SOSPECHOSO', label: 'Foto de pantalla' }]} />
                    </Field>
                  </div>
                </div>
              )}
              <button className="btn btn-primary btn-block big-action" onClick={start}>Comenzar</button>
            </>
          )}
          {phase === 'run' && (
            <div>
              {steps.map((s, i) => {
                const Icon = s.icon;
                const st = step > i + 1 ? 'done' : step === i + 1 ? 'run' : '';
                return (
                  <div key={s.label} className={`step ${st}`}>
                    <span className="ic">{st === 'done' ? <Check size={16} /> : st === 'run' ? <Loader2 size={16} className="spin" /> : <Icon size={16} />}</span>
                    <div><div className="strong small">{s.label}</div><div className="xs muted">{s.detail}</div></div>
                  </div>
                );
              })}
            </div>
          )}
          {phase === 'done' && msg && (
            <div className="stack" style={{ alignItems: 'center', textAlign: 'center' }}>
              {msg.ok ? <Check size={56} color="var(--ok)" /> : <TriangleAlert size={56} color="var(--warn)" />}
              {msg.lines.map((l, i) => <p key={i} style={{ margin: 0 }}>{l}</p>)}
              <button className="btn btn-primary btn-block" onClick={onClose}>Entendido</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function HistoryTab() {
  const { data } = useQuery({
    queryKey: ['me', 'history'],
    queryFn: () => api.get<{ attendances: { id: string; date: string; status: string; lateMinutes: number; workedMinutes: number; firstInAt: string | null; lastOutAt: string | null; assignment: { shift: Shift } }[]; checks: { id: string; requestedAt: string; status: string }[]; stats: { tardanzas: number; minutosTarde: number; ausencias: number; horas: number } }>('/me/history'),
  });
  if (!data) return <div className="loading"><div className="spinner" /></div>;
  return (
    <div className="stack">
      <div className="compare">
        <div><div className="k">Horas (30 días)</div><div className="v">{data.stats.horas}</div></div>
        <div><div className="k">Tardanzas</div><div className="v">{data.stats.tardanzas}</div></div>
      </div>
      <div className="card">
        {data.attendances.map((a) => (
          <div key={a.id} className="row small" style={{ padding: '10px 14px', borderBottom: '1px solid var(--border)', gap: 10 }}>
            <div style={{ flex: 1 }}>
              <div className="strong" style={{ textTransform: 'capitalize' }}>{workDay(a.date, 'cccc dd/MM')}</div>
              <div className="xs muted">{a.assignment?.shift.name} · {time(a.firstInAt)} – {time(a.lastOutAt)}{a.workedMinutes ? ` · ${minutes(a.workedMinutes)}` : ''}</div>
            </div>
            <StatusBadge map={attendanceStatus} value={a.status} />
          </div>
        ))}
      </div>
      {data.checks.length > 0 && (
        <div className="stack-sm">
          <div className="strong">Controles de presencia</div>
          {data.checks.map((c) => <div key={c.id} className="row small" style={{ justifyContent: 'space-between' }}><span>{dateTime(c.requestedAt)}</span><StatusBadge map={checkStatus} value={c.status} /></div>)}
        </div>
      )}
    </div>
  );
}

function RequestsTab({ onNew }: { onNew: () => void }) {
  const { data } = useQuery({ queryKey: ['me', 'requests'], queryFn: () => api.get<{ id: string; type: string; status: string; reason: string; startDate: string; endDate: string; reviewComment: string | null; reviewer: { name: string } | null }[]>('/me/requests') });
  return (
    <div className="stack">
      <button className="btn btn-primary btn-block" onClick={onNew}>Nueva solicitud</button>
      {!data?.length ? <p className="muted small" style={{ textAlign: 'center' }}>Todavía no enviaste solicitudes.</p> : data.map((r) => (
        <div key={r.id} className="card card-body stack-sm">
          <div className="row" style={{ justifyContent: 'space-between' }}><span className="strong">{requestType[r.type]}</span><StatusBadge map={requestStatus} value={r.status} /></div>
          <div className="xs muted">{workDay(r.startDate, 'dd/MM')}{r.endDate.slice(0, 10) !== r.startDate.slice(0, 10) && ` al ${workDay(r.endDate, 'dd/MM')}`}</div>
          <div className="small">{r.reason}</div>
          {r.reviewComment && <div className="xs muted">{r.reviewer?.name}: {r.reviewComment}</div>}
        </div>
      ))}
    </div>
  );
}

function NotificationsTab() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['notifications', 'me'], queryFn: () => api.get<{ rows: Notif[] }>('/notifications') });
  useEffect(() => {
    if (data?.rows.some((n) => !n.readAt)) api.post('/notifications/read-all').then(() => qc.invalidateQueries({ queryKey: ['me', 'today'] }));
  }, [data, qc]);
  return (
    <div className="stack-sm">
      <div className="strong">Avisos</div>
      {!data?.rows.length ? <p className="muted small">No tenés avisos.</p> : data.rows.map((n) => (
        <div key={n.id} className="card card-body" style={{ background: n.readAt ? undefined : 'var(--primary-50)' }}>
          <div className="strong small">{n.title}</div>
          <div className="small">{n.message}</div>
          <div className="xs muted">{relative(n.createdAt)}</div>
        </div>
      ))}
    </div>
  );
}

function JustifyForm({ incident, onClose }: { incident: Today['openIncidents'][number] | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [type, setType] = useState(incident ? 'JUSTIFICACION' : 'LICENCIA');
  const [start, setStart] = useState(incident ? DateTime.fromISO(incident.occurredAt).setZone(TZ).toFormat('yyyy-MM-dd') : todayIso());
  const [end, setEnd] = useState(start);
  const [reason, setReason] = useState('');
  const [doc, setDoc] = useState(false);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      await api.post('/me/requests', { type, startDate: start, endDate: end < start ? start : end, reason, incidentId: incident?.id, withDocument: doc });
      qc.invalidateQueries();
      toast('Solicitud enviada. Te avisamos cuando la revisen.');
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="overlay" style={{ alignItems: 'flex-end' }}>
      <div className="modal" style={{ width: 'min(440px, 100vw)', borderRadius: '18px 18px 0 0', margin: 0 }}>
        <div className="modal-head"><h2 style={{ flex: 1 }}>{incident ? 'Justificar' : 'Nueva solicitud'}</h2><button className="btn btn-ghost btn-icon" aria-label="Cerrar" onClick={onClose}><X size={18} /></button></div>
        <div className="modal-body stack-sm">
          {incident && <div className="callout warn"><div><strong>{incidentType[incident.type]}</strong><div className="small">{incident.description}</div></div></div>}
          {!incident && (
            <Field label="Tipo"><Select value={type} onChange={setType} options={['LICENCIA', 'ENFERMEDAD', 'VACACIONES', 'PERMISO', 'CAMBIO_TURNO', 'CORRECCION_FICHAJE', 'OTRA'].map((v) => ({ value: v, label: requestType[v] }))} /></Field>
          )}
          <div className="grid-2" style={{ gap: 8 }}>
            <Field label="Desde"><input type="date" className="input" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
            <Field label="Hasta"><input type="date" className="input" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
          </div>
          <Field label="Motivo"><textarea className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Contanos qué pasó" /></Field>
          <label className="check"><input type="checkbox" checked={doc} onChange={(e) => setDoc(e.target.checked)} /><span>Adjuntar certificado o comprobante <Badge tone="sim">Demo</Badge></span></label>
          <button className="btn btn-primary btn-block" disabled={reason.trim().length < 5 || busy} onClick={send}>Enviar</button>
        </div>
      </div>
    </div>
  );
}
