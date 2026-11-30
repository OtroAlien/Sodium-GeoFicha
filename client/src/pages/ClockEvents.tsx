import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useMeta, useScope } from '../lib/app';
import { dateTime, meters, time, todayIso } from '../lib/format';
import { bio, clockStatus, geofence } from '../lib/labels';
import { Card, Empty, Loading, PageHead, Person, SearchInput, Select, SimBadge, StatusBadge, Tabs, rowLink } from '../components/ui';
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
  // Los filtros viven en la URL: al volver desde un perfil se conservan.
  const [sp, setSp] = useSearchParams();
  const get = (k: string, d = '') => sp.get(k) ?? d;
  const set = (k: string) => (v: string) => {
    const p = new URLSearchParams(sp);
    if (v) p.set(k, v); else p.delete(k);
    if (k !== 'page') p.delete('page');
    setSp(p, { replace: true });
  };
  const from = get('from', DateTime.now().minus({ days: 1 }).toFormat('yyyy-MM-dd'));
  const to = get('to', todayIso());
  const q = get('q');
  const type = get('type');
  const status = get('status');
  const risk = get('risk');
  const sectorId = get('sectorId', scope.sectorId);
  const page = Number(get('page', '1')) || 1;
  const vista = get('vista');
  const counts = useQuery({ queryKey: ['clock-events', 'review-count'], queryFn: () => api.get<{ reviewCount: number }>('/clock-events', { revision: true, limit: 1 }) });
  // Abre en "Para revisar" cuando hay casos; si no, en "Todos".
  const revision = vista ? vista === 'revisar' : (counts.data?.reviewCount ?? 0) > 0;
  useEffect(() => {
    if (!vista && counts.data) set('vista')(counts.data.reviewCount > 0 ? 'revisar' : 'todos');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vista, counts.data]);
  const params = { from, to, q, type, status, risk, revision: revision || undefined, sectorId, siteId: scope.siteId, page, limit: 50 };
  const { data, isLoading } = useQuery({
    queryKey: ['clock-events', params],
    queryFn: () => api.get<{ rows: Row[]; reviewCount: number; total: number; pageSize: number; okInPeriod: number }>('/clock-events', params),
    refetchInterval: 30_000,
    enabled: !!vista || !!counts.data,
  });
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div>
      <PageHead
        title="Fichajes"
        subtitle="Cada registro conserva la hora original. Las correcciones se guardan aparte, con autor y motivo."
      />
      <Card pad={false}>
        <div style={{ padding: '0 12px' }}>
          <Tabs
            tabs={[{ key: 'revisar', label: 'Para revisar', count: counts.data?.reviewCount }, { key: 'todos', label: 'Todos' }]}
            value={revision ? 'revisar' : 'todos'}
            onChange={(v) => set('vista')(v)}
          />
        </div>
        <div className="filters" style={{ padding: 12, borderBottom: '1px solid var(--border)' }}>
          <SearchInput value={q} onChange={set('q')} />
          {!revision && <input type="date" className="input" value={from} onChange={(e) => set('from')(e.target.value)} aria-label="Desde" style={{ width: 150 }} />}
          {!revision && <input type="date" className="input" value={to} onChange={(e) => set('to')(e.target.value)} aria-label="Hasta" style={{ width: 150 }} />}
          <Select label="Sector" value={sectorId} onChange={set('sectorId')} placeholder="Todos los sectores" options={(meta?.sectors ?? []).map((s) => ({ value: s.id, label: s.name }))} />
          <Select label="Tipo" value={type} onChange={set('type')} placeholder="Entradas y salidas" options={[{ value: 'ENTRADA', label: 'Entradas' }, { value: 'SALIDA', label: 'Salidas' }]} />
          {!revision && <Select label="Estado" value={status} onChange={set('status')} placeholder="Todos los estados" options={Object.entries(clockStatus).map(([value, v]) => ({ value, label: v.label }))} />}
          <Select label="Riesgo" value={risk} onChange={set('risk')} placeholder="Cualquier riesgo" options={[{ value: 'ALTO', label: 'Riesgo alto (60+)' }, { value: 'MEDIO', label: 'Riesgo medio (30–59)' }, { value: 'BAJO', label: 'Riesgo bajo' }]} />
        </div>
        {isLoading || !data ? <Loading /> : !data.rows.length ? (
          <Empty title={revision ? 'No hay fichajes para revisar' : 'No hay fichajes con estos filtros'} text={revision ? 'Todo lo registrado está correcto o ya fue revisado.' : undefined} />
        ) : (
          <div className="table-wrap">
            <table className="table stack">
              <thead>
                <tr>
                  <th>Empleado</th>
                  <th>Fecha y hora</th>
                  <th>Tipo</th>
                  <th className="hide-900">Origen</th>
                  <th>Ubicación</th>
                  <th className="hide-900">Rostro</th>
                  <th className="hide-900">Riesgo</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id} className={`clickable ${r.status === 'SOSPECHOSO' ? 'row-high' : ''}`} {...rowLink(() => openClock(r.id))}>
                    <td className="primary"><Person id={r.employee.id} name={r.employee.name} color={r.employee.avatarColor} meta={r.sector} /></td>
                    <td className="nowrap small">
                      {dateTime(r.correctedTimestamp ?? r.timestamp)}
                      {r.correctedTimestamp && <div className="xs muted">original {time(r.timestamp)} · corregido</div>}
                    </td>
                    <td>{r.type === 'ENTRADA' ? 'Entrada' : 'Salida'} {r.isSimulated && <SimBadge />}</td>
                    <td className="small hide-900">{r.source === 'KIOSCO' ? 'Kiosco' : r.source === 'MANUAL' ? 'Carga manual' : 'App'}<div className="xs muted">{r.device ?? ''}</div></td>
                    <td>
                      <StatusBadge map={geofence} value={r.geofenceStatus} dot={false} />
                      <div className="xs muted">{r.site ?? ''}{r.distanceMeters != null && r.geofenceStatus !== 'DENTRO' ? ` · a ${meters(r.distanceMeters)}` : ''}</div>
                    </td>
                    <td className="hide-900"><StatusBadge map={bio} value={r.faceResult} dot={false} /></td>
                    <td className="hide-900">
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
        {data && (
          <div className="collapsed-row">
            <span>
              {revision
                ? `${data.okInPeriod} fichajes correctos en el período (${from.split('-').reverse().slice(0, 2).join('/')} al ${to.split('-').reverse().slice(0, 2).join('/')}).`
                : `${data.total} fichajes en el período.`}
            </span>
            {revision ? (
              <button className="link-btn" onClick={() => set('vista')('todos')}>Ver todos</button>
            ) : pages > 1 ? (
              <span className="row" style={{ gap: 8 }}>
                <button className="btn btn-sm" disabled={page <= 1} onClick={() => set('page')(String(page - 1))}>Anterior</button>
                <span className="small">Página {page} de {pages}</span>
                <button className="btn btn-sm" disabled={page >= pages} onClick={() => set('page')(String(page + 1))}>Siguiente</button>
              </span>
            ) : null}
          </div>
        )}
      </Card>
    </div>
  );
}
