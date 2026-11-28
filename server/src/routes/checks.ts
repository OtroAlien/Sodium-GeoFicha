import { Router } from 'express';
import type { PresenceCheckStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db';
import { ah, notFound, str } from '../lib/http';
import { empName } from '../lib/serialize';
import { todayDate, localDayStart, addDays } from '../lib/time';
import { assertEmployeeInScope, employeeScope, me, requirePerm } from '../middleware/auth';
import { audit } from '../services/audit';
import { expireOverdueChecks, requestPresenceCheck, respondPresenceCheck } from '../services/presence';
import { config } from '../config';
import { HttpError } from '../lib/http';

export const checksRouter = Router();

checksRouter.get(
  '/',
  requirePerm('checks.view'),
  ah(async (req, res) => {
    const u = me(req);
    await expireOverdueChecks(u.companyId);
    const q = req.query as Record<string, unknown>;
    const where: Prisma.PresenceCheckWhereInput = { companyId: u.companyId, employee: employeeScope(u) };
    const and: Prisma.PresenceCheckWhereInput[] = [];
    if (str(q.status)) and.push({ status: str(q.status) as PresenceCheckStatus });
    if (str(q.sectorId)) and.push({ employee: { sectorId: str(q.sectorId) } });
    if (str(q.employeeId)) and.push({ employeeId: str(q.employeeId) });
    if (str(q.periodo) !== 'todos') and.push({ requestedAt: { gte: localDayStart(addDays(todayDate(u.timezone), -1), u.timezone) } });
    if (and.length) where.AND = and;
    const rows = await prisma.presenceCheck.findMany({
      where,
      include: { employee: { include: { sector: true, site: true } }, incidents: { select: { id: true, number: true, status: true } } },
      orderBy: { requestedAt: 'desc' },
      take: 200,
    });
    const today = localDayStart(todayDate(u.timezone), u.timezone);
    const todays = await prisma.presenceCheck.groupBy({ by: ['status'], where: { companyId: u.companyId, employee: employeeScope(u), requestedAt: { gte: today } }, _count: true });
    res.json({
      summary: Object.fromEntries(todays.map((t) => [t.status, t._count])),
      rows: rows.map((c) => ({
        id: c.id,
        requestedAt: c.requestedAt,
        dueAt: c.dueAt,
        respondedAt: c.respondedAt,
        status: c.status,
        triggeredBy: c.triggeredBy,
        attempt: c.attempt,
        distanceMeters: c.distanceMeters,
        geofenceStatus: c.geofenceStatus,
        faceResult: c.faceResult,
        isSimulated: c.isSimulated,
        employee: { id: c.employee.id, name: empName(c.employee), legajo: c.employee.legajo, avatarColor: c.employee.avatarColor },
        sector: c.employee.sector.name,
        site: c.employee.site.name,
        incident: c.incidents[0] ?? null,
      })),
    });
  }),
);

/** Ejecuta un control manual (supervisor / RRHH / administrador). */
checksRouter.post(
  '/',
  requirePerm('checks.run'),
  ah(async (req, res) => {
    const u = me(req);
    const body = z.object({ employeeId: z.string(), responseMinutes: z.number().int().min(1).max(60).optional() }).parse(req.body);
    await assertEmployeeInScope(u, body.employeeId);
    const check = await requestPresenceCheck({ companyId: u.companyId, employeeId: body.employeeId, triggeredBy: 'MANUAL', responseMinutes: body.responseMinutes });
    const emp = await prisma.employee.findUniqueOrThrow({ where: { id: body.employeeId } });
    await audit({ companyId: u.companyId, userId: u.id, action: 'CONTROL_MANUAL', entity: 'Control de presencia', entityId: check.id, summary: `Solicitó un control de presencia a ${empName(emp)}` });
    res.status(201).json(check);
  }),
);

/** Reintento de un control no respondido. */
checksRouter.post(
  '/:id/retry',
  requirePerm('checks.run'),
  ah(async (req, res) => {
    const u = me(req);
    const prev = await prisma.presenceCheck.findFirst({ where: { id: req.params.id, companyId: u.companyId, employee: employeeScope(u) }, include: { employee: true } });
    if (!prev) throw notFound('Control');
    const check = await requestPresenceCheck({ companyId: u.companyId, employeeId: prev.employeeId, triggeredBy: 'MANUAL', attempt: prev.attempt + 1 });
    await audit({ companyId: u.companyId, userId: u.id, action: 'CONTROL_REINTENTO', entity: 'Control de presencia', entityId: check.id, summary: `Reintentó el control de presencia de ${empName(prev.employee)} (intento ${check.attempt})` });
    res.status(201).json(check);
  }),
);

/** Demo: simula la respuesta del empleado desde el panel (equivale a responder desde la app). */
checksRouter.post(
  '/:id/simulate-response',
  requirePerm('demo.run'),
  ah(async (req, res) => {
    if (!config.demoTools) throw new HttpError(404, 'No disponible');
    const u = me(req);
    const body = z.object({ location: z.enum(['DENTRO', 'FUERA']).default('DENTRO'), face: z.enum(['APROBADO', 'FALLIDO']).default('APROBADO') }).parse(req.body);
    const r = await respondPresenceCheck({ checkId: req.params.id, companyId: u.companyId, simLocation: body.location, face: body.face, isSimulated: true });
    res.json(r);
  }),
);
