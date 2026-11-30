import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Info } from 'lucide-react';
import { api } from '../lib/api';
import { useAction, useMeta } from '../lib/app';
import { useAuth } from '../lib/auth';
import { relative, workDay } from '../lib/format';
import { channel, incidentType, roleLabel, shiftType } from '../lib/labels';
import { Badge, Card, Field, Kv, Loading, PageHead, Select, Switch, Tabs } from '../components/ui';

interface Presence { enabled: boolean; perShift: number; responseMinutes: number; retries: number; randomWindow: { fromMinutesAfterStart: number; untilMinutesBeforeEnd: number }; sectorIds: string[]; shiftTypes: string[]; mode: string }
interface Channel { enabled: boolean; configured: boolean; provider?: string | null }
interface SettingsRes {
  company: { name: string; legalName: string | null; industry: string; plan: string; timezone: string; status: string };
  settings: {
    absenceGraceMinutes: number; incompleteGraceMinutes: number; lateToleranceMinutes: number; earlyLeaveToleranceMin: number; overtimeThresholdMinutes: number;
    gpsMinAccuracyMeters: number; riskReviewThreshold: number; photoRetentionDays: number; locationOnlyDuringShift: boolean; requireConsent: boolean;
    presenceChecks: Presence; channels: Record<string, Channel>; integrations: Record<string, { provider: string; future: string; status: string }>;
  };
  rules: { id: string; incidentType: string; minMinutes: number | null; notifyRoles: string[]; channels: string[]; active: boolean; description: string }[];
  holidays: { id: string; date: string; name: string }[];
  canManage: boolean;
}
type Tab = 'general' | 'alertas' | 'controles' | 'canales' | 'privacidad' | 'usuarios' | 'feriados';

export function SettingsPage() {
  const [sp] = useSearchParams();
  const [tab, setTab] = useState<Tab>((sp.get('tab') as Tab) ?? 'general');
  const { data, isLoading } = useQuery({ queryKey: ['settings'], queryFn: () => api.get<SettingsRes>('/settings') });
  if (isLoading || !data) return <Loading />;
  return (
    <div className="stack">
      <PageHead title="Configuración" subtitle={`${data.company.name} · cada cambio queda registrado en la auditoría.`} />
      <Card pad={false}>
        <div style={{ padding: '0 12px' }}>
          <Tabs<Tab>
            value={tab}
            onChange={setTab}
            tabs={[
              { key: 'general', label: 'Tolerancias' },
              { key: 'alertas', label: 'Reglas de alerta' },
              { key: 'controles', label: 'Controles de presencia' },
              { key: 'canales', label: 'Canales e integraciones' },
              { key: 'privacidad', label: 'Privacidad' },
              { key: 'usuarios', label: 'Usuarios y roles' },
              { key: 'feriados', label: 'Feriados' },
            ]}
          />
        </div>
        <div className="card-body">
          {tab === 'general' && <General d={data} />}
          {tab === 'alertas' && <Rules d={data} />}
          {tab === 'controles' && <PresenceCfg d={data} />}
          {tab === 'canales' && <Channels d={data} />}
          {tab === 'privacidad' && <Privacy d={data} />}
          {tab === 'usuarios' && <Users />}
          {tab === 'feriados' && (
            <div className="stack-sm">
              {data.holidays.map((h) => <div key={h.id} className="row" style={{ gap: 10 }}><strong style={{ width: 110 }}>{workDay(h.date, 'ccc dd/MM/yyyy')}</strong><span>{h.name}</span></div>)}
              <p className="xs muted">Los turnos en feriado se marcan en el calendario y se informan por separado en la exportación de liquidación.</p>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}

function useSave(success = 'Configuración guardada') {
  return useAction((body: Record<string, unknown>) => api.patch('/settings', body), { success });
}

function NumField({ label, hint, value, onChange, disabled, suffix = 'min' }: { label: string; hint?: string; value: number; onChange: (v: number) => void; disabled: boolean; suffix?: string }) {
  return (
    <Field label={label} hint={hint}>
      <div className="row" style={{ gap: 8 }}>
        <input type="number" className="input" aria-label={label} style={{ width: 110 }} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} />
        <span className="small muted">{suffix}</span>
      </div>
    </Field>
  );
}

function General({ d }: { d: SettingsRes }) {
  const s = d.settings;
  const [f, setF] = useState({
    lateToleranceMinutes: s.lateToleranceMinutes, earlyLeaveToleranceMin: s.earlyLeaveToleranceMin, absenceGraceMinutes: s.absenceGraceMinutes, incompleteGraceMinutes: s.incompleteGraceMinutes,
    overtimeThresholdMinutes: s.overtimeThresholdMinutes, gpsMinAccuracyMeters: s.gpsMinAccuracyMeters, riskReviewThreshold: s.riskReviewThreshold,
  });
  const save = useSave();
  const set = (k: keyof typeof f) => (v: number) => setF((x) => ({ ...x, [k]: v }));
  const dis = !d.canManage;
  return (
    <div className="stack">
      <Kv items={[['Empresa', d.company.name], ['Razón social', d.company.legalName], ['Rubro', d.company.industry], ['Plan', d.company.plan], ['Zona horaria', d.company.timezone]]} />
      <div className="grid-3">
        <NumField label="Tolerancia de llegada" hint="Después de esto, cuenta como tardanza" value={f.lateToleranceMinutes} onChange={set('lateToleranceMinutes')} disabled={dis} />
        <NumField label="Tolerancia de salida anticipada" value={f.earlyLeaveToleranceMin} onChange={set('earlyLeaveToleranceMin')} disabled={dis} />
        <NumField label="Margen para declarar ausencia" hint="Minutos desde el inicio del turno sin entrada" value={f.absenceGraceMinutes} onChange={set('absenceGraceMinutes')} disabled={dis} />
        <NumField label="Margen para fichaje incompleto" hint="Minutos después del fin del turno sin salida" value={f.incompleteGraceMinutes} onChange={set('incompleteGraceMinutes')} disabled={dis} />
        <NumField label="Horas extra desde" hint="Requieren aprobación" value={f.overtimeThresholdMinutes} onChange={set('overtimeThresholdMinutes')} disabled={dis} />
        <NumField label="Precisión GPS mínima" value={f.gpsMinAccuracyMeters} onChange={set('gpsMinAccuracyMeters')} disabled={dis} suffix="metros" />
        <NumField label="Riesgo que requiere revisión" hint="Puntaje de 0 a 100" value={f.riskReviewThreshold} onChange={set('riskReviewThreshold')} disabled={dis} suffix="puntos" />
      </div>
      {d.canManage && <div><button className="btn btn-primary" disabled={save.isPending} onClick={() => save.mutate(f)}>Guardar tolerancias</button></div>}
    </div>
  );
}

function Rules({ d }: { d: SettingsRes }) {
  const m = useAction((v: { id: string; body: Record<string, unknown> }) => api.patch(`/notification-rules/${v.id}`, v.body), { success: 'Regla actualizada' });
  const toggle = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  return (
    <div className="stack">
      <div className="callout info"><Info size={16} /><div>Las reglas deciden a quién se avisa y por qué canal. El sistema nunca aplica sanciones: solo informa para que una persona revise.</div></div>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Activa</th><th>Situación</th><th>Avisar a</th><th>Canales</th></tr></thead>
          <tbody>
            {d.rules.map((r) => (
              <tr key={r.id} style={r.active ? undefined : { opacity: 0.55 }}>
                <td><Switch checked={r.active} disabled={!d.canManage} onChange={(v) => m.mutate({ id: r.id, body: { active: v } })} label="Activa" /></td>
                <td><span className="strong">{r.description}</span><div className="xs muted">{incidentType[r.incidentType]}{r.minMinutes ? ` · más de ${r.minMinutes} min` : ''}</div></td>
                <td>
                  <div className="pills">
                    {['SUPERVISOR', 'RRHH', 'ADMIN'].map((role) => (
                      <button key={role} className={`pill ${r.notifyRoles.includes(role) ? 'on' : ''}`} disabled={!d.canManage} onClick={() => { const next = toggle(r.notifyRoles, role); if (next.length) m.mutate({ id: r.id, body: { notifyRoles: next } }); }}>
                        {role === 'SUPERVISOR' ? 'Supervisor' : role === 'RRHH' ? 'RRHH' : 'Admin'}
                      </button>
                    ))}
                  </div>
                </td>
                <td>
                  <div className="pills">
                    {['INTERNA', 'PUSH', 'EMAIL', 'WHATSAPP'].map((c) => (
                      <button key={c} className={`pill ${r.channels.includes(c) ? 'on' : ''}`} disabled={!d.canManage || c === 'INTERNA'} onClick={() => m.mutate({ id: r.id, body: { channels: toggle(r.channels, c) } })}>{channel[c]}</button>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PresenceCfg({ d }: { d: SettingsRes }) {
  const { data: meta } = useMeta();
  const [p, setP] = useState<Presence>(d.settings.presenceChecks);
  const save = useSave('Controles de presencia actualizados');
  const dis = !d.canManage;
  const set = <K extends keyof Presence>(k: K, v: Presence[K]) => setP((x) => ({ ...x, [k]: v }));
  const toggle = (arr: string[], v: string) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  return (
    <div className="stack">
      <div className="row" style={{ gap: 10 }}><Switch checked={p.enabled} disabled={dis} onChange={(v) => set('enabled', v)} label="Activar controles automáticos" /><strong>Controles automáticos durante el turno</strong></div>
      <div className="grid-3">
        <NumField label="Controles por turno" value={p.perShift} onChange={(v) => set('perShift', v)} disabled={dis} suffix="controles" />
        <NumField label="Tiempo para responder" value={p.responseMinutes} onChange={(v) => set('responseMinutes', v)} disabled={dis} />
        <NumField label="Reintentos" value={p.retries} onChange={(v) => set('retries', v)} disabled={dis} suffix="veces" />
        <NumField label="No antes de" hint="Minutos desde el inicio del turno" value={p.randomWindow.fromMinutesAfterStart} onChange={(v) => set('randomWindow', { ...p.randomWindow, fromMinutesAfterStart: v })} disabled={dis} />
        <NumField label="No después de" hint="Minutos antes del fin del turno" value={p.randomWindow.untilMinutesBeforeEnd} onChange={(v) => set('randomWindow', { ...p.randomWindow, untilMinutesBeforeEnd: v })} disabled={dis} />
        <Field label="Qué se pide">
          <Select value={p.mode} onChange={(v) => set('mode', v)} options={[{ value: 'SELFIE_Y_UBICACION', label: 'Selfie y ubicación' }, { value: 'SOLO_UBICACION', label: 'Solo ubicación' }, { value: 'CONFIRMACION', label: 'Solo confirmación' }]} />
        </Field>
      </div>
      <Field label="Sectores alcanzados" hint="Si no elegís ninguno, aplica a todos.">
        <div className="pills">
          {(meta?.sectors ?? []).map((s) => <button key={s.id} className={`pill ${p.sectorIds.includes(s.id) ? 'on' : ''}`} disabled={dis} onClick={() => set('sectorIds', toggle(p.sectorIds, s.id))}>{s.name}</button>)}
        </div>
      </Field>
      <Field label="Tipos de turno alcanzados" hint="Si no elegís ninguno, aplica a todos.">
        <div className="pills">
          {Object.entries(shiftType).map(([k, l]) => <button key={k} className={`pill ${p.shiftTypes.includes(k) ? 'on' : ''}`} disabled={dis} onClick={() => set('shiftTypes', toggle(p.shiftTypes, k))}>{l}</button>)}
        </div>
      </Field>
      {d.canManage && <div><button className="btn btn-primary" disabled={save.isPending} onClick={() => save.mutate({ presenceChecks: p })}>Guardar</button></div>}
    </div>
  );
}

function Channels({ d }: { d: SettingsRes }) {
  const save = useSave('Canal actualizado');
  const ints: Record<string, string> = { biometria: 'Verificación facial y prueba de vida', almacenamiento: 'Almacenamiento de evidencias', nomina: 'Liquidación de sueldos', integridadDispositivo: 'Integridad del dispositivo', api: 'API para otros sistemas' };
  return (
    <div className="stack">
      <div className="section-title"><h3>Canales de notificación</h3></div>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Canal</th><th>Habilitado</th><th>Proveedor</th><th>Estado</th></tr></thead>
          <tbody>
            {Object.entries(d.settings.channels).map(([k, c]) => (
              <tr key={k}>
                <td className="strong">{channel[k]}</td>
                <td><Switch checked={c.enabled} disabled={!d.canManage || k === 'INTERNA'} onChange={(v) => save.mutate({ channels: { [k]: { ...c, enabled: v } } })} label={channel[k]} /></td>
                <td className="small">{c.provider ?? <span className="muted">Sin configurar</span>}</td>
                <td>{c.configured ? <Badge tone="ok" dot>Funcionando</Badge> : <Badge tone="sim" title="No se envían mensajes reales">Simulado: no se envía nada</Badge>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="xs muted">Push, email y WhatsApp quedan registrados como “simulados” en cada notificación. Para enviarlos de verdad hay que conectar un proveedor (por ejemplo Firebase, un servicio SMTP o WhatsApp Business API).</p>
      <div className="section-title"><h3>Integraciones</h3></div>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Servicio</th><th>En esta demo</th><th>Previsto para producción</th></tr></thead>
          <tbody>
            {Object.entries(d.settings.integrations).map(([k, v]) => (
              <tr key={k}>
                <td className="strong">{ints[k] ?? k}</td>
                <td>{v.status === 'SIMULADO' ? <Badge tone="sim">Simulado</Badge> : v.status === 'ACTIVO' ? <Badge tone="ok">Activo</Badge> : <Badge tone="info">Preparado</Badge>}</td>
                <td className="small">{v.future}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Privacy({ d }: { d: SettingsRes }) {
  const s = d.settings;
  const [f, setF] = useState({ photoRetentionDays: s.photoRetentionDays, locationOnlyDuringShift: s.locationOnlyDuringShift, requireConsent: s.requireConsent });
  const save = useSave();
  const dis = !d.canManage;
  return (
    <div className="stack">
      <div className="callout info"><Info size={16} /><div>Las fotos de fichaje se guardan en almacenamiento privado, solo las ven usuarios con permiso y cada acceso queda registrado. La ubicación se toma únicamente al fichar y durante los controles del turno.</div></div>
      <NumField label="Conservar fotos de fichaje durante" value={f.photoRetentionDays} onChange={(v) => setF((x) => ({ ...x, photoRetentionDays: v }))} disabled={dis} suffix="días" />
      <label className="row" style={{ gap: 10 }}><Switch checked={f.locationOnlyDuringShift} disabled={dis} onChange={(v) => setF((x) => ({ ...x, locationOnlyDuringShift: v }))} label="Ubicación solo durante el turno" /> Tomar la ubicación solo durante el turno (nunca fuera del horario laboral)</label>
      <label className="row" style={{ gap: 10 }}><Switch checked={f.requireConsent} disabled={dis} onChange={(v) => setF((x) => ({ ...x, requireConsent: v }))} label="Exigir consentimiento" /> Exigir consentimiento informado antes de enrolar el rostro</label>
      {d.canManage && <div><button className="btn btn-primary" disabled={save.isPending} onClick={() => save.mutate(f)}>Guardar</button></div>}
    </div>
  );
}

function Users() {
  const { can } = useAuth();
  const { data, isLoading } = useQuery({
    queryKey: ['users'],
    queryFn: () => api.get<{ permissions: Record<string, string>; roles: { id: string; key: string; name: string; description: string | null; permissions: string[]; _count: { users: number } }[]; users: { id: string; name: string; email: string; active: boolean; lastLoginAt: string | null; role: { id: string; key: string; name: string }; sectors: string[]; position: string | null }[] }>('/users'),
  });
  const upUser = useAction((v: { id: string; body: Record<string, unknown> }) => api.patch(`/users/${v.id}`, v.body), { success: 'Usuario actualizado' });
  const upRole = useAction((v: { id: string; permissions: string[] }) => api.patch(`/roles/${v.id}`, { permissions: v.permissions }), { success: 'Permisos actualizados' });
  const [roleSel, setRoleSel] = useState('');
  if (isLoading || !data) return <Loading />;
  const manage = can('users.manage');
  const role = data.roles.find((r) => r.id === roleSel) ?? data.roles.find((r) => r.key === 'SUPERVISOR') ?? data.roles[0];
  return (
    <div className="stack">
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Usuario</th><th>Rol</th><th>Alcance</th><th>Último ingreso</th><th>Activo</th></tr></thead>
          <tbody>
            {data.users.map((u) => (
              <tr key={u.id}>
                <td><span className="strong">{u.name}</span><div className="xs muted">{u.email}</div></td>
                <td>{manage ? <Select label={`Rol de ${u.name}`} value={u.role.id} onChange={(v) => upUser.mutate({ id: u.id, body: { roleId: v } })} options={data.roles.map((r) => ({ value: r.id, label: r.name }))} /> : roleLabel[u.role.key] ?? u.role.name}</td>
                <td className="small">{u.role.key === 'SUPERVISOR' ? u.sectors.join(', ') || 'Sin sectores' : u.role.key === 'EMPLEADO' ? 'Solo sus datos' : 'Toda la organización'}</td>
                <td className="small">{u.lastLoginAt ? relative(u.lastLoginAt) : <span className="muted">Nunca</span>}</td>
                <td><Switch checked={u.active} disabled={!manage} onChange={(v) => upUser.mutate({ id: u.id, body: { active: v } })} label="Activo" /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div>
        <div className="section-title"><h3>Permisos por rol</h3><div className="spacer" /><Select label="Rol a editar" value={role.id} onChange={setRoleSel} options={data.roles.map((r) => ({ value: r.id, label: `${r.name} (${r._count.users})` }))} /></div>
        {role.description && <p className="small muted" style={{ marginBottom: 10 }}>{role.description}</p>}
        <div className="grid-2" style={{ gap: 6 }}>
          {Object.entries(data.permissions).map(([k, label]) => (
            <label key={k} className="check">
              <input type="checkbox" checked={role.permissions.includes(k)} disabled={!manage || role.key === 'ADMIN' || upRole.isPending} onChange={() => upRole.mutate({ id: role.id, permissions: role.permissions.includes(k) ? role.permissions.filter((p) => p !== k) : [...role.permissions, k] })} />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}
