import { Router } from 'express';
import type { IncidentStatus, IncidentType, Prisma, Severity } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db';
import { employeeIdsMatching } from '../lib/search';
import { ah, forbidden, HttpError, notFound, str } from '../lib/http';
import { incidentCode, incidentStatusLabel, incidentTypeLabel } from '../lib/labels';
import { empName } from '../lib/serialize';
import { addDays, localDayStart, parseDateParam, todayDate } from '../lib/time';
import { assertEmployeeInScope, employeeScope, me, requirePerm, type AuthUser } from '../middleware/auth';
import { recomputeAttendance } from '../services/attendance';
import { audit } from '../services/audit';
import { CLOSED_STATUSES, openIncident, OPEN_STATUSES } from '../services/incidents';
import { notifyUsers } from '../services/notifications';

export const incidentsRouter = Router();

const INCORRECT_TYPES: IncidentType[] = ['FICHAJE_INCOMPLETO', 'FICHAJE_DUPLICADO', 'FUERA_DE_GEOCERCA', 'ERROR_UBICACION', 'ERROR_RECONOCIMIENTO'];
const SUSPICIOUS_TYPES: IncidentType[] = ['GPS_SOSPECHOSO', 'FICHAJE_SOSPECHOSO', 'DISPOSITIVO_NO_VALIDO'];

const FILTERS: Record<string, Prisma.AttendanceIncidentWhereInput> = {
  todas: {},
  nuevas: { status: 'NUEVA' },
  urgentes: { severity: { in: ['URGENTE', 'ALTA'] }, status: { in: OPEN_STATUSES } },
  pendientes: { status: { in: OPEN_STATUSES } },
  ausencias: { type: 'AUSENCIA' },
  incorrectos: { type: { in: INCORRECT_TYPES } },
  sospechosas: { type: { in: SUSPICIOUS_TYPES } },
  justificadas: { status: 'JUSTIFICADA' },
  resueltas: { status: { in: ['RESUELTA', 'CERRADA', 'APROBADA', 'RECHAZADA', 'JUSTIFICADA'] } },
};
const filtersFor = (u: AuthUser): Record<string, Prisma.AttendanceIncidentWhereInput> => ({
  ...FILTERS,
  mias: { status: { in: OPEN_STATUSES }, assignedToId: u.id },
  sinAsignar: { status: { in: OPEN_STATUSES }, assignedToId: null },
});

function scopeWhere(u: AuthUser): Prisma.AttendanceIncidentWhereInput {
  return { companyId: u.companyId, employee: employeeScope(u) };
}

incidentsRouter.get(
  '/',
  requirePerm('incidents.view'),
  ah(async (req, res) => {
    const u = me(req);
    const q = req.query as Record<string, unknown>;
    const filtro = str(q.filtro) ?? 'pendientes';
    const filters = filtersFor(u);
    const where: Prisma.AttendanceIncidentWhereInput = { ...scopeWhere(u), ...(filters[filtro] ?? {}) };
    const and: Prisma.AttendanceIncidentWhereInput[] = [];
    if (str(q.type)) and.push({ type: str(q.type) as IncidentType });
    if (str(q.status)) and.push({ status: str(q.status) as IncidentStatus });
    if (str(q.severity)) and.push({ severity: str(q.severity) as Severity });
    if (str(q.employeeId)) and.push({ employeeId: str(q.employeeId) });
    if (str(q.sectorId)) and.push({ employee: { sectorId: str(q.sectorId) } });
    if (str(q.siteId)) and.push({ employee: { siteId: str(q.siteId) } });
    const from = parseDateParam(q.from);
    const to = parseDateParam(q.to);
    if (str(q.periodo) === 'hoy') and.push({ occurredAt: { gte: localDayStart(todayDate(u.timezone), u.timezone) } });
    if (from) and.push({ occurredAt: { gte: localDayStart(from, u.timezone) } });
    if (to) and.push({ occurredAt: { lt: localDayStart(addDays(to, 1), u.timezone) } });
    const qq = str(q.q);
    if (qq) {
      const num = Number(qq.replace(/\D/g, ''));
      and.push({
        OR: [
          { employeeId: { in: await employeeIdsMatching(u.companyId, qq) } },
          { title: { contains: qq, mode: 'insensitive' } },
          ...(num ? [{ number: num }] : []),
        ],
      });
    }
    if (and.length) where.AND = and;

    const [rows, tabCounts] = await Promise.all([
      prisma.attendanceIncident.findMany({
        where,
        include: { employee: { include: { sector: true, site: true } }, assignedTo: { select: { id: true, name: true } } },
        orderBy: [{ occurredAt: 'desc' }],
        take: 300,
      }),
      Promise.all(Object.entries(filters).map(async ([k, f]) => [k, await prisma.attendanceIncident.count({ where: { ...scopeWhere(u), ...f } })] as const)),
    ]);
    const rank = { URGENTE: 4, ALTA: 3, ATENCION: 2, INFORMATIVA: 1 };
    const sorted = rows.sort((a, b) => {
      const ao = OPEN_STATUSES.includes(a.status) ? 1 : 0;
      const bo = OPEN_STATUSES.includes(b.status) ? 1 : 0;
      return bo - ao || rank[b.severity] - rank[a.severity] || b.occurredAt.getTime() - a.occurredAt.getTime();
    });
    res.json({
      counts: Object.fromEntries(tabCounts),
      rows: sorted.map((i) => ({
        id: i.id,
        number: i.number,
        code: incidentCode(i.number),
        type: i.type,
        severity: i.severity,
        status: i.status,
        title: i.title,
        description: i.description,
        occurredAt: i.occurredAt,
        resolvedAt: i.resolvedAt,
        isSimulated: i.isSimulated,
        escalated: i.escalated,
        assignedTo: i.assignedTo,
        employee: { id: i.employee.id, name: empName(i.employee), legajo: i.employee.legajo, avatarColor: i.employee.avatarColor },
        sector: i.employee.sector.name,
        site: i.employee.site.name,
      })),
    });
  }),
);

incidentsRouter.get(
  '/:id',
  requirePerm('incidents.view'),
  ah(async (req, res) => {
    const u = me(req);
    const i = await prisma.attendanceIncident.findFirst({
      where: { id: req.params.id, ...scopeWhere(u) },
      include: {
        employee: {
          include: {
            sector: { include: { supervisorUser: { select: { id: true, name: true } } } },
            site: true,
            supervisor: true,
          },
        },
        assignedTo: { select: { id: true, name: true } },
        attendance: {
          include: {
            assignment: { include: { shift: true } },
            clockEvents: { orderBy: { timestamp: 'asc' }, include: { site: true, device: true } },
            corrections: { include: { user: { select: { name: true } } }, orderBy: { createdAt: 'asc' } },
            presenceChecks: { orderBy: { requestedAt: 'asc' } },
          },
        },
        clockEvent: { include: { site: true, device: true } },
        presenceCheck: true,
        activity: { include: { user: { select: { name: true } } }, orderBy: { createdAt: 'asc' } },
        notifications: { include: { user: { select: { name: true, role: { select: { name: true } } } }, deliveries: true }, orderBy: { createdAt: 'asc' } },
        requests: true,
      },
    });
    if (!i) throw notFound('Incidencia');
    const site = i.clockEvent?.site ?? i.employee.site;
    res.json({
      ...i,
      code: incidentCode(i.number),
      employee: {
        id: i.employee.id,
        name: empName(i.employee),
        legajo: i.employee.legajo,
        dni: i.employee.dni,
        position: i.employee.position,
        type: i.employee.type,
        phone: i.employee.phone,
        email: i.employee.email,
        avatarColor: i.employee.avatarColor,
        sector: i.employee.sector.name,
        site: i.employee.site.name,
        supervisor: i.employee.sector.supervisorUser?.name ?? (i.employee.supervisor ? empName(i.employee.supervisor) : null),
      },
      map:
        (i.clockEvent?.lat != null || i.presenceCheck?.lat != null)
          ? {
              site: { name: site.name, lat: site.lat, lng: site.lng, radiusMeters: site.radiusMeters },
              point: {
                lat: i.clockEvent?.lat ?? i.presenceCheck?.lat,
                lng: i.clockEvent?.lng ?? i.presenceCheck?.lng,
                distance: i.clockEvent?.distanceMeters ?? i.presenceCheck?.distanceMeters,
                accuracy: i.clockEvent?.accuracyMeters ?? null,
              },
            }
          : null,
      notifications: i.notifications.map((n) => ({
        id: n.id,
        to: n.user.name,
        role: n.user.role.name,
        createdAt: n.createdAt,
        readAt: n.readAt,
        deliveries: n.deliveries.map((d) => ({ channel: d.channel, status: d.status, detail: d.detail })),
      })),
    });
  }),
);

const ACTIONS = [
  'EN_REVISION', 'APROBAR', 'JUSTIFICAR', 'SOLICITAR_EXPLICACION', 'RESOLVER', 'ESCALAR', 'CERRAR', 'RECHAZAR', 'DESCARTAR', 'CONTACTAR', 'REABRIR',
] as const;
type Action = (typeof ACTIONS)[number];

const targetStatus: Partial<Record<Action, IncidentStatus>> = {
  EN_REVISION: 'EN_REVISION',
  APROBAR: 'APROBADA',
  JUSTIFICAR: 'JUSTIFICADA',
  SOLICITAR_EXPLICACION: 'ESPERANDO_EMPLEADO',
  RESOLVER: 'RESUELTA',
  CERRAR: 'CERRADA',
  RECHAZAR: 'RECHAZADA',
  DESCARTAR: 'CERRADA',
  REABRIR: 'EN_REVISION',
};

const SUPERVISOR_ACTIONS: Action[] = ['EN_REVISION', 'SOLICITAR_EXPLICACION', 'RESOLVER', 'ESCALAR', 'CONTACTAR', 'JUSTIFICAR', 'APROBAR'];
const SUPERVISOR_JUSTIFIABLE: IncidentType[] = ['TARDANZA', 'SALIDA_ANTICIPADA', 'CONTROL_NO_RESPONDIDO', 'HORAS_EXTRA', 'FICHAJE_DUPLICADO'];

const actionLabel: Record<Action, string> = {
  EN_REVISION: 'Tomó la incidencia para revisión',
  APROBAR: 'Aprobó',
  JUSTIFICAR: 'Justificó',
  SOLICITAR_EXPLICACION: 'Solicitó explicación al empleado',
  RESOLVER: 'Marcó como resuelta',
  ESCALAR: 'Escaló la incidencia',
  CERRAR: 'Cerró la incidencia',
  RECHAZAR: 'Rechazó',
  DESCARTAR: 'Descartó la incidencia',
  CONTACTAR: 'Registró contacto con el empleado',
  REABRIR: 'Reabrió la incidencia',
};

incidentsRouter.post(
  '/:id/actions',
  requirePerm('incidents.manage'),
  ah(async (req, res) => {
    const u = me(req);
    const body = z
      .object({ action: z.enum(ACTIONS), note: z.string().max(1000).optional().default(''), contactChannel: z.string().optional() })
      .parse(req.body);
    const inc = await prisma.attendanceIncident.findFirst({
      where: { id: req.params.id, ...scopeWhere(u) },
      include: { employee: { include: { sector: true, user: true } }, clockEvent: true },
    });
    if (!inc) throw notFound('Incidencia');

    if (u.roleKey === 'SUPERVISOR') {
      if (!SUPERVISOR_ACTIONS.includes(body.action)) throw forbidden('Esta acción corresponde a Recursos Humanos.');
      if ((body.action === 'JUSTIFICAR' || body.action === 'APROBAR') && !SUPERVISOR_JUSTIFIABLE.includes(inc.type)) {
        throw forbidden('Como supervisor podés justificar tardanzas, salidas anticipadas, controles y horas extra. Para este tipo de incidencia, escalá a RRHH.');
      }
    }
    const needsNote: Action[] = ['JUSTIFICAR', 'DESCARTAR', 'RECHAZAR', 'RESOLVER', 'SOLICITAR_EXPLICACION'];
    if (needsNote.includes(body.action) && body.note.trim().length < 3) {
      throw new HttpError(400, 'Escribí un motivo o comentario para dejar registro de la decisión.');
    }
    if (body.action !== 'REABRIR' && body.action !== 'CONTACTAR' && CLOSED_STATUSES.includes(inc.status)) {
      throw new HttpError(409, 'La incidencia ya está cerrada. Reabrila para modificarla.');
    }

    const to = targetStatus[body.action];
    const closing = to ? CLOSED_STATUSES.includes(to) : false;
    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.attendanceIncident.update({
        where: { id: inc.id },
        data: {
          ...(to ? { status: to } : {}),
          // Quien actúa sobre un caso sin responsable pasa a ser su responsable.
          ...(body.action === 'EN_REVISION' || body.action === 'REABRIR' || !inc.assignedToId ? { assignedToId: u.id } : {}),
          ...(body.action === 'ESCALAR' ? { escalated: true, status: 'EN_REVISION' } : {}),
          ...(closing ? { resolvedAt: new Date(), resolution: body.note || actionLabel[body.action] } : {}),
          ...(body.action === 'REABRIR' ? { resolvedAt: null, resolution: null } : {}),
        },
      });
      // Un caso cerrado ya no necesita atención: sus avisos se marcan como leídos para todos.
      if (closing) await tx.notification.updateMany({ where: { incidentId: inc.id, readAt: null }, data: { readAt: new Date() } });
      const prefix = body.action === 'DESCARTAR' ? 'Descartada' : actionLabel[body.action];
      await tx.incidentActivity.create({
        data: {
          incidentId: inc.id,
          userId: u.id,
          kind: to ? 'ESTADO' : 'COMENTARIO',
          message: `${prefix}${body.contactChannel ? ` (${body.contactChannel})` : ''}${body.note ? `: ${body.note}` : ''}`,
          fromStatus: inc.status,
          toStatus: updated.status,
        },
      });

      // Efectos sobre el fichaje asociado: aprobar / rechazar evidencia sin sobrescribir el registro original
      if (inc.clockEvent && (body.action === 'APROBAR' || body.action === 'JUSTIFICAR' || body.action === 'RESOLVER')) {
        if (['A_REVISAR', 'PENDIENTE', 'SOSPECHOSO'].includes(inc.clockEvent.status)) {
          await tx.clockEvent.update({ where: { id: inc.clockEvent.id }, data: { status: 'APROBADO' } });
        }
      }
      if (inc.clockEvent && body.action === 'RECHAZAR' && inc.type !== 'HORAS_EXTRA') {
        await tx.clockEvent.update({ where: { id: inc.clockEvent.id }, data: { status: 'RECHAZADO' } });
      }
      if (inc.attendanceId) await recomputeAttendance(inc.attendanceId, tx);

      // Notificaciones derivadas
      if (body.action === 'SOLICITAR_EXPLICACION' && inc.employee.user) {
        await notifyUsers({
          companyId: u.companyId,
          userIds: [inc.employee.user.id],
          incidentId: inc.id,
          employeeId: inc.employeeId,
          type: 'SOLICITUD_EXPLICACION',
          priority: 'ATENCION',
          title: `Te pedimos una explicación: ${inc.title}`,
          message: body.note,
          channels: ['PUSH', 'EMAIL'],
          tx,
        });
      }
      if (body.action === 'ESCALAR') {
        const targets =
          u.roleKey === 'SUPERVISOR'
            ? (await tx.user.findMany({ where: { companyId: u.companyId, role: { key: 'RRHH' } } })).map((x) => x.id)
            : inc.employee.sector.supervisorUserId
              ? [inc.employee.sector.supervisorUserId]
              : [];
        if (targets.length) {
          await notifyUsers({
            companyId: u.companyId,
            userIds: targets,
            incidentId: inc.id,
            employeeId: inc.employeeId,
            type: 'ESCALAMIENTO',
            priority: inc.severity,
            title: `Incidencia escalada: ${inc.title}`,
            message: `${u.name} escaló ${incidentCode(inc.number)} (${empName(inc.employee)}). ${body.note}`,
            channels: ['PUSH'],
            tx,
          });
        }
      }
      await audit({
        tx,
        companyId: u.companyId,
        userId: u.id,
        action: `INCIDENCIA_${body.action}`,
        entity: 'Incidencia',
        entityId: inc.id,
        summary: `${actionLabel[body.action]} ${incidentCode(inc.number)} · ${incidentTypeLabel[inc.type]} de ${empName(inc.employee)}`,
        before: { estado: incidentStatusLabel[inc.status] },
        after: { estado: incidentStatusLabel[updated.status], nota: body.note || undefined },
        ip: req.ip,
      });
      return updated;
    });
    res.json(result);
  }),
);

incidentsRouter.post(
  '/:id/comments',
  requirePerm('incidents.view'),
  ah(async (req, res) => {
    const u = me(req);
    const { message } = z.object({ message: z.string().min(1).max(2000) }).parse(req.body);
    const inc = await prisma.attendanceIncident.findFirst({ where: { id: req.params.id, ...scopeWhere(u) } });
    if (!inc) throw notFound('Incidencia');
    const c = await prisma.incidentActivity.create({ data: { incidentId: inc.id, userId: u.id, kind: 'COMENTARIO', message } });
    await audit({ companyId: u.companyId, userId: u.id, action: 'INCIDENCIA_COMENTARIO', entity: 'Incidencia', entityId: inc.id, summary: `Comentario en ${incidentCode(inc.number)}`, after: { comentario: message } });
    res.json(c);
  }),
);

incidentsRouter.post(
  '/',
  requirePerm('incidents.manage'),
  ah(async (req, res) => {
    const u = me(req);
    const body = z
      .object({
        employeeId: z.string(),
        type: z.enum(Object.keys(incidentTypeLabel) as [IncidentType, ...IncidentType[]]).default('MANUAL'),
        severity: z.enum(['INFORMATIVA', 'ATENCION', 'ALTA', 'URGENTE']).default('ATENCION'),
        title: z.string().min(3).max(140),
        description: z.string().min(3).max(2000),
      })
      .parse(req.body);
    await assertEmployeeInScope(u, body.employeeId);
    const { incident } = await openIncident({
      companyId: u.companyId,
      employeeId: body.employeeId,
      type: body.type,
      severity: body.severity,
      title: body.title,
      description: body.description,
      occurredAt: new Date(),
      createdByUserId: u.id,
      notify: true,
    });
    await audit({ companyId: u.companyId, userId: u.id, action: 'INCIDENCIA_CREAR', entity: 'Incidencia', entityId: incident.id, summary: `Registró ${incidentCode(incident.number)} · ${body.title}`, after: body });
    res.status(201).json(incident);
  }),
);

