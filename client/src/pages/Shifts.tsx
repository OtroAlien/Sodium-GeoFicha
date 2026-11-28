import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { ChevronLeft, ChevronRight, Pencil, Plus, UserPlus } from 'lucide-react';
import { api } from '../lib/api';
import { useAction, useMeta, useScope } from '../lib/app';
import { useAuth } from '../lib/auth';
import { isoDate, minutes, time, TZ } from '../lib/format';
import { attendanceStatus, shiftType } from '../lib/labels';
import { Badge, Card, Empty, Field, Loading, Modal, PageHead, Person, Select, StatusBadge, Tabs } from '../components/ui';

interface ShiftTpl {
  id: string; name: string; code: string; type: string; startTime: string; durationMinutes: number; breakMinutes: number; toleranceInMinutes: number; toleranceOutMinutes: number;
  overtimeAfterMinutes: number; weekdays: number[]; color: string; active: boolean; notes: string | null; _count: { employees: number };
}
interface Asg {
  id: string; date: string; startAt: string; endAt: string; status: string; notes: string | null;
  employee: { id: string; name: string; legajo: string; avatarColor: string; position: string } | null;
  replaces: { id: string; name: string } | null;
  shift: { id: string; name: string; code: string; type: string; color: string };
  sector: { id: string; name: string };
  attendanceStatus: string | null; lateMinutes: number;
}
type View = 'semana' | 'dia' | 'mes' | 'plantillas';
const WD = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

export function Shifts() {
  const { data: meta } = useMeta();
  const scope = useScope();
  const { can, session } = useAuth();
  const narrow = useNarrow();
  const [view, setView] = useState<View>('semana');
  const [anchor, setAnchor] = useState<DateTime>(DateTime.now().setZone(TZ).startOf('day'));
  const sectors = (meta?.sectors ?? []).filter((s) => !scope.siteId || s.siteId === scope.siteId);
  // Abre en el último sector elegido; si no hay, en el sector propio (supervisores) o el primero del sitio principal.
  const [sectorId, setSectorIdRaw] = useState(() => scope.sectorId || readLocal('gf.turnos.sector'));
  const setSectorId = (v: string) => { setSectorIdRaw(v); writeLocal('gf.turnos.sector', v); };
  const mainSite = meta?.sites.slice().sort((a, b) => sectors.filter((x) => x.siteId === b.id).length - sectors.filter((x) => x.siteId === a.id).length)[0];
  const fallback = sectors.find((s) => session?.user.sectorIds?.includes(s.id)) ?? sectors.find((s) => s.siteId === mainSite?.id) ?? sectors[0];
  const effSector = (sectors.some((s) => s.id === sectorId) ? sectorId : '') || fallback?.id || '';
  const [pickDay, setPickDay] = useState<string | null>(null);
  const [covering, setCovering] = useState<Asg | null>(null);

  const range = useMemo(() => {
    if (view === 'dia') return { from: anchor, to: anchor };
    if (view === 'mes') {
      const s = anchor.startOf('month').startOf('week');
      return { from: s, to: anchor.endOf('month').endOf('week').startOf('day') };
    }
    const s = anchor.startOf('week');
    return { from: s, to: s.plus({ days: 6 }) };
  }, [view, anchor]);

  const params = { from: isoDate(range.from), to: isoDate(range.to), sectorId: view === 'mes' ? sectorId : effSector, siteId: scope.siteId };
  const sched = useQuery({
    queryKey: ['schedule', params],
    queryFn: () => api.get<{ rows: Asg[]; holidays: { date: string; name: string }[] }>('/schedule', params),
    enabled: view !== 'plantillas' && !!meta,
  });
  const step = (n: number) => setAnchor((a) => (view === 'dia' ? a.plus({ days: n }) : view === 'mes' ? a.plus({ months: n }) : a.plus({ weeks: n })));
  const today = isoDate(DateTime.now().setZone(TZ));
  const holiday = (d: string) => sched.data?.holidays.find((h) => h.date.slice(0, 10) === d);
  const rows = sched.data?.rows ?? [];
  const uncovered = rows.filter((r) => !r.employee || r.status === 'SIN_CUBRIR');

  const title =
    view === 'dia' ? anchor.setLocale('es').toFormat("cccc d 'de' LLLL") : view === 'mes' ? anchor.setLocale('es').toFormat('LLLL yyyy') : `${range.from.setLocale('es').toFormat('d LLL')} al ${range.to.setLocale('es').toFormat('d LLL yyyy')}`;

  return (
    <div>
      <PageHead title="Turnos" subtitle="Planificación por sector: rotativos, guardias de 12 y 24 h, fines de semana y feriados." />
      <Card pad={false}>
        <div style={{ padding: '0 12px' }}>
          <Tabs<View> value={view} onChange={setView} tabs={[{ key: 'semana', label: 'Semana' }, { key: 'dia', label: 'Día' }, { key: 'mes', label: 'Mes' }, { key: 'plantillas', label: 'Plantillas de turno' }]} />
        </div>
        {view === 'plantillas' ? (
          <Templates canEdit={can('shifts.manage')} />
        ) : (
          <>
            <div className="filters" style={{ padding: 12, borderBottom: '1px solid var(--border)' }}>
              <div className="btn-group">
                <button className="btn btn-sm btn-icon" aria-label="Anterior" onClick={() => step(-1)}><ChevronLeft size={16} /></button>
                <button className="btn btn-sm" onClick={() => setAnchor(DateTime.now().setZone(TZ).startOf('day'))}>Hoy</button>
                <button className="btn btn-sm btn-icon" aria-label="Siguiente" onClick={() => step(1)}><ChevronRight size={16} /></button>
              </div>
              <strong>{title.charAt(0).toUpperCase() + title.slice(1)}</strong>
              <div className="spacer" />
              <Select label="Sector" value={view === 'mes' ? sectorId : effSector} onChange={setSectorId} placeholder={view === 'mes' ? 'Todos los sectores' : undefined} options={sectors.map((s) => ({ value: s.id, label: s.name }))} />
            </div>
            {uncovered.length > 0 && (
              <div style={{ padding: '12px 12px 0' }}>
                <div className="callout danger">
                  <div>
                    <strong>{uncovered.length} turno{uncovered.length > 1 ? 's' : ''} sin cubrir</strong> en este período.
                    {can('shifts.manage') && ' Hacé clic en el turno marcado para asignar un reemplazo.'}
                  </div>
                </div>
              </div>
            )}
            <div style={{ padding: 12 }}>
              {sched.isLoading ? <Loading /> : view === 'semana' && narrow ? (
                <MobileWeek rows={rows} from={range.from} today={today} day={pickDay} onDay={setPickDay} holiday={holiday} onCover={can('shifts.manage') ? setCovering : undefined} />
              ) : view === 'semana' ? (
                <WeekGrid rows={rows} from={range.from} today={today} holiday={holiday} onCover={can('shifts.manage') ? setCovering : undefined} />
              ) : view === 'dia' ? (
                <DayList rows={rows} onCover={can('shifts.manage') ? setCovering : undefined} />
              ) : (
                <MonthGrid rows={rows} from={range.from} to={range.to} month={anchor.month} today={today} holiday={holiday} onPick={(d) => { setAnchor(d); setView('dia'); }} />
              )}
            </div>
            <details className="legend-box">
              <summary>Referencias de colores ({(meta?.shifts ?? []).length} tipos de turno)</summary>
              <div className="legend" style={{ paddingTop: 8 }}>
                {(meta?.shifts ?? []).map((s) => <span key={s.id}><i style={{ background: s.color }} />{s.name}</span>)}
                <span><i style={{ background: '#fef2f2', border: '1px dashed #fca5a5' }} />Sin cubrir</span>
              </div>
            </details>
          </>
        )}
      </Card>
      {covering && <CoverModal a={covering} onClose={() => setCovering(null)} />}
    </div>
  );
}

function readLocal(k: string) { try { return localStorage.getItem(k) ?? ''; } catch { return ''; } }
function writeLocal(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } }

function useNarrow(px = 720) {
  const q = `(max-width: ${px}px)`;
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const h = () => setM(mq.matches);
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, [q]);
  return m;
}

/** En el celular la semana se ve de a un día, con selector de día y los huecos sin cubrir primero. */
function MobileWeek({ rows, from, today, day, onDay, holiday, onCover }: { rows: Asg[]; from: DateTime; today: string; day: string | null; onDay: (d: string) => void; holiday: (d: string) => { name: string } | undefined; onCover?: (a: Asg) => void }) {
  const days = Array.from({ length: 7 }, (_, i) => from.plus({ days: i }));
  const iso = (d: DateTime) => d.toFormat('yyyy-MM-dd');
  const sel = day && days.some((d) => iso(d) === day) ? day : days.some((d) => iso(d) === today) ? today : iso(days[0]);
  const list = rows.filter((r) => workDayOf(r) === sel).sort((a, b) => Number(!a.employee || a.status === 'SIN_CUBRIR') > Number(!b.employee || b.status === 'SIN_CUBRIR') ? -1 : a.startAt.localeCompare(b.startAt));
  const h = holiday(sel);
  return (
    <div className="stack-sm">
      <div className="day-picker" role="tablist" aria-label="Día de la semana">
        {days.map((d, i) => {
          const k = iso(d);
          const unc = rows.some((r) => workDayOf(r) === k && (!r.employee || r.status === 'SIN_CUBRIR'));
          return (
            <button key={k} role="tab" aria-selected={k === sel} className={k === sel ? 'on' : ''} onClick={() => onDay(k)}>
              <span>{WD[i]}</span>
              <strong>{d.day}</strong>
              {unc && <span style={{ color: 'var(--danger)', fontSize: 10 }}>● hueco</span>}
            </button>
          );
        })}
      </div>
      {h && <div className="callout info small"><div>Feriado: {h.name}</div></div>}
      <DayList rows={list} onCover={onCover} />
    </div>
  );
}

function workDayOf(a: Asg) {
  return DateTime.fromISO(a.startAt).setZone(TZ).toFormat('yyyy-MM-dd');
}

function ShiftChip({ a, onCover }: { a: Asg; onCover?: (a: Asg) => void }) {
  const unc = !a.employee || a.status === 'SIN_CUBRIR';
  const absent = a.attendanceStatus === 'AUSENTE';
  const label = `${a.shift.code} ${time(a.startAt)}–${time(a.endAt)}`;
  return (
    <span
      className={`chip ${unc ? 'uncovered' : ''} ${absent ? 'absent' : ''}`}
      style={unc ? { cursor: onCover ? 'pointer' : undefined } : { background: a.shift.color + '1f', color: a.shift.color, cursor: onCover && absent ? 'pointer' : undefined }}
      title={`${a.shift.name} · ${label}${a.replaces ? ` · reemplaza a ${a.replaces.name}` : ''}${a.attendanceStatus ? ` · ${attendanceStatus[a.attendanceStatus]?.label}` : ''}`}
      onClick={() => (unc || absent) && onCover?.(a)}
    >
      {unc ? `Sin cubrir · ${label}` : label}
      {a.status === 'REEMPLAZO' && ' ↺'}
    </span>
  );
}

function WeekGrid({ rows, from, today, holiday, onCover }: { rows: Asg[]; from: DateTime; today: string; holiday: (d: string) => { name: string } | undefined; onCover?: (a: Asg) => void }) {
  const days = Array.from({ length: 7 }, (_, i) => from.plus({ days: i }));
  const byEmp = new Map<string, { emp: Asg['employee']; cells: Map<string, Asg[]> }>();
  const unc: Map<string, Asg[]> = new Map();
  rows.forEach((r) => {
    const d = r.date.slice(0, 10);
    if (!r.employee || r.status === 'SIN_CUBRIR') {
      unc.set(d, [...(unc.get(d) ?? []), r]);
      return;
    }
    const e = byEmp.get(r.employee.id) ?? { emp: r.employee, cells: new Map() };
    e.cells.set(d, [...(e.cells.get(d) ?? []), r]);
    byEmp.set(r.employee.id, e);
  });
  const list = [...byEmp.values()].sort((a, b) => a.emp!.name.localeCompare(b.emp!.name));
  if (!rows.length) return <Empty title="No hay turnos en esta semana para el sector" />;
  return (
    <div className="table-wrap">
      <div className="cal" style={{ gridTemplateColumns: `220px repeat(7, minmax(110px, 1fr))`, minWidth: 990 }}>
        <div className="h">Empleado</div>
        {days.map((d) => {
          const iso = isoDate(d);
          const h = holiday(iso);
          return (
            <div key={iso} className={`h ${iso === today ? 'today' : ''} ${h ? 'holiday' : ''}`} title={h?.name}>
              {WD[d.weekday - 1]} {d.toFormat('dd/MM')}
              {h && <div className="xs">Feriado</div>}
            </div>
          );
        })}
        {unc.size > 0 && (
          <>
            <div className="emp" style={{ color: 'var(--danger)', fontWeight: 600 }}>Turnos sin cubrir</div>
            {days.map((d) => (
              <div key={isoDate(d)} className={`cell ${isoDate(d) === today ? 'today' : ''}`}>
                {(unc.get(isoDate(d)) ?? []).map((a) => <ShiftChip key={a.id} a={a} onCover={onCover} />)}
              </div>
            ))}
          </>
        )}
        {list.map(({ emp, cells }) => (
          <div key={emp!.id} style={{ display: 'contents' }}>
            <div className="emp"><Person id={emp!.id} name={emp!.name} color={emp!.avatarColor} meta={emp!.position} size="sm" /></div>
            {days.map((d) => (
              <div key={isoDate(d)} className={`cell ${isoDate(d) === today ? 'today' : ''}`}>
                {(cells.get(isoDate(d)) ?? []).map((a) => <ShiftChip key={a.id} a={a} onCover={onCover} />)}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function DayList({ rows, onCover }: { rows: Asg[]; onCover?: (a: Asg) => void }) {
  if (!rows.length) return <Empty title="No hay turnos este día para el sector" />;
  return (
    <div className="table-wrap">
      <table className="table stack">
        <thead><tr><th>Horario</th><th>Turno</th><th>Empleado</th><th>Asistencia</th><th>Notas</th><th className="actions" /></tr></thead>
        <tbody>
          {rows.map((a) => {
            const unc = !a.employee || a.status === 'SIN_CUBRIR';
            return (
              <tr key={a.id} className={unc ? 'row-urgent' : ''}>
                <td className="nowrap">{time(a.startAt)} – {time(a.endAt)}</td>
                <td><span className="chip" style={{ background: a.shift.color + '1f', color: a.shift.color, display: 'inline-block', margin: 0 }}>{a.shift.name}</span></td>
                <td className="primary first">
                  {a.employee ? <Person id={a.employee.id} name={a.employee.name} color={a.employee.avatarColor} meta={a.replaces ? `Reemplaza a ${a.replaces.name}` : a.employee.position} /> : <Badge tone="danger">Sin cubrir</Badge>}
                </td>
                <td>{a.attendanceStatus ? <StatusBadge map={attendanceStatus} value={a.attendanceStatus} /> : '—'}</td>
                <td className={`small muted ${a.notes ? '' : 'opt'}`}>{a.notes ?? ''}</td>
                <td className="actions end">
                  {onCover && (unc || a.attendanceStatus === 'AUSENTE') && <button className="btn btn-sm btn-primary" onClick={() => onCover(a)}><UserPlus size={14} /> {unc ? 'Cubrir' : 'Reemplazar'}</button>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function MonthGrid({ rows, from, to, month, today, holiday, onPick }: { rows: Asg[]; from: DateTime; to: DateTime; month: number; today: string; holiday: (d: string) => { name: string } | undefined; onPick: (d: DateTime) => void }) {
  const days: DateTime[] = [];
  for (let d = from; d <= to; d = d.plus({ days: 1 })) days.push(d);
  const by = new Map<string, Asg[]>();
  rows.forEach((r) => by.set(r.date.slice(0, 10), [...(by.get(r.date.slice(0, 10)) ?? []), r]));
  return (
    <div>
      <div className="month" style={{ marginBottom: 6 }}>{WD.map((w) => <div key={w} className="xs muted strong" style={{ paddingLeft: 4 }}>{w}</div>)}</div>
      <div className="month">
        {days.map((d) => {
          const iso = isoDate(d);
          const list = by.get(iso) ?? [];
          const unc = list.filter((a) => !a.employee || a.status === 'SIN_CUBRIR').length;
          const abs = list.filter((a) => a.attendanceStatus === 'AUSENTE').length;
          const counts = new Map<string, { n: number; color: string }>();
          list.forEach((a) => counts.set(a.shift.code, { n: (counts.get(a.shift.code)?.n ?? 0) + 1, color: a.shift.color }));
          const h = holiday(iso);
          return (
            <button key={iso} className={`d ${d.month !== month ? 'out' : ''} ${iso === today ? 'today' : ''}`} style={{ textAlign: 'left', cursor: 'pointer' }} onClick={() => onPick(d)}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <strong style={h ? { color: 'var(--danger)' } : undefined}>{d.day}</strong>
                <span className="xs muted">{list.length || ''}</span>
              </div>
              {h && <div className="xs" style={{ color: 'var(--danger)' }}>{h.name}</div>}
              <div style={{ marginTop: 4, display: 'flex', flexWrap: 'wrap', gap: 3 }}>
                {[...counts.entries()].slice(0, 6).map(([code, v]) => (
                  <span key={code} className="xs" style={{ background: v.color + '1f', color: v.color, borderRadius: 4, padding: '0 4px', fontWeight: 600 }}>{code} {v.n}</span>
                ))}
              </div>
              {unc > 0 && <div className="xs" style={{ color: 'var(--danger)', marginTop: 3 }}>{unc} sin cubrir</div>}
              {abs > 0 && <div className="xs" style={{ color: 'var(--danger)' }}>{abs} ausente{abs > 1 ? 's' : ''}</div>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function CoverModal({ a, onClose }: { a: Asg; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [emp, setEmp] = useState('');
  const [reason, setReason] = useState(a.employee ? `Reemplazo por ausencia de ${a.employee.name}` : 'Cobertura de turno sin cubrir');
  const cands = useQuery({ queryKey: ['employees', 'cover', a.sector.id, q], queryFn: () => api.get<{ rows: { id: string; name: string; legajo: string; position: string; sector: string; todayStatus: string | null }[] }>('/employees', { q, status: 'ACTIVO', ...(q ? {} : { sectorId: a.sector.id }) }) });
  const m = useAction(() => api.post(`/schedule/${a.id}/cover`, { employeeId: emp, reason }), { success: 'Turno cubierto. Quedó registrado en la auditoría.', onDone: onClose });
  return (
    <Modal
      title={a.employee ? 'Asignar reemplazo' : 'Cubrir turno'}
      subtitle={`${a.shift.name} · ${a.sector.name} · ${DateTime.fromISO(a.startAt).setZone(TZ).setLocale('es').toFormat("ccc dd/MM HH:mm")} a ${time(a.endAt)}`}
      onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={!emp || reason.length < 3 || m.isPending} onClick={() => m.mutate(undefined)}>Confirmar</button></>}
    >
      <Field label="Buscar reemplazo" hint="Se muestran primero las personas del mismo sector. El sistema verifica que no tengan otro turno superpuesto.">
        <input className="input" aria-label="Buscar empleado" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre o legajo (vacío = mismo sector)" />
        <select className="select" aria-label="Empleado" size={6} value={emp} onChange={(e) => setEmp(e.target.value)} style={{ height: 'auto' }}>
          {(cands.data?.rows ?? []).filter((r) => r.id !== a.employee?.id).slice(0, 40).map((r) => (
            <option key={r.id} value={r.id}>{r.name} · {r.position} · {r.sector}{r.todayStatus ? ` · hoy: ${attendanceStatus[r.todayStatus]?.label}` : ''}</option>
          ))}
        </select>
      </Field>
      <Field label="Motivo"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </Modal>
  );
}

function Templates({ canEdit }: { canEdit: boolean }) {
  const { data, isLoading } = useQuery({ queryKey: ['shifts'], queryFn: () => api.get<{ shifts: ShiftTpl[]; patterns: { id: string; name: string; description: string | null; sequence: string[] }[] }>('/shifts') });
  const [editing, setEditing] = useState<ShiftTpl | 'new' | null>(null);
  if (isLoading || !data) return <Loading />;
  return (
    <div className="card-body stack">
      {canEdit && <div><button className="btn btn-primary" onClick={() => setEditing('new')}><Plus size={16} /> Nueva plantilla</button></div>}
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Turno</th><th>Tipo</th><th>Horario</th><th>Días</th><th>Tolerancias</th><th>Horas extra desde</th><th>Personas</th><th className="actions" /></tr></thead>
          <tbody>
            {data.shifts.map((s) => (
              <tr key={s.id} style={s.active ? undefined : { opacity: 0.5 }}>
                <td><span className="row" style={{ gap: 8 }}><i style={{ width: 10, height: 10, borderRadius: 3, background: s.color, display: 'inline-block' }} /><strong>{s.name}</strong> <span className="xs muted mono">{s.code}</span></span></td>
                <td className="small">{shiftType[s.type]}</td>
                <td className="small nowrap">{s.startTime} · {minutes(s.durationMinutes)}{s.breakMinutes ? <div className="xs muted">{s.breakMinutes} min de descanso</div> : null}</td>
                <td className="small">{s.weekdays.length === 7 ? 'Todos' : s.weekdays.map((d) => WD[d - 1]).join(' ')}</td>
                <td className="small">Entrada {s.toleranceInMinutes} min · salida {s.toleranceOutMinutes} min</td>
                <td className="small">{s.overtimeAfterMinutes} min</td>
                <td className="small">{s._count.employees}</td>
                <td className="actions">{canEdit && <button className="btn btn-sm btn-ghost btn-icon" aria-label="Editar" onClick={() => setEditing(s)}><Pencil size={15} /></button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.patterns.length > 0 && (
        <div>
          <div className="section-title"><h3>Esquemas rotativos</h3></div>
          <div className="stack-sm">
            {data.patterns.map((p) => <div key={p.id} className="small"><strong>{p.name}</strong>{p.description ? ` · ${p.description}` : ''} <span className="mono xs muted">{(p.sequence ?? []).join(" ")}</span></div>)}
          </div>
        </div>
      )}
      {editing && <ShiftModal s={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ShiftModal({ s, onClose }: { s: ShiftTpl | null; onClose: () => void }) {
  const [f, setF] = useState({
    name: s?.name ?? '', code: s?.code ?? '', type: s?.type ?? 'MANANA', startTime: s?.startTime ?? '07:00', durationMinutes: s?.durationMinutes ?? 480, breakMinutes: s?.breakMinutes ?? 0,
    toleranceInMinutes: s?.toleranceInMinutes ?? 5, toleranceOutMinutes: s?.toleranceOutMinutes ?? 10, overtimeAfterMinutes: s?.overtimeAfterMinutes ?? 30, weekdays: s?.weekdays ?? [1, 2, 3, 4, 5], color: s?.color ?? '#2563eb', active: s?.active ?? true,
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const m = useAction(() => (s ? api.patch(`/shifts/${s.id}`, f) : api.post('/shifts', f)), { success: s ? 'Plantilla actualizada' : 'Plantilla creada', onDone: onClose });
  const num = (k: 'durationMinutes' | 'breakMinutes' | 'toleranceInMinutes' | 'toleranceOutMinutes' | 'overtimeAfterMinutes', label: string) => (
    <Field label={label}><input type="number" className="input" value={f[k]} onChange={(e) => set(k, Number(e.target.value))} /></Field>
  );
  return (
    <Modal title={s ? `Editar ${s.name}` : 'Nueva plantilla de turno'} onClose={onClose} width={620} footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={f.name.length < 2 || !f.code || m.isPending} onClick={() => m.mutate(undefined)}>Guardar</button></>}>
      <div className="grid-3">
        <Field label="Nombre"><input className="input" value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="Código"><input className="input" value={f.code} maxLength={8} onChange={(e) => set('code', e.target.value.toUpperCase())} /></Field>
        <Field label="Tipo"><Select value={f.type} onChange={(v) => set('type', v)} options={Object.entries(shiftType).map(([value, label]) => ({ value, label }))} /></Field>
        <Field label="Inicio"><input type="time" className="input" value={f.startTime} onChange={(e) => set('startTime', e.target.value)} /></Field>
        {num('durationMinutes', 'Duración (min)')}
        {num('breakMinutes', 'Descanso (min)')}
        {num('toleranceInMinutes', 'Tolerancia entrada')}
        {num('toleranceOutMinutes', 'Tolerancia salida')}
        {num('overtimeAfterMinutes', 'Horas extra desde (min)')}
      </div>
      <Field label="Días de la semana">
        <div className="pills">
          {WD.map((w, i) => {
            const on = f.weekdays.includes(i + 1);
            return <button key={w} type="button" className={`pill ${on ? 'on' : ''}`} onClick={() => set('weekdays', on ? f.weekdays.filter((d) => d !== i + 1) : [...f.weekdays, i + 1].sort())}>{w}</button>;
          })}
        </div>
      </Field>
      <div className="grid-2">
        <Field label="Color"><input type="color" className="input" value={f.color} onChange={(e) => set('color', e.target.value)} style={{ padding: 4 }} /></Field>
        {s && <Field label="Estado"><Select value={f.active ? '1' : '0'} onChange={(v) => set('active', v === '1')} options={[{ value: '1', label: 'Activa' }, { value: '0', label: 'Inactiva' }]} /></Field>}
      </div>
    </Modal>
  );
}
