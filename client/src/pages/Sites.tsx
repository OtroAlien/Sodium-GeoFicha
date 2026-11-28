import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MapPin, Wifi } from 'lucide-react';
import { api } from '../lib/api';
import { useAction } from '../lib/app';
import { useAuth } from '../lib/auth';
import { Badge, Card, Field, Kv, Loading, PageHead } from '../components/ui';
import { GeoMap } from '../components/GeoMap';

interface SiteRow {
  id: string; name: string; code: string; address: string; lat: number; lng: number; radiusMeters: number; active: boolean; managerName: string | null; wifiSsids: string[]; beaconIds: string[];
  buildings: { id: string; name: string }[];
  sectors: { id: string; name: string; phoneRestricted: boolean; supervisorUser: { name: string } | null; _count: { employees: number } }[];
  employees: number; presentes: number; programados: number; fueraDeSedeHoy: number; fichajesFueraSemana: number;
}

export function Sites() {
  const { data, isLoading } = useQuery({ queryKey: ['sites'], queryFn: () => api.get<SiteRow[]>('/sites'), select: (rows) => [...rows].sort((a, b) => b.employees - a.employees) });
  const [sel, setSel] = useState<string>('');
  if (isLoading || !data) return <Loading />;
  const site = data.find((s) => s.id === sel) ?? data[0];
  return (
    <div className="stack">
      <PageHead title="Sedes y geocercas" subtitle="Cada sede tiene un radio autorizado. Un fichaje fuera del radio genera una incidencia para revisar; nunca se rechaza en forma automática." />
      <div className="pills">
        {data.map((s) => (
          <button key={s.id} className={`pill ${s.id === site.id ? 'on' : ''}`} onClick={() => setSel(s.id)}>
            <MapPin size={14} /> {s.name} <span className="n">{s.presentes}/{s.programados}</span>
          </button>
        ))}
      </div>
      <div className="grid-2">
        <Card title={site.name} actions={site.active ? <Badge tone="ok" dot>Activa</Badge> : <Badge>Inactiva</Badge>}>
          <GeoMap site={site} height={300} />
          <div className="stats" style={{ marginTop: 14, gridTemplateColumns: 'repeat(3, minmax(0,1fr))' }}>
            <div className="stat tone-ok"><div className="label">En la sede ahora</div><div className="value">{site.presentes}</div><div className="hint">de {site.programados} programados</div></div>
            <div className={`stat ${site.fueraDeSedeHoy ? 'tone-danger' : 'zero'}`}><div className="label">Fuera de sede hoy</div><div className="value">{site.fueraDeSedeHoy}</div></div>
            <div className={`stat ${site.fichajesFueraSemana ? 'tone-warn' : 'zero'}`}><div className="label">Fichajes fuera (7 días)</div><div className="value">{site.fichajesFueraSemana}</div></div>
          </div>
        </Card>
        <div className="stack">
          <GeofenceEditor key={site.id} site={site} />
          <Card title={`Sectores (${site.sectors.length})`} pad={false}>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Sector</th><th>Supervisor</th><th>Personas</th><th>Fichaje</th></tr></thead>
                <tbody>
                  {site.sectors.map((s) => (
                    <tr key={s.id}>
                      <td className="strong">{s.name}</td>
                      <td className="small">{s.supervisorUser?.name ?? '—'}</td>
                      <td className="small">{s._count.employees}</td>
                      <td className="small">{s.phoneRestricted ? <Badge tone="info">Kiosco</Badge> : 'App'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function GeofenceEditor({ site }: { site: SiteRow }) {
  const { can } = useAuth();
  const edit = can('sites.manage');
  const [radius, setRadius] = useState(site.radiusMeters);
  const [manager, setManager] = useState(site.managerName ?? '');
  const [wifi, setWifi] = useState(site.wifiSsids.join(', '));
  const m = useAction(
    () => api.patch(`/sites/${site.id}`, { radiusMeters: radius, managerName: manager || undefined, wifiSsids: wifi.split(',').map((x) => x.trim()).filter(Boolean) }),
    { success: 'Geocerca actualizada. El cambio quedó en la auditoría.' },
  );
  const dirty = radius !== site.radiusMeters || manager !== (site.managerName ?? '') || wifi !== site.wifiSsids.join(', ');
  return (
    <Card title="Geocerca" foot={edit && <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn btn-primary" disabled={!dirty || m.isPending} onClick={() => m.mutate(undefined)}>Guardar</button></div>}>
      <Kv items={[['Dirección', site.address], ['Coordenadas', `${site.lat.toFixed(5)}, ${site.lng.toFixed(5)}`], ['Edificios', site.buildings.map((b) => b.name).join(', ') || '—'], ['Personal asignado', site.employees]]} />
      <div className="stack-sm" style={{ marginTop: 14 }}>
        <Field label={`Radio autorizado: ${radius} m`} hint="Un radio muy chico genera falsos “fuera de sede” por la imprecisión del GPS dentro de edificios.">
          <input type="range" min={30} max={600} step={10} value={radius} disabled={!edit} onChange={(e) => setRadius(Number(e.target.value))} />
        </Field>
        <div className="grid-2">
          <Field label="Responsable"><input className="input" value={manager} disabled={!edit} onChange={(e) => setManager(e.target.value)} /></Field>
          <Field label="Redes Wi-Fi autorizadas" hint="Señal auxiliar del control antifraude"><input className="input" value={wifi} disabled={!edit} onChange={(e) => setWifi(e.target.value)} /></Field>
        </div>
        {site.beaconIds.length > 0 && <div className="xs muted row" style={{ gap: 6 }}><Wifi size={13} /> Balizas Bluetooth: {site.beaconIds.join(', ')}</div>}
      </div>
    </Card>
  );
}
