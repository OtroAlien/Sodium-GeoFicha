import { Router } from 'express';
import type { Prisma, ShiftType } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db';
import { ah, HttpError, notFound, str } from '../lib/http';
import { shiftTypeLabel } from '../lib/labels';
import { empName } from '../lib/serialize';
import { addDays, parseDateParam, todayDate } from '../lib/time';
import { me, requirePerm } from '../middleware/auth';
import { audit } from '../services/audit';

export const scheduleRouter = Router();

scheduleRouter.get(
  '/shifts',
  requirePerm('shifts.view'),
  ah(async (req, res) => {
    const u = me(req);
    const [shifts, patterns] = await Promise.all([
      prisma.shift.findMany({
        where: { companyId: u.companyId },
        include: { _count: { select: { employees: true } } },
        orderBy: [{ startTime: 'asc' }],
      }),
      prisma.rotationPattern.findMany({ where: { companyId: u.companyId } }),
    ]);
    res.json({ shifts, patterns });
  }),
);

const shiftBody = z.object({
  name: z.string().min(2),
  code: z.string().min(1).max(8),
  type: z.enum(Object.keys(shiftTypeLabel) as [ShiftType, ...ShiftType[]]),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  durationMinutes: z.number().int().min(60).max(1440),
  breakMinutes: z.number().int().min(0).max(240).default(0),
  toleranceInMinutes: z.number().int().min(0).max(120).default(5),
  toleranceOutMinutes: z.number().int().min(0).max(120).default(10),
  overtimeAfterMinutes: z.number().int().min(0).max(240).default(30),
  weekdays: z.array(z.number().int().min(1).max(7)).default([1, 2, 3, 4, 5]),
  color: z.string().default('#2563eb'),
  notes: z.string().optional(),
});

scheduleRouter.post(
  '/shifts',
  requirePerm('shifts.manage'),
  ah(async (req, res) => {
    const u = me(req);
    const body = shiftBody.parse(req.body);
    const s = await prisma.shift.create({ data: { ...body, companyId: u.companyId } });
    await audit({ companyId: u.companyId, userId: u.id, action: 'TURNO_CREAR', entity: 'Turno', entityId: s.id, summary: `Creó el turno ${s.name}`, after: body });
    res.status(201).json(s);
  }),
);

scheduleRouter.patch(
  '/shifts/:id',
  requirePerm('shifts.manage'),
  ah(async (req, res) => {
    const u = me(req);
    const body = shiftBody.partial().extend({ active: z.boolean().optional() }).parse(req.body);
    const before = await prisma.shift.findFirst({ where: { id: req.params.id, companyId: u.companyId } });
    if (!before) throw notFound('Turno');
    const s = await prisma.shift.update({ where: { id: before.id }, data: body });
    const keys = Object.keys(body) as (keyof typeof body)[];
    await audit({
      companyId: u.companyId, userId: u.id, action: 'TURNO_MODIFICAR', entity: 'Turno', entityId: s.id, summary: `Modificó el turno ${s.name}`,
      before: Object.fromEntries(keys.map((k) => [k, (before as Record<string, unknown>)[k]])),
      after: body,
    });
    res.json(s);
  }),
);

/** Calendario de turnos: asignaciones en un rango, con su estado de asistencia. */
scheduleRouter.get(
  '/schedule',
  requirePerm('shifts.view'),
  ah(async (req, res) => {
    const u = me(req);
    const q = req.query as Record<string, unknown>;
    const from = parseDateParam(q.from) ?? todayDate(u.timezone);
    const to = parseDateParam(q.to) ?? addDays(from, 6);
    if (to.getTime() - from.getTime() > 45 * 86400000) throw new HttpError(400, 'El rango máximo es de 45 días');
    const where: Prisma.ShiftAssignmentWhereInput = {
      companyId: u.companyId,
      date: { gte: from, lte: to },
      ...(u.sectorIds ? { sectorId: { in: u.sectorIds } } : {}),
    };
    if (str(q.sectorId)) where.sectorId = str(q.sectorId);
    if (str(q.siteId)) where.sector = { siteId: str(q.siteId) };
    if (str(q.employeeId)) where.employeeId = str(q.employeeId);
    if (str(q.shiftId)) where.shiftId = str(q.shiftId);
    const rows = await prisma.shiftAssignment.findMany({
      where,
      include: {
        employee: true,
        replacesEmployee: true,
        shift: true,
        sector: true,
        attendance: { select: { status: true, lateMinutes: true } },
      },
      orderBy: [{ startAt: 'asc' }],
    });
    const holidays = await prisma.holiday.findMany({ where: { companyId: u.companyId, date: { gte: from, lte: to } } });
    res.json({
      from,
      to,
      holidays,
      rows: rows.map((a) => ({
        id: a.id,
        date: a.date,
        startAt: a.startAt,
        endAt: a.endAt,
        status: a.status,
        notes: a.notes,
        employee: a.employee ? { id: a.employee.id, name: empName(a.employee), legajo: a.employee.legajo, avatarColor: a.employee.avatarColor, position: a.employee.position } : null,
        replaces: a.replacesEmployee ? { id: a.replacesEmployee.id, name: empName(a.replacesEmployee) } : null,
        shift: { id: a.shift.id, name: a.shift.name, code: a.shift.code, type: a.shift.type, color: a.shift.color },
        sector: { id: a.sector.id, name: a.sector.name },
        attendanceStatus: a.attendance?.status ?? null,
        lateMinutes: a.attendance?.lateMinutes ?? 0,
      })),
    });
  }),
);

/** Cubrir un turno sin cubrir o registrar un reemplazo / cambio de turno. */
scheduleRouter.post(
  '/schedule/:id/cover',
  requirePerm('shifts.manage'),
  ah(async (req, res) => {
    const u = me(req);
    const body = z.object({ employeeId: z.string(), reason: z.string().min(3) }).parse(req.body);
    const a = await prisma.shiftAssignment.findFirst({ where: { id: req.params.id, companyId: u.companyId }, include: { shift: true, employee: true, attendance: true } });
    if (!a) throw notFound('Turno');
    const emp = await prisma.employee.findFirst({ where: { id: body.employeeId, companyId: u.companyId } });
    if (!emp) throw notFound('Empleado');
    const overlap = await prisma.shiftAssignment.findFirst({
      where: { employeeId: emp.id, status: { not: 'CANCELADO' }, startAt: { lt: a.endAt }, endAt: { gt: a.startAt }, NOT: { id: a.id } },
    });
    if (overlap) throw new HttpError(409, `${empName(emp)} ya tiene un turno en ese horario.`);
    const updated = await prisma.$transaction(async (tx) => {
      const up = await tx.shiftAssignment.update({
        where: { id: a.id },
        data: {
          employeeId: emp.id,
          status: a.employeeId ? 'REEMPLAZO' : 'PROGRAMADO',
          replacesEmployeeId: a.employeeId ?? a.replacesEmployeeId,
          notes: body.reason,
        },
      });
      if (a.attendance) await tx.attendance.update({ where: { id: a.attendance.id }, data: { employeeId: emp.id, status: 'PROGRAMADO' } });
      else await tx.attendance.create({ data: { companyId: u.companyId, employeeId: emp.id, assignmentId: a.id, date: a.date } });
      return up;
    });
    await audit({
      companyId: u.companyId, userId: u.id, action: 'TURNO_REEMPLAZO', entity: 'Turno', entityId: a.id,
      summary: `${a.employee ? `Reemplazo de ${empName(a.employee)}` : 'Cobertura de turno sin cubrir'} por ${empName(emp)} · ${a.shift.name}`,
      before: { empleado: a.employee ? empName(a.employee) : 'Sin cubrir' },
      after: { empleado: empName(emp), motivo: body.reason },
    });
    res.json(updated);
  }),
);
