import { prisma } from '../db';
import { config } from '../config';
import { fmtTime } from '../lib/time';
import { jornadaWhere, recomputeAttendance } from './attendance';
import { registerClock } from './clock';
import { openIncident } from './incidents';
import { expireOverdueChecks } from './presence';
import { getSettings } from './settings';

/**
 * Motor de asistencia. Se ejecuta periódicamente y:
 *  1. (solo demo) simula fichajes normales al inicio/fin de turno para que la jornada avance sola;
 *  2. vence controles de presencia no respondidos;
 *  3. detecta ausencias (turno iniciado + margen sin entrada);
 *  4. detecta fichajes incompletos (turno terminado + margen sin salida).
 */
export async function runEngine(companyId: string, now = new Date()) {
  const settings = await getSettings(companyId);
  const company = await prisma.company.findUniqueOrThrow({ where: { id: companyId } });
  let changes = 0;

  // Corte del servicio: si el motor no corrió por un buen rato, mientras estuvo caído nadie pudo fichar.
  // Las ausencias de ese período no se generan solas (serían falsas); quedan para revisar a mano.
  const gapLimit = Math.max(10 * 60000, config.engineIntervalSeconds * 1000 * 5);
  const last = settings.engineHeartbeatAt;
  const outage = last && now.getTime() - last.getTime() > gapLimit ? { from: last, to: now } : settings.outageFrom && settings.outageTo ? { from: settings.outageFrom, to: settings.outageTo } : null;
  if (last && now.getTime() - last.getTime() > gapLimit) {
    await prisma.companySettings.update({ where: { companyId }, data: { outageFrom: last, outageTo: now } });
    await prisma.auditLog.create({
      data: { companyId, action: 'SISTEMA_CORTE', entity: 'Sistema', summary: `El servicio estuvo sin funcionar de ${fmtTime(last)} a ${fmtTime(now)}. Las ausencias de ese período no se generaron automáticamente.` },
    });
    if (config.demoLive) changes += await demoCatchUp(companyId, last, now);
  }
  await prisma.companySettings.update({ where: { companyId }, data: { engineHeartbeatAt: now } });
  const inOutage = (d: Date) => !!outage && d >= outage.from && d <= outage.to;

  if (config.demoLive) changes += await demoLife(companyId, now);

  changes += await expireOverdueChecks(companyId, now);

  // Ausencias
  const candidates = await prisma.attendance.findMany({
    where: {
      ...jornadaWhere(companyId, now, company.timezone),
      firstInAt: null,
      status: { in: ['PROGRAMADO', 'AUSENTE'] },
      assignment: { startAt: { lt: new Date(now.getTime() - settings.absenceGraceMinutes * 60000) }, status: { not: 'CANCELADO' } },
    },
    include: { assignment: { include: { shift: true } }, employee: true },
  });
  for (const a of candidates) {
    if (inOutage(new Date(a.assignment.startAt.getTime() + settings.absenceGraceMinutes * 60000))) continue;
    const updated = await recomputeAttendance(a.id, prisma, now);
    if (updated.status !== 'AUSENTE') continue;
    const r = await openIncident({
      companyId,
      employeeId: a.employeeId,
      attendanceId: a.id,
      type: 'AUSENCIA',
      title: 'Ausencia detectada',
      description: `Turno ${a.assignment.shift.name}: ${fmtTime(a.assignment.startAt)} a ${fmtTime(a.assignment.endAt)}. No registró su entrada.`,
      expectedValue: fmtTime(a.assignment.startAt),
      registeredValue: 'Sin entrada',
      occurredAt: new Date(a.assignment.startAt.getTime() + settings.absenceGraceMinutes * 60000),
      dedupeKey: `ABS:${a.id}`,
      isSimulated: a.assignment.notes?.includes('[simulador]') ?? false,
    });
    if (r.created) changes++;
  }

  // Fichajes incompletos
  const open = await prisma.attendance.findMany({
    where: {
      companyId,
      firstInAt: { not: null },
      lastOutAt: null,
      incidents: { none: { type: 'FICHAJE_INCOMPLETO' } },
      assignment: { endAt: { lt: new Date(now.getTime() - settings.incompleteGraceMinutes * 60000), gt: new Date(now.getTime() - 3 * 86400000) } },
    },
    include: { assignment: true },
  });
  for (const a of open) {
    if (inOutage(new Date(a.assignment.endAt.getTime() + settings.incompleteGraceMinutes * 60000))) continue;
    await recomputeAttendance(a.id, prisma, now);
    const r = await openIncident({
      companyId,
      employeeId: a.employeeId,
      attendanceId: a.id,
      type: 'FICHAJE_INCOMPLETO',
      title: 'Fichaje incompleto',
      description: `Registró entrada a las ${fmtTime(a.firstInAt)} pero no registró salida. El turno terminaba a las ${fmtTime(a.assignment.endAt)}.`,
      expectedValue: fmtTime(a.assignment.endAt),
      registeredValue: 'Sin salida',
      occurredAt: new Date(a.assignment.endAt.getTime() + settings.incompleteGraceMinutes * 60000),
      dedupeKey: `INC:${a.id}`,
    });
    if (r.created) changes++;
  }
  return changes;
}

/** Demo: tras un corte, registra a la hora prevista los fichajes normales que se habrían hecho mientras el servicio no funcionaba. */
async function demoCatchUp(companyId: string, from: Date, to: Date) {
  let n = 0;
  const missedIn = await prisma.attendance.findMany({
    where: { companyId, status: 'PROGRAMADO', firstInAt: null, assignment: { startAt: { gte: from, lte: to }, status: { not: 'CANCELADO' }, NOT: { notes: { contains: '[simulador]' } } } },
    include: { assignment: true, employee: true },
  });
  for (const a of missedIn) {
    await registerClock({
      companyId, employeeId: a.employeeId, type: 'ENTRADA', source: a.employee.usesKiosk ? 'KIOSCO' : 'APP', simLocation: 'DENTRO',
      device: a.employee.usesKiosk ? { fingerprint: `kiosco-${a.employee.siteId}`, platform: 'Tablet', model: 'Kiosco' } : { fingerprint: `dev-${a.employeeId}`, platform: 'Android', model: 'Teléfono personal' },
      attendanceId: a.id, at: new Date(a.assignment.startAt.getTime() - 3 * 60000),
    });
    n++;
  }
  const missedOut = await prisma.attendance.findMany({
    where: { companyId, firstInAt: { not: null }, lastOutAt: null, status: { in: ['PRESENTE', 'TARDE'] }, assignment: { endAt: { gte: from, lte: to }, NOT: { notes: { contains: '[simulador]' } } } },
    include: { assignment: true, employee: true },
  });
  for (const a of missedOut) {
    await registerClock({
      companyId, employeeId: a.employeeId, type: 'SALIDA', source: a.employee.usesKiosk ? 'KIOSCO' : 'APP', simLocation: 'DENTRO',
      device: a.employee.usesKiosk ? { fingerprint: `kiosco-${a.employee.siteId}`, platform: 'Tablet', model: 'Kiosco' } : { fingerprint: `dev-${a.employeeId}`, platform: 'Android', model: 'Teléfono personal' },
      attendanceId: a.id, at: new Date(a.assignment.endAt.getTime() + 2 * 60000),
    });
    n++;
  }
  return n;
}

/** Simulación de actividad normal: entradas y salidas puntuales de quienes no tienen un caso de demo asignado. */
async function demoLife(companyId: string, now: Date) {
  let n = 0;
  const toClockIn = await prisma.attendance.findMany({
    where: {
      companyId,
      status: 'PROGRAMADO',
      firstInAt: null,
      assignment: {
        startAt: { lte: new Date(now.getTime() + 8 * 60000), gte: new Date(now.getTime() - 4 * 60000) },
        NOT: { notes: { contains: '[simulador]' } },
      },
    },
    include: { assignment: true, employee: true },
  });
  for (const a of toClockIn) {
    await registerClock({
      companyId,
      employeeId: a.employeeId,
      type: 'ENTRADA',
      source: a.employee.usesKiosk ? 'KIOSCO' : 'APP',
      simLocation: 'DENTRO',
      device: a.employee.usesKiosk ? { fingerprint: `kiosco-${a.employee.siteId}`, platform: 'Tablet', model: 'Kiosco' } : { fingerprint: `dev-${a.employeeId}`, platform: 'Android', model: 'Teléfono personal' },
      attendanceId: a.id,
      at: now,
    });
    n++;
  }
  const toClockOut = await prisma.attendance.findMany({
    where: {
      companyId,
      status: { in: ['PRESENTE', 'TARDE'] },
      lastOutAt: null,
      firstInAt: { not: null },
      assignment: { endAt: { lte: now, gte: new Date(now.getTime() - 6 * 60000) } },
    },
    include: { employee: true },
  });
  for (const a of toClockOut) {
    await registerClock({
      companyId,
      employeeId: a.employeeId,
      type: 'SALIDA',
      source: a.employee.usesKiosk ? 'KIOSCO' : 'APP',
      simLocation: 'DENTRO',
      device: a.employee.usesKiosk ? { fingerprint: `kiosco-${a.employee.siteId}`, platform: 'Tablet', model: 'Kiosco' } : { fingerprint: `dev-${a.employeeId}`, platform: 'Android', model: 'Teléfono personal' },
      attendanceId: a.id,
      at: now,
    });
    n++;
  }
  return n;
}

let running = false;
export function startEngine() {
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const companies = await prisma.company.findMany({ where: { status: { not: 'SUSPENDIDA' } }, select: { id: true } });
      for (const c of companies) await runEngine(c.id);
    } catch (e) {
      console.error('[motor] error', e);
    } finally {
      running = false;
    }
  };
  setTimeout(tick, 5000);
  return setInterval(tick, config.engineIntervalSeconds * 1000);
}
