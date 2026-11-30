import { DateTime } from 'luxon';

export const TZ = 'America/Argentina/Buenos_Aires';

const dt = (v: string | Date) => (typeof v === 'string' ? DateTime.fromISO(v) : DateTime.fromJSDate(v)).setZone(TZ).setLocale('es');

export const time = (v?: string | Date | null) => (v ? dt(v).toFormat('HH:mm') : '—');
export const dateShort = (v?: string | Date | null) => (v ? dt(v).toFormat('dd/MM') : '—');
export const date = (v?: string | Date | null) => (v ? dt(v).toFormat('dd/MM/yyyy') : '—');
export const dateTime = (v?: string | Date | null) => (v ? dt(v).toFormat('dd/MM HH:mm') : '—');
/** Fechas laborales (@db.Date) vienen en UTC 00:00 */
export const workDay = (v?: string | null, fmt = 'ccc dd/MM') => (v ? DateTime.fromISO(v, { zone: 'utc' }).setLocale('es').toFormat(fmt) : '—');
export const longDate = (v: DateTime = DateTime.now().setZone(TZ)) => v.setLocale('es').toFormat("cccc d 'de' LLLL 'de' yyyy");

export function relative(v?: string | null) {
  if (!v) return '—';
  const d = dt(v);
  const diff = DateTime.now().diff(d, 'minutes').minutes;
  if (diff < 1) return 'recién';
  if (diff < 60) return `hace ${Math.round(diff)} min`;
  const today = DateTime.now().setZone(TZ).startOf('day');
  if (d >= today) return `hoy ${d.toFormat('HH:mm')}`;
  if (d >= today.minus({ days: 1 })) return `ayer ${d.toFormat('HH:mm')}`;
  return d.toFormat('dd/MM HH:mm');
}

export function minutes(m?: number | null) {
  if (!m) return '0 min';
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h ? `${h} h${r ? ` ${r} min` : ''}` : `${r} min`;
}

export const meters = (m?: number | null) => (m == null ? '—' : m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${m} m`);

export const isoDate = (d: DateTime) => d.toFormat('yyyy-MM-dd');
export const todayIso = () => isoDate(DateTime.now().setZone(TZ));

export const initials = (name: string) =>
  name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();
