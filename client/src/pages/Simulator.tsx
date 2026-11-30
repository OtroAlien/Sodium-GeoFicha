import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, BellRing, CheckCircle2, Clock, FlaskConical, LogOut, MapPinOff, RotateCcw, Satellite, ScanFace, ShieldCheck, UserX } from 'lucide-react';
import { api } from '../lib/api';
import { useAction, useMeta, useToast } from '../lib/app';
import { useAuth } from '../lib/auth';
import { channel, delivery } from '../lib/labels';
import { Badge, Card, Field, Modal, PageHead, Select, Severity } from '../components/ui';
import { useDrawers } from '../components/GlobalDrawers';

interface Result {
  scenario: string; summary: string;
  employee: { id: string; name: string; sector: string };
  incidents: { id: string; code: string; title: string; severity: string; type: string; notifications: { to: string; role: string; deliveries: { channel: string; status: string }[] }[] }[];
}

const SCENARIOS = [
  { key: 'fichaje_correcto', label: 'Fichaje correcto', text: 'Entrada a tiempo, dentro de la sede y con identidad verificada.', icon: CheckCircle2, tone: 'ok', needs: 'libre' },
  { key: 'tardanza', label: 'Llegada tarde', text: 'Turno que empezó hace 25 minutos; la persona ficha ahora.', icon: Clock, tone: 'warn', needs: 'libre' },
  { key: 'ausencia', label: 'Ausencia', text: 'Turno que empezó hace 45 minutos sin entrada registrada.', icon: UserX, tone: 'danger', needs: 'libre' },
  { key: 'fuera_de_sede', label: 'Fichaje fuera de sede', text: 'Ficha a varios kilómetros del hospital.', icon: MapPinOff, tone: 'danger', needs: 'libre' },
  { key: 'gps_sospechoso', label: 'GPS falso', text: 'App de ubicación simulada y salto imposible de posición.', icon: Satellite, tone: 'violet', needs: 'libre' },
  { key: 'foto_sospechosa', label: 'Foto sospechosa', text: 'La prueba de vida detecta una foto de una pantalla.', icon: ScanFace, tone: 'violet', needs: 'libre' },
  { key: 'control_incumplido', label: 'Control no respondido', text: 'Se pide un control a alguien presente y no responde en 10 minutos.', icon: BellRing, tone: 'danger', needs: 'presente' },
  { key: 'control_respondido', label: 'Control respondido', text: 'Responde el control con selfie, dentro de la sede.', icon: ShieldCheck, tone: 'ok', needs: 'presente' },
  { key: 'control_fuera_de_sede', label: 'Control desde fuera', text: 'Responde el control pero está fuera del hospital.', icon: MapPinOff, tone: 'danger', needs: 'presente' },
  { key: 'salida_anticipada', label: 'Salida anticipada', text: 'Alguien presente registra su salida antes de hora.', icon: LogOut, tone: 'warn', needs: 'presente' },
] as const;

const toneColor: Record<string, string> = { ok: 'var(--ok)', warn: 'var(--warn)', danger: 'var(--danger)', violet: 'var(--violet)' };

export function Simulator() {
  const { data: meta } = useMeta();
  const { switchTo, session } = useAuth();
  const { openIncident } = useDrawers();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [sectorId, setSectorId] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [results, setResults] = useState<Result[]>([]);
  const [running, setRunning] = useState('');
  const cands = useQuery({ queryKey: ['demo', 'candidates'], queryFn: () => api.get<{ id: string; name: string; sector: string; status: string }[]>('/demo/candidates') });
  const [confirmReset, setConfirmReset] = useState(false);
  const reset = useAction(() => api.post<{ incidents?: number }>('/demo/reset'), { success: 'Datos de demostración reiniciados en relación con la hora actual', onDone: () => { setResults([]); setConfirmReset(false); } });

  const run = async (key: string) => {
    setRunning(key);
    try {
      const r = await api.post<Result>(`/demo/simulate/${key}`, { sectorId: sectorId || undefined, employeeId: employeeId || undefined });
      setResults((x) => [r, ...x].slice(0, 8));
      qc.invalidateQueries();
      toast('Escenario simulado. Los datos ya se ven en todas las pantallas.');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setRunning('');
    }
  };

  const supervisorFor = (sector: string) => meta?.sectors.find((s) => s.name === sector)?.supervisor;
  const goAs = async (email: string, path: string) => {
    await switchTo(email);
    nav(path);
  };

  return (
    <div className="stack">
      <PageHead
        title="Simulador de escenarios"
        subtitle="Herramienta de demostración. Genera situaciones reales en el sistema para mostrar cómo se detectan, se avisan y se resuelven."
        actions={<button className="btn" disabled={reset.isPending} onClick={() => setConfirmReset(true)}><RotateCcw size={16} /> {reset.isPending ? 'Reiniciando…' : 'Reiniciar datos de demo'}</button>}
      />
      <div className="demo-banner"><FlaskConical size={16} /> Todo lo generado acá queda marcado como “Simulado”. No se envían mensajes reales: push, email y WhatsApp se registran como simulados.</div>

      <Card title="¿Con quién?">
        <div className="grid-2">
          <Field label="Sector" hint="Si no elegís, el simulador usa cualquiera.">
            <Select value={sectorId} onChange={(v) => { setSectorId(v); setEmployeeId(''); }} placeholder="Cualquier sector" options={(meta?.sectors ?? []).map((s) => ({ value: s.id, label: s.name }))} />
          </Field>
          <Field label="Empleado presente (para controles y salida)" hint="Opcional. Para los escenarios de fichaje se elige a alguien sin turno ahora.">
            <Select value={employeeId} onChange={setEmployeeId} placeholder="Elegir automáticamente" options={(cands.data ?? []).filter((c) => !sectorId || meta?.sectors.find((s) => s.id === sectorId)?.name === c.sector).map((c) => ({ value: c.id, label: `${c.name} · ${c.sector}` }))} />
          </Field>
        </div>
      </Card>

      <div className="grid-3">
        {SCENARIOS.map((s) => {
          const Icon = s.icon;
          return (
            <button
              key={s.key}
              className="card"
              style={{ textAlign: 'left', padding: 16, cursor: 'pointer', opacity: running && running !== s.key ? 0.6 : 1, display: 'flex', gap: 12, alignItems: 'flex-start' }}
              disabled={!!running}
              onClick={() => run(s.key)}
            >
              <span style={{ color: toneColor[s.tone], marginTop: 2 }}><Icon size={22} /></span>
              <span>
                <div className="strong">{running === s.key ? 'Simulando…' : s.label}</div>
                <div className="small muted">{s.text}</div>
                <div className="xs muted" style={{ marginTop: 4 }}>{s.needs === 'presente' ? 'Usa a alguien que está trabajando ahora' : 'Crea una cobertura de turno simulada'}</div>
              </span>
            </button>
          );
        })}
      </div>

      {results.length > 0 && (
        <Card title="Resultado">
          <div className="stack">
            {results.map((r, i) => {
              const sup = supervisorFor(r.employee.sector);
              return (
                <div key={i} style={{ borderBottom: i < results.length - 1 ? '1px solid var(--border)' : undefined, paddingBottom: 14 }}>
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <Badge tone="sim">Simulado</Badge>
                    <strong>{SCENARIOS.find((s) => s.key === r.scenario)?.label}</strong>
                    <span className="muted small">· {r.employee.name} · {r.employee.sector}</span>
                  </div>
                  <p className="small" style={{ margin: '6px 0' }}>{r.summary}</p>
                  {r.incidents.length === 0 ? (
                    <div className="small" style={{ color: 'var(--ok)' }}>Sin incidencias: el fichaje es válido y no requiere acción.</div>
                  ) : (
                    r.incidents.map((inc) => (
                      <div key={inc.id} className="callout warn" style={{ marginTop: 6 }}>
                        <AlertTriangle size={16} />
                        <div style={{ flex: 1 }}>
                          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}><strong>{inc.code} · {inc.title}</strong><Severity value={inc.severity} /></div>
                          <div className="xs" style={{ marginTop: 4 }}>
                            {inc.notifications.length ? 'Se avisó a: ' : 'Sin avisos (no alcanza el umbral de ninguna regla).'}
                            {inc.notifications.map((n, j) => (
                              <span key={j}>
                                {j > 0 && ' · '}<strong>{n.to}</strong> ({n.role}) {n.deliveries.map((d) => `${channel[d.channel]} ${delivery[d.status]?.label.toLowerCase()}`).join(', ')}
                              </span>
                            ))}
                          </div>
                          <div className="row-wrap" style={{ marginTop: 8 }}>
                            <button className="btn btn-sm" onClick={() => openIncident(inc.id)}>Ver incidencia</button>
                            {sup && session?.user.role !== 'SUPERVISOR' && (
                              <SupervisorButton name={sup.name} onGo={(email) => goAs(email, `/incidencias?inc=${inc.id}`)} />
                            )}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}
      {confirmReset && (
        <Modal
          title="¿Reiniciar los datos de demostración?"
          subtitle="Se borran los casos, fichajes y acciones registradas y se vuelve a generar la jornada desde la hora actual."
          onClose={() => setConfirmReset(false)}
          footer={<><button className="btn" onClick={() => setConfirmReset(false)}>Cancelar</button><button className="btn btn-danger" disabled={reset.isPending} onClick={() => reset.mutate(undefined)}>{reset.isPending ? 'Reiniciando…' : 'Sí, reiniciar'}</button></>}
        >
          <div className="callout warn small"><div>Todas las personas conectadas a la demo vuelven a la pantalla de ingreso.</div></div>
        </Modal>
      )}
    </div>
  );
}

/** Abre la sesión del supervisor que recibió el aviso (usuarios demo). */
function SupervisorButton({ name, onGo }: { name: string; onGo: (email: string) => void }) {
  const { data } = useQuery({ queryKey: ['demo-users'], queryFn: () => api.get<{ email: string; name: string }[]>('/auth/demo-users') });
  const u = data?.find((x) => x.name === name);
  if (!u) return null;
  return <button className="btn btn-sm btn-primary" onClick={() => onGo(u.email)}>Ver como {name.split(' ')[0]} (supervisor)</button>;
}
