import { Router } from 'express';
import type { IncidentType, NotificationChannel, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db';
import { ah, forbidden, notFound, str } from '../lib/http';
import { incidentTypeLabel } from '../lib/labels';
import { PERMISSIONS } from '../lib/permissions';
import { empName } from '../lib/serialize';
import { employeeScope, me, requirePerm } from '../middleware/auth';
import { audit } from '../services/audit';
import { placeholderDocumentSvg, placeholderSvg } from '../services/evidence';
import { DEFAULT_INTEGRATIONS, getSettings } from '../services/settings';

export const adminRouter = Router();

adminRouter.get(
  '/settings',
  requirePerm('settings.view'),
  ah(async (req, res) => {
    const u = me(req);
    const [company, s, rules, holidays] = await Promise.all([
      prisma.company.findUniqueOrThrow({ where: { id: u.companyId } }),
      getSettings(u.companyId),
      prisma.notificationRule.findMany({ where: { companyId: u.companyId }, orderBy: { incidentType: 'asc' } }),
      prisma.holiday.findMany({ where: { companyId: u.companyId }, orderBy: { date: 'asc' } }),
    ]);
    res.json({
      company,
      settings: { ...s, presenceChecks: s.presence, channels: s.channelCfg, integrations: { ...DEFAULT_INTEGRATIONS, ...((s.integrations as object) ?? {}) } },
      rules,
      holidays,
      canManage: u.permissions.includes('settings.manage'),
    });
  }),
);

adminRouter.patch(
  '/settings',
  requirePerm('settings.manage'),
  ah(async (req, res) => {
    const u = me(req);
    const body = z
      .object({
        absenceGraceMinutes: z.number().int().min(5).max(240).optional(),
        incompleteGraceMinutes: z.number().int().min(5).max(480).optional(),
        lateToleranceMinutes: z.number().int().min(0).max(60).optional(),
        earlyLeaveToleranceMin: z.number().int().min(0).max(120).optional(),
        overtimeThresholdMinutes: z.number().int().min(0).max(240).optional(),
        gpsMinAccuracyMeters: z.number().int().min(10).max(500).optional(),
        riskReviewThreshold: z.number().int().min(10).max(100).optional(),
        photoRetentionDays: z.number().int().min(7).max(3650).optional(),
        locationOnlyDuringShift: z.boolean().optional(),
        requireConsent: z.boolean().optional(),
        presenceChecks: z.record(z.unknown()).optional(),
        channels: z.record(z.unknown()).optional(),
      })
      .parse(req.body);
    const before = await getSettings(u.companyId);
    const data: Prisma.CompanySettingsUpdateInput = { ...body } as Prisma.CompanySettingsUpdateInput;
    if (body.presenceChecks) data.presenceChecks = { ...before.presence, ...body.presenceChecks } as unknown as Prisma.InputJsonValue;
    if (body.channels) data.channels = { ...before.channelCfg, ...body.channels } as unknown as Prisma.InputJsonValue;
    const updated = await prisma.companySettings.update({ where: { companyId: u.companyId }, data });
    const keys = Object.keys(body);
    await audit({
      companyId: u.companyId, userId: u.id, action: 'CONFIGURACION', entity: 'Configuración', entityId: updated.id,
      summary: `Modificó la configuración (${keys.join(', ')})`,
      before: Object.fromEntries(keys.map((k) => [k, k === 'presenceChecks' ? before.presence : k === 'channels' ? before.channelCfg : (before as Record<string, unknown>)[k]])),
      after: body, ip: req.ip,
    });
    res.json(updated);
  }),
);

adminRouter.patch(
  '/notification-rules/:id',
  requirePerm('settings.manage'),
  ah(async (req, res) => {
    const u = me(req);
    const body = z
      .object({
        active: z.boolean().optional(),
        notifyRoles: z.array(z.enum(['RRHH', 'SUPERVISOR', 'ADMIN'])).optional(),
        channels: z.array(z.enum(['INTERNA', 'PUSH', 'EMAIL', 'WHATSAPP'])).optional(),
        minMinutes: z.number().int().nullable().optional(),
      })
      .parse(req.body);
    const before = await prisma.notificationRule.findFirst({ where: { id: req.params.id, companyId: u.companyId } });
    if (!before) throw notFound('Regla');
    const r = await prisma.notificationRule.update({ where: { id: before.id }, data: { ...body, channels: body.channels as NotificationChannel[] | undefined } });
    await audit({
      companyId: u.companyId, userId: u.id, action: 'REGLA_NOTIFICACION', entity: 'Regla de alerta', entityId: r.id,
      summary: `Modificó la regla "${before.description}"`,
      before: Object.fromEntries(Object.keys(body).map((k) => [k, (before as Record<string, unknown>)[k]])), after: body,
    });
    res.json(r);
  }),
);

adminRouter.post(
  '/notification-rules',
  requirePerm('settings.manage'),
  ah(async (req, res) => {
    const u = me(req);
    const body = z
      .object({
        incidentType: z.enum(Object.keys(incidentTypeLabel) as [IncidentType, ...IncidentType[]]),
        minMinutes: z.number().int().nullable().default(null),
        notifyRoles: z.array(z.enum(['RRHH', 'SUPERVISOR', 'ADMIN'])).min(1),
        channels: z.array(z.enum(['INTERNA', 'PUSH', 'EMAIL', 'WHATSAPP'])).default(['INTERNA']),
        description: z.string().min(3),
      })
      .parse(req.body);
    const r = await prisma.notificationRule.create({ data: { ...body, companyId: u.companyId } });
    await audit({ companyId: u.companyId, userId: u.id, action: 'REGLA_NOTIFICACION', entity: 'Regla de alerta', entityId: r.id, summary: `Creó la regla "${body.description}"`, after: body });
    res.status(201).json(r);
  }),
);

adminRouter.get(
  '/users',
  requirePerm('settings.view'),
  ah(async (req, res) => {
    const u = me(req);
    const [users, roles] = await Promise.all([
      prisma.user.findMany({
        where: { companyId: u.companyId },
        include: { role: true, supervisedSectors: { select: { name: true } }, employee: { select: { position: true } } },
        orderBy: [{ role: { key: 'asc' } }, { name: 'asc' }],
      }),
      prisma.role.findMany({ where: { companyId: u.companyId }, include: { _count: { select: { users: true } } } }),
    ]);
    res.json({
      permissions: PERMISSIONS,
      roles,
      users: users.map((x) => ({
        id: x.id, name: x.name, email: x.email, active: x.active, lastLoginAt: x.lastLoginAt, role: { id: x.role.id, key: x.role.key, name: x.role.name },
        sectors: x.supervisedSectors.map((s) => s.name), position: x.employee?.position ?? null,
      })),
    });
  }),
);

adminRouter.patch(
  '/users/:id',
  requirePerm('users.manage'),
  ah(async (req, res) => {
    const u = me(req);
    const body = z.object({ roleId: z.string().optional(), active: z.boolean().optional() }).parse(req.body);
    const before = await prisma.user.findFirst({ where: { id: req.params.id, companyId: u.companyId }, include: { role: true } });
    if (!before) throw notFound('Usuario');
    if (before.id === u.id && body.active === false) throw forbidden('No podés desactivar tu propio usuario.');
    if (body.roleId) {
      const role = await prisma.role.findFirst({ where: { id: body.roleId, companyId: u.companyId } });
      if (!role) throw notFound('Rol');
    }
    const after = await prisma.user.update({ where: { id: before.id }, data: body, include: { role: true } });
    await audit({
      companyId: u.companyId, userId: u.id, action: 'PERMISOS', entity: 'Usuario', entityId: before.id,
      summary: `Modificó el acceso de ${before.name}`, before: { rol: before.role.name, activo: before.active }, after: { rol: after.role.name, activo: after.active },
    });
    res.json({ ok: true });
  }),
);

adminRouter.patch(
  '/roles/:id',
  requirePerm('users.manage'),
  ah(async (req, res) => {
    const u = me(req);
    const body = z.object({ permissions: z.array(z.enum(Object.keys(PERMISSIONS) as [string, ...string[]])) }).parse(req.body);
    const before = await prisma.role.findFirst({ where: { id: req.params.id, companyId: u.companyId } });
    if (!before) throw notFound('Rol');
    if (before.key === 'ADMIN') throw forbidden('El rol Administrador siempre conserva todos los permisos.');
    const r = await prisma.role.update({ where: { id: before.id }, data: { permissions: body.permissions } });
    const added = body.permissions.filter((p) => !before.permissions.includes(p));
    const removed = before.permissions.filter((p) => !body.permissions.includes(p));
    await audit({
      companyId: u.companyId, userId: u.id, action: 'PERMISOS', entity: 'Rol', entityId: r.id, summary: `Modificó los permisos del rol ${r.name}`,
      before: { quitados: removed.map((p) => PERMISSIONS[p as keyof typeof PERMISSIONS]) }, after: { agregados: added.map((p) => PERMISSIONS[p as keyof typeof PERMISSIONS]) },
    });
    res.json(r);
  }),
);

adminRouter.get(
  '/audit',
  requirePerm('audit.view'),
  ah(async (req, res) => {
    const u = me(req);
    const q = req.query as Record<string, unknown>;
    const where: Prisma.AuditLogWhereInput = { companyId: u.companyId };
    if (str(q.action)) where.action = { startsWith: str(q.action) };
    if (str(q.userId)) where.userId = str(q.userId);
    if (str(q.q)) where.summary = { contains: str(q.q), mode: 'insensitive' };
    const rows = await prisma.auditLog.findMany({ where, include: { user: { select: { name: true, role: { select: { name: true } } } } }, orderBy: { createdAt: 'desc' }, take: 300 });
    res.json(rows);
  }),
);

/** Enrolamiento facial (simulado): alta, aprobación supervisada y re-enrolamiento. */
adminRouter.post(
  '/employees/:id/enrollment',
  requirePerm('employees.edit'),
  ah(async (req, res) => {
    const u = me(req);
    const body = z.object({ action: z.enum(['INICIAR', 'APROBAR', 'RECHAZAR', 'SOLICITAR_REENROLAMIENTO']), consent: z.boolean().optional(), notes: z.string().optional() }).parse(req.body);
    const e = await prisma.employee.findFirst({ where: { id: req.params.id, ...employeeScope(u) } });
    if (!e) throw notFound('Empleado');
    const current = await prisma.faceEnrollment.findFirst({ where: { employeeId: e.id }, orderBy: { createdAt: 'desc' } });
    let result;
    if (body.action === 'INICIAR') {
      if (!body.consent) throw forbidden('Se requiere el consentimiento informado del empleado para enrolar su rostro.');
      result = await prisma.faceEnrollment.create({
        data: { companyId: u.companyId, employeeId: e.id, status: 'PENDIENTE', consentAt: new Date(), supervisedById: u.id, notes: body.notes ?? 'Captura supervisada por RRHH (simulada)', templateRef: `sim-${Date.now()}` },
      });
    } else {
      if (!current) throw notFound('Enrolamiento');
      const status = body.action === 'APROBAR' ? 'APROBADO' : body.action === 'RECHAZAR' ? 'RECHAZADO' : 'REENROLAMIENTO_SOLICITADO';
      result = await prisma.faceEnrollment.update({ where: { id: current.id }, data: { status, approvedAt: status === 'APROBADO' ? new Date() : current.approvedAt, supervisedById: u.id, notes: body.notes ?? current.notes } });
    }
    await audit({ companyId: u.companyId, userId: u.id, action: `ENROLAMIENTO_${body.action}`, entity: 'Enrolamiento facial', entityId: result.id, summary: `Enrolamiento facial de ${empName(e)}: ${body.action.toLowerCase().replace('_', ' ')}` });
    res.json(result);
  }),
);

/** Foto registrada (enrolamiento facial) del empleado, para comparar con la selfie de un fichaje. */
adminRouter.get(
  '/employees/:id/reference-photo',
  ah(async (req, res) => {
    const u = me(req);
    const emp = await prisma.employee.findFirst({ where: { id: req.params.id, companyId: u.companyId } });
    if (!emp) throw notFound('Empleado');
    const own = u.employeeId === emp.id;
    if (!own) {
      if (!u.permissions.includes('evidence.view')) throw forbidden();
      if (u.sectorIds && !u.sectorIds.includes(emp.sectorId)) throw forbidden();
      await audit({ companyId: u.companyId, userId: u.id, action: 'EVIDENCIA_ACCESO', entity: 'Empleado', entityId: emp.id, summary: `Visualizó la foto registrada de ${empName(emp)}` });
    }
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(placeholderSvg(empName(emp), emp.avatarColor, 'SIMULACIÓN · foto registrada'));
  }),
);

/** Evidencias: acceso autenticado, con permisos y registro de cada visualización. Nunca se exponen públicamente. */
adminRouter.get(
  '/evidence/:id',
  ah(async (req, res) => {
    const u = me(req);
    const ev = await prisma.evidence.findFirst({ where: { id: req.params.id, companyId: u.companyId }, include: { employee: true, clockEvent: true, presenceCheck: true } });
    if (!ev) throw notFound('Evidencia');
    const own = u.employeeId === ev.employeeId;
    if (!own) {
      if (!u.permissions.includes('evidence.view')) throw forbidden();
      if (u.sectorIds && !u.sectorIds.includes(ev.employee.sectorId)) throw forbidden();
    }
    await prisma.evidenceAccessLog.create({ data: { evidenceId: ev.id, userId: u.id } });
    if (!own) {
      await audit({ companyId: u.companyId, userId: u.id, action: 'EVIDENCIA_ACCESO', entity: 'Evidencia', entityId: ev.id, summary: `Visualizó la evidencia de ${empName(ev.employee)}` });
    }
    if (ev.kind === 'DOCUMENTO') {
      const req0 = await prisma.leaveRequest.findFirst({ where: { evidenceId: ev.id } });
      res.setHeader('Content-Type', 'image/svg+xml');
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(placeholderDocumentSvg(empName(ev.employee), req0?.reason ?? 'Reposo laboral', ev.createdAt.toLocaleDateString('es-AR')));
      return;
    }
    const flagged = ev.clockEvent ? ['SOSPECHOSO', 'A_REVISAR', 'PENDIENTE'].includes(ev.clockEvent.status) : ev.presenceCheck ? ev.presenceCheck.status !== 'RESPONDIDO' : false;
    const label = ev.clockEvent?.faceResult === 'SOSPECHOSO' ? 'SIMULACIÓN · posible foto reproducida' : 'SIMULACIÓN · selfie de demostración';
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(placeholderSvg(empName(ev.employee), ev.employee.avatarColor, label, flagged));
  }),
);
