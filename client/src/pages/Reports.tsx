import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { Download, FileSpreadsheet } from 'lucide-react';
import { api, downloadUrl } from '../lib/api';
import { useMeta, useScope } from '../lib/app';
import { useAuth } from '../lib/auth';
import { TZ, isoDate, workDay } from '../lib/format';
import { Card, Empty, Loading, PageHead, Select, Tabs } from '../components/ui';

type Key = 'asistencia' | 'puntualidad' | 'ausencias' | 'incidencias' | 'horas-extra' | 'liquidacion';
interface Report {
  title: string; from: string; to: string;
  summary: { label: string; value: string | number; hint?: string }[];
  series?: { label: string; values: { key: string; value: number }[] }[];
  bySector?: Record<string, string | number>[];
  columns: { key: string; label: string; type?: 'number' | 'text' | 'hours' }[];
  rows: Record<string, string | number | null>[];
}

const TABS: { key: Key; label: string }[] = [
  { key: 'asistencia', label: 'Asistencia' },
  { key: 'puntualidad', label: 'Puntualidad' },
  { key: 'ausencias', label: 'Ausencias' },
  { key: 'incidencias', label: 'Incidencias' },
  { key: 'horas-extra', label: 'Horas extra' },
  { key: 'liquidacion', label: 'Liquidación de sueldos' },
];

const fmt = (v: string | number | null | undefined, type?: string) =>
  v == null || v === '' ? '—' : type === 'hours' ? `${Number(v).toLocaleString('es-AR')} h` : typeof v === 'number' ? v.toLocaleString('es-AR') : v;

export function Reports() {
  const { can } = useAuth();
  const { data: meta } = useMeta();
  const scope = useScope();
  const yesterday = DateTime.now().setZone(TZ).minus({ days: 1 });
  const [key, setKey] = useState<Key>('asistencia');
  const [from, setFrom] = useState(isoDate(yesterday.minus({ days: 13 })));
  const [to, setTo] = useState(isoDate(yesterday));
  const [sectorId, setSectorId] = useState(scope.sectorId);
  const params = { from, to, sectorId };
  const { data, isLoading, isError, error } = useQuery({ queryKey: ['report', key, params], queryFn: () => api.get<Report>(`/reports/${key}`, params) });
  const preset = (days: number) => { setFrom(isoDate(yesterday.minus({ days: days - 1 }))); setTo(isoDate(yesterday)); };
  const month = () => { const p = DateTime.now().setZone(TZ).minus({ months: 1 }); setFrom(isoDate(p.startOf('month'))); setTo(isoDate(p.endOf('month'))); };
  const series = data?.series?.[0];
  const max = Math.max(1, ...(series?.values.map((v) => v.value) ?? [1]));

  return (
    <div className="stack">
      <PageHead
        title="Reportes"
        subtitle="Datos listos para revisar o exportar. La exportación de liquidación está pensada para cargar en el sistema de sueldos."
        actions={can('reports.export') && (
          <>
            <a className="btn" href={downloadUrl(`/reports/${key}/export`, { ...params, format: 'csv' })}><Download size={16} /> CSV</a>
            <a className="btn btn-primary" href={downloadUrl(`/reports/${key}/export`, { ...params, format: 'xlsx' })}><FileSpreadsheet size={16} /> Excel</a>
          </>
        )}
      />
      <Card pad={false}>
        <div style={{ padding: '0 12px' }}><Tabs<Key> tabs={TABS} value={key} onChange={setKey} /></div>
        <div className="filters" style={{ padding: 12 }}>
          <input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Desde" style={{ width: 150 }} />
          <input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Hasta" style={{ width: 150 }} />
          <div className="btn-group">
            <button className="btn btn-sm" onClick={() => preset(7)}>7 días</button>
            <button className="btn btn-sm" onClick={() => preset(14)}>14 días</button>
            <button className="btn btn-sm" onClick={month}>Mes anterior</button>
          </div>
          <Select value={sectorId} onChange={setSectorId} placeholder="Todos los sectores" options={(meta?.sectors ?? []).map((s) => ({ value: s.id, label: s.name }))} />
        </div>
      </Card>

      {isLoading ? <Loading /> : isError ? <div className="callout danger"><div>{(error as Error).message}</div></div> : data && (
        <>
          <div className="stats" style={{ gridTemplateColumns: `repeat(${Math.min(6, data.summary.length)}, minmax(0, 1fr))` }}>
            {data.summary.map((s) => (
              <div key={s.label} className="stat"><div className="label">{s.label}</div><div className="value">{typeof s.value === 'number' ? s.value.toLocaleString('es-AR') : s.value}</div>{s.hint && <div className="hint">{s.hint}</div>}</div>
            ))}
          </div>
          {series && series.values.length > 1 && (
            <Card title={series.label}>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 140 }} role="img" aria-label={series.label}>
                {series.values.map((v) => (
                  <div key={v.key} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, height: '100%', justifyContent: 'flex-end' }} title={`${v.key}: ${v.value}`}>
                    <span className="xs muted">{v.value || ''}</span>
                    <div style={{ width: '100%', maxWidth: 28, height: `${(v.value / max) * 100}px`, minHeight: v.value ? 3 : 1, background: v.value ? 'var(--primary)' : 'var(--border)', borderRadius: '4px 4px 0 0' }} />
                    <span className="xs muted" style={{ fontSize: 10.5 }}>{v.key}</span>
                  </div>
                ))}
              </div>
            </Card>
          )}
          {data.bySector && data.bySector.length > 0 && key === 'asistencia' && (
            <Card title="Por sector" pad={false}>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Sector</th><th>Turnos</th><th>Presentes</th><th>Ausencias</th><th>Tardanzas</th><th>Incompletos</th><th>Horas</th><th>Asistencia</th></tr></thead>
                  <tbody>
                    {data.bySector.map((s) => {
                      const pct = Number(s.programados) ? Math.round((Number(s.presentes) / Number(s.programados)) * 100) : 0;
                      return (
                        <tr key={String(s.sector)}>
                          <td className="strong">{s.sector}</td><td>{s.programados}</td><td>{s.presentes}</td><td>{s.ausentes}</td><td>{s.tardanzas}</td><td>{s.incompletos}</td><td>{fmt(s.horas, 'hours')}</td>
                          <td><div className="row" style={{ gap: 6 }}><div className="mini-bar"><div style={{ width: `${pct}%` }} /></div><span className="small">{pct}%</span></div></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
          <Card title={`${data.title} · ${workDay(data.from, 'dd/MM/yyyy')} al ${workDay(data.to, 'dd/MM/yyyy')}`} actions={<span className="small muted">{data.rows.length} filas</span>} pad={false}>
            {!data.rows.length ? <Empty title="Sin datos en el período" /> : (
              <div className="table-wrap" style={{ maxHeight: 560 }}>
                <table className="table">
                  <thead><tr>{data.columns.map((c) => <th key={c.key} style={c.type && c.type !== 'text' ? { textAlign: 'right' } : undefined}>{c.label}</th>)}</tr></thead>
                  <tbody>
                    {data.rows.map((r, i) => (
                      <tr key={i}>{data.columns.map((c) => <td key={c.key} className="small" style={c.type && c.type !== 'text' ? { textAlign: 'right', fontVariantNumeric: 'tabular-nums' } : undefined}>{fmt(r[c.key], c.type)}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
