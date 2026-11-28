import { Router } from 'express';
import type { EmployeeType, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db';
import { ah, HttpError, notFound, str } from '../lib/http';
import { incidentCode, incidentTypeLabel, requestTypeLabel } from '../lib/labels';
import { empName } from '../lib/serialize';
import { addDays, fmtTime, shiftStart, todayDate } from '../lib/time';
import { employeeScope, me, requirePerm } from '../middleware/auth';
import { jornadaWhere } from '../services/attendance';
import { audit } from '../services/audit';

export const employeesRouter = Router();

employeesRouter.get(
  '/',
  requirePerm('employees.view'),
  ah(async (req, res) => {
    const u = me(req);
    const q = req.query as Record<string, unknown>;
    const where: Prisma.EmployeeWhereInput = { ...employeeScope(u) };
    const and: Prisma.EmployeeWhereInput[] = [];
    if (str(q.siteId)) and.push({ siteId: str(q.siteId) });
    if (str(q.sectorId)) and.push({ sectorId: str(q.sectorId) });
    if (str(q.type)) and.push({ type: str(q.type) as EmployeeType });
    if (str(q.position)) and.push({ position: str(q.position) });
    if (str(q.supervisorId)) and.push({ sector: { supervisorUserId: str(q.supervisorId) } });
    if (str(q.status)) and.push({ status: str(q.status) as Prisma.EmployeeWhereInput['status'] });
    if (str(q.shiftId)) and.push({ usualShiftId: str(q.shiftId) });
    const qq = str(q.q);
    if (qq)
      and.push({
        OR: [
          { firstName: { contains: qq, mode: 'insensitive' } },
          { lastName: { contains: qq, mode: 'insensitive' } },
          { legajo: { contains: qq, mode: 'insensitive' } },
          { dni: { contains: qq } },
          { position: { contains: qq, mode: 'insensitive' } },
        ],
      });
    if (and.length) where.AND = and;
    const employees = await prisma.employee.findMany({
      where,
      include: {
        sector: { include: { supervisorUser: { select: { name: true } } } },
        site: true,
        usualShift: true,
        clockEvents: { orderBy: { timestamp: 'desc' }, take: 1 },
        incidents: { where: { status: { in: ['NUEVA', 'PENDIENTE_REVISION', 'EN_REVISION', 'ESPERANDO_EMPLEADO'] } }, select: { id: true } },
      },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    });
    const today = await prisma.attendance.findMany({
      where: { ...jornadaWhere(u.companyId, new Date(), u.timezone), employeeId: { in: employees.map((e) => e.id) } },
      select: { employeeId: true, status: true },
    });
    const todayMap = new Map(today.map((t) => [t.employeeId, t.status]));
    const positions = await prisma.employee.findMany({ where: { companyId: u.companyId }, distinct: ['position'], select: { position: true }, orderBy: { position: 'asc' } });
    res.json({
      positions: positions.map((p) => p.position),
      rows: employees.map((e) => ({
        id: e.id,
        name: empName(e),
        legajo: e.legajo,
        dni: e.dni,
        position: e.position,
        type: e.type,
        status: e.status,
        avatarColor: e.avatarColor,
        sector: e.sector.name,
        sectorId: e.sectorId,
        site: e.site.name,
        supervisor: e.sector.supervisorUser?.name ?? null,
        usualShift: e.usualShift ? { name: e.usualShift.name, color: e.usualShift.color } : null,
        todayStatus: todayMap.get(e.id) ?? null,
        lastClock: e.clockEvents[0] ? { at: e.clockEvents[0].correctedTimestamp ?? e.clockEvents[0].timestamp, type: e.clockEvents[0].type } : null,
        openIncidents: e.incidents.length,
      })),
    });
  }),
);

employeesRouter.get(
  '/:id',
  requirePerm('employees.view'),
  ah(async (req, res) => {
    const u = me(req);
    const e = await prisma.employee.findFirst({
      where: { id: req.params.id, ...employeeScope(u) },
      include: {
        sector: { include: { supervisorUser: { select: { id: true, name: true } }, building: true, department: true } },
        site: true,
        authorizedSites: true,
        supervisor: true,
        usualShift: true,
        devices: true,
        enrollments: { orderBy: { createdAt: 'desc' }, include: { supervisedBy: { select: { name: true } } } },
        user: { include: { role: true } },
      },
    });
    if (!e) throw notFound('Empleado');
    const today = todayDate(u.timezone);
    const since = addDays(today, -30);
    const [attendances, upcoming, clockEvents, incidents, checks, requests, corrections] = await Promise.all([
      prisma.attendance.findMany({
        where: { employeeId: e.id, date: { gte: since } },
        include: { assignment: { include: { shift: true, sector: true } } },
        orderBy: { date: 'desc' },
      }),
      prisma.shiftAssignment.findMany({
        where: { employeeId: e.id, startAt: { gte: new Date(Date.now() - 24 * 3600000) }, date: { lte: addDays(today, 14) } },
        include: { shift: true, sector: true },
        orderBy: { startAt: 'asc' },
        take: 12,
      }),
      prisma.clockEvent.findMany({
        where: { employeeId: e.id, timestamp: { gte: since } },
        include: { site: true, device: true },
        orderBy: { timestamp: 'desc' },
        take: 80,
      }),
      prisma.attendanceIncident.findMany({ where: { employeeId: e.id }, orderBy: { occurredAt: 'desc' }, take: 60 }),
      prisma.presenceCheck.findMany({ where: { employeeId: e.id, requestedAt: { gte: since } }, orderBy: { requestedAt: 'desc' }, take: 40 }),
      prisma.leaveRequest.findMany({ where: { employeeId: e.id }, orderBy: { createdAt: 'desc' }, include: { reviewer: { select: { name: true } } } }),
      prisma.clockCorrection.findMany({ where: { attendance: { employeeId: e.id } }, include: { user: { select: { name: true } } }, orderBy: { createdAt: 'desc' } }),
    ]);
    const todayAtt = await prisma.attendance.findFirst({
      where: { ...jornadaWhere(u.companyId, new Date(), u.timezone), employeeId: e.id },
      include: { assignment: { include: { shift: true, sector: true } } },
    });
    const past = attendances.filter((a) => a.status !== 'PROGRAMADO');
    const stats = {
      turnos: past.length,
      tardanzas: past.filter((a) => a.lateMinutes > 0).length,
      minutosTarde: past.reduce((s, a) => s + a.lateMinutes, 0),
      ausencias: past.filter((a) => a.status === 'AUSENTE').length,
      horasExtraMin: past.reduce((s, a) => s + a.overtimeMinutes, 0),
      horasTrabajadasMin: past.reduce((s, a) => s + a.workedMinutes, 0),
      controles: checks.length,
      controlesIncumplidos: checks.filter((c) => c.status === 'NO_RESPONDIDO').length,
      incidenciasAbiertas: incidents.filter((i) => ['NUEVA', 'PENDIENTE_REVISION', 'EN_REVISION', 'ESPERANDO_EMPLEADO'].includes(i.status)).length,
    };

    type TL = { at: Date; kind: string; title: string; detail?: string; tone?: string; link?: string };
    const timeline: TL[] = [];
    clockEvents.forEach((c) =>
      timeline.push({
        at: c.correctedTimestamp ?? c.timestamp,
        kind: c.type === 'ENTRADA' ? 'entrada' : 'salida',
        title: `${c.type === 'ENTRADA' ? 'Entrada' : 'Salida'} ${c.source === 'KIOSCO' ? 'por kiosco' : c.source === 'MANUAL' ? 'cargada manualmente' : 'desde la app'}`,
        detail: `${c.site?.name ?? ''} · ${c.geofenceStatus === 'DENTRO' ? 'Dentro de sede' : c.geofenceStatus === 'FUERA' ? `Fuera de sede (${c.distanceMeters} m)` : c.geofenceStatus.toLowerCase()}${c.correctedTimestamp ? ` · corregido (original ${fmtTime(c.timestamp)})` : ''}`,
        tone: ['SOSPECHOSO', 'RECHAZADO'].includes(c.status) ? 'danger' : ['A_REVISAR', 'PENDIENTE'].includes(c.status) ? 'warning' : 'ok',
      }),
    );
    checks.forEach((c) =>
      timeline.push({
        at: c.requestedAt,
        kind: 'control',
        title: `Control de presencia · ${c.status === 'RESPONDIDO' ? 'respondido' : c.status === 'NO_RESPONDIDO' ? 'no respondido' : c.status === 'PENDIENTE' ? 'pendiente' : c.status === 'FUERA_DE_SEDE' ? 'fuera de sede' : c.status.toLowerCase()}`,
        detail: c.respondedAt ? `Respondió a las ${fmtTime(c.respondedAt)}` : `Vencía a las ${fmtTime(c.dueAt)}`,
        tone: c.status === 'RESPONDIDO' ? 'ok' : c.status === 'PENDIENTE' ? 'info' : 'danger',
      }),
    );
    incidents.forEach((i) =>
      timeline.push({ at: i.occurredAt, kind: 'alerta', title: `${incidentCode(i.number)} · ${incidentTypeLabel[i.type]}`, detail: i.description, tone: 'warning', link: `/incidencias/${i.id}` }),
    );
    corrections.forEach((c) =>
      timeline.push({ at: c.createdAt, kind: 'correccion', title: `Corrección de ${c.field.toLowerCase()} por ${c.user.name}`, detail: `${c.originalValue ?? 'Sin registro'} → ${c.correctedValue}. Motivo: ${c.reason}`, tone: 'info' }),
    );
    requests.forEach((r) =>
      timeline.push({ at: r.createdAt, kind: r.type === 'JUSTIFICACION' || r.type === 'AUSENCIA_JUSTIFICADA' ? 'justificacion' : 'licencia', title: `${requestTypeLabel[r.type]} · ${r.status.toLowerCase().replace('_', ' ')}`, detail: r.reason, tone: 'info' }),
    );
    timeline.sort((a, b) => b.at.getTime() - a.at.getTime());

    res.json({
      employee: {
        id: e.id,
        name: empName(e),
        firstName: e.firstName,
        lastName: e.lastName,
        legajo: e.legajo,
        dni: e.dni,
        position: e.position,
        type: e.type,
        status: e.status,
        avatarColor: e.avatarColor,
        hireDate: e.hireDate,
        email: e.email,
        phone: e.phone,
        usesKiosk: e.usesKiosk,
        sector: { id: e.sector.id, name: e.sector.name, building: e.sector.building?.name ?? null, department: e.sector.department?.name ?? null, phoneRestricted: e.sector.phoneRestricted },
        site: { id: e.site.id, name: e.site.name },
        authorizedSites: e.authorizedSites.map((s) => ({ id: s.id, name: s.name })),
        supervisor: e.sector.supervisorUser ? { id: e.sector.supervisorUser.id, name: e.sector.supervisorUser.name } : null,
        usualShift: e.usualShift,
        user: e.user ? { email: e.user.email, role: e.user.role.name } : null,
      },
      today: todayAtt,
      upcoming,
      attendances,
      clockEvents,
      incidents: incidents.map((i) => ({ ...i, code: incidentCode(i.number) })),
      checks,
      requests,
      corrections,
      devices: e.devices,
      enrollments: e.enrollments,
      stats,
      timeline: timeline.slice(0, 120),
    });
  }),
);

employeesRouter.patch(
  '/:id',
  requirePerm('employees.edit'),
  ah(async (req, res) => {
    const u = me(req);
    const body = z
      .object({
        position: z.string().min(2).optional(),
        sectorId: z.string().optional(),
        phone: z.string().optional(),
        email: z.string().email().optional(),
        status: z.enum(['ACTIVO', 'LICENCIA', 'SUSPENDIDO', 'BAJA']).optional(),
        usualShiftId: z.string().nullable().optional(),
        usesKiosk: z.boolean().optional(),
        reason: z.string().optional(),
      })
      .parse(req.body);
    const before = await prisma.employee.findFirst({ where: { id: req.params.id, ...employeeScope(u) }, include: { sector: true } });
    if (!before) throw notFound('Empleado');
    let siteId = before.siteId;
    if (body.sectorId) {
      const sector = await prisma.sector.findFirst({ where: { id: body.sectorId, companyId: u.companyId } });
      if (!sector) throw new HttpError(400, 'Sector inválido');
      siteId = sector.siteId;
    }
    const { reason, ...data } = body;
    const updated = await prisma.employee.update({ where: { id: before.id }, data: { ...data, siteId }, include: { sector: true } });
    const changed = Object.keys(data).filter((k) => (before as Record<string, unknown>)[k] !== (updated as Record<string, unknown>)[k]);
    await audit({
      companyId: u.companyId,
      userId: u.id,
      action: body.sectorId && body.sectorId !== before.sectorId ? 'EMPLEADO_CAMBIO_SECTOR' : 'EMPLEADO_EDITAR',
      entity: 'Empleado',
      entityId: before.id,
      summary: `Editó datos de ${empName(before)}${reason ? ` · ${reason}` : ''}`,
      before: Object.fromEntries(changed.map((k) => [k, k === 'sectorId' ? before.sector.name : (before as Record<string, unknown>)[k]])),
      after: Object.fromEntries(changed.map((k) => [k, k === 'sectorId' ? updated.sector.name : (updated as Record<string, unknown>)[k]])),
      ip: req.ip,
    });
    res.json(updated);
  }),
);

/** Asigna un turno puntual a un empleado. */
employeesRouter.post(
  '/:id/assignments',
  requirePerm('shifts.manage'),
  ah(async (req, res) => {
    const u = me(req);
    const body = z.object({ shiftId: z.string(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), sectorId: z.string().optional(), notes: z.string().optional() }).parse(req.body);
    const e = await prisma.employee.findFirst({ where: { id: req.params.id, ...employeeScope(u) } });
    if (!e) throw notFound('Empleado');
    const shift = await prisma.shift.findFirst({ where: { id: body.shiftId, companyId: u.companyId } });
    if (!shift) throw new HttpError(400, 'Turno inválido');
    const [y, m, d] = body.date.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    const start = shiftStart(date, shift.startTime, u.timezone);
    const end = start.plus({ minutes: shift.durationMinutes });
    const overlap = await prisma.shiftAssignment.findFirst({
      where: { employeeId: e.id, status: { not: 'CANCELADO' }, startAt: { lt: end.toJSDate() }, endAt: { gt: start.toJSDate() } },
    });
    if (overlap) throw new HttpError(409, 'El empleado ya tiene un turno que se superpone con ese horario.');
    const a = await prisma.shiftAssignment.create({
      data: {
        companyId: u.companyId,
        employeeId: e.id,
        shiftId: shift.id,
        sectorId: body.sectorId ?? e.sectorId,
        date,
        startAt: start.toJSDate(),
        endAt: end.toJSDate(),
        notes: body.notes,
        attendance: { create: { companyId: u.companyId, employeeId: e.id, date } },
      },
    });
    await audit({ companyId: u.companyId, userId: u.id, action: 'TURNO_ASIGNAR', entity: 'Turno', entityId: a.id, summary: `Asignó ${shift.name} a ${empName(e)} el ${body.date}`, after: { turno: shift.name, fecha: body.date, horario: `${start.toFormat('HH:mm')}–${end.toFormat('HH:mm')}` } });
    res.status(201).json(a);
  }),
);
