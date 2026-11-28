import { DateTime } from 'luxon';

export const DEFAULT_TZ = 'America/Argentina/Buenos_Aires';

export function nowIn(tz = DEFAULT_TZ) {
  return DateTime.now().setZone(tz);
}

/** Fecha laboral (00:00 UTC del día local) para columnas @db.Date */
export function workDate(dt: DateTime): Date {
  return new Date(Date.UTC(dt.year, dt.month - 1, dt.day));
}

export function todayDate(tz = DEFAULT_TZ): Date {
  return workDate(nowIn(tz));
}

/** Construye el instante de inicio de un turno a partir de una fecha laboral y "HH:mm". */
export function shiftStart(date: Date, hhmm: string, tz = DEFAULT_TZ): DateTime {
  const [h, m] = hhmm.split(':').map(Number);
  return DateTime.fromObject(
    { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(), hour: h, minute: m },
    { zone: tz },
  );
}

export function fmtTime(d: Date | null | undefined, tz = DEFAULT_TZ) {
  if (!d) return '—';
  return DateTime.fromJSDate(d).setZone(tz).toFormat('HH:mm');
}

export function fmtDateTime(d: Date | null | undefined, tz = DEFAULT_TZ) {
  if (!d) return '—';
  return DateTime.fromJSDate(d).setZone(tz).toFormat('dd/MM/yyyy HH:mm');
}

export function fmtDate(d: Date | null | undefined) {
  if (!d) return '—';
  return DateTime.fromJSDate(d, { zone: 'utc' }).toFormat('dd/MM/yyyy');
}

export function minutesBetween(a: Date, b: Date) {
  return Math.round((b.getTime() - a.getTime()) / 60000);
}

export function parseDateParam(v: unknown): Date | undefined {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const [y, m, d] = v.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function addDays(d: Date, n: number) {
  return new Date(d.getTime() + n * 86400000);
}

/** Instante de inicio (00:00 local) de una fecha laboral. */
export function localDayStart(date: Date, tz = DEFAULT_TZ): Date {
  return DateTime.fromObject({ year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() }, { zone: tz }).toJSDate();
}
