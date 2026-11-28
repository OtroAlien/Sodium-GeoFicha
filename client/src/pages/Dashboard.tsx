import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import {
  AlertTriangle, ArrowRight, CalendarCheck2, CheckCircle2, Clock4, FileWarning, MapPinOff, RadioTower, UserCheck, UserX, Eye, Phone, Ban, UserRound,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useMeta, useScope } from '../lib/app';
import { relative, TZ } from '../lib/format';
import { incidentStatus, incidentType } from '../lib/labels';
import { Card, Empty, Loading, Person, Severity, SimBadge, StatusBadge } from '../components/ui';
import { useDrawers, IncidentActionModal } from '../components/GlobalDrawers';
import { LiveTable, type LiveRow } from '../components/LiveTable';
import { Kebab } from '../components/Kebab';

interface Counts {
  programados: number; presentes: number; ausentes: number; tarde: number; incompletos: number; fueraDeSede: number; sospechosos: number;
  controlesPendientes: number; controlesIncumplidos: number; licencia: number; retirados: number; noLlegaron: number; porComenzar: number; conIncidencias: number;
}
interface AttentionItem {
  id: string; number: number; type: string; severity: string; status: string; title: string; description: string; occurredAt: string; isSimulated: boolean;
  employee: { id: string; name: string; legajo: string; avatarColor: string; phone: string | null; email: string | null }; sector: string; site: string;
}
interface DashboardData {
  counts: Counts; openIncidents: number; urgentIncidents: number; attention: AttentionItem[]; attentionTotal: number;
  bySector: { id: string; name: string; programados: number; presentes: number; ausentes: number; tarde: number; alertas: number }[];
}

function greeting() {
  const h = DateTime.now().setZone(TZ).hour;
  return h < 12 ? 'Buen día' : h < 20 ? 'Buenas tardes' : 'Buenas noches';
}

type ActionKey = 'JUSTIFICAR' | 'RESOLVER' | 'CONTACTAR' | 'DESCARTAR' | 'APROBAR';

export function Dashboard() {
  const { session } = useAuth();
  const { siteId, sectorId } = useScope();
  const { data: meta } = useMeta();
  const nav = useNavigate();
  const { openIncident } = useDrawers();
  const [action, setAction] = useState<{ item: AttentionItem; action: ActionKey } | null>(null);
  const params = { siteId, sectorId };
  const { data, isLoading } = useQuery({ queryKey: ['dashboard', params], queryFn: () => api.get<DashboardData>('/dashboard', params), refetchInterval: 15_000 });
  const [liveFilter, setLiveFilter] = useState('CON_ALERTA');
  const live = useQuery({ queryKey: ['live', { ...params, estado: liveFilter, limit: 10 }], queryFn: () => api.get<{ rows: LiveRow[]; total: number }>('/attendance/live', { ...params, estado: liveFilter, limit: 10 }), refetchInterval: 15_000 });

  if (isLoading || !data) return <Loading />;
  const c = data.counts;
  const scopeName = sectorId ? meta?.sectors.find((s) => s.id === sectorId)?.name : siteId ? meta?.sites.find((s) => s.id === siteId)?.name : session?.user.sectorIds ? 'tus sectores' : 'toda la institución';
  const q = (estado: string) => `/asistencia?estado=${estado}`;
  const stat = (label: string, value: number, Icon: typeof UserCheck, tone: string, to: string, hint?: string) => (
    <Link to={to} className={`stat tone-${tone} ${value === 0 ? 'zero' : ''}`}>
      <span className="label">
        <span className="ico"><Icon size={15} /></span>
        {label}
      </span>
      <span className="value">{value}</span>
      {hint && <span className="hint">{hint}</span>}
    </Link>
  );
  const total = Math.max(c.programados, 1);
  const segments = [
    { k: 'Presentes', v: c.presentes, color: '#16a34a', to: q('PRESENTES') },
    { k: 'Se retiraron', v: c.retirados, color: '#94a3b8', to: q('SALIDA_REGISTRADA') },
    { k: 'Ausentes', v: c.ausentes, color: '#dc2626', to: q('AUSENTE') },
    { k: 'Fichaje incompleto', v: c.incompletos, color: '#f59e0b', to: q('INCOMPLETO') },
    { k: 'Todavía no llegaron', v: c.noLlegaron, color: '#fb923c', to: q('NO_LLEGO') },
    { k: 'En licencia', v: c.licencia, color: '#60a5fa', to: q('LICENCIA') },
    { k: 'Turno por comenzar', v: c.porComenzar, color: '#e2e8f0', to: q('POR_COMENZAR') },
  ];
  const needsAttention = data.attentionTotal;

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <h1>{greeting()}, {session?.user.name.split(' ')[0]}</h1>
          <p>
            Así está la jornada en {scopeName}.{' '}
            {needsAttention > 0 ? (
              <strong style={{ color: 'var(--danger)' }}>{needsAttention} {needsAttention === 1 ? 'situación requiere' : 'situaciones requieren'} atención.</strong>
            ) : (
              <strong style={{ color: 'var(--ok)' }}>No hay situaciones pendientes.</strong>
            )}
          </p>
        </div>
        <div className="row-wrap">
          <Link className="btn" to="/incidencias">Bandeja de incidencias</Link>
          <Link className="btn btn-primary" to="/asistencia">Asistencia en vivo <ArrowRight size={16} /></Link>
        </div>
      </div>

      <div className="stats">
        {stat('Programados hoy', c.programados, CalendarCheck2, 'info', '/asistencia', `${c.porComenzar} turnos por comenzar`)}
        {stat('Presentes ahora', c.presentes, UserCheck, 'ok', q('PRESENTES'), `${c.retirados} ya se retiraron`)}
        {stat('Ausentes', c.ausentes, UserX, c.ausentes ? 'danger' : 'neutral', q('AUSENTE'), c.noLlegaron ? `${c.noLlegaron} todavía no llegaron` : 'Sin registrar entrada')}
        {stat('Llegaron tarde', c.tarde, Clock4, c.tarde ? 'warn' : 'neutral', q('TARDE'), 'Fuera de la tolerancia')}
        {stat('Fichajes incompletos', c.incompletos, FileWarning, c.incompletos ? 'warn' : 'neutral', q('INCOMPLETO'), 'Entrada sin salida')}
        {stat('Con incidencias pendientes', c.conIncidencias, AlertTriangle, c.conIncidencias ? 'danger' : 'neutral', '/incidencias?filtro=pendientes', `${data.urgentIncidents} urgentes o altas`)}
        {stat('Fuera de sede', c.fueraDeSede, MapPinOff, c.fueraDeSede ? 'danger' : 'neutral', q('FUERA_DE_SEDE'), `${c.sospechosos} con fichaje sospechoso`)}
        {stat('Controles pendientes', c.controlesPendientes, RadioTower, 'info', '/controles?status=PENDIENTE', `${c.controlesIncumplidos} sin responder hoy`)}
      </div>

      <Card title="Estado de la jornada" actions={<span className="small muted">Se actualiza automáticamente</span>}>
        <div className="stack-sm">
          <p style={{ fontSize: 15 }}>
            <strong>{c.programados}</strong> empleados programados · <strong>{c.presentes}</strong> presentes · <strong style={{ color: c.ausentes ? 'var(--danger)' : undefined }}>{c.ausentes}</strong> ausentes ·{' '}
            <strong>{c.tarde}</strong> tardanzas · <strong>{c.incompletos}</strong> fichajes incompletos · <strong>{needsAttention}</strong> alertas para revisar · <strong>{c.controlesPendientes}</strong> controles pendientes
          </p>
          <div className="bar" role="img" aria-label="Distribución de la jornada">
            {segments.filter((s) => s.v > 0).map((s) => (
              <div key={s.k} title={`${s.k}: ${s.v}`} style={{ width: `${(s.v / total) * 100}%`, background: s.color, cursor: 'pointer' }} onClick={() => nav(s.to)} />
            ))}
          </div>
          <div className="legend">
            {segments.map((s) => (
              <Link key={s.k} to={s.to} style={{ color: 'inherit' }}>
                <span><i style={{ background: s.color }} />{s.k} <strong>{s.v}</strong></span>
              </Link>
            ))}
          </div>
        </div>
      </Card>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.65fr) minmax(300px, 1fr)', gap: 20 }} className="dash-grid">
        <Card
          title="Requieren atención"
          icon={<AlertTriangle size={18} color="var(--danger)" />}
          pad={false}
          actions={<Link className="btn btn-sm btn-ghost" to="/incidencias?filtro=pendientes">Ver todas ({data.attentionTotal}) <ArrowRight size={14} /></Link>}
        >
          {data.attention.length === 0 ? (
            <Empty title="Todo en orden" text="No hay incidencias pendientes." icon={<CheckCircle2 size={28} color="var(--ok)" />} />
          ) : (
            <div className="alert-list">
              {data.attention.map((a) => {
                const ctx: { key: ActionKey; label: string } =
                  a.type === 'AUSENCIA' || a.type === 'TARDANZA' || a.type === 'CONTROL_NO_RESPONDIDO' || a.type === 'SALIDA_ANTICIPADA'
                    ? { key: 'JUSTIFICAR', label: 'Justificar' }
                    : a.type === 'HORAS_EXTRA'
                      ? { key: 'APROBAR', label: 'Aprobar' }
                      : { key: 'RESOLVER', label: 'Resolver' };
                return (
                  <div className="alert-item" key={a.id}>
                    <span className={`stripe ${a.severity}`} />
                    <div style={{ minWidth: 0, cursor: 'pointer' }} onClick={() => openIncident(a.id)}>
                      <div className="row-wrap" style={{ gap: 8 }}>
                        <Severity value={a.severity} />
                        <span className="title">{a.sector}: {incidentType[a.type].toLowerCase()}</span>
                        {a.isSimulated && <SimBadge />}
                      </div>
                      <div className="row-wrap" style={{ marginTop: 6, gap: 10 }}>
                        <Person id={a.employee.id} name={a.employee.name} color={a.employee.avatarColor} size="sm" />
                        <span className="small muted">{relative(a.occurredAt)}</span>
                        <StatusBadge map={incidentStatus} value={a.status} dot={false} />
                      </div>
                      <div className="desc">{a.description}</div>
                    </div>
                    <div className="alert-actions">
                      <button className="btn btn-sm btn-primary" onClick={() => openIncident(a.id)}><Eye size={14} /> Revisar</button>
                      <button className="btn btn-sm" onClick={() => setAction({ item: a, action: ctx.key })}>{ctx.label}</button>
                      <Kebab
                        items={[
                          { label: 'Ver empleado', icon: <UserRound size={15} />, onClick: () => nav(`/empleados/${a.employee.id}`) },
                          { label: 'Contactar', icon: <Phone size={15} />, onClick: () => setAction({ item: a, action: 'CONTACTAR' }) },
                          { label: 'Marcar como resuelta', icon: <CheckCircle2 size={15} />, onClick: () => setAction({ item: a, action: 'RESOLVER' }) },
                          ...(session?.user.role !== 'SUPERVISOR' ? [{ label: 'Descartar con motivo', icon: <Ban size={15} />, onClick: () => setAction({ item: a, action: 'DESCARTAR' as ActionKey }), danger: true }] : []),
                        ]}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card title="Por sector" pad={false} actions={<span className="xs muted">presentes / programados</span>}>
          <div className="table-wrap">
            <table className="table">
              <tbody>
                {data.bySector.slice(0, 12).map((s) => (
                  <tr key={s.id} className="clickable" onClick={() => nav(`/asistencia?sectorId=${s.id}`)}>
                    <td>
                      <div className="small strong">{s.name}</div>
                      <div className="mini-bar" style={{ marginTop: 5 }}><div style={{ width: `${(s.presentes / Math.max(1, s.programados)) * 100}%` }} /></div>
                    </td>
                    <td className="mono small nowrap" style={{ textAlign: 'right' }}>{s.presentes} / {s.programados}</td>
                    <td style={{ textAlign: 'right', width: 1 }} className="nowrap">
                      {s.ausentes > 0 && <span className="badge danger" style={{ marginRight: 4 }}>{s.ausentes} aus.</span>}
                      {s.alertas > 0 ? <span className="badge warn">{s.alertas} alerta{s.alertas > 1 ? 's' : ''}</span> : <span className="badge ok">OK</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <Card
        title="Asistencia en tiempo real"
        pad={false}
        actions={
          <div className="row-wrap">
            <div className="pills">
              {[
                ['CON_ALERTA', 'Con alerta'],
                ['PRESENTES', 'Presentes'],
                ['AUSENTE', 'Ausentes'],
                ['TARDE', 'Tarde'],
                ['', 'Todos'],
              ].map(([k, l]) => (
                <button key={k} className={`pill ${liveFilter === k ? 'on' : ''}`} onClick={() => setLiveFilter(k)}>{l}</button>
              ))}
            </div>
            <Link className="btn btn-sm btn-ghost" to={`/asistencia${liveFilter ? `?estado=${liveFilter}` : ''}`}>Ver todo ({live.data?.total ?? 0}) <ArrowRight size={14} /></Link>
          </div>
        }
      >
        {live.isLoading ? <Loading /> : <LiveTable rows={live.data?.rows ?? []} compact />}
      </Card>

      {action && (
        <IncidentActionModal
          incident={{ id: action.item.id, code: `INC-${String(action.item.number).padStart(4, '0')}`, title: action.item.title, employee: action.item.employee }}
          action={action.action}
          onClose={() => setAction(null)}
        />
      )}
    </div>
  );
}
