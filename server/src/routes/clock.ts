import { Router } from 'express';
import type { ClockStatus, ClockType, Prisma } from '@prisma/client';
import { z } from 'zod';
import { DateTime } from 'luxon';
import { prisma } from '../db';
import { employeeIdsMatching } from '../lib/search';
import { ah, HttpError, notFound, str } from '../lib/http';
import { clockStatusLabel, incidentCode } from '../lib/labels';
import { empName } from '../lib/serialize';
import { addDays, fmtDateTime, localDayStart, parseDateParam } from '../lib/time';
import { employeeScope, me, requirePerm } from '../middleware/auth';
import { recomputeAttendance } from '../services/attendance';
import { audit } from '../services/audit';
import { CLOSED_STATUSES } from '../services/incidents';

export const clockRouter = Router();

clockRouter.get(
  '/clock-events',
  requirePerm('clock.view'),
  ah(async (req, res) => {
    const u = me(req);
    const q = req.query as Record<string, unknown>;
    const where: Prisma.ClockEventWhereInput = { companyId: u.companyId, employee: employeeScope(u) };
    const and: Prisma.ClockEventWhereInput[] = [];
    const from = parseDateParam(q.from);
    const to = parseDateParam(q.to);
    const revision = str(q.revision) === 'true';
    // Lo pendiente de revisar se muestra sin importar la fecha: no debe quedar oculto por el período.
    const dateAnd: Prisma.ClockEventWhereInput[] = [];
    if (from) dateAnd.push({ timestamp: { gte: localDayStart(from, u.timezone) } });
    if (to) dateAnd.push({ timestamp: { lt: localDayStart(addDays(to, 1), u.timezone) } });
    if (!revision) and.push(...dateAnd);
    if (str(q.employeeId)) and.push({ employeeId: str(q.employeeId) });
    if (str(q.siteId)) and.push({ siteId: str(q.siteId) });
    if (str(q.sectorId)) and.push({ employee: { sectorId: str(q.sectorId) } });
    if (str(q.type)) and.push({ type: str(q.type) as ClockType });
    if (str(q.status)) and.push({ status: str(q.status) as ClockStatus });
    if (revision) and.push({ status: { in: ['PENDIENTE', 'A_REVISAR', 'SOSPECHOSO'] } });
    const risk = str(q.risk);
    if (risk === 'ALTO') and.push({ riskScore: { gte: 60 } });
    if (risk === 'MEDIO') and.push({ riskScore: { gte: 30, lt: 60 } });
    if (risk === 'BAJO') and.push({ riskScore: { lt: 30 } });
    const qq = str(q.q);
    if (qq)
      and.push({ employeeId: { in: await employeeIdsMatching(u.companyId, qq) } });
    if (and.length) where.AND = and;
    const pageSize = Math.min(Number(q.limit) || 50, 250);
    const page = Math.max(Number(q.page) || 1, 1);
    const [rows, total, okInPeriod] = await Promise.all([
      prisma.clockEvent.findMany({
        where,
        include: { employee: { include: { sector: true } }, site: true, device: true },
        orderBy: { timestamp: 'desc' },
        take: pageSize,
        skip: (page - 1) * pageSize,
      }),
      prisma.clockEvent.count({ where }),
      prisma.clockEvent.count({ where: { companyId: u.companyId, employee: employeeScope(u), status: { in: ['CORRECTO', 'APROBADO', 'CORREGIDO'] }, AND: dateAnd } }),
    ]);
    const reviewCount = await prisma.clockEvent.count({ where: { companyId: u.companyId, employee: employeeScope(u), status: { in: ['PENDIENTE', 'A_REVISAR', 'SOSPECHOSO'] } } });
    res.json({
      reviewCount,
      total,
      page,
      pageSize,
      okInPeriod,
      rows: rows.map((c) => ({
        id: c.id,
        type: c.type,
        timestamp: c.timestamp,
        correctedTimestamp: c.correctedTimestamp,
        source: c.source,
        employee: { id: c.employee.id, name: empName(c.employee), legajo: c.employee.legajo, avatarColor: c.employee.avatarColor },
        sector: c.employee.sector.name,
        site: c.site?.name ?? null,
        lat: c.lat,
        lng: c.lng,
        accuracyMeters: c.accuracyMeters,
        distanceMeters: c.distanceMeters,
        geofenceStatus: c.geofenceStatus,
        device: c.device ? `${c.device.platform} · ${c.device.model}` : null,
        faceResult: c.faceResult,
        faceScore: c.faceScore,
        livenessResult: c.livenessResult,
        riskScore: c.riskScore,
        riskSignals: c.riskSignals,
        status: c.status,
        hasEvidence: !!c.evidenceId,
        isSimulated: c.isSimulated,
      })),
    });
  }),
);

clockRouter.get(
  '/clock-events/:id',
  requirePerm('clock.view'),
  ah(async (req, res) => {
    const u = me(req);
    const c = await prisma.clockEvent.findFirst({
      where: { id: req.params.id, companyId: u.companyId, employee: employeeScope(u) },
      include: {
        employee: { include: { sector: true, site: true } },
        site: true,
        device: true,
        attendance: { include: { assignment: { include: { shift: true } } } },
        corrections: { include: { user: { select: { name: true } } } },
        riskAssessments: true,
        incidents: true,
        evidence: { select: { id: true, createdAt: true, expiresAt: true, isPlaceholder: true } },
      },
    });
    if (!c) throw notFound('Fichaje');
    res.json({ ...c, employeeName: empName(c.employee), incidents: c.incidents.map((i) => ({ ...i, code: incidentCode(i.number) })) });
  }),
);

/** Validación humana de un fichaje pendiente / a revisar / sospechoso. */
clockRouter.post(
  '/clock-events/:id/review',
  requirePerm('clock.correct'),
  ah(async (req, res) => {
    const u = me(req);
    const body = z.object({ decision: z.enum(['APROBAR', 'RECHAZAR']), note: z.string().min(3, 'Indicá el motivo') }).parse(req.body);
    const c = await prisma.clockEvent.findFirst({ where: { id: req.params.id, companyId: u.companyId }, include: { employee: true, incidents: true } });
    if (!c) throw notFound('Fichaje');
    const status: ClockStatus = body.decision === 'APROBAR' ? 'APROBADO' : 'RECHAZADO';
    await prisma.$transaction(async (tx) => {
      await tx.clockEvent.update({ where: { id: c.id }, data: { status } });
      for (const inc of c.incidents.filter((i) => !CLOSED_STATUSES.includes(i.status))) {
        await tx.attendanceIncident.update({
          where: { id: inc.id },
          data: { status: body.decision === 'APROBAR' ? 'APROBADA' : 'RECHAZADA', resolvedAt: new Date(), resolution: body.note },
        });
        await tx.incidentActivity.create({
          data: { incidentId: inc.id, userId: u.id, kind: 'ESTADO', message: `Fichaje ${body.decision === 'APROBAR' ? 'validado' : 'rechazado'}: ${body.note}`, fromStatus: inc.status, toStatus: body.decision === 'APROBAR' ? 'APROBADA' : 'RECHAZADA' },
        });
      }
      if (c.attendanceId) await recomputeAttendance(c.attendanceId, tx);
      await audit({
        tx, companyId: u.companyId, userId: u.id, action: `FICHAJE_${body.decision}`, entity: 'Fichaje', entityId: c.id,
        summary: `${body.decision === 'APROBAR' ? 'Validó' : 'Rechazó'} el fichaje de ${c.type.toLowerCase()} de ${empName(c.employee)} (${fmtDateTime(c.timestamp)})`,
        before: { estado: clockStatusLabel[c.status] }, after: { estado: clockStatusLabel[status], motivo: body.note }, ip: req.ip,
      });
    });
    res.json({ ok: true });
  }),
);

/**
 * Corrección de fichaje. Nunca se sobrescribe el valor original:
 * se guarda `correctedTimestamp` y un registro ClockCorrection con valor original, corregido, motivo y usuario.
 */
clockRouter.post(
  '/attendance/:id/corrections',
  requirePerm('clock.correct'),
  ah(async (req, res) => {
    const u = me(req);
    const body = z
      .object({
        field: z.enum(['ENTRADA', 'SALIDA']),
        time: z.string().regex(/^\d{2}:\d{2}$/),
        dayOffset: z.number().int().min(-1).max(1).default(0),
        reason: z.string().min(5, 'El motivo debe tener al menos 5 caracteres'),
        incidentId: z.string().optional(),
        resolveIncident: z.boolean().default(false),
      })
      .parse(req.body);
    const att = await prisma.attendance.findFirst({
      where: { id: req.params.id, companyId: u.companyId, employee: employeeScope(u) },
      include: { assignment: true, employee: true, clockEvents: { where: { status: { not: 'RECHAZADO' } }, orderBy: { timestamp: 'asc' } } },
    });
    if (!att) throw notFound('Asistencia');
    const base = DateTime.fromJSDate(body.field === 'ENTRADA' ? att.assignment.startAt : att.assignment.endAt).setZone(u.timezone);
    const [h, m] = body.time.split(':').map(Number);
    let value = base.set({ hour: h, minute: m, second: 0, millisecond: 0 }).plus({ days: body.dayOffset });
    // Si la hora corregida queda muy lejos del turno, asumir el día adyacente (turnos nocturnos)
    const ref = body.field === 'ENTRADA' ? att.assignment.startAt : att.assignment.endAt;
    if (body.dayOffset === 0) {
      const diffH = (value.toMillis() - ref.getTime()) / 3600000;
      if (diffH > 12) value = value.minus({ days: 1 });
      if (diffH < -12) value = value.plus({ days: 1 });
    }
    const corrected = value.toJSDate();
    const existing = body.field === 'ENTRADA' ? att.clockEvents.find((e) => e.type === 'ENTRADA') : [...att.clockEvents].reverse().find((e) => e.type === 'SALIDA');

    const result = await prisma.$transaction(async (tx) => {
      let eventId: string;
      let original: string;
      if (existing) {
        original = fmtDateTime(existing.correctedTimestamp ?? existing.timestamp, u.timezone);
        await tx.clockEvent.update({ where: { id: existing.id }, data: { correctedTimestamp: corrected, status: 'CORREGIDO' } });
        eventId = existing.id;
      } else {
        original = 'Sin registro';
        const ev = await tx.clockEvent.create({
          data: {
            companyId: u.companyId, employeeId: att.employeeId, attendanceId: att.id, type: body.field, timestamp: corrected,
            siteId: att.employee.siteId, source: 'MANUAL', geofenceStatus: 'NO_DISPONIBLE', faceResult: 'NO_REALIZADO', livenessResult: 'NO_REALIZADO', status: 'CORREGIDO',
          },
        });
        eventId = ev.id;
      }
      const corr = await tx.clockCorrection.create({
        data: { attendanceId: att.id, clockEventId: eventId, field: body.field, originalValue: original, correctedValue: fmtDateTime(corrected, u.timezone), reason: body.reason, userId: u.id },
      });
      const updated = await recomputeAttendance(att.id, tx);
      if (body.incidentId) {
        const inc = await tx.attendanceIncident.findFirst({ where: { id: body.incidentId, companyId: u.companyId } });
        if (!inc) throw new HttpError(404, 'Incidencia no encontrada');
        await tx.incidentActivity.create({
          data: { incidentId: inc.id, userId: u.id, kind: 'ESTADO', message: `Corrigió la ${body.field.toLowerCase()}: ${original} → ${fmtDateTime(corrected, u.timezone)}. Motivo: ${body.reason}`, fromStatus: inc.status, toStatus: body.resolveIncident ? 'RESUELTA' : inc.status },
        });
        if (body.resolveIncident) {
          await tx.attendanceIncident.update({ where: { id: inc.id }, data: { status: 'RESUELTA', resolvedAt: new Date(), resolution: `Fichaje corregido: ${body.reason}` } });
        }
      }
      await audit({
        tx, companyId: u.companyId, userId: u.id, action: 'FICHAJE_CORRECCION', entity: 'Fichaje', entityId: eventId,
        summary: `Corrigió la ${body.field.toLowerCase()} de ${empName(att.employee)}`,
        before: { [body.field.toLowerCase()]: original }, after: { [body.field.toLowerCase()]: fmtDateTime(corrected, u.timezone), motivo: body.reason }, ip: req.ip,
      });
      return { correction: corr, attendance: updated };
    });
    res.status(201).json(result);
  }),
);
