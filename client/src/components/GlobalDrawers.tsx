import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle, ArrowUpRight, Camera, ChevronDown, Lightbulb, Paperclip, Check, CheckCircle2, Clock, FileText, MapPin, MessageSquare, Phone, RotateCcw, Send, ShieldAlert, Smartphone, UserRound, X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAction } from '../lib/app';
import { useAuth } from '../lib/auth';
import { dateTime, meters, minutes, relative, time, workDay } from '../lib/format';
import { bio, channel, clockStatus, delivery, geofence, incidentStatus, incidentType, OPEN_INCIDENT, requestStatus, requestType } from '../lib/labels';
import { GeoMap } from './GeoMap';
import { Badge, Card, Drawer, Field, Kv, Loading, Modal, Person, Severity, SimBadge, StatusBadge, rowLink } from './ui';

export function useDrawers() {
  const [params, setParams] = useSearchParams();
  const set = (k: string, v: string | null) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p, { replace: false });
  };
  return {
    incidentId: params.get('inc'),
    clockId: params.get('fichaje'),
    openIncident: (id: string) => set('inc', id),
    openClock: (id: string) => set('fichaje', id),
    close: (k: 'inc' | 'fichaje') => set(k, null),
  };
}

export function GlobalDrawers() {
  const d = useDrawers();
  return (
    <>
      {d.incidentId && <IncidentDrawer id={d.incidentId} onClose={() => d.close('inc')} />}
      {d.clockId && <ClockDrawer id={d.clockId} onClose={() => d.close('fichaje')} />}
    </>
  );
}

interface Signal { code: string; label: string; weight: number }
interface ClockEv {
  id: string; type: string; timestamp: string; correctedTimestamp: string | null; source: string; status: string; geofenceStatus: string; distanceMeters: number | null;
  faceResult: string; faceScore: number | null; livenessResult: string; riskScore: number; riskSignals: Signal[]; evidenceId: string | null; lat: number | null; lng: number | null; accuracyMeters: number | null;
  site?: { name: string; lat: number; lng: number; radiusMeters: number } | null; device?: { platform: string; model: string; isRooted: boolean; mockLocationApp: boolean; integrity: string } | null;
}
interface IncidentDetail {
  id: string; code: string; number: number; type: string; severity: string; status: string; title: string; description: string; occurredAt: string; createdAt: string;
  expectedValue: string | null; registeredValue: string | null; minutes: number | null; resolution: string | null; resolvedAt: string | null; isSimulated: boolean; escalated: boolean;
  assignedTo: { name: string } | null;
  employee: { id: string; name: string; legajo: string; dni: string; position: string; phone: string | null; email: string | null; avatarColor: string; sector: string; site: string; supervisor: string | null };
  attendance: null | {
    id: string; status: string; lateMinutes: number; earlyLeaveMinutes: number; overtimeMinutes: number; date: string;
    assignment: { startAt: string; endAt: string; shift: { name: string; color: string } };
    clockEvents: ClockEv[];
    corrections: { id: string; field: string; originalValue: string | null; correctedValue: string; reason: string; createdAt: string; user: { name: string } }[];
    presenceChecks: { id: string; requestedAt: string; dueAt: string; respondedAt: string | null; status: string }[];
  };
  clockEvent: ClockEv | null;
  presenceCheck: { id: string; requestedAt: string; dueAt: string; respondedAt: string | null; status: string; evidenceId: string | null; distanceMeters: number | null; attempt: number } | null;
  activity: { id: string; kind: string; message: string; createdAt: string; user: { name: string } | null }[];
  notifications: { id: string; to: string; role: string; createdAt: string; readAt: string | null; deliveries: { channel: string; status: string; detail: string | null }[] }[];
  requests: { id: string; type: string; status: string; reason: string; createdAt: string; evidenceId: string | null }[];
  map: { site: { name: string; lat: number; lng: number; radiusMeters: number }; point: { lat: number; lng: number; distance: number; accuracy: number | null } } | null;
}

type ActionKey = 'EN_REVISION' | 'APROBAR' | 'JUSTIFICAR' | 'SOLICITAR_EXPLICACION' | 'RESOLVER' | 'ESCALAR' | 'CERRAR' | 'RECHAZAR' | 'DESCARTAR' | 'CONTACTAR' | 'REABRIR';

const ACTION_TEXT: Record<ActionKey, { title: string; button: string; placeholder: string; required: boolean; tone?: 'primary' | 'danger' }> = {
  EN_REVISION: { title: 'Tomar para revisión', button: 'Tomar incidencia', placeholder: 'Comentario opcional', required: false, tone: 'primary' },
  APROBAR: { title: 'Aprobar', button: 'Aprobar', placeholder: 'Comentario opcional (por ejemplo, quién autorizó)', required: false, tone: 'primary' },
  JUSTIFICAR: { title: 'Justificar', button: 'Justificar', placeholder: 'Motivo de la justificación (por ejemplo: presentó certificado médico)', required: true, tone: 'primary' },
  SOLICITAR_EXPLICACION: { title: 'Solicitar explicación al empleado', button: 'Enviar solicitud', placeholder: 'Mensaje para el empleado', required: true, tone: 'primary' },
  RESOLVER: { title: 'Marcar como resuelta', button: 'Resolver', placeholder: 'Cómo se resolvió', required: true, tone: 'primary' },
  ESCALAR: { title: 'Escalar', button: 'Escalar', placeholder: 'Motivo del escalamiento', required: false, tone: 'primary' },
  CERRAR: { title: 'Cerrar incidencia', button: 'Cerrar', placeholder: 'Comentario de cierre (opcional)', required: false },
  RECHAZAR: { title: 'Rechazar', button: 'Rechazar', placeholder: 'Motivo del rechazo', required: true, tone: 'danger' },
  DESCARTAR: { title: 'Descartar con motivo', button: 'Descartar', placeholder: 'Por qué se descarta (por ejemplo: falsa alarma por señal GPS)', required: true, tone: 'danger' },
  CONTACTAR: { title: 'Registrar contacto', button: 'Registrar contacto', placeholder: 'Resultado del contacto (por ejemplo: avisó que llega en 20 minutos)', required: false, tone: 'primary' },
  REABRIR: { title: 'Reabrir incidencia', button: 'Reabrir', placeholder: 'Motivo', required: false },
};

const JUSTIFY_KINDS = ['Enfermedad con certificado', 'Licencia o franco no cargado', 'Trámite personal', 'Problema de transporte', 'Error del sistema o del fichaje', 'Otro motivo'];

export function IncidentActionModal({ incident, action, onClose }: { incident: { id: string; code: string; title: string; employee: { name: string; phone?: string | null; email?: string | null } }; action: ActionKey; onClose: () => void }) {
  const t = ACTION_TEXT[action];
  const [note, setNote] = useState('');
  const [contactChannel, setContactChannel] = useState('Llamado telefónico');
  const [kind, setKind] = useState('');
  const isJustify = action === 'JUSTIFICAR';
  const fullNote = isJustify && kind ? `${kind}${note.trim() ? `: ${note.trim()}` : ''}` : note;
  const missing = isJustify ? !kind || (kind === 'Otro motivo' && note.trim().length < 3) : t.required && note.trim().length < 3;
  const m = useAction(() => api.post(`/incidents/${incident.id}/actions`, { action, note: fullNote, contactChannel: action === 'CONTACTAR' ? contactChannel : undefined }), {
    success: `${incident.code}: ${t.title.toLowerCase()} registrado. Quedó en el historial.`,
    onDone: onClose,
  });
  return (
    <Modal
      title={t.title}
      subtitle={`${incident.code} · ${incident.title} · ${incident.employee.name}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancelar</button>
          <button className={`btn ${t.tone === 'danger' ? 'btn-danger' : 'btn-primary'}`} disabled={m.isPending || missing} onClick={() => m.mutate(undefined)}>
            {t.button}
          </button>
        </>
      }
    >
      {action === 'CONTACTAR' && (
        <>
          <div className="callout info">
            <Phone size={16} />
            <div>
              <div className="strong">{incident.employee.name}</div>
              <div className="small">Teléfono: {incident.employee.phone ?? '—'} · Email: {incident.employee.email ?? '—'}</div>
              <div className="xs" style={{ marginTop: 4 }}>Datos de contacto ficticios. La demo no realiza llamadas ni envía mensajes.</div>
            </div>
          </div>
          <Field label="Medio de contacto">
            <select className="select" value={contactChannel} onChange={(e) => setContactChannel(e.target.value)}>
              <option>Llamado telefónico</option>
              <option>Mensaje</option>
              <option>Contacto con el supervisor del sector</option>
              <option>En persona</option>
            </select>
          </Field>
        </>
      )}
      {action === 'SOLICITAR_EXPLICACION' && <div className="callout info small"><Send size={16} />El empleado recibirá la solicitud en su app (notificación interna; push y email se simulan).</div>}
      {isJustify && (
        <Field label="Tipo de justificación (obligatorio)">
          <select className="select" value={kind} onChange={(e) => setKind(e.target.value)} autoFocus>
            <option value="">Elegí un tipo…</option>
            {JUSTIFY_KINDS.map((k) => <option key={k}>{k}</option>)}
          </select>
        </Field>
      )}
      <Field
        label={isJustify ? (kind === 'Otro motivo' ? 'Detalle (obligatorio)' : 'Detalle (opcional)') : t.required ? 'Motivo (obligatorio)' : 'Comentario'}
        hint="Toda acción queda registrada con tu usuario, fecha y hora."
      >
        <textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t.placeholder} autoFocus={!isJustify} />
      </Field>
    </Modal>
  );
}

export function CorrectionModal({ attendance, incidentId, defaultField, employeeName, onClose }: { attendance: { id: string; assignment: { startAt: string; endAt: string }; clockEvents: ClockEv[] }; incidentId?: string; defaultField: 'ENTRADA' | 'SALIDA'; employeeName: string; onClose: () => void }) {
  const [field, setField] = useState<'ENTRADA' | 'SALIDA'>(defaultField);
  const existing = field === 'ENTRADA' ? attendance.clockEvents.find((e) => e.type === 'ENTRADA' && e.status !== 'RECHAZADO') : [...attendance.clockEvents].reverse().find((e) => e.type === 'SALIDA' && e.status !== 'RECHAZADO');
  const ref = field === 'ENTRADA' ? attendance.assignment.startAt : attendance.assignment.endAt;
  const [value, setValue] = useState(time(ref));
  const [reason, setReason] = useState('');
  const [resolve, setResolve] = useState(!!incidentId);
  const m = useAction(() => api.post(`/attendance/${attendance.id}/corrections`, { field, time: value, reason, incidentId, resolveIncident: resolve }), {
    success: 'Fichaje corregido. El valor original se conserva en la auditoría.',
    onDone: onClose,
  });
  return (
    <Modal
      title="Corregir fichaje"
      subtitle={employeeName}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn btn-primary" disabled={m.isPending || reason.trim().length < 5 || !/^\d{2}:\d{2}$/.test(value)} onClick={() => m.mutate(undefined)}>
            Guardar corrección
          </button>
        </>
      }
    >
      <div className="btn-group">
        <button className={`btn ${field === 'ENTRADA' ? 'on' : ''}`} onClick={() => { setField('ENTRADA'); setValue(time(attendance.assignment.startAt)); }}>Entrada</button>
        <button className={`btn ${field === 'SALIDA' ? 'on' : ''}`} onClick={() => { setField('SALIDA'); setValue(time(attendance.assignment.endAt)); }}>Salida</button>
      </div>
      <div className="compare">
        <div>
          <div className="k">Valor original</div>
          <div className="v">{existing ? time(existing.correctedTimestamp ?? existing.timestamp) : 'Sin registro'}</div>
        </div>
        <div>
          <div className="k">Turno previsto</div>
          <div className="v">{time(ref)}</div>
        </div>
      </div>
      <Field label="Hora corregida">
        <input className="input" type="time" value={value} onChange={(e) => setValue(e.target.value)} style={{ width: 140 }} />
      </Field>
      <Field label="Motivo (obligatorio)">
        <textarea className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Por ejemplo: el supervisor confirmó que se retiró a las 16:05 y olvidó fichar." />
      </Field>
      {incidentId && (
        <label className="check">
          <input type="checkbox" checked={resolve} onChange={(e) => setResolve(e.target.checked)} />
          Marcar la incidencia como resuelta
        </label>
      )}
      <div className="callout info small">
        <ShieldAlert size={16} />
        El registro original nunca se sobrescribe: se guarda el valor original, el corregido, el motivo, tu usuario y la fecha y hora.
      </div>
    </Modal>
  );
}

const FACE_THRESHOLD = 80;

/** Foto registrada y foto del fichaje lado a lado: sin las dos no se puede decidir si es la misma persona. */
export function PhotoCompare({ employeeId, evidenceId, score, label, onReady }: { employeeId: string; evidenceId: string | null; score?: number | null; label: string; onReady?: () => void }) {
  const [loaded, setLoaded] = useState(0);
  const need = evidenceId ? 2 : 1;
  const ready = useRef(onReady);
  ready.current = onReady;
  useEffect(() => { if (loaded >= need) ready.current?.(); }, [loaded, need]);
  const inc = () => setLoaded((n) => n + 1);
  return (
    <div className="stack-sm">
      <div className="photo-compare">
        <figure>
          <img src={`/api/employees/${employeeId}/reference-photo`} alt="Foto registrada del empleado" onLoad={inc} />
          <figcaption>Foto registrada</figcaption>
        </figure>
        <figure>
          {evidenceId ? <img src={`/api/evidence/${evidenceId}`} alt={label} onLoad={inc} /> : <div className="ph">Sin foto en este fichaje</div>}
          <figcaption>{label}</figcaption>
        </figure>
      </div>
      {score != null && score > 0 && (
        <div className="small">
          Similitud <strong style={{ color: score >= FACE_THRESHOLD ? 'var(--ok)' : 'var(--danger)' }}>{Math.round(score)} %</strong>
          <span className="muted"> · se considera la misma persona desde {FACE_THRESHOLD} %</span>
        </div>
      )}
    </div>
  );
}

export function Attachment({ id, title, employee }: { id: string; title: string; employee: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="attachment" onClick={() => setOpen(true)} style={{ cursor: 'pointer', textAlign: 'left', width: '100%' }}>
        <img src={`/api/evidence/${id}`} alt="" />
        <span>
          <span className="row strong" style={{ gap: 6 }}><Paperclip size={14} /> {title}</span>
          <span className="xs muted" style={{ display: 'block' }}>Documento simulado · tocá para verlo en grande. El acceso queda registrado.</span>
        </span>
      </button>
      {open && (
        <Modal title={title} subtitle={employee} onClose={() => setOpen(false)} width={560}>
          <div className="attachment-full"><img src={`/api/evidence/${id}`} alt={`${title} de ${employee}`} /></div>
        </Modal>
      )}
    </>
  );
}

function MoreMenu({ items }: { items: { key: string; label: string; run: () => void }[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h);
    ref.current?.querySelector<HTMLButtonElement>('.menu button')?.focus();
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  return (
    <div className="more-menu" ref={ref} onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); } }}>
      <button type="button" className="btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        Más acciones <ChevronDown size={14} />
      </button>
      {open && (
        <div className="menu" role="menu">
          {items.map((a) => (
            <button key={a.key} role="menuitem" type="button" onClick={() => { setOpen(false); a.run(); }}>{a.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}

export function RiskBlock({ score, signals }: { score: number; signals: Signal[] }) {
  if (!signals?.length && !score) return null;
  return (
    <div className="stack-sm">
      <div className="row">
        <span className="strong">Puntaje de riesgo</span>
        <div className="spacer" />
        <span className="strong mono" style={{ color: score >= 60 ? 'var(--danger)' : score >= 30 ? 'var(--warn)' : 'var(--ok)' }}>{score}/100</span>
      </div>
      <div className="risk-meter"><i style={{ left: `${score}%` }} /></div>
      <div>
        {signals.map((s) => (
          <div className="signal" key={s.code}>
            <span>{s.label}</span>
            <span className="mono muted">{s.weight > 0 ? `+${s.weight}` : s.weight}</span>
          </div>
        ))}
      </div>
      <div className="xs muted">Ninguna señal aislada se considera prueba de fraude. El caso requiere revisión humana.</div>
    </div>
  );
}

function IncidentDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { can, session } = useAuth();
  const { openClock } = useDrawers();
  const { data: i, isLoading } = useQuery({ queryKey: ['incident', id], queryFn: () => api.get<IncidentDetail>(`/incidents/${id}`) });
  const [action, setAction] = useState<ActionKey | null>(null);
  const [correct, setCorrect] = useState<'ENTRADA' | 'SALIDA' | null>(null);
  const [comment, setComment] = useState('');
  const addComment = useAction(() => api.post(`/incidents/${id}/comments`, { message: comment }), { success: 'Comentario agregado', onDone: () => setComment('') });
  const reviewReq = useAction((v: { reqId: string; decision: string }) => api.post(`/requests/${v.reqId}/review`, { decision: v.decision, comment: v.decision === 'APROBADA' ? '' : 'Revisar documentación' }), { success: 'Solicitud revisada' });

  if (isLoading || !i)
    return (
      <Drawer onClose={onClose} head={<h2>Incidencia</h2>}>
        <Loading />
      </Drawer>
    );

  const open = OPEN_INCIDENT.includes(i.status);
  const manage = can('incidents.manage');
  const isSup = session?.user.role === 'SUPERVISOR';
  const ev = i.clockEvent;
  const clockRelated = !!ev && ['FUERA_DE_GEOCERCA', 'GPS_SOSPECHOSO', 'FICHAJE_SOSPECHOSO', 'ERROR_RECONOCIMIENTO', 'FICHAJE_DUPLICADO', 'DISPOSITIVO_NO_VALIDO', 'ERROR_UBICACION'].includes(i.type);
  type Act = { key: string; label: string; run: () => void; tone?: 'primary' | 'danger' };
  const A = (a: ActionKey, label: string, tone?: Act['tone']): Act => ({ key: a, label, run: () => setAction(a), tone });
  const canCorrect = !!i.attendance && can('clock.correct');
  const corr = (field: 'ENTRADA' | 'SALIDA', tone?: Act['tone']): Act => ({ key: 'CORREGIR', label: 'Corregir fichaje', run: () => setCorrect(field), tone });
  const acts: Act[] = [];
  let suggestion = '';
  if (manage && open) {
    switch (i.type) {
      case 'AUSENCIA':
        acts.push(A('JUSTIFICAR', 'Justificar ausencia', 'primary'), A('CONTACTAR', 'Contactar'), A('SOLICITAR_EXPLICACION', 'Pedir explicación'));
        suggestion = 'Si hay certificado o aviso previo, justificala. Si no, contactá al empleado o a su supervisor.';
        break;
      case 'FICHAJE_INCOMPLETO':
        if (canCorrect) acts.push(corr('SALIDA', 'primary'));
        acts.push(A('SOLICITAR_EXPLICACION', 'Pedir explicación'), A('CONTACTAR', 'Contactar'));
        suggestion = 'Confirmá la hora real con el supervisor y corregí el fichaje. El valor original queda guardado.';
        break;
      case 'TARDANZA':
      case 'SALIDA_ANTICIPADA':
        acts.push(A('JUSTIFICAR', 'Justificar', 'primary'), A('SOLICITAR_EXPLICACION', 'Pedir explicación'), A('CONTACTAR', 'Contactar'));
        suggestion = 'Si hubo un motivo válido o aviso previo, justificala. Si se repite, pedí una explicación.';
        break;
      case 'CONTROL_NO_RESPONDIDO':
        acts.push(A('CONTACTAR', 'Contactar', 'primary'), A('JUSTIFICAR', 'Justificar'), A('SOLICITAR_EXPLICACION', 'Pedir explicación'));
        suggestion = 'Confirmá con el supervisor si la persona está en su puesto antes de decidir.';
        break;
      case 'HORAS_EXTRA':
        acts.push(A('APROBAR', 'Aprobar horas extra', 'primary'), A('RECHAZAR', 'Rechazar', 'danger'));
        suggestion = 'Aprobá solo si las horas fueron autorizadas por el supervisor del sector.';
        break;
      default:
        if (clockRelated) {
          // Sin acción destacada: validar o rechazar requiere mirar la evidencia primero.
          acts.push(A('APROBAR', 'Validar fichaje'));
          if (!isSup) acts.push(A('RECHAZAR', 'Rechazar fichaje', 'danger'));
          acts.push(A('SOLICITAR_EXPLICACION', 'Pedir explicación'));
          suggestion = ['ERROR_RECONOCIMIENTO', 'FICHAJE_SOSPECHOSO'].includes(i.type)
            ? 'Compará la foto registrada con la del fichaje antes de validar o rechazar.'
            : 'Revisá la ubicación en el mapa y confirmá con el supervisor antes de validar o rechazar.';
        } else {
          acts.push(A('RESOLVER', 'Marcar como resuelta', 'primary'), A('SOLICITAR_EXPLICACION', 'Pedir explicación'));
        }
    }
    const extra: Act[] = [];
    if (i.status === 'NUEVA') extra.push(A('EN_REVISION', 'Asignármela'));
    extra.push(A('CONTACTAR', 'Contactar'), A('SOLICITAR_EXPLICACION', 'Pedir explicación'));
    if (canCorrect) extra.push(corr(i.type === 'SALIDA_ANTICIPADA' || i.type === 'FICHAJE_INCOMPLETO' ? 'SALIDA' : 'ENTRADA'));
    extra.push(A('ESCALAR', isSup ? 'Escalar a RRHH' : 'Escalar al supervisor'), A('RESOLVER', 'Marcar como resuelta'));
    if (!isSup) extra.push(A('DESCARTAR', 'Descartar con motivo'));
    for (const e of extra) if (!acts.some((a) => a.key === e.key)) acts.push(e);
  }
  if (manage && !open && !isSup) acts.push(A('REABRIR', 'Reabrir'));
  const visible = acts.slice(0, 3);
  const more = acts.slice(3);

  const shift = i.attendance?.assignment;
  return (
    <>
      <Drawer
        onClose={onClose}
        head={
          <div className="stack-sm">
            <div className="row-wrap">
              <span className="muted small mono">{i.code}</span>
              <Severity value={i.severity} />
              <StatusBadge map={incidentStatus} value={i.status} />
              {i.escalated && <Badge tone="violet">Escalada</Badge>}
              {i.isSimulated && <SimBadge />}
            </div>
            <h2 style={{ fontSize: 19 }}>{i.title}</h2>
            <div className="row-wrap small muted">
              <span>{incidentType[i.type]}</span>·<span>{dateTime(i.occurredAt)}</span>
              {i.assignedTo && <>·<span>Responsable: {i.assignedTo.name}</span></>}
            </div>
          </div>
        }
        foot={
          acts.length ? (
            <div className="split-actions">
              {visible.map((a) => (
                <button key={a.key} className={`btn ${a.tone === 'primary' ? 'btn-primary' : a.tone === 'danger' ? 'btn-danger' : ''}`} onClick={a.run}>{a.label}</button>
              ))}
              {more.length > 0 && <MoreMenu items={more} />}
            </div>
          ) : (
            <span className="small muted">{open ? 'Solo lectura para tu rol.' : `Incidencia ${incidentStatus[i.status]?.label.toLowerCase()}${i.resolvedAt ? ` el ${dateTime(i.resolvedAt)}` : ''}.`}</span>
          )
        }
      >
        <div className="stack">
          <div className={`callout ${i.severity === 'URGENTE' || i.severity === 'ALTA' ? 'danger' : i.severity === 'ATENCION' ? 'warn' : 'info'}`}>
            <AlertTriangle size={18} />
            <div>{i.description}</div>
          </div>

          {suggestion && (
            <div className="suggest row" style={{ alignItems: 'flex-start', gap: 8 }}>
              <Lightbulb size={16} style={{ color: 'var(--primary)', flex: 'none', marginTop: 2 }} />
              <div><b>Sugerencia:</b> {suggestion} <span className="muted">La decisión es tuya; nada se aplica solo.</span></div>
            </div>
          )}

          {(i.expectedValue || i.registeredValue) && (
            <div className="compare">
              <div>
                <div className="k">Esperado</div>
                <div className="v">{i.expectedValue ?? '—'}</div>
              </div>
              <div>
                <div className="k">Registrado</div>
                <div className="v" style={{ color: 'var(--danger)' }}>{i.registeredValue ?? '—'}</div>
                {i.minutes ? <div className="xs muted">{minutes(i.minutes)}</div> : null}
              </div>
            </div>
          )}

          {!open && i.resolution && (
            <div className="callout ok">
              <CheckCircle2 size={18} />
              <div>
                <div className="strong">Resolución</div>
                <div>{i.resolution}</div>
                {i.resolvedAt && <div className="xs" style={{ marginTop: 4 }}>{dateTime(i.resolvedAt)}</div>}
              </div>
            </div>
          )}

          <Card title="Empleado" icon={<UserRound size={18} />} actions={<Link className="btn btn-sm" to={`/empleados/${i.employee.id}`} onClick={onClose}>Ver perfil <ArrowUpRight size={14} /></Link>}>
            <div className="stack-sm">
              <Person name={i.employee.name} color={i.employee.avatarColor} meta={`${i.employee.position} · Legajo ${i.employee.legajo}`} />
              <Kv
                items={[
                  ['Sector', i.employee.sector],
                  ['Sede', i.employee.site],
                  ['Supervisor', i.employee.supervisor],
                  ['Contacto', `${i.employee.phone ?? '—'} · ${i.employee.email ?? ''}`],
                ]}
              />
            </div>
          </Card>

          {i.attendance && shift && (
            <Card title="Turno y fichajes" icon={<Clock size={18} />}>
              <div className="stack-sm">
                <Kv
                  items={[
                    ['Turno asignado', <span className="row" key="s"><span style={{ width: 10, height: 10, borderRadius: 3, background: shift.shift.color }} />{shift.shift.name}</span>],
                    ['Fecha', workDay(i.attendance.date, "cccc dd/MM")],
                    ['Horario esperado', `${time(shift.startAt)} a ${time(shift.endAt)}`],
                    ['Horario registrado', `${time(i.attendance.clockEvents.find((e) => e.type === 'ENTRADA' && e.status !== 'RECHAZADO')?.correctedTimestamp ?? i.attendance.clockEvents.find((e) => e.type === 'ENTRADA' && e.status !== 'RECHAZADO')?.timestamp)} a ${time([...i.attendance.clockEvents].reverse().find((e) => e.type === 'SALIDA' && e.status !== 'RECHAZADO')?.correctedTimestamp ?? [...i.attendance.clockEvents].reverse().find((e) => e.type === 'SALIDA' && e.status !== 'RECHAZADO')?.timestamp)}`],
                  ]}
                />
                {i.attendance.clockEvents.length > 0 && (
                  <div className="table-wrap" style={{ border: '1px solid var(--border)', borderRadius: 8 }}>
                    <table className="table">
                      <thead>
                        <tr><th>Fichaje</th><th>Hora</th><th>Ubicación</th><th>Identidad</th><th>Estado</th><th /></tr>
                      </thead>
                      <tbody>
                        {i.attendance.clockEvents.map((c) => (
                          <tr key={c.id} className="clickable" {...rowLink(() => openClock(c.id))}>
                            <td>{c.type === 'ENTRADA' ? 'Entrada' : 'Salida'}</td>
                            <td className="mono">
                              {time(c.correctedTimestamp ?? c.timestamp)}
                              {c.correctedTimestamp && <div className="xs muted">original {time(c.timestamp)}</div>}
                            </td>
                            <td><StatusBadge map={geofence} value={c.geofenceStatus} /></td>
                            <td><StatusBadge map={bio} value={c.faceResult} /></td>
                            <td><StatusBadge map={clockStatus} value={c.status} /></td>
                            <td className="actions"><ArrowUpRight size={16} className="muted" /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {i.attendance.corrections.length > 0 && (
                  <div className="stack-sm">
                    {i.attendance.corrections.map((c) => (
                      <div key={c.id} className="callout info small">
                        <RotateCcw size={16} />
                        <div>
                          <strong>Corrección de {c.field.toLowerCase()}</strong>: {c.originalValue ?? 'Sin registro'} → {c.correctedValue}. Motivo: {c.reason}
                          <div className="xs">{c.user.name} · {dateTime(c.createdAt)}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </Card>
          )}

          {(ev?.evidenceId || i.presenceCheck?.evidenceId || ev?.riskSignals?.length || i.presenceCheck) && (
            <Card title="Evidencia" icon={<Camera size={18} />} actions={<span className="badge sim">Biometría simulada</span>}>
              <div className="stack">
                {ev && (ev.evidenceId || ev.faceResult !== 'NO_REALIZADO') && (
                  <PhotoCompare employeeId={i.employee.id} evidenceId={ev.evidenceId} score={ev.faceScore} label={`Foto del fichaje · ${time(ev.timestamp)}`} />
                )}
                {i.presenceCheck?.evidenceId && (
                  <PhotoCompare employeeId={i.employee.id} evidenceId={i.presenceCheck.evidenceId} label={`Foto del control · ${time(i.presenceCheck.respondedAt)}`} />
                )}
                <div className="stack-sm">
                  {ev && (
                    <Kv
                      items={[
                        ['Reconocimiento facial', <span key="f" className="row"><StatusBadge map={bio} value={ev.faceResult} />{ev.faceScore ? <span className="small muted">{Math.round(ev.faceScore)}% similitud</span> : null}</span>],
                        ['Prueba de vida', <StatusBadge key="l" map={bio} value={ev.livenessResult} />],
                        ['Geocerca', <span key="g" className="row"><StatusBadge map={geofence} value={ev.geofenceStatus} />{ev.distanceMeters != null && <span className="small muted">{meters(ev.distanceMeters)} del centro</span>}</span>],
                        ['Precisión GPS', ev.accuracyMeters != null ? `± ${Math.round(ev.accuracyMeters)} m` : '—'],
                        ['Dispositivo', ev.device ? `${ev.device.platform} · ${ev.device.model}${ev.device.isRooted ? ' · con root' : ''}${ev.device.mockLocationApp ? ' · app de ubicación simulada' : ''}` : ev.source === 'KIOSCO' ? 'Kiosco' : '—'],
                      ]}
                    />
                  )}
                  {i.presenceCheck && (
                    <Kv
                      items={[
                        ['Control solicitado', time(i.presenceCheck.requestedAt)],
                        ['Límite de respuesta', time(i.presenceCheck.dueAt)],
                        ['Respuesta', i.presenceCheck.respondedAt ? time(i.presenceCheck.respondedAt) : 'Sin respuesta'],
                        ['Intento', String(i.presenceCheck.attempt)],
                      ]}
                    />
                  )}
                </div>
              </div>
              {ev && ev.riskSignals?.length > 0 && (
                <div style={{ marginTop: 16 }}>
                  <RiskBlock score={ev.riskScore} signals={ev.riskSignals} />
                </div>
              )}
              <div className="xs muted" style={{ marginTop: 12 }}>Las evidencias se almacenan en forma privada, solo se ven con permisos y cada acceso queda registrado.</div>
            </Card>
          )}

          {i.map && (
            <Card title="Ubicación" icon={<MapPin size={18} />}>
              <GeoMap site={i.map.site} point={i.map.point} />
            </Card>
          )}

          {i.requests.length > 0 && (
            <Card title="Justificaciones y solicitudes" icon={<FileText size={18} />}>
              <div className="stack-sm">
                {i.requests.map((r) => (
                  <div key={r.id} className="row" style={{ alignItems: 'flex-start' }}>
                    <div style={{ flex: 1 }}>
                      <div className="row">
                        <strong>{requestType[r.type]}</strong>
                        <StatusBadge map={requestStatus} value={r.status} />
                      </div>
                      <div className="small">{r.reason}</div>
                      <div className="xs muted">{relative(r.createdAt)}</div>
                      {r.evidenceId && <div style={{ marginTop: 6 }}><Attachment id={r.evidenceId} title="Certificado adjunto" employee={i.employee.name} /></div>}
                    </div>
                    {r.status === 'PENDIENTE' && can('requests.review') && (
                      <div className="row">
                        <button className="btn btn-sm btn-primary" onClick={() => reviewReq.mutate({ reqId: r.id, decision: 'APROBADA' })}><Check size={14} /> Aprobar</button>
                        <button className="btn btn-sm" onClick={() => reviewReq.mutate({ reqId: r.id, decision: 'REQUIERE_INFO' })}>Pedir información</button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          <Card title="Notificaciones enviadas" icon={<Send size={18} />}>
            {i.notifications.length === 0 ? (
              <div className="small muted">No se enviaron notificaciones: las reglas configuradas no lo requieren para este caso.</div>
            ) : (
              <div className="stack-sm">
                {i.notifications.map((n) => (
                  <div key={n.id} className="row-wrap" style={{ justifyContent: 'space-between' }}>
                    <div>
                      <strong>{n.to}</strong> <span className="muted small">({n.role})</span>
                      <div className="xs muted">{dateTime(n.createdAt)} · {n.readAt ? `leída ${relative(n.readAt)}` : 'sin leer'}</div>
                    </div>
                    <div className="row-wrap">
                      {n.deliveries.map((d) => (
                        <Badge key={d.channel} tone={delivery[d.status]?.tone ?? 'neutral'} title={d.detail ?? undefined}>
                          {channel[d.channel]} · {delivery[d.status]?.label}
                        </Badge>
                      ))}
                    </div>
                  </div>
                ))}
                <div className="xs muted">“Simulada”: en esta demo no hay proveedor de push, email ni WhatsApp configurado; no se envió ningún mensaje real.</div>
              </div>
            )}
          </Card>

          <Card title="Historial" icon={<MessageSquare size={18} />}>
            <div className="timeline">
              {i.activity.map((a) => (
                <div key={a.id} className={`tl-item ${a.kind === 'ESTADO' ? 'ok' : a.kind === 'NOTIFICACION' ? 'info' : a.kind === 'SISTEMA' ? 'warning' : ''}`}>
                  <div className="tl-when">{dateTime(a.createdAt)} · {a.user?.name ?? 'Sistema'}</div>
                  <div className="tl-detail" style={{ color: 'var(--text)' }}>{a.message}</div>
                </div>
              ))}
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              <input className="input" style={{ flex: 1 }} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Agregar un comentario interno" onKeyDown={(e) => e.key === 'Enter' && comment.trim() && addComment.mutate(undefined)} />
              <button className="btn" disabled={!comment.trim() || addComment.isPending} onClick={() => addComment.mutate(undefined)}>Comentar</button>
            </div>
          </Card>
        </div>
      </Drawer>
      {action && <IncidentActionModal incident={i} action={action} onClose={() => setAction(null)} />}
      {correct && i.attendance && <CorrectionModal attendance={i.attendance} incidentId={i.id} defaultField={correct} employeeName={i.employee.name} onClose={() => setCorrect(null)} />}
    </>
  );
}

interface ClockDetail extends ClockEv {
  employeeName: string;
  employee: { id: string; legajo: string; avatarColor: string; position: string; sector: { name: string } };
  attendance: null | { id: string; assignment: { startAt: string; endAt: string; shift: { name: string } }; clockEvents?: ClockEv[] };
  corrections: { id: string; field: string; originalValue: string | null; correctedValue: string; reason: string; createdAt: string; user: { name: string } }[];
  incidents: { id: string; code: string; title: string; status: string }[];
  isSimulated: boolean;
}

function ClockDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { can } = useAuth();
  const { openIncident } = useDrawers();
  const { data: c } = useQuery({ queryKey: ['clock', id], queryFn: () => api.get<ClockDetail>(`/clock-events/${id}`) });
  const [decision, setDecision] = useState<'APROBAR' | 'RECHAZAR' | null>(null);
  const [note, setNote] = useState('');
  const [correct, setCorrect] = useState(false);
  const [photosReady, setPhotosReady] = useState(false);
  const review = useAction(() => api.post(`/clock-events/${id}/review`, { decision, note }), { success: 'Fichaje revisado y registrado en la auditoría', onDone: () => setDecision(null) });
  if (!c)
    return (
      <Drawer onClose={onClose} head={<h2>Fichaje</h2>}>
        <Loading />
      </Drawer>
    );
  const reviewable = ['PENDIENTE', 'A_REVISAR', 'SOSPECHOSO'].includes(c.status);
  return (
    <>
      <Drawer
        onClose={onClose}
        head={
          <div className="stack-sm">
            <div className="row-wrap">
              <StatusBadge map={clockStatus} value={c.status} />
              <StatusBadge map={geofence} value={c.geofenceStatus} />
              {c.isSimulated && <SimBadge />}
            </div>
            <h2 style={{ fontSize: 19 }}>
              {c.type === 'ENTRADA' ? 'Entrada' : 'Salida'} de {c.employeeName} · {time(c.correctedTimestamp ?? c.timestamp)}
            </h2>
            <div className="small muted">{dateTime(c.timestamp)} · {c.source === 'KIOSCO' ? 'Kiosco' : c.source === 'MANUAL' ? 'Carga manual' : c.source === 'SIMULADOR' ? 'Simulador' : 'App de empleado'}</div>
          </div>
        }
        foot={
          can('clock.correct') ? (
            <>
              {reviewable && (
                <button className="btn btn-primary" disabled={!!c.evidenceId && !photosReady} title={c.evidenceId && !photosReady ? 'Esperá a que carguen las fotos para comparar' : undefined} onClick={() => setDecision('APROBAR')}>
                  <Check size={16} /> Validar fichaje
                </button>
              )}
              {reviewable && <button className="btn btn-danger" onClick={() => setDecision('RECHAZAR')}><X size={16} /> Rechazar</button>}
              {c.attendance && <button className="btn" onClick={() => setCorrect(true)}><RotateCcw size={16} /> Corregir hora</button>}
            </>
          ) : undefined
        }
      >
        <div className="stack">
          {c.incidents.length > 0 && (
            <div className="stack-sm">
              {c.incidents.map((inc) => (
                <button key={inc.id} className="callout warn" style={{ cursor: 'pointer', textAlign: 'left' }} onClick={() => openIncident(inc.id)}>
                  <AlertTriangle size={16} />
                  <span style={{ flex: 1 }}>{inc.code} · {inc.title}</span>
                  <StatusBadge map={incidentStatus} value={inc.status} />
                </button>
              ))}
            </div>
          )}
          {c.evidenceId && (
            <Card title="¿Es la misma persona?" icon={<Camera size={18} />} actions={<span className="badge sim">Imágenes simuladas</span>}>
              <PhotoCompare employeeId={c.employee.id} evidenceId={c.evidenceId} score={c.faceScore} label="Foto del fichaje" onReady={() => setPhotosReady(true)} />
            </Card>
          )}
          <Card title="Datos del fichaje" icon={<Smartphone size={18} />}>
            <Kv
              items={[
                ['Empleado', <Person key="p" id={c.employee.id} name={c.employeeName} color={c.employee.avatarColor} meta={`${c.employee.position} · ${c.employee.sector.name}`} />],
                ['Tipo', c.type === 'ENTRADA' ? 'Entrada' : 'Salida'],
                ['Hora registrada', `${dateTime(c.timestamp)}${c.correctedTimestamp ? ` · corregida a ${time(c.correctedTimestamp)}` : ''}`],
                ['Turno', c.attendance ? `${c.attendance.assignment.shift.name} · ${time(c.attendance.assignment.startAt)} a ${time(c.attendance.assignment.endAt)}` : 'Sin turno asociado'],
                ['Sede', c.site?.name],
                ['Coordenadas', c.lat != null ? `${c.lat.toFixed(5)}, ${c.lng?.toFixed(5)}` : 'No disponible'],
                ['Precisión GPS', c.accuracyMeters != null ? `± ${Math.round(c.accuracyMeters)} m` : '—'],
                ['Distancia a la sede', meters(c.distanceMeters)],
                ['Dispositivo', c.device ? `${c.device.platform} · ${c.device.model} · integridad ${c.device.integrity.toLowerCase()}` : '—'],
                ['Reconocimiento facial', <span key="f" className="row"><StatusBadge map={bio} value={c.faceResult} />{c.faceScore ? <span className="small muted">{Math.round(c.faceScore)}%</span> : null}</span>],
                ['Prueba de vida', <StatusBadge key="l" map={bio} value={c.livenessResult} />],
              ]}
            />
          </Card>
          {c.riskSignals?.length > 0 && (
            <Card title="Análisis de riesgo" icon={<ShieldAlert size={18} />}>
              <RiskBlock score={c.riskScore} signals={c.riskSignals} />
            </Card>
          )}
          {c.site && c.lat != null && (
            <Card title="Ubicación" icon={<MapPin size={18} />}>
              <GeoMap site={c.site} point={{ lat: c.lat, lng: c.lng, distance: c.distanceMeters, accuracy: c.accuracyMeters }} />
            </Card>
          )}
          {c.corrections.length > 0 && (
            <Card title="Correcciones" icon={<RotateCcw size={18} />}>
              {c.corrections.map((x) => (
                <div key={x.id} className="small" style={{ marginBottom: 8 }}>
                  <strong>{x.originalValue ?? 'Sin registro'} → {x.correctedValue}</strong> · {x.reason}
                  <div className="xs muted">{x.user.name} · {dateTime(x.createdAt)}</div>
                </div>
              ))}
            </Card>
          )}
        </div>
      </Drawer>
      {decision && (
        <Modal
          title={decision === 'APROBAR' ? 'Validar fichaje' : 'Rechazar fichaje'}
          subtitle={`${c.employeeName} · ${c.type.toLowerCase()} ${time(c.timestamp)}`}
          onClose={() => setDecision(null)}
          footer={
            <>
              <button className="btn" onClick={() => setDecision(null)}>Cancelar</button>
              <button className={`btn ${decision === 'APROBAR' ? 'btn-primary' : 'btn-danger'}`} disabled={note.trim().length < 3 || review.isPending} onClick={() => review.mutate(undefined)}>
                {decision === 'APROBAR' ? 'Validar' : 'Rechazar'}
              </button>
            </>
          }
        >
          <Field label="Motivo (obligatorio)">
            <textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} placeholder={decision === 'APROBAR' ? 'Por ejemplo: el supervisor confirmó su presencia en el sector.' : 'Por ejemplo: no se encontraba en la sede.'} autoFocus />
          </Field>
          <div className="callout info small"><ShieldAlert size={16} />La decisión queda registrada en la bitácora. No genera sanciones automáticas.</div>
        </Modal>
      )}
      {correct && c.attendance && (
        <CorrectionLoader attendanceId={c.attendance.id} clockId={c.id} field={c.type as 'ENTRADA' | 'SALIDA'} name={c.employeeName} onClose={() => setCorrect(false)} assignment={c.attendance.assignment} />
      )}
    </>
  );
}

function CorrectionLoader({ attendanceId, field, name, onClose, assignment, clockId }: { attendanceId: string; clockId: string; field: 'ENTRADA' | 'SALIDA'; name: string; onClose: () => void; assignment: { startAt: string; endAt: string } }) {
  const { data } = useQuery({ queryKey: ['clock', clockId], queryFn: () => api.get<ClockDetail>(`/clock-events/${clockId}`) });
  if (!data) return null;
  return <CorrectionModal attendance={{ id: attendanceId, assignment, clockEvents: [data] }} defaultField={field} employeeName={name} onClose={onClose} />;
}
