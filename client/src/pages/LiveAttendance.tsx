import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Map as MapIcon, Table2 } from 'lucide-react';
import { api } from '../lib/api';
import { useMeta, useScope } from '../lib/app';
import { employeeType } from '../lib/labels';
import { Card, Loading, PageHead, SearchInput, Select } from '../components/ui';
import { LiveTable, type LiveRow } from '../components/LiveTable';

interface SiteSummary { id: string; name: string; lat: number; lng: number; radiusMeters: number; presentes: number; programados: number; alertas: number; fueraDeSede: number }
interface LiveData { total: number; rows: LiveRow[]; counts: Record<string, number>; sites: SiteSummary[] }

const STATES: [string, string, string][] = [
  ['', 'Todos', 'programados'],
  ['PRESENTES', 'Presentes', 'presentes'],
  ['NO_LLEGO', 'Todavía no llegaron', 'noLlegaron'],
  ['AUSENTE', 'Ausentes', 'ausentes'],
  ['TARDE', 'Llegaron tarde', 'tarde'],
  ['FUERA_DE_SEDE', 'Fuera de sede', 'fueraDeSede'],
  ['SOSPECHOSO', 'Sospechosos', 'sospechosos'],
  ['CONTROL_PENDIENTE', 'Control pendiente', 'controlesPendientes'],
  ['CONTROL_INCUMPLIDO', 'Control no respondido', 'controlesIncumplidos'],
  ['INCOMPLETO', 'Incompletos', 'incompletos'],
  ['SALIDA_REGISTRADA', 'Se retiraron', 'retirados'],
  ['LICENCIA', 'En licencia', 'licencia'],
  ['POR_COMENZAR', 'Por comenzar', 'porComenzar'],
  ['CON_ALERTA', 'Con alerta', ''],
];

function SitesMap({ sites }: { sites: SiteSummary[] }) {
  if (!sites.length) return null;
  const W = 640, H = 300, pad = 70;
  const lats = sites.map((s) => s.lat), lngs = sites.map((s) => s.lng);
  const [minLat, maxLat, minLng, maxLng] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  const sx = (lng: number) => pad + ((lng - minLng) / Math.max(maxLng - minLng, 1e-6)) * (W - pad * 2);
  const sy = (lat: number) => H - pad - ((lat - minLat) / Math.max(maxLat - minLat, 1e-6)) * (H - pad * 2);
  return (
    <svg className="geo" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Sedes y empleados presentes">
      <defs>
        <pattern id="g2" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M 32 0 L 0 0 0 32" fill="none" stroke="#e2e8f0" /></pattern>
      </defs>
      <rect width={W} height={H} fill="url(#g2)" />
      {sites.map((s) => {
        const x = sx(s.lng), y = sy(s.lat);
        const r = 18 + Math.sqrt(s.programados) * 4;
        return (
          <g key={s.id}>
            <circle cx={x} cy={y} r={r} fill="rgba(29,78,216,0.10)" stroke="#1d4ed8" strokeDasharray="4 3" />
            <circle cx={x} cy={y} r={8} fill="#1d4ed8" />
            <text x={x} y={y - r - 10} textAnchor="middle" fontSize="13" fontWeight="600" fill="#0f172a">{s.name}</text>
            <text x={x} y={y + r + 18} textAnchor="middle" fontSize="12" fill="#475569">{s.presentes} presentes de {s.programados}</text>
            {s.alertas > 0 && (
              <g>
                <rect x={x + r - 8} y={y - r - 2} width="64" height="20" rx="10" fill="#fef2f2" stroke="#fcd4d4" />
                <text x={x + r + 24} y={y - r + 12} textAnchor="middle" fontSize="11" fontWeight="600" fill="#b91c1c">{s.alertas} alerta{s.alertas > 1 ? 's' : ''}</text>
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export function LiveAttendance() {
  const [sp, setSp] = useSearchParams();
  const scope = useScope();
  const { data: meta } = useMeta();
  const [estado, setEstado] = useState(sp.get('estado') ?? '');
  const [sectorId, setSectorId] = useState(sp.get('sectorId') ?? scope.sectorId);
  const [siteId, setSiteId] = useState(scope.siteId);
  const [buildingId, setBuildingId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [type, setType] = useState('');
  const [shiftId, setShiftId] = useState('');
  const [supervisorId, setSupervisorId] = useState('');
  const [q, setQ] = useState('');
  const [view, setView] = useState<'tabla' | 'mapa'>('tabla');
  useEffect(() => {
    const p = new URLSearchParams(sp);
    if (estado) p.set('estado', estado); else p.delete('estado');
    if (sectorId) p.set('sectorId', sectorId); else p.delete('sectorId');
    setSp(p, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estado, sectorId]);
  const params = { estado, sectorId, siteId, buildingId, departmentId, type, shiftId, supervisorId, q };
  const { data, isLoading } = useQuery({ queryKey: ['live', params], queryFn: () => api.get<LiveData>('/attendance/live', params), refetchInterval: 15_000 });
  const buildings = meta?.sites.filter((s) => !siteId || s.id === siteId).flatMap((s) => s.buildings) ?? [];

  return (
    <div>
      <PageHead
        title="Asistencia en vivo"
        subtitle="Quién debería estar trabajando, quién está presente y quién necesita atención, en este momento."
        actions={
          <div className="btn-group">
            <button className={`btn ${view === 'tabla' ? 'on' : ''}`} onClick={() => setView('tabla')}><Table2 size={16} /> Tabla</button>
            <button className={`btn ${view === 'mapa' ? 'on' : ''}`} onClick={() => setView('mapa')}><MapIcon size={16} /> Sedes</button>
          </div>
        }
      />
      <div className="stack">
        <div className="pills">
          {STATES.map(([k, l, ck]) => (
            <button key={k || 'all'} className={`pill ${estado === k ? 'on' : ''}`} onClick={() => setEstado(k)}>
              {l} {ck && data && <span className="n">{data.counts[ck] ?? 0}</span>}
            </button>
          ))}
        </div>
        <div className="filters">
          <SearchInput value={q} onChange={setQ} />
          <Select value={siteId} onChange={(v) => { setSiteId(v); setSectorId(''); setBuildingId(''); }} placeholder="Todas las sedes" options={(meta?.sites ?? []).map((s) => ({ value: s.id, label: s.name }))} />
          <Select value={buildingId} onChange={setBuildingId} placeholder="Todos los edificios" options={buildings.map((b) => ({ value: b.id, label: b.name }))} />
          <Select value={sectorId} onChange={setSectorId} placeholder="Todos los sectores" options={(meta?.sectors ?? []).filter((s) => (!siteId || s.siteId === siteId) && (!buildingId || s.buildingId === buildingId)).map((s) => ({ value: s.id, label: s.name }))} />
          <Select value={departmentId} onChange={setDepartmentId} placeholder="Todos los departamentos" options={(meta?.departments ?? []).map((d) => ({ value: d.id, label: d.name }))} />
          <Select value={type} onChange={setType} placeholder="Todo el personal" options={Object.entries(employeeType).map(([value, label]) => ({ value, label }))} />
          <Select value={shiftId} onChange={setShiftId} placeholder="Todos los turnos" options={(meta?.shifts ?? []).map((s) => ({ value: s.id, label: s.name }))} />
          <Select value={supervisorId} onChange={setSupervisorId} placeholder="Todos los supervisores" options={(meta?.supervisors ?? []).map((s) => ({ value: s.id, label: s.name }))} />
        </div>
        {view === 'mapa' && data && (
          <Card title="Sedes" actions={<span className="xs muted">Vista esquemática, sin seguimiento individual</span>}>
            <SitesMap sites={data.sites} />
            <p className="xs muted" style={{ marginTop: 8 }}>La ubicación solo se registra al fichar y durante los controles de presencia, nunca fuera del horario laboral.</p>
          </Card>
        )}
        <Card pad={false} title={`${data?.total ?? 0} empleados`} actions={<span className="xs muted">Se actualiza cada 15 segundos</span>}>
          {isLoading ? <Loading /> : <LiveTable rows={data?.rows ?? []} />}
        </Card>
      </div>
    </div>
  );
}
