import { Router } from 'express';
import ExcelJS from 'exceljs';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { prisma } from '../db';
import { ah, HttpError, str } from '../lib/http';
import { incidentStatusLabel, incidentTypeLabel } from '../lib/labels';
import { empName } from '../lib/serialize';
import { addDays, fmtDate, fmtTime, parseDateParam, todayDate } from '../lib/time';
import { me, requirePerm, type AuthUser } from '../middleware/auth';
import { audit } from '../services/audit';
import { CLOSED_STATUSES } from '../services/incidents';

export const reportsRouter = Router();

type Col = { key: string; label: string; type?: 'number' | 'text' | 'hours' };
interface Report {
  title: string;
  summary: { label: string; value: string | number; hint?: string }[];
  series?: { label: string; values: { key: string; value: number }[] }[];
  bySector?: Record<string, string | number>[];
  columns: Col[];
  rows: Record<string, string | number | null>[];
}

const REPORTS = ['asistencia', 'puntualidad', 'ausencias', 'incidencias', 'horas-extra', 'liquidacion'] as const;
type ReportKey = (typeof REPORTS)[number];

const h = (min: number) => Math.round((min / 60) * 10) / 10;

async function load(u: AuthUser, q: Record<string, unknown>) {
  const to = parseDateParam(q.to) ?? addDays(todayDate(u.timezone), -1);
  const from = parseDateParam(q.from) ?? addDays(to, -13);
  if (to < from) throw new HttpError(400, 'Rango de fechas inválido');
  const sectorId = str(q.sectorId);
  const empWhere = { companyId: u.companyId, ...(u.sectorIds ? { sectorId: { in: u.sectorIds } } : {}), ...(sectorId ? { sectorId } : {}) };
  const attendances = await prisma.attendance.findMany({
    where: { companyId: u.companyId, date: { gte: from, lte: to }, employee: empWhere, status: { not: 'PROGRAMADO' } },
    include: { employee: { include: { sector: true } }, assignment: { include: { shift: true } }, incidents: true },
  });
  return { from, to, attendances, empWhere };
}

function days(from: Date, to: Date) {
  const out: Date[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
const dayKey = (d: Date) => DateTime.fromJSDate(d, { zone: 'utc' }).toFormat('dd/MM');

async function buildReport(key: ReportKey, u: AuthUser, q: Record<string, unknown>): Promise<Report & { from: Date; to: Date }> {
  const { from, to, attendances, empWhere } = await load(u, q);
  const range = days(from, to);
  const sectors = new Map<string, Record<string, number | string>>();
  const sec = (name: string) => {
    if (!sectors.has(name)) sectors.set(name, { sector: name, programados: 0, presentes: 0, ausentes: 0, tardanzas: 0, minutosTarde: 0, incompletos: 0, justificadas: 0, horas: 0, extra: 0 });
    return sectors.get(name)! as Record<string, number>;
  };
  attendances.forEach((a) => {
    const s = sec(a.employee.sector.name);
    s.programados++;
    if (a.firstInAt) s.presentes++;
    if (a.status === 'AUSENTE') {
      s.ausentes++;
      if (a.incidents.some((i) => i.type === 'AUSENCIA' && i.status === 'JUSTIFICADA')) s.justificadas++;
    }
    if (a.lateMinutes > 0) { s.tardanzas++; s.minutosTarde += a.lateMinutes; }
    if (a.status === 'INCOMPLETO') s.incompletos++;
    s.horas += a.workedMinutes;
    s.extra += a.overtimeMinutes;
  });

  const perEmp = new Map<string, { e: (typeof attendances)[number]['employee']; rows: typeof attendances }>();
  attendances.forEach((a) => {
    const x = perEmp.get(a.employeeId) ?? { e: a.employee, rows: [] as typeof attendances };
    x.rows.push(a);
    perEmp.set(a.employeeId, x);
  });

  const tot = {
    programados: attendances.length,
    presentes: attendances.filter((a) => a.firstInAt).length,
    ausentes: attendances.filter((a) => a.status === 'AUSENTE').length,
    tardanzas: attendances.filter((a) => a.lateMinutes > 0).length,
    minutosTarde: attendances.reduce((s, a) => s + a.lateMinutes, 0),
    incompletos: attendances.filter((a) => a.status === 'INCOMPLETO').length,
    horas: attendances.reduce((s, a) => s + a.workedMinutes, 0),
  };
  const evo = (fn: (a: (typeof attendances)[number]) => number) =>
    range.map((d) => ({ key: dayKey(d), value: attendances.filter((a) => a.date.getTime() === d.getTime()).reduce((s, a) => s + fn(a), 0) }));

  switch (key) {
    case 'asistencia':
      return {
        from, to, title: 'Reporte de asistencia',
        summary: [
          { label: 'Turnos programados', value: tot.programados },
          { label: 'Presentes', value: tot.presentes, hint: tot.programados ? `${Math.round((tot.presentes / tot.programados) * 100)}% de asistencia` : undefined },
          { label: 'Ausentes', value: tot.ausentes },
          { label: 'Tardanzas', value: tot.tardanzas },
          { label: 'Fichajes incompletos', value: tot.incompletos },
          { label: 'Horas trabajadas', value: h(tot.horas).toLocaleString('es-AR') },
        ],
        series: [{ label: 'Ausencias por día', values: evo((a) => (a.status === 'AUSENTE' ? 1 : 0)) }],
        bySector: Array.from(sectors.values()).map((s) => ({ ...s, horas: h(s.horas as number) })),
        columns: [
          { key: 'legajo', label: 'Legajo' }, { key: 'empleado', label: 'Empleado' }, { key: 'sector', label: 'Sector' },
          { key: 'programados', label: 'Turnos', type: 'number' }, { key: 'presentes', label: 'Presentes', type: 'number' },
          { key: 'ausentes', label: 'Ausencias', type: 'number' }, { key: 'tardanzas', label: 'Tardanzas', type: 'number' },
          { key: 'incompletos', label: 'Incompletos', type: 'number' }, { key: 'horas', label: 'Horas trabajadas', type: 'hours' },
        ],
        rows: Array.from(perEmp.values()).map(({ e, rows }) => ({
          legajo: e.legajo, empleado: empName(e), sector: e.sector.name, programados: rows.length,
          presentes: rows.filter((a) => a.firstInAt).length, ausentes: rows.filter((a) => a.status === 'AUSENTE').length,
          tardanzas: rows.filter((a) => a.lateMinutes > 0).length, incompletos: rows.filter((a) => a.status === 'INCOMPLETO').length,
          horas: h(rows.reduce((s, a) => s + a.workedMinutes, 0)),
        })).sort((a, b) => String(a.empleado).localeCompare(String(b.empleado))),
      };
    case 'puntualidad': {
      const lates = attendances.filter((a) => a.lateMinutes > 0);
      return {
        from, to, title: 'Reporte de puntualidad',
        summary: [
          { label: 'Tardanzas', value: lates.length },
          { label: 'Minutos acumulados', value: tot.minutosTarde },
          { label: 'Promedio por tardanza', value: lates.length ? `${Math.round(tot.minutosTarde / lates.length)} min` : '—' },
          { label: 'Puntualidad', value: tot.presentes ? `${Math.round(((tot.presentes - lates.length) / tot.presentes) * 100)}%` : '—', hint: 'Entradas dentro de la tolerancia' },
        ],
        series: [{ label: 'Tardanzas por día', values: evo((a) => (a.lateMinutes > 0 ? 1 : 0)) }],
        bySector: Array.from(sectors.values()).map((s) => ({ sector: s.sector, tardanzas: s.tardanzas, minutosTarde: s.minutosTarde, promedio: (s.tardanzas as number) ? Math.round((s.minutosTarde as number) / (s.tardanzas as number)) : 0 })),
        columns: [
          { key: 'legajo', label: 'Legajo' }, { key: 'empleado', label: 'Empleado' }, { key: 'sector', label: 'Sector' },
          { key: 'tardanzas', label: 'Tardanzas', type: 'number' }, { key: 'minutos', label: 'Minutos acumulados', type: 'number' },
          { key: 'promedio', label: 'Promedio (min)', type: 'number' }, { key: 'maxima', label: 'Máxima (min)', type: 'number' },
        ],
        rows: Array.from(perEmp.values())
          .map(({ e, rows }) => {
            const l = rows.filter((a) => a.lateMinutes > 0);
            const m = l.reduce((s, a) => s + a.lateMinutes, 0);
            return { legajo: e.legajo, empleado: empName(e), sector: e.sector.name, tardanzas: l.length, minutos: m, promedio: l.length ? Math.round(m / l.length) : 0, maxima: Math.max(0, ...l.map((a) => a.lateMinutes)) };
          })
          .filter((r) => r.tardanzas > 0)
          .sort((a, b) => b.minutos - a.minutos),
      };
    }
    case 'ausencias': {
      const abs = attendances.filter((a) => a.status === 'AUSENTE');
      const just = abs.filter((a) => a.incidents.some((i) => i.type === 'AUSENCIA' && i.status === 'JUSTIFICADA'));
      const leaves = attendances.filter((a) => a.status === 'LICENCIA');
      return {
        from, to, title: 'Reporte de ausencias',
        summary: [
          { label: 'Ausencias', value: abs.length },
          { label: 'Justificadas', value: just.length },
          { label: 'Sin justificar', value: abs.length - just.length },
          { label: 'Turnos en licencia', value: leaves.length },
        ],
        series: [{ label: 'Ausencias por día', values: evo((a) => (a.status === 'AUSENTE' ? 1 : 0)) }],
        bySector: Array.from(sectors.values()).map((s) => ({ sector: s.sector, ausentes: s.ausentes, justificadas: s.justificadas, sinJustificar: (s.ausentes as number) - (s.justificadas as number) })),
        columns: [
          { key: 'fecha', label: 'Fecha' }, { key: 'legajo', label: 'Legajo' }, { key: 'empleado', label: 'Empleado' }, { key: 'sector', label: 'Sector' },
          { key: 'turno', label: 'Turno' }, { key: 'estado', label: 'Situación' },
        ],
        rows: abs
          .sort((a, b) => b.date.getTime() - a.date.getTime())
          .map((a) => ({
            fecha: fmtDate(a.date), legajo: a.employee.legajo, empleado: empName(a.employee), sector: a.employee.sector.name,
            turno: `${a.assignment.shift.name} ${fmtTime(a.assignment.startAt)}–${fmtTime(a.assignment.endAt)}`,
            estado: a.incidents.find((i) => i.type === 'AUSENCIA') ? incidentStatusLabel[a.incidents.find((i) => i.type === 'AUSENCIA')!.status] : 'Sin incidencia',
          })),
      };
    }
    case 'incidencias': {
      const incs = await prisma.attendanceIncident.findMany({
        where: { companyId: u.companyId, employee: empWhere, occurredAt: { gte: from, lt: addDays(to, 1) } },
        include: { employee: { include: { sector: true } } },
      });
      const resolved = incs.filter((i) => CLOSED_STATUSES.includes(i.status) && i.resolvedAt);
      const avgH = resolved.length ? resolved.reduce((s, i) => s + (i.resolvedAt!.getTime() - i.createdAt.getTime()), 0) / resolved.length / 3600000 : 0;
      const byType: Record<string, number> = {};
      incs.forEach((i) => (byType[i.type] = (byType[i.type] ?? 0) + 1));
      return {
        from, to, title: 'Reporte de incidencias',
        summary: [
          { label: 'Total de incidencias', value: incs.length },
          { label: 'Pendientes', value: incs.length - resolved.length },
          { label: 'Resueltas', value: resolved.length },
          { label: 'Tiempo promedio de resolución', value: resolved.length ? `${avgH.toFixed(1)} h` : '—' },
        ],
        series: [{ label: 'Incidencias por día', values: range.map((d) => ({ key: dayKey(d), value: incs.filter((i) => DateTime.fromJSDate(i.occurredAt).setZone(u.timezone).toFormat('dd/MM') === dayKey(d)).length })) }],
        bySector: Object.entries(byType).sort((a, b) => b[1] - a[1]).map(([t, n]) => ({ tipo: incidentTypeLabel[t], cantidad: n })),
        columns: [{ key: 'tipo', label: 'Tipo' }, { key: 'total', label: 'Total', type: 'number' }, { key: 'pendientes', label: 'Pendientes', type: 'number' }, { key: 'resueltas', label: 'Resueltas', type: 'number' }],
        rows: Object.keys(byType).map((t) => ({
          tipo: incidentTypeLabel[t], total: byType[t],
          pendientes: incs.filter((i) => i.type === t && !CLOSED_STATUSES.includes(i.status)).length,
          resueltas: incs.filter((i) => i.type === t && CLOSED_STATUSES.includes(i.status)).length,
        })).sort((a, b) => (b.total as number) - (a.total as number)),
      };
    }
    case 'horas-extra': {
      const incs = await prisma.attendanceIncident.findMany({
        where: { companyId: u.companyId, type: 'HORAS_EXTRA', employee: empWhere, occurredAt: { gte: from, lt: addDays(addDays(to, 1), 1) } },
        include: { employee: { include: { sector: true } }, attendance: { include: { assignment: { include: { shift: true } } } } },
        orderBy: { occurredAt: 'desc' },
      });
      const status = (s: string) => (s === 'APROBADA' ? 'Aprobadas' : s === 'RECHAZADA' ? 'Rechazadas' : 'Pendientes');
      const sum = (f: (s: string) => boolean) => incs.filter((i) => f(i.status)).reduce((s, i) => s + (i.minutes ?? 0), 0);
      return {
        from, to, title: 'Reporte de horas extra',
        summary: [
          { label: 'Registros', value: incs.length },
          { label: 'Horas aprobadas', value: h(sum((s) => s === 'APROBADA')) },
          { label: 'Horas pendientes de aprobación', value: h(sum((s) => !['APROBADA', 'RECHAZADA'].includes(s))) },
          { label: 'Horas rechazadas', value: h(sum((s) => s === 'RECHAZADA')) },
        ],
        columns: [
          { key: 'fecha', label: 'Fecha' }, { key: 'legajo', label: 'Legajo' }, { key: 'empleado', label: 'Empleado' }, { key: 'sector', label: 'Sector' },
          { key: 'turno', label: 'Turno' }, { key: 'horas', label: 'Horas adicionales', type: 'hours' }, { key: 'estado', label: 'Aprobación' },
        ],
        rows: incs.map((i) => ({
          fecha: i.attendance ? fmtDate(i.attendance.date) : DateTime.fromJSDate(i.occurredAt).setZone(u.timezone).toFormat('dd/MM/yyyy'),
          legajo: i.employee.legajo, empleado: empName(i.employee), sector: i.employee.sector.name,
          turno: i.attendance ? `${i.attendance.assignment.shift.name} ${fmtTime(i.attendance.assignment.startAt)}–${fmtTime(i.attendance.assignment.endAt)}` : '—',
          horas: h(i.minutes ?? 0), estado: status(i.status),
        })),
      };
    }
    case 'liquidacion': {
      const leaves = await prisma.leaveRequest.findMany({ where: { companyId: u.companyId, status: 'APROBADA', employee: empWhere, startDate: { lte: to }, endDate: { gte: from } } });
      const ot = await prisma.attendanceIncident.findMany({ where: { companyId: u.companyId, type: 'HORAS_EXTRA', employee: empWhere, attendance: { date: { gte: from, lte: to } } } });
      const employees = await prisma.employee.findMany({ where: empWhere, include: { sector: true }, orderBy: { legajo: 'asc' } });
      return {
        from, to, title: 'Novedades para liquidación de sueldos',
        summary: [
          { label: 'Empleados', value: employees.length },
          { label: 'Período', value: `${fmtDate(from)} al ${fmtDate(to)}` },
          { label: 'Formato', value: 'Excel / CSV', hint: 'Listo para importar en el sistema de sueldos' },
        ],
        columns: [
          { key: 'legajo', label: 'Legajo' }, { key: 'dni', label: 'DNI' }, { key: 'empleado', label: 'Apellido y nombre' }, { key: 'sector', label: 'Sector' },
          { key: 'dias', label: 'Días trabajados', type: 'number' }, { key: 'horas', label: 'Horas trabajadas', type: 'hours' },
          { key: 'tardanzas', label: 'Tardanzas', type: 'number' }, { key: 'minTarde', label: 'Minutos de tardanza', type: 'number' },
          { key: 'ausJust', label: 'Ausencias justificadas', type: 'number' }, { key: 'ausInj', label: 'Ausencias injustificadas', type: 'number' },
          { key: 'licencia', label: 'Días de licencia', type: 'number' }, { key: 'extraAprob', label: 'Horas extra aprobadas', type: 'hours' },
          { key: 'extraPend', label: 'Horas extra pendientes', type: 'hours' },
        ],
        rows: employees.map((e) => {
          const rows = perEmp.get(e.id)?.rows ?? [];
          const abs = rows.filter((a) => a.status === 'AUSENTE');
          const just = abs.filter((a) => a.incidents.some((i) => i.type === 'AUSENCIA' && i.status === 'JUSTIFICADA')).length;
          const lv = leaves.filter((l) => l.employeeId === e.id).reduce((s, l) => {
            const a = l.startDate < from ? from : l.startDate;
            const b = l.endDate > to ? to : l.endDate;
            return s + Math.round((b.getTime() - a.getTime()) / 86400000) + 1;
          }, 0);
          const eot = ot.filter((i) => i.employeeId === e.id);
          return {
            legajo: e.legajo, dni: e.dni, empleado: `${e.lastName}, ${e.firstName}`, sector: e.sector.name,
            dias: rows.filter((a) => a.firstInAt).length, horas: h(rows.reduce((s, a) => s + a.workedMinutes, 0)),
            tardanzas: rows.filter((a) => a.lateMinutes > 0).length, minTarde: rows.reduce((s, a) => s + a.lateMinutes, 0),
            ausJust: just, ausInj: abs.length - just, licencia: lv,
            extraAprob: h(eot.filter((i) => i.status === 'APROBADA').reduce((s, i) => s + (i.minutes ?? 0), 0)),
            extraPend: h(eot.filter((i) => !['APROBADA', 'RECHAZADA'].includes(i.status)).reduce((s, i) => s + (i.minutes ?? 0), 0)),
          };
        }),
      };
    }
  }
}

reportsRouter.get(
  '/:key',
  requirePerm('reports.view'),
  ah(async (req, res) => {
    const key = z.enum(REPORTS).parse(req.params.key);
    res.json(await buildReport(key, me(req), req.query as Record<string, unknown>));
  }),
);

reportsRouter.get(
  '/:key/export',
  requirePerm('reports.export'),
  ah(async (req, res) => {
    const u = me(req);
    const key = z.enum(REPORTS).parse(req.params.key);
    const format = z.enum(['csv', 'xlsx']).parse(req.query.format ?? 'xlsx');
    const rep = await buildReport(key, u, req.query as Record<string, unknown>);
    const company = await prisma.company.findUniqueOrThrow({ where: { id: u.companyId } });
    const stamp = `${DateTime.fromJSDate(rep.from, { zone: 'utc' }).toFormat('yyyyMMdd')}-${DateTime.fromJSDate(rep.to, { zone: 'utc' }).toFormat('yyyyMMdd')}`;
    const filename = `geoficha-${key}-${stamp}.${format}`;
    await prisma.exportJob.create({ data: { companyId: u.companyId, userId: u.id, report: key, format, params: req.query as object, rowCount: rep.rows.length } });
    await audit({ companyId: u.companyId, userId: u.id, action: 'EXPORTACION', entity: 'Reporte', summary: `Exportó "${rep.title}" (${format.toUpperCase()}, ${rep.rows.length} filas)`, after: { periodo: `${fmtDate(rep.from)} – ${fmtDate(rep.to)}` }, ip: req.ip });

    if (format === 'csv') {
      const esc = (v: unknown) => {
        const s = v == null ? '' : String(v);
        return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const lines = [rep.columns.map((c) => esc(c.label)).join(';'), ...rep.rows.map((r) => rep.columns.map((c) => esc(typeof r[c.key] === 'number' ? String(r[c.key]).replace('.', ',') : r[c.key])).join(';'))];
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.send('﻿' + lines.join('\r\n'));
    }
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Sodium GeoFicha';
    const ws = wb.addWorksheet(rep.title.slice(0, 30));
    ws.addRow([`${company.name} — ${rep.title}`]).font = { bold: true, size: 14 };
    ws.addRow([`Período: ${fmtDate(rep.from)} al ${fmtDate(rep.to)} · Generado por ${u.name} el ${DateTime.now().setZone(u.timezone).toFormat('dd/MM/yyyy HH:mm')} · Datos de demostración`]);
    ws.addRow([]);
    const header = ws.addRow(rep.columns.map((c) => c.label));
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    header.eachCell((c) => (c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1D4ED8' } }));
    rep.rows.forEach((r) => ws.addRow(rep.columns.map((c) => r[c.key])));
    rep.columns.forEach((c, i) => (ws.getColumn(i + 1).width = Math.max(12, c.label.length + 4, c.key === 'empleado' ? 28 : 0)));
    ws.views = [{ state: 'frozen', ySplit: 4 }];
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    await wb.xlsx.write(res);
    res.end();
  }),
);
