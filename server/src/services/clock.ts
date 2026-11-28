import type { ClockSource, ClockStatus, ClockType, Prisma } from '@prisma/client';
import { prisma } from '../db';
import { distanceMeters } from '../lib/geo';
import { HttpError } from '../lib/http';
import { fmtTime } from '../lib/time';
import { effectiveTime, findAttendanceFor, recomputeAttendance } from './attendance';
import { getBiometricProvider, type BioOutcome } from './biometrics';
import { createEvidence } from './evidence';
import { evaluateGeofence, simulatedReading, type GeoReading, type SimLocation } from './geofence';
import { openIncident } from './incidents';
import { scoreRisk, signal, type RiskSignal } from './risk';
import { getSettings } from './settings';

export interface DeviceInput {
  fingerprint: string;
  platform?: string;
  model?: string;
  isRooted?: boolean;
  isEmulator?: boolean;
  mockLocationApp?: boolean;
  integrity?: 'OK' | 'DUDOSA' | 'COMPROMETIDA';
  vpn?: boolean;
  wifiSsid?: string | null;
  beaconId?: string | null;
}

export interface ClockInput {
  companyId: string;
  employeeId: string;
  type: ClockType;
  at?: Date;
  source: ClockSource;
  reading?: GeoReading | null;
  simLocation?: SimLocation; // demo: genera la lectura en el servidor
  device?: DeviceInput | null;
  face?: BioOutcome;
  liveness?: BioOutcome;
  isSimulated?: boolean;
  actorUserId?: string | null;
  attendanceId?: string; // forzar asistencia (seed / simulador)
  skipNotifications?: boolean;
  tx?: Prisma.TransactionClient;
}

export interface ClockResult {
  eventId: string;
  status: ClockStatus;
  geofence: string;
  distance: number | null;
  siteName: string | null;
  riskScore: number;
  signals: RiskSignal[];
  faceResult: string;
  livenessResult: string;
  messages: string[];
  incidents: { id: string; number: number; title: string }[];
}

export async function registerClock(input: ClockInput): Promise<ClockResult> {
  const db = input.tx ?? prisma;
  const at = input.at ?? new Date();
  const settings = await getSettings(input.companyId);
  const employee = await db.employee.findFirst({
    where: { id: input.employeeId, companyId: input.companyId },
    include: { site: true, authorizedSites: true, sector: true },
  });
  if (!employee) throw new HttpError(404, 'Empleado no encontrado');

  const attendance = input.attendanceId
    ? await db.attendance.findUniqueOrThrow({ where: { id: input.attendanceId }, include: { assignment: true } })
    : await findAttendanceFor(employee.id, at, db);

  const sites = [employee.site, ...employee.authorizedSites.filter((s) => s.id !== employee.siteId)];
  const reading = input.reading ?? (input.simLocation ? simulatedReading(employee.site, input.simLocation) : null);
  const geo = evaluateGeofence(reading, sites, settings.gpsMinAccuracyMeters);

  const signals: RiskSignal[] = [];
  const messages: string[] = [];

  // ── Dispositivo e integridad
  let deviceId: string | null = null;
  if (input.device) {
    const d = input.device;
    const existing = await db.device.findUnique({ where: { companyId_fingerprint: { companyId: input.companyId, fingerprint: d.fingerprint } } });
    const otherDevices = await db.device.count({ where: { employeeId: employee.id, NOT: { fingerprint: d.fingerprint } } });
    const device = existing
      ? await db.device.update({
          where: { id: existing.id },
          data: {
            lastSeenAt: at,
            isRooted: d.isRooted ?? existing.isRooted,
            isEmulator: d.isEmulator ?? existing.isEmulator,
            mockLocationApp: d.mockLocationApp ?? existing.mockLocationApp,
            integrity: d.integrity ?? existing.integrity,
          },
        })
      : await db.device.create({
          data: {
            companyId: input.companyId,
            employeeId: input.source === 'KIOSCO' ? null : employee.id,
            kind: input.source === 'KIOSCO' ? 'KIOSCO' : 'MOVIL',
            platform: d.platform ?? 'Android',
            model: d.model ?? 'Desconocido',
            fingerprint: d.fingerprint,
            isRooted: !!d.isRooted,
            isEmulator: !!d.isEmulator,
            mockLocationApp: !!d.mockLocationApp,
            integrity: d.integrity ?? 'OK',
            firstSeenAt: at,
            lastSeenAt: at,
          },
        });
    deviceId = device.id;
    if (device.mockLocationApp) signals.push(signal('MOCK_LOCATION'));
    if (device.isRooted) signals.push(signal('ROOTED'));
    if (device.isEmulator) signals.push(signal('EMULATOR'));
    if (device.integrity === 'COMPROMETIDA') signals.push(signal('INTEGRITY_FAIL'));
    if (!existing && otherDevices > 0 && input.source !== 'KIOSCO') signals.push(signal('NEW_DEVICE'));
    if (d.vpn) signals.push(signal('VPN_IP'));
    if (d.wifiSsid && geo.site?.wifiSsids.includes(d.wifiSsid)) signals.push(signal('WIFI_MATCH'));
    if (d.beaconId && geo.site?.beaconIds.includes(d.beaconId)) signals.push(signal('BEACON_MATCH'));
  }

  // ── Ubicación
  if (reading) {
    if (reading.accuracy <= 2) signals.push(signal('STATIC_SIGNAL'));
    if (reading.accuracy > settings.gpsMinAccuracyMeters) signals.push(signal('LOW_ACCURACY'));
    if (geo.status === 'FUERA') signals.push(signal('OUTSIDE_GEOFENCE'));
    // Saltos imposibles: velocidad respecto de la última lectura conocida en las últimas 3 horas.
    const prev = await db.clockEvent.findFirst({
      where: { employeeId: employee.id, lat: { not: null }, timestamp: { gte: new Date(at.getTime() - 3 * 3600000), lt: at } },
      orderBy: { timestamp: 'desc' },
    });
    if (prev?.lat != null && prev.lng != null) {
      const km = distanceMeters(prev.lat, prev.lng, reading.lat, reading.lng) / 1000;
      const hours = Math.max((at.getTime() - prev.timestamp.getTime()) / 3600000, 1 / 60);
      if (km > 5 && km / hours > 200) signals.push(signal('IMPOSSIBLE_JUMP'));
    }
  }
  if (input.simLocation === 'GPS_FALSO' && !signals.some((s) => s.code === 'IMPOSSIBLE_JUMP')) {
    signals.push(signal('IMPOSSIBLE_JUMP'));
  }

  // ── Biometría (proveedor simulado en la demo)
  const bio = await getBiometricProvider().verify({ employeeId: employee.id, simulate: input.face ?? 'APROBADO', livenessSimulate: input.liveness });
  if (input.source === 'MANUAL') {
    bio.faceResult = 'APROBADO';
  }
  if (bio.faceResult === 'FALLIDO') signals.push(signal('FACE_FAILED'));
  if (bio.faceResult === 'SOSPECHOSO') signals.push(signal('FACE_SUSPICIOUS'));
  if (bio.livenessResult !== 'APROBADO') signals.push(signal('LIVENESS_FAILED'));

  const risk = scoreRisk(signals);

  // ── Duplicados
  const dup = await db.clockEvent.findFirst({
    where: { employeeId: employee.id, type: input.type, status: { not: 'RECHAZADO' }, timestamp: { gte: new Date(at.getTime() - 15 * 60000), lte: at } },
    orderBy: { timestamp: 'desc' },
  });

  // ── Estado del fichaje (nunca se bloquea por fallas técnicas: queda pendiente de revisión)
  let status: ClockStatus = 'CORRECTO';
  if (risk.score >= settings.riskReviewThreshold) status = 'SOSPECHOSO';
  else if (geo.status === 'FUERA') status = 'A_REVISAR';
  else if (bio.faceResult !== 'APROBADO' || geo.status === 'IMPRECISA' || geo.status === 'NO_DISPONIBLE') status = 'PENDIENTE';
  if (dup) status = status === 'CORRECTO' ? 'A_REVISAR' : status;
  if (input.source === 'MANUAL') status = 'CORREGIDO';

  const evidence =
    input.source !== 'MANUAL'
      ? await createEvidence({ companyId: input.companyId, employeeId: employee.id, kind: 'SELFIE', retentionDays: settings.photoRetentionDays, at }, db)
      : null;

  const event = await db.clockEvent.create({
    data: {
      companyId: input.companyId,
      employeeId: employee.id,
      attendanceId: attendance?.id ?? null,
      type: input.type,
      timestamp: at,
      siteId: geo.site?.id ?? employee.siteId,
      lat: reading?.lat ?? null,
      lng: reading?.lng ?? null,
      accuracyMeters: reading?.accuracy ?? null,
      distanceMeters: geo.distance,
      geofenceStatus: input.simLocation === 'GPS_FALSO' ? 'SOSPECHOSA' : geo.status,
      deviceId,
      source: input.source,
      faceResult: input.source === 'MANUAL' ? 'NO_REALIZADO' : bio.faceResult,
      faceScore: input.source === 'MANUAL' ? null : bio.faceScore,
      livenessResult: input.source === 'MANUAL' ? 'NO_REALIZADO' : bio.livenessResult,
      riskScore: risk.score,
      riskSignals: signals as unknown as Prisma.InputJsonValue,
      status,
      evidenceId: evidence?.id ?? null,
      isSimulated: !!input.isSimulated,
      createdAt: at,
    },
  });
  if (signals.length > 0) {
    await db.riskAssessment.create({
      data: { companyId: input.companyId, clockEventId: event.id, score: risk.score, level: risk.level, signals: signals as unknown as Prisma.InputJsonValue, createdAt: at },
    });
  }

  const incidents: ClockResult['incidents'] = [];
  const common = {
    companyId: input.companyId,
    employeeId: employee.id,
    attendanceId: attendance?.id ?? null,
    clockEventId: event.id,
    occurredAt: at,
    isSimulated: !!input.isSimulated,
    notify: !input.skipNotifications,
    createdAt: at,
    tx: db,
  };
  const push = (r: Awaited<ReturnType<typeof openIncident>>) => {
    if (r.created) incidents.push({ id: r.incident.id, number: r.incident.number, title: r.incident.title });
  };
  const typeLabel = input.type === 'ENTRADA' ? 'entrada' : 'salida';

  if (status === 'SOSPECHOSO') {
    const gpsRelated = signals.some((s) => ['MOCK_LOCATION', 'IMPOSSIBLE_JUMP', 'STATIC_SIGNAL', 'ROOTED', 'EMULATOR', 'INTEGRITY_FAIL'].includes(s.code));
    push(
      await openIncident({
        ...common,
        type: gpsRelated ? 'GPS_SOSPECHOSO' : 'FICHAJE_SOSPECHOSO',
        title: gpsRelated ? 'GPS sospechoso' : 'Fichaje sospechoso',
        description: `Fichaje de ${typeLabel} con puntaje de riesgo ${risk.score}/100. Señales: ${signals.filter((s) => s.weight > 0).map((s) => s.label.toLowerCase()).join(', ')}. Requiere revisión humana; no implica fraude por sí mismo.`,
        registeredValue: fmtTime(at),
        riskScore: risk.score,
        dedupeKey: `RISK:${event.id}`,
      }),
    );
    messages.push('Tu fichaje quedó registrado y será revisado por Recursos Humanos.');
  } else if (geo.status === 'FUERA') {
    push(
      await openIncident({
        ...common,
        type: 'FUERA_DE_GEOCERCA',
        title: 'Fichaje fuera de sede',
        description: `Fichó ${typeLabel} a ${((geo.distance ?? 0) / 1000).toFixed(1)} km de ${geo.site?.name ?? 'la sede'} (radio autorizado ${geo.site?.radiusMeters ?? '—'} m).`,
        expectedValue: geo.site?.name ?? null,
        registeredValue: `${geo.distance} m`,
        dedupeKey: `GEO:${event.id}`,
      }),
    );
    messages.push('Tu ubicación está fuera de la sede. El fichaje quedó registrado para revisión.');
  } else if (bio.faceResult !== 'APROBADO' && input.source !== 'MANUAL') {
    push(
      await openIncident({
        ...common,
        type: 'ERROR_RECONOCIMIENTO',
        title: 'Reconocimiento facial no concluyente',
        description: `${bio.reason ?? 'No se pudo validar el rostro.'} Similitud ${bio.faceScore}%. El fichaje no se bloqueó y quedó pendiente de revisión.`,
        dedupeKey: `FACE:${event.id}`,
      }),
    );
    messages.push('No pudimos validar tu rostro. El fichaje quedó pendiente de revisión, no tenés que volver a fichar.');
  } else if (geo.status === 'IMPRECISA' || geo.status === 'NO_DISPONIBLE') {
    messages.push('La ubicación no fue precisa. El fichaje quedó pendiente de validación.');
  }

  if (dup) {
    push(
      await openIncident({
        ...common,
        type: 'FICHAJE_DUPLICADO',
        title: 'Fichaje duplicado',
        description: `Registró dos fichajes de ${typeLabel} en pocos minutos (${fmtTime(effectiveTime(dup))} y ${fmtTime(at)}).`,
        registeredValue: `${fmtTime(effectiveTime(dup))} / ${fmtTime(at)}`,
        dedupeKey: `DUP:${dup.id}`,
      }),
    );
  }

  // ── Recalcular asistencia y detectar tardanza / salida anticipada / horas extra
  if (attendance) {
    const updated = await recomputeAttendance(attendance.id, db, at);
    const asg = attendance.assignment;
    if (input.type === 'ENTRADA' && updated.lateMinutes > 0 && updated.firstInAt?.getTime() === at.getTime()) {
      push(
        await openIncident({
          ...common,
          type: 'TARDANZA',
          title: 'Llegada tarde',
          description: `Entrada prevista ${fmtTime(asg.startAt)}, registrada ${fmtTime(at)}. Demora: ${updated.lateMinutes} minutos.`,
          expectedValue: fmtTime(asg.startAt),
          registeredValue: fmtTime(at),
          minutes: updated.lateMinutes,
          dedupeKey: `LATE:${attendance.id}`,
        }),
      );
    }
    if (input.type === 'SALIDA' && updated.earlyLeaveMinutes > 0) {
      push(
        await openIncident({
          ...common,
          type: 'SALIDA_ANTICIPADA',
          title: 'Salida anticipada',
          description: `Salida prevista ${fmtTime(asg.endAt)}, registrada ${fmtTime(at)}. Se retiró ${updated.earlyLeaveMinutes} minutos antes.`,
          expectedValue: fmtTime(asg.endAt),
          registeredValue: fmtTime(at),
          minutes: updated.earlyLeaveMinutes,
          dedupeKey: `EARLY:${attendance.id}`,
        }),
      );
    }
    if (input.type === 'SALIDA' && updated.overtimeMinutes > 0) {
      const h = Math.floor(updated.overtimeMinutes / 60);
      const m = updated.overtimeMinutes % 60;
      push(
        await openIncident({
          ...common,
          type: 'HORAS_EXTRA',
          title: 'Horas extra para aprobar',
          description: `Salida prevista ${fmtTime(asg.endAt)}, registrada ${fmtTime(at)}. Tiempo adicional: ${h > 0 ? `${h} h ` : ''}${m} min. No se consideran aprobadas hasta su revisión.`,
          expectedValue: fmtTime(asg.endAt),
          registeredValue: fmtTime(at),
          minutes: updated.overtimeMinutes,
          dedupeKey: `OT:${attendance.id}`,
        }),
      );
    }
    if (status === 'CORRECTO' && messages.length === 0) {
      messages.push(input.type === 'ENTRADA' ? `Entrada registrada a las ${fmtTime(at)}.` : `Salida registrada a las ${fmtTime(at)}.`);
    }
  } else {
    messages.push('No encontramos un turno asignado para este horario. El fichaje quedó registrado para revisión.');
    if (status === 'CORRECTO') await db.clockEvent.update({ where: { id: event.id }, data: { status: 'PENDIENTE' } });
  }

  return {
    eventId: event.id,
    status,
    geofence: event.geofenceStatus,
    distance: geo.distance,
    siteName: geo.site?.name ?? null,
    riskScore: risk.score,
    signals,
    faceResult: event.faceResult,
    livenessResult: event.livenessResult,
    messages,
    incidents,
  };
}
