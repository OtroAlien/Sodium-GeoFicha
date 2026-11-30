import type { Prisma, TriggerSource } from '@prisma/client';
import { prisma } from '../db';
import { HttpError } from '../lib/http';
import { fmtTime, minutesBetween } from '../lib/time';
import { recomputeAttendance } from './attendance';
import { getBiometricProvider, type BioOutcome } from './biometrics';
import { createEvidence } from './evidence';
import { evaluateGeofence, simulatedReading, type GeoReading, type SimLocation } from './geofence';
import { openIncident } from './incidents';
import { notifyUsers } from './notifications';
import { getSettings } from './settings';

/** Solicita un control de presencia a un empleado que está dentro de su turno. */
export async function requestPresenceCheck(params: {
  companyId: string;
  employeeId: string;
  triggeredBy: TriggerSource;
  at?: Date;
  responseMinutes?: number;
  attempt?: number;
  isSimulated?: boolean;
  tx?: Prisma.TransactionClient;
}) {
  const db = params.tx ?? prisma;
  const at = params.at ?? new Date();
  const settings = await getSettings(params.companyId);
  const attendance = await db.attendance.findFirst({
    where: {
      companyId: params.companyId,
      employeeId: params.employeeId,
      firstInAt: { not: null },
      lastOutAt: null,
      assignment: { startAt: { lte: at }, endAt: { gte: new Date(at.getTime() - 3600000) } },
    },
  });
  if (!attendance) {
    throw new HttpError(409, 'El empleado no está dentro de un turno en curso. Los controles solo se realizan durante la jornada laboral.');
  }
  const pending = await db.presenceCheck.findFirst({ where: { employeeId: params.employeeId, status: 'PENDIENTE' } });
  if (pending) throw new HttpError(409, 'El empleado ya tiene un control de presencia pendiente.');

  const minutes = params.responseMinutes ?? settings.presence.responseMinutes;
  const check = await db.presenceCheck.create({
    data: {
      companyId: params.companyId,
      employeeId: params.employeeId,
      attendanceId: attendance.id,
      requestedAt: at,
      dueAt: new Date(at.getTime() + minutes * 60000),
      triggeredBy: params.triggeredBy,
      attempt: params.attempt ?? 1,
      isSimulated: !!params.isSimulated,
    },
  });
  const user = await db.user.findFirst({ where: { employeeId: params.employeeId } });
  if (user) {
    await notifyUsers({
      companyId: params.companyId,
      userIds: [user.id],
      employeeId: params.employeeId,
      type: 'CONTROL_SOLICITADO',
      priority: 'ATENCION',
      title: 'Control de presencia',
      message: `Confirmá tu presencia antes de las ${fmtTime(check.dueAt)}: selfie rápida y ubicación.`,
      channels: ['PUSH'],
      createdAt: at,
      tx: db,
    });
  }
  await recomputeAttendance(attendance.id, db, at);
  return check;
}

/** Respuesta del empleado al control. */
export async function respondPresenceCheck(params: {
  checkId: string;
  companyId: string;
  at?: Date;
  reading?: GeoReading | null;
  simLocation?: SimLocation;
  face?: BioOutcome;
  isSimulated?: boolean;
  tx?: Prisma.TransactionClient;
}) {
  const db = params.tx ?? prisma;
  const at = params.at ?? new Date();
  const check = await db.presenceCheck.findFirst({
    where: { id: params.checkId, companyId: params.companyId },
    include: { employee: { include: { site: true, authorizedSites: true, sector: true } } },
  });
  if (!check) throw new HttpError(404, 'Control no encontrado');
  if (check.status !== 'PENDIENTE') throw new HttpError(409, 'Este control ya fue respondido o venció.');
  if (at > check.dueAt) throw new HttpError(409, 'El tiempo para responder este control ya venció.');

  const settings = await getSettings(params.companyId);
  const emp = check.employee;
  const sites = [emp.site, ...emp.authorizedSites.filter((s) => s.id !== emp.siteId)];
  const reading = params.reading ?? (params.simLocation ? simulatedReading(emp.site, params.simLocation) : null);
  const geo = evaluateGeofence(reading, sites, settings.gpsMinAccuracyMeters);
  const bio = await getBiometricProvider().verify({ employeeId: emp.id, simulate: params.face ?? 'APROBADO' });
  const evidence = await createEvidence({ companyId: params.companyId, employeeId: emp.id, kind: 'SELFIE', retentionDays: settings.photoRetentionDays, at }, db);

  const status = geo.status === 'FUERA' ? 'FUERA_DE_SEDE' : bio.faceResult !== 'APROBADO' ? 'FALLIDO' : 'RESPONDIDO';
  const updated = await db.presenceCheck.update({
    where: { id: check.id },
    data: {
      status,
      respondedAt: at,
      lat: reading?.lat ?? null,
      lng: reading?.lng ?? null,
      distanceMeters: geo.distance,
      geofenceStatus: geo.status,
      faceResult: bio.faceResult,
      evidenceId: evidence.id,
    },
  });

  const common = {
    companyId: params.companyId,
    employeeId: emp.id,
    attendanceId: check.attendanceId,
    presenceCheckId: check.id,
    occurredAt: at,
    isSimulated: !!params.isSimulated,
    createdAt: at,
    tx: db,
  };
  if (status === 'FUERA_DE_SEDE') {
    await openIncident({
      ...common,
      type: 'FUERA_DE_GEOCERCA',
      title: 'Fuera de sede durante el turno',
      description: `En el control de las ${fmtTime(check.requestedAt)} la ubicación estaba a ${((geo.distance ?? 0) / 1000).toFixed(1)} km de ${geo.site?.name ?? 'la sede asignada'}.`,
      expectedValue: geo.site?.name ?? null,
      registeredValue: `${geo.distance} m`,
      dedupeKey: `CHKGEO:${check.id}`,
    });
  } else if (status === 'FALLIDO') {
    await openIncident({
      ...common,
      type: 'ERROR_RECONOCIMIENTO',
      title: 'Control con validación facial fallida',
      description: `${bio.reason ?? 'No se pudo validar el rostro.'} Respondió dentro de la sede; queda pendiente de revisión.`,
      dedupeKey: `CHKFACE:${check.id}`,
    });
  }
  if (check.attendanceId) await recomputeAttendance(check.attendanceId, db, at);
  return updated;
}

/** Marca como no respondidos los controles vencidos y genera la incidencia correspondiente. */
export async function expireOverdueChecks(companyId?: string, now = new Date(), tx: Prisma.TransactionClient = prisma) {
  const overdue = await tx.presenceCheck.findMany({
    where: { status: 'PENDIENTE', dueAt: { lt: now }, ...(companyId ? { companyId } : {}) },
    include: { employee: { include: { sector: true } } },
  });
  for (const c of overdue) {
    await tx.presenceCheck.update({ where: { id: c.id }, data: { status: 'NO_RESPONDIDO' } });
    const waited = minutesBetween(c.requestedAt, c.dueAt);
    await openIncident({
      companyId: c.companyId,
      employeeId: c.employeeId,
      attendanceId: c.attendanceId,
      presenceCheckId: c.id,
      type: 'CONTROL_NO_RESPONDIDO',
      title: 'Control de presencia no respondido',
      description: `Se solicitó un control a las ${fmtTime(c.requestedAt)} y no respondió en los ${waited} minutos permitidos${c.attempt > 1 ? ` (intento ${c.attempt})` : ''}.`,
      expectedValue: `Responder antes de ${fmtTime(c.dueAt)}`,
      registeredValue: 'Sin respuesta',
      minutes: waited,
      occurredAt: c.dueAt,
      isSimulated: c.isSimulated,
      dedupeKey: `CHK:${c.id}`,
      createdAt: c.dueAt,
      tx,
    });
    if (c.attendanceId) await recomputeAttendance(c.attendanceId, tx, now);
  }
  return overdue.length;
}
