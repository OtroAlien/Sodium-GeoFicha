import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useMeta, useScope } from '../lib/app';
import { dateTime, meters, time, todayIso } from '../lib/format';
import { bio, clockStatus, geofence } from '../lib/labels';
import { Card, Empty, Loading, PageHead, Person, SearchInput, Select, SimBadge, StatusBadge } from '../components/ui';
import { useDrawers } from '../components/GlobalDrawers';
import { DateTime } from 'luxon';

interface Row {
  id: string; type: string; timestamp: string; correctedTimestamp: string | null; source: string;
  employee: { id: string; name: string; legajo: string; avatarColor: string }; sector: string; site: string | null;
  distanceMeters: number | null; accuracyMeters: number | null; geofenceStatus: string; device: string | null; faceResult: string; livenessResult: string;
  riskScore: number; status: string; hasEvidence: boolean; isSimulated: boolean;
}

export function riskTone(score: number) {
  return score >= 60 ? 'var(--danger)' : score >= 30 ? 'var(--warn)' : 'var(--ok)';
}

export function ClockEvents() {
  const { data: meta } = useMeta();
  const scope = useScope();
  const { openClock } = useDrawers();
  const [from, setFrom] = useState(DateTime.now().minus({ days: 1 }).toFormat('yyyy-MM-dd'));
  const [to, setTo] = useState(todayIso());
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [risk, setRisk] = useState('');
  const [revision, setRevision] = useState(false);
  const [sectorId, setSectorId] = useState(scope.sectorId);
  const params = { from, to, q, type, status, risk, revision: revision || undefined, sectorId, siteId: scope.siteId };
  const { data, isLoading } = useQuery({ queryKey: ['clock-events', params], queryFn: () => api.get<{ rows: Row[]; reviewCount: number }>('/clock-events', params), refetchInterval: 30_000 });

  return (
    <div>
      <PageHead
        title="Fichajes"
        subtitle="Cada registro conserva la hora original. Las correcciones se guardan aparte, con autor y motivo."
        actions={
          <button className={`btn ${revision ? 'btn-primary' : ''}`} onClick={() => setRevision((v) => !v)}>
            Para revisar {data ? `(${data.reviewCount})` : ''}
          </button>
        }
      />
      <Card pad={false}>
        <div className="filters" style={{ padding: 12, borderBottom: '1px solid var(--border)' }}>
          <SearchInput value={q} onChange={setQ} />
          <input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Desde" style={{ width: 150 }} />
          <input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Hasta" style={{ width: 150 }} />
          <Select value={sectorId} onChange={setSectorId} placeholder="Todos los sectores" options={(meta?.sectors ?? []).map((s) => ({ value: s.id, label: s.name }))} />
          <Select value={type} onChange={setType} placeholder="Entradas y salidas" options={[{ value: 'ENTRADA', label: 'Entradas' }, { value: 'SALIDA', label: 'Salidas' }]} />
          <Select value={status} onChange={setStatus} placeholder="Todos los estados" options={Object.entries(clockStatus).map(([value, v]) => ({ value, label: v.label }))} />
          <Select value={risk} onChange={setRisk} placeholder="Cualquier riesgo" options={[{ value: 'ALTO', label: 'Riesgo alto (60+)' }, { value: 'MEDIO', label: 'Riesgo medio (30–59)' }, { value: 'BAJO', label: 'Riesgo bajo' }]} />
        </div>
        {isLoading ? <Loading /> : !data?.rows.length ? <Empty title="No hay fichajes con estos filtros" /> : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Empleado</th>
                  <th>Fecha y hora</th>
                  <th>Tipo</th>
                  <th className="hide-sm">Origen</th>
                  <th>Ubicación</th>
                  <th className="hide-sm">Rostro</th>
                  <th>Riesgo</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id} className={`clickable ${r.status === 'SOSPECHOSO' ? 'row-high' : ''}`} onClick={() => openClock(r.id)}>
                    <td><Person id={r.employee.id} name={r.employee.name} color={r.employee.avatarColor} meta={r.sector} /></td>
                    <td className="nowrap">
                      {dateTime(r.correctedTimestamp ?? r.timestamp)}
                      {r.correctedTimestamp && <div className="xs muted">original {time(r.timestamp)} · corregido</div>}
                    </td>
                    <td>{r.type === 'ENTRADA' ? 'Entrada' : 'Salida'} {r.isSimulated && <SimBadge />}</td>
                    <td className="small hide-sm">{r.source === 'KIOSCO' ? 'Kiosco' : r.source === 'MANUAL' ? 'Carga manual' : 'App'}<div className="xs muted">{r.device ?? ''}</div></td>
                    <td>
                      <StatusBadge map={geofence} value={r.geofenceStatus} dot={false} />
                      <div className="xs muted">{r.site ?? ''}{r.distanceMeters != null && r.geofenceStatus !== 'DENTRO' ? ` · a ${meters(r.distanceMeters)}` : ''}</div>
                    </td>
                    <td className="hide-sm"><StatusBadge map={bio} value={r.faceResult} dot={false} /></td>
                    <td>
                      <div className="row" style={{ gap: 6 }}>
                        <div className="mini-bar" style={{ minWidth: 50 }}><div style={{ width: `${r.riskScore}%`, background: riskTone(r.riskScore) }} /></div>
                        <span className="small" style={{ color: riskTone(r.riskScore), fontWeight: 600 }}>{r.riskScore}</span>
                      </div>
                    </td>
                    <td><StatusBadge map={clockStatus} value={r.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
