import { Router } from 'express';
import type { Prisma, RequestStatus, RequestType } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db';
import { ah, forbidden, HttpError, notFound, str } from '../lib/http';
import { requestStatusLabel, requestTypeLabel } from '../lib/labels';
import { empName } from '../lib/serialize';
import { parseDateParam } from '../lib/time';
import { employeeScope, me, requirePerm } from '../middleware/auth';
import { recomputeAttendance } from '../services/attendance';
import { audit } from '../services/audit';
import { CLOSED_STATUSES } from '../services/incidents';
import { notifyUsers } from '../services/notifications';

export const requestsRouter = Router();

requestsRouter.get(
  '/',
  requirePerm('requests.view'),
  ah(async (req, res) => {
    const u = me(req);
    const q = req.query as Record<string, unknown>;
    const where: Prisma.LeaveRequestWhereInput = { companyId: u.companyId, employee: employeeScope(u) };
    if (str(q.status)) where.status = str(q.status) as RequestStatus;
    if (str(q.type)) where.type = str(q.type) as RequestType;
    if (str(q.employeeId)) where.employeeId = str(q.employeeId);
    const rows = await prisma.leaveRequest.findMany({
      where,
      include: { employee: { include: { sector: true } }, reviewer: { select: { name: true } }, incident: { select: { id: true, number: true, type: true } }, evidence: { select: { id: true } } },
      orderBy: [{ createdAt: 'desc' }],
    });
    const counts = await prisma.leaveRequest.groupBy({ by: ['status'], where: { companyId: u.companyId, employee: employeeScope(u) }, _count: true });
    res.json({
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
      rows: rows
        .sort((a, b) => (a.status === 'PENDIENTE' ? 0 : 1) - (b.status === 'PENDIENTE' ? 0 : 1))
        .map((r) => ({
          ...r,
          employee: { id: r.employee.id, name: empName(r.employee), legajo: r.employee.legajo, avatarColor: r.employee.avatarColor, sector: r.employee.sector.name },
        })),
    });
  }),
);

const LEAVE_TYPES: RequestType[] = ['LICENCIA', 'ENFERMEDAD', 'VACACIONES', 'PERMISO'];

requestsRouter.post(
  '/:id/review',
  requirePerm('requests.review'),
  ah(async (req, res) => {
    const u = me(req);
    const body = z.object({ decision: z.enum(['APROBADA', 'RECHAZADA', 'REQUIERE_INFO']), comment: z.string().max(1000).default('') }).parse(req.body);
    if (body.decision !== 'APROBADA' && body.comment.trim().length < 3) throw new HttpError(400, 'Indicá el motivo para el empleado.');
    const r = await prisma.leaveRequest.findFirst({
      where: { id: req.params.id, companyId: u.companyId, employee: employeeScope(u) },
      include: { employee: { include: { user: true } }, incident: true },
    });
    if (!r) throw notFound('Solicitud');
    if (u.roleKey === 'SUPERVISOR' && LEAVE_TYPES.includes(r.type)) {
      throw forbidden('Las licencias y vacaciones las aprueba Recursos Humanos. Podés dejar un comentario.');
    }
    const updated = await prisma.$transaction(async (tx) => {
      const up = await tx.leaveRequest.update({ where: { id: r.id }, data: { status: body.decision, reviewerId: u.id, reviewComment: body.comment || null, reviewedAt: new Date() } });
      if (r.incident && body.decision === 'APROBADA' && !CLOSED_STATUSES.includes(r.incident.status)) {
        await tx.attendanceIncident.update({ where: { id: r.incident.id }, data: { status: 'JUSTIFICADA', resolvedAt: new Date(), resolution: `Justificación aprobada: ${r.reason}` } });
        await tx.incidentActivity.create({ data: { incidentId: r.incident.id, userId: u.id, kind: 'ESTADO', message: `Aprobó la justificación presentada por el empleado${body.comment ? `: ${body.comment}` : ''}`, fromStatus: r.incident.status, toStatus: 'JUSTIFICADA' } });
      }
      if (r.incident && body.decision === 'RECHAZADA' && !CLOSED_STATUSES.includes(r.incident.status)) {
        await tx.incidentActivity.create({ data: { incidentId: r.incident.id, userId: u.id, kind: 'COMENTARIO', message: `Rechazó la justificación: ${body.comment}` } });
      }
      if (LEAVE_TYPES.includes(r.type) && body.decision === 'APROBADA') {
        const atts = await tx.attendance.findMany({ where: { employeeId: r.employeeId, date: { gte: r.startDate, lte: r.endDate } } });
        for (const a of atts) await recomputeAttendance(a.id, tx);
      }
      if (r.employee.user) {
        await notifyUsers({
          companyId: u.companyId, userIds: [r.employee.user.id], employeeId: r.employeeId, type: 'SOLICITUD_RESPUESTA',
          priority: body.decision === 'APROBADA' ? 'INFORMATIVA' : 'ATENCION',
          title: `Tu solicitud de ${requestTypeLabel[r.type].toLowerCase()} fue ${requestStatusLabel[body.decision].toLowerCase()}`,
          message: body.comment || 'Sin comentarios adicionales.', channels: ['PUSH'], tx,
        });
      }
      await audit({
        tx, companyId: u.companyId, userId: u.id, action: `SOLICITUD_${body.decision}`, entity: 'Solicitud', entityId: r.id,
        summary: `${requestStatusLabel[body.decision]}: ${requestTypeLabel[r.type]} de ${empName(r.employee)}`,
        before: { estado: requestStatusLabel[r.status] }, after: { estado: requestStatusLabel[body.decision], comentario: body.comment || undefined }, ip: req.ip,
      });
      return up;
    });
    res.json(updated);
  }),
);

/** Registro de licencia / novedad por RRHH en nombre del empleado. */
requestsRouter.post(
  '/',
  requirePerm('requests.review'),
  ah(async (req, res) => {
    const u = me(req);
    const body = z
      .object({
        employeeId: z.string(),
        type: z.enum(Object.keys(requestTypeLabel) as [RequestType, ...RequestType[]]),
        startDate: z.string(),
        endDate: z.string(),
        reason: z.string().min(3),
        approve: z.boolean().default(true),
      })
      .parse(req.body);
    const emp = await prisma.employee.findFirst({ where: { id: body.employeeId, ...employeeScope(u) } });
    if (!emp) throw notFound('Empleado');
    const start = parseDateParam(body.startDate);
    const end = parseDateParam(body.endDate);
    if (!start || !end || end < start) throw new HttpError(400, 'Fechas inválidas');
    const r = await prisma.leaveRequest.create({
      data: {
        companyId: u.companyId, employeeId: emp.id, type: body.type, startDate: start, endDate: end, reason: body.reason,
        status: body.approve ? 'APROBADA' : 'PENDIENTE', reviewerId: body.approve ? u.id : null, reviewedAt: body.approve ? new Date() : null,
      },
    });
    if (body.approve) {
      const atts = await prisma.attendance.findMany({ where: { employeeId: emp.id, date: { gte: start, lte: end } } });
      for (const a of atts) await recomputeAttendance(a.id);
    }
    await audit({ companyId: u.companyId, userId: u.id, action: 'SOLICITUD_REGISTRAR', entity: 'Solicitud', entityId: r.id, summary: `Registró ${requestTypeLabel[body.type].toLowerCase()} para ${empName(emp)} (${body.startDate} a ${body.endDate})`, after: body });
    res.status(201).json(r);
  }),
);
