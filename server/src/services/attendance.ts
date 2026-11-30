import type { AttendanceStatus, Prisma } from '@prisma/client';
import { prisma } from '../db';
import { addDays, minutesBetween, todayDate } from '../lib/time';
import { getSettings } from './settings';
import { OPEN_STATUSES } from './incidents';

/** Estados que significan "la persona fichó entrada y está dentro de su turno". */
export const ON_SITE_STATUSES: AttendanceStatus[] = [
  'PRESENTE', 'TARDE', 'FUERA_DE_SEDE', 'CONTROL_PENDIENTE', 'CONTROL_INCUMPLIDO', 'SOSPECHOSO',
];

export const effectiveTime = (e: { timestamp: Date; correctedTimestamp: Date | null }) => e.correctedTimestamp ?? e.timestamp;

/**
 * Filtro de la "jornada de hoy": turnos cuya fecha laboral es hoy
 * y turnos iniciados ayer que siguen en curso (noche, guardias de 24 h).
 */
export function jornadaWhere(companyId: string, now = new Date(), tz?: string): Prisma.AttendanceWhereInput {
  const today = todayDate(tz);
  return {
    companyId,
    OR: [{ date: today }, { date: addDays(today, -1), assignment: { endAt: { gt: now } } }],
    assignment: { status: { not: 'CANCELADO' } },
  };
}

/** Recalcula el estado de una asistencia a partir de sus fichajes, controles, licencias e incidencias. */
export async function recomputeAttendance(attendanceId: string, tx: Prisma.TransactionClient = prisma, now = new Date()) {
  const att = await tx.attendance.findUniqueOrThrow({
    where: { id: attendanceId },
    include: {
      assignment: { include: { shift: true } },
      clockEvents: { where: { status: { not: 'RECHAZADO' } } },
      presenceChecks: { orderBy: { requestedAt: 'desc' }, take: 1, include: { incidents: true } },
    },
  });
  const settings = await getSettings(att.companyId);
  const { assignment } = att;
  const shift = assignment.shift;
  const start = assignment.startAt;
  const end = assignment.endAt;

  const events = att.clockEvents
    .map((e) => ({ ...e, at: effectiveTime(e) }))
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  const firstIn = events.find((e) => e.type === 'ENTRADA');
  const lastOut = firstIn ? [...events].reverse().find((e) => e.type === 'SALIDA' && e.at >= firstIn.at) : undefined;

  const tolIn = shift.toleranceInMinutes ?? settings.lateToleranceMinutes;
  const tolOut = shift.toleranceOutMinutes ?? settings.earlyLeaveToleranceMin;
  const otAfter = shift.overtimeAfterMinutes ?? settings.overtimeThresholdMinutes;

  const lateRaw = firstIn ? minutesBetween(start, firstIn.at) : 0;
  const lateMinutes = lateRaw > tolIn ? lateRaw : 0;
  const earlyRaw = lastOut ? minutesBetween(lastOut.at, end) : 0;
  const earlyLeaveMinutes = earlyRaw > tolOut ? earlyRaw : 0;
  const otRaw = lastOut ? minutesBetween(end, lastOut.at) : 0;
  const overtimeMinutes = otRaw > otAfter ? otRaw : 0;
  const workedMinutes = firstIn ? Math.max(0, minutesBetween(firstIn.at, lastOut?.at ?? (now < end ? now : end))) : 0;

  const onLeave = await tx.leaveRequest.findFirst({
    where: {
      employeeId: att.employeeId,
      status: 'APROBADA',
      type: { in: ['LICENCIA', 'ENFERMEDAD', 'VACACIONES', 'PERMISO'] },
      startDate: { lte: att.date },
      endDate: { gte: att.date },
    },
  });

  let status: AttendanceStatus;
  const lastCheck = att.presenceChecks[0];
  if (onLeave && !firstIn) {
    status = 'LICENCIA';
  } else if (!firstIn) {
    status = now.getTime() > start.getTime() + settings.absenceGraceMinutes * 60000 ? 'AUSENTE' : 'PROGRAMADO';
  } else if (lastOut) {
    status = 'SALIDA_REGISTRADA';
  } else if (now.getTime() > end.getTime() + settings.incompleteGraceMinutes * 60000) {
    status = 'INCOMPLETO';
  } else if (events.some((e) => e.status === 'SOSPECHOSO')) {
    status = 'SOSPECHOSO';
  } else if (
    events.some((e) => e.geofenceStatus === 'FUERA' && e.status === 'A_REVISAR') ||
    (lastCheck?.status === 'FUERA_DE_SEDE' && lastCheck.incidents.some((i) => OPEN_STATUSES.includes(i.status)))
  ) {
    status = 'FUERA_DE_SEDE';
  } else if (
    lastCheck?.status === 'NO_RESPONDIDO' &&
    lastCheck.incidents.some((i) => OPEN_STATUSES.includes(i.status))
  ) {
    status = 'CONTROL_INCUMPLIDO';
  } else if (lastCheck?.status === 'PENDIENTE') {
    status = 'CONTROL_PENDIENTE';
  } else if (lateMinutes > 0) {
    status = 'TARDE';
  } else {
    status = 'PRESENTE';
  }

  return tx.attendance.update({
    where: { id: att.id },
    data: {
      status,
      firstInAt: firstIn?.at ?? null,
      lastOutAt: lastOut?.at ?? null,
      lateMinutes,
      earlyLeaveMinutes,
      overtimeMinutes,
      workedMinutes,
      lastCheckAt: lastCheck?.requestedAt ?? null,
      lastCheckStatus: lastCheck?.status ?? null,
    },
  });
}

/** Busca la asistencia (turno) a la que corresponde un fichaje en un instante dado. */
export async function findAttendanceFor(employeeId: string, at: Date, tx: Prisma.TransactionClient = prisma) {
  const candidates = await tx.attendance.findMany({
    where: {
      employeeId,
      assignment: {
        status: { not: 'CANCELADO' },
        startAt: { lte: new Date(at.getTime() + 3 * 3600000) },
        endAt: { gte: new Date(at.getTime() - 6 * 3600000) },
      },
    },
    include: { assignment: true },
  });
  if (candidates.length === 0) return null;
  // El turno cuyo intervalo está más cerca del instante.
  const dist = (a: (typeof candidates)[number]) =>
    at < a.assignment.startAt ? a.assignment.startAt.getTime() - at.getTime() : at > a.assignment.endAt ? at.getTime() - a.assignment.endAt.getTime() : 0;
  return candidates.sort((a, b) => dist(a) - dist(b))[0];
}
