import { Router } from 'express';
import type { RequestType } from '@prisma/client';
import { z } from 'zod';
import { config } from '../config';
import { prisma } from '../db';
import { ah, HttpError, notFound } from '../lib/http';
import { incidentCode, requestTypeLabel } from '../lib/labels';
import { empName } from '../lib/serialize';
import { addDays, parseDateParam, todayDate } from '../lib/time';
import { me, requirePerm } from '../middleware/auth';
import { findAttendanceFor } from '../services/attendance';
import { audit } from '../services/audit';
import { registerClock } from '../services/clock';
import { respondPresenceCheck, expireOverdueChecks } from '../services/presence';
import { notifyUsers } from '../services/notifications';
import { getSettings } from '../services/settings';

/** App del empleado (web mobile-first hoy, React Native mañana: mismos endpoints con token Bearer). */
export const meRouter = Router();
meRouter.use(requirePerm('self.use'));

function employeeId(req: Parameters<typeof me>[0]) {
  const u = me(req);
  if (!u.employeeId) throw new HttpError(403, 'Tu usuario no está vinculado a un legajo de empleado.');
  return u.employeeId;
}

meRouter.get(
  '/today',
  ah(async (req, res) => {
    const u = me(req);
    const id = employeeId(req);
    await expireOverdueChecks(u.companyId);
    const emp = await prisma.employee.findUniqueOrThrow({ where: { id }, include: { sector: true, site: true, enrollments: { orderBy: { createdAt: 'desc' }, take: 1 } } });
    const now = new Date();
    const current = await findAttendanceFor(id, now);
    const att = current
      ? await prisma.attendance.findUnique({
          where: { id: current.id },
          include: { assignment: { include: { shift: true, sector: true } }, clockEvents: { orderBy: { timestamp: 'asc' } } },
        })
      : null;
    const [pendingCheck, upcoming, openIncidents, unread, settings] = await Promise.all([
      prisma.presenceCheck.findFirst({ where: { employeeId: id, status: 'PENDIENTE' }, orderBy: { requestedAt: 'desc' } }),
      prisma.shiftAssignment.findMany({ where: { employeeId: id, startAt: { gt: now }, status: { not: 'CANCELADO' } }, include: { shift: true, sector: true }, orderBy: { startAt: 'asc' }, take: 5 }),
      prisma.attendanceIncident.findMany({ where: { employeeId: id, status: { in: ['NUEVA', 'PENDIENTE_REVISION', 'EN_REVISION', 'ESPERANDO_EMPLEADO'] } }, orderBy: { occurredAt: 'desc' } }),
      prisma.notification.count({ where: { userId: u.id, readAt: null } }),
      getSettings(u.companyId),
    ]);
    const lastEvent = att?.clockEvents.filter((e) => e.status !== 'RECHAZADO').at(-1);
    res.json({
      employee: { id: emp.id, name: empName(emp), legajo: emp.legajo, position: emp.position, sector: emp.sector.name, site: emp.site.name, avatarColor: emp.avatarColor },
      enrollment: emp.enrollments[0] ?? null,
      attendance: att,
      nextAction: !att ? null : !lastEvent || lastEvent.type === 'SALIDA' ? 'ENTRADA' : 'SALIDA',
      pendingCheck,
      upcoming,
      openIncidents: openIncidents.map((i) => ({ ...i, code: incidentCode(i.number) })),
      unread,
      privacy: { retentionDays: settings.photoRetentionDays, locationOnlyDuringShift: settings.locationOnlyDuringShift },
      demoTools: config.demoTools,
    });
  }),
);

const simSchema = z
  .object({
    location: z.enum(['DENTRO', 'FUERA', 'IMPRECISA', 'SIN_UBICACION', 'GPS_FALSO']).default('DENTRO'),
    face: z.enum(['APROBADO', 'FALLIDO', 'SOSPECHOSO']).default('APROBADO'),
  })
  .optional();

meRouter.post(
  '/clock',
  ah(async (req, res) => {
    const u = me(req);
    const id = employeeId(req);
    const body = z
      .object({
        type: z.enum(['ENTRADA', 'SALIDA']),
        simulation: simSchema,
        location: z.object({ lat: z.number(), lng: z.number(), accuracy: z.number() }).optional(),
        device: z.object({ fingerprint: z.string(), platform: z.string().optional(), model: z.string().optional() }).optional(),
      })
      .parse(req.body);
    if (body.simulation && !config.demoTools) throw new HttpError(400, 'La simulación no está habilitada');
    const sim = body.simulation;
    const result = await registerClock({
      companyId: u.companyId,
      employeeId: id,
      type: body.type,
      source: 'APP',
      reading: body.location ?? null,
      simLocation: body.location ? undefined : sim?.location ?? 'DENTRO',
      face: sim?.face ?? 'APROBADO',
      device: body.device ?? {
        fingerprint: `dev-${id}`,
        platform: 'Android',
        model: 'Teléfono personal',
        mockLocationApp: sim?.location === 'GPS_FALSO',
      },
      isSimulated: !!sim,
    });
    await audit({ companyId: u.companyId, userId: u.id, action: 'FICHAJE', entity: 'Fichaje', entityId: result.eventId, summary: `${empName(await prisma.employee.findUniqueOrThrow({ where: { id } }))} registró ${body.type.toLowerCase()} desde la app` });
    res.status(201).json(result);
  }),
);

meRouter.post(
  '/checks/:id/respond',
  ah(async (req, res) => {
    const u = me(req);
    const id = employeeId(req);
    const body = z.object({ simulation: simSchema, location: z.object({ lat: z.number(), lng: z.number(), accuracy: z.number() }).optional() }).parse(req.body);
    const check = await prisma.presenceCheck.findFirst({ where: { id: req.params.id, employeeId: id } });
    if (!check) throw notFound('Control');
    const r = await respondPresenceCheck({
      checkId: check.id,
      companyId: u.companyId,
      reading: body.location ?? null,
      simLocation: body.location ? undefined : (body.simulation?.location as 'DENTRO' | 'FUERA') ?? 'DENTRO',
      face: body.simulation?.face ?? 'APROBADO',
      isSimulated: !!body.simulation,
    });
    res.json(r);
  }),
);

meRouter.get(
  '/history',
  ah(async (req, res) => {
    const u = me(req);
    const id = employeeId(req);
    const since = addDays(todayDate(u.timezone), -30);
    const [attendances, incidents, checks] = await Promise.all([
      prisma.attendance.findMany({ where: { employeeId: id, date: { gte: since }, status: { not: 'PROGRAMADO' } }, include: { assignment: { include: { shift: true } }, clockEvents: true }, orderBy: { date: 'desc' } }),
      prisma.attendanceIncident.findMany({ where: { employeeId: id }, orderBy: { occurredAt: 'desc' }, take: 40 }),
      prisma.presenceCheck.findMany({ where: { employeeId: id, requestedAt: { gte: since } }, orderBy: { requestedAt: 'desc' } }),
    ]);
    res.json({
      attendances,
      incidents: incidents.map((i) => ({ ...i, code: incidentCode(i.number) })),
      checks,
      stats: {
        tardanzas: attendances.filter((a) => a.lateMinutes > 0).length,
        minutosTarde: attendances.reduce((s, a) => s + a.lateMinutes, 0),
        ausencias: attendances.filter((a) => a.status === 'AUSENTE').length,
        horas: Math.round(attendances.reduce((s, a) => s + a.workedMinutes, 0) / 60),
      },
    });
  }),
);

meRouter.get(
  '/requests',
  ah(async (req, res) => {
    const id = employeeId(req);
    res.json(await prisma.leaveRequest.findMany({ where: { employeeId: id }, include: { incident: { select: { number: true, title: true } }, reviewer: { select: { name: true } } }, orderBy: { createdAt: 'desc' } }));
  }),
);

meRouter.post(
  '/requests',
  ah(async (req, res) => {
    const u = me(req);
    const id = employeeId(req);
    const body = z
      .object({
        type: z.enum(['JUSTIFICACION', 'CORRECCION_FICHAJE', 'LICENCIA', 'ENFERMEDAD', 'VACACIONES', 'PERMISO', 'CAMBIO_TURNO', 'OTRA']),
        startDate: z.string(),
        endDate: z.string().optional(),
        reason: z.string().min(5, 'Contanos el motivo con un poco más de detalle'),
        incidentId: z.string().optional(),
        withDocument: z.boolean().default(false),
      })
      .parse(req.body);
    const start = parseDateParam(body.startDate);
    const end = parseDateParam(body.endDate ?? body.startDate);
    if (!start || !end || end < start) throw new HttpError(400, 'Fechas inválidas');
    if (body.incidentId) {
      const inc = await prisma.attendanceIncident.findFirst({ where: { id: body.incidentId, employeeId: id } });
      if (!inc) throw notFound('Incidencia');
    }
    const settings = await getSettings(u.companyId);
    const evidence = body.withDocument
      ? await prisma.evidence.create({ data: { companyId: u.companyId, employeeId: id, kind: 'DOCUMENTO', storageKey: `demo/${u.companyId}/documento/${Date.now()}`, mimeType: 'application/pdf', expiresAt: addDays(new Date(), settings.photoRetentionDays) } })
      : null;
    const r = await prisma.leaveRequest.create({
      data: { companyId: u.companyId, employeeId: id, type: body.type as RequestType, startDate: start, endDate: end, reason: body.reason, incidentId: body.incidentId ?? null, evidenceId: evidence?.id ?? null },
    });
    const emp = await prisma.employee.findUniqueOrThrow({ where: { id }, include: { sector: true } });
    if (body.incidentId) {
      await prisma.attendanceIncident.update({ where: { id: body.incidentId }, data: { status: 'EN_REVISION' } });
      await prisma.incidentActivity.create({ data: { incidentId: body.incidentId, userId: u.id, kind: 'COMENTARIO', message: `El empleado presentó una justificación: ${body.reason}${evidence ? ' (adjuntó documentación)' : ''}`, toStatus: 'EN_REVISION' } });
    }
    const rrhh = await prisma.user.findMany({ where: { companyId: u.companyId, role: { key: 'RRHH' } } });
    await notifyUsers({
      companyId: u.companyId,
      userIds: [...rrhh.map((x) => x.id), ...(emp.sector.supervisorUserId ? [emp.sector.supervisorUserId] : [])],
      employeeId: id,
      incidentId: body.incidentId ?? null,
      type: 'SOLICITUD_NUEVA',
      priority: 'INFORMATIVA',
      title: `Nueva solicitud: ${requestTypeLabel[body.type]}`,
      message: `${empName(emp)} — ${emp.sector.name}. ${body.reason}`,
      channels: [],
    });
    await audit({ companyId: u.companyId, userId: u.id, action: 'SOLICITUD_CREAR', entity: 'Solicitud', entityId: r.id, summary: `${empName(emp)} solicitó ${requestTypeLabel[body.type].toLowerCase()}` });
    res.status(201).json(r);
  }),
);
