import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import {
  AlertTriangle, ArrowRight, CheckCircle2, Clock4, ShieldAlert, UserCheck, UserX, Eye, Phone, Ban, UserRound,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useMeta, useScope } from '../lib/app';
import { dateTime, relative, TZ } from '../lib/format';
import { incidentStatus, incidentType } from '../lib/labels';
import { Card, Empty, Loading, Person, Severity, SimBadge, StatusBadge, rowLink } from '../components/ui';
import { useDrawers, IncidentActionModal } from '../components/GlobalDrawers';
import { Kebab } from '../components/Kebab';

interface Counts {
  programados: number; presentes: number; ausentes: number; ausentesJustificadas: number; ausentesSinJustificar: number; tarde: number; incompletos: number; incompletosHoy: number; incompletosAnteriores: number;
  fueraDeSede: number; sospechosos: number; controlesPendientes: number; controlesIncumplidos: number; licencia: number; retirados: number; noLlegaron: number; porComenzar: number; conIncidencias: number;
}
interface AttentionItem {
  id: string; number: number; type: string; severity: string; status: string; title: string; description: string; occurredAt: string; isSimulated: boolean; assignedToId: string | null;
  employee: { id: string; name: string; legajo: string; avatarColor: string; phone: string | null; email: string | null }; sector: string; site: string;
}
interface DashboardData {
  outage: { from: string; to: string } | null;
  counts: Counts; openIncidents: number; urgentIncidents: number; attention: AttentionItem[]; attentionTotal: number; mine: number; reviewClocks: number; pendingRequests: number; suspicious: number;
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
  const [onlyMine, setOnlyMine] = useState(false);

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
  const pendingTotal = data.attentionTotal + data.reviewClocks + data.pendingRequests;
  const items = onlyMine ? data.attention.filter((a) => a.assignedToId === session?.user.id) : data.attention;
  const atRisk = data.bySector.filter((s) => s.ausentes > 0 || s.alertas > 0).slice(0, 6);
  const toReview = data.reviewClocks;
  const more: [string, number, string][] = [
    [c.incompletosAnteriores ? `Fichajes incompletos (${c.incompletosAnteriores} de días anteriores)` : 'Fichajes incompletos', c.incompletos, '/incidencias?filtro=pendientes&type=FICHAJE_INCOMPLETO'],
    ['Fuera de sede', c.fueraDeSede, q('FUERA_DE_SEDE')],
    ['Controles sin responder', c.controlesIncumplidos, '/controles?status=NO_RESPONDIDO'],
    ['Todavía no llegaron', c.noLlegaron, q('NO_LLEGO')],
    ['En licencia', c.licencia, q('LICENCIA')],
  ];

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <h1>{greeting()}, {session?.user.name.split(' ')[0]}</h1>
          <p>
            {pendingTotal > 0 ? (
              <>
                <strong style={{ color: 'var(--text)' }}>Tenés {pendingTotal} {pendingTotal === 1 ? 'pendiente' : 'pendientes'}</strong> en {scopeName}: {data.attentionTotal} {data.attentionTotal === 1 ? 'incidencia' : 'incidencias'}
                {data.urgentIncidents > 0 && <> (<strong style={{ color: 'var(--danger)' }}>{data.urgentIncidents} urgentes o altas</strong>)</>}, {toReview} {toReview === 1 ? 'fichaje' : 'fichajes'} a revisar y {data.pendingRequests} {data.pendingRequests === 1 ? 'solicitud' : 'solicitudes'}.
                {data.mine > 0 && <> {data.mine} {data.mine === 1 ? 'está asignada' : 'están asignadas'} a vos.</>}
              </>
            ) : (
              <strong style={{ color: 'var(--ok)' }}>No hay nada pendiente en {scopeName}.</strong>
            )}
          </p>
        </div>
        <div className="row-wrap">
          <Link className="btn btn-primary" to="/incidencias?filtro=pendientes">Ir a incidencias <ArrowRight size={16} /></Link>
        </div>
      </div>

      {data.outage && (
        <div className="callout warn">
          <AlertTriangle size={18} />
          <div>
            <strong>El sistema estuvo sin servicio</strong> del {dateTime(data.outage.from)} al {dateTime(data.outage.to)}. Mientras tanto nadie pudo fichar, así que las ausencias y fichajes incompletos de ese período <strong>no se generaron automáticamente</strong>. Revisalos en <Link to="/asistencia">Asistencia</Link> antes de tomar decisiones.
          </div>
        </div>
      )}

      <div className="stats stats-4">
        {stat('Presentes ahora', c.presentes, UserCheck, 'ok', q('PRESENTES'), `de ${c.programados} programados hoy`)}
        {stat('Ausentes', c.ausentes, UserX, c.ausentesSinJustificar ? 'danger' : 'neutral', q('AUSENTE'), c.ausentes ? `${c.ausentesSinJustificar} sin justificar · ${c.ausentesJustificadas} justificadas` : 'Nadie faltó')}
        {stat('Llegaron tarde', c.tarde, Clock4, c.tarde ? 'warn' : 'neutral', q('TARDE'), 'Más allá de la tolerancia')}
        {stat('Fichajes a revisar', toReview, ShieldAlert, toReview ? 'danger' : 'neutral', '/fichajes?vista=revisar', data.suspicious ? `${data.suspicious} con identidad o ubicación sospechosa` : 'Identidad, ubicación o datos dudosos')}
      </div>
      <div className="more-stats small">
        {more.map(([l, v, to]) => (
          <Link key={l} to={to} className={v ? '' : 'zero'}>{l} <strong>{v}</strong></Link>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.65fr) minmax(280px, 1fr)', gap: 20, alignItems: 'start' }} className="dash-grid">
        <Card
          title="Pendientes más urgentes"
          icon={<AlertTriangle size={18} color="var(--danger)" />}
          pad={false}
          actions={
            <div className="row-wrap">
              <div className="pills" role="group" aria-label="Filtrar pendientes">
                <button className={`pill ${!onlyMine ? 'on' : ''}`} aria-pressed={!onlyMine} onClick={() => setOnlyMine(false)}>Todos</button>
                <button className={`pill ${onlyMine ? 'on' : ''}`} aria-pressed={onlyMine} onClick={() => setOnlyMine(true)}>Asignados a mí <span className="n">{data.mine}</span></button>
              </div>
              <Link className="btn btn-sm btn-ghost" to={onlyMine ? '/incidencias?filtro=mias' : '/incidencias?filtro=pendientes'}>Ver todas ({onlyMine ? data.mine : data.attentionTotal}) <ArrowRight size={14} /></Link>
            </div>
          }
        >
          {items.length === 0 ? (
            <Empty title={onlyMine ? 'No tenés casos asignados' : 'Todo en orden'} text={onlyMine ? 'Al tomar una incidencia, aparece acá.' : 'No hay incidencias pendientes.'} icon={<CheckCircle2 size={28} color="var(--ok)" />} />
          ) : (
            <div className="alert-list">
              {items.slice(0, 8).map((a) => {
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

        <Card title="Cobertura en riesgo" pad={false} actions={<Link className="btn btn-sm btn-ghost" to="/asistencia">Ver asistencia <ArrowRight size={14} /></Link>}>
          {atRisk.length === 0 ? (
            <Empty title="Todos los sectores cubiertos" text="No hay ausencias ni alertas abiertas." icon={<CheckCircle2 size={28} color="var(--ok)" />} />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <caption className="sr-only">Sectores con ausencias o alertas: presentes sobre programados</caption>
                <tbody>
                  {atRisk.map((s) => (
                    <tr key={s.id} className="clickable" {...rowLink(() => nav(`/asistencia?sectorId=${s.id}`), `Ver asistencia de ${s.name}`)}>
                      <td>
                        <div className="small strong">{s.name}</div>
                        <div className="xs muted">{s.presentes} de {s.programados} presentes</div>
                      </td>
                      <td style={{ textAlign: 'right', width: 1 }} className="nowrap">
                        {s.ausentes > 0 && <span className="badge danger" style={{ marginRight: 4 }}>{s.ausentes} {s.ausentes === 1 ? 'ausente' : 'ausentes'}</span>}
                        {s.alertas > 0 && <span className="badge warn">{s.alertas} {s.alertas === 1 ? 'alerta' : 'alertas'}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="card-foot xs muted">Se muestran solo los sectores con faltantes o alertas.</div>
        </Card>
      </div>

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
