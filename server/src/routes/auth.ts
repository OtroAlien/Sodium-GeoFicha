import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { config } from '../config';
import { prisma } from '../db';
import { ah, HttpError } from '../lib/http';
import { authenticate, loadAuthUser, me, SESSION_COOKIE, signSession } from '../middleware/auth';
import { audit } from '../services/audit';

export const authRouter = Router();

const cookieOpts = () => ({
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: config.isProd,
  maxAge: config.sessionHours * 3600 * 1000,
  path: '/',
});

async function sessionPayload(userId: string) {
  const u = await loadAuthUser(userId);
  if (!u) throw new HttpError(401, 'Usuario inactivo');
  const company = await prisma.company.findUniqueOrThrow({ where: { id: u.companyId } });
  const employee = u.employeeId
    ? await prisma.employee.findUnique({ where: { id: u.employeeId }, include: { sector: true, site: true } })
    : null;
  return {
    user: {
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.roleKey,
      roleName: u.roleName,
      permissions: u.permissions,
      employeeId: u.employeeId,
      sectorIds: u.sectorIds,
      position: employee?.position ?? null,
      avatarColor: employee?.avatarColor ?? '#1d4ed8',
    },
    company: { id: company.id, name: company.name, timezone: company.timezone, brandColor: company.brandColor, plan: company.plan },
    demoTools: config.demoTools,
  };
}

authRouter.post(
  '/login',
  ah(async (req, res) => {
    const body = z.object({ email: z.string().email(), password: z.string().min(1) }).parse(req.body);
    const user = await prisma.user.findUnique({ where: { email: body.email.toLowerCase().trim() } });
    if (!user || !user.active || !(await bcrypt.compare(body.password, user.passwordHash))) {
      throw new HttpError(401, 'Email o contraseña incorrectos');
    }
    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await audit({ companyId: user.companyId, userId: user.id, action: 'LOGIN', entity: 'Usuario', entityId: user.id, summary: `Inicio de sesión de ${user.name}`, ip: req.ip });
    const token = signSession(user.id, user.companyId);
    res.cookie(SESSION_COOKIE, token, cookieOpts());
    // El token también se devuelve para clientes móviles (React Native), que lo envían como Bearer.
    res.json({ ...(await sessionPayload(user.id)), token });
  }),
);

/** Cambio rápido de usuario para presentaciones (solo con herramientas de demo habilitadas). */
authRouter.post(
  '/demo-switch',
  authenticate,
  ah(async (req, res) => {
    if (!config.demoTools) throw new HttpError(404, 'No disponible');
    const { email } = z.object({ email: z.string().email() }).parse(req.body);
    const current = me(req);
    const target = await prisma.user.findFirst({ where: { email, companyId: current.companyId, active: true } });
    if (!target) throw new HttpError(404, 'Usuario de demo no encontrado');
    await audit({ companyId: target.companyId, userId: target.id, action: 'LOGIN', entity: 'Usuario', entityId: target.id, summary: `Cambio de usuario de demo a ${target.name}`, ip: req.ip });
    res.cookie(SESSION_COOKIE, signSession(target.id, target.companyId), cookieOpts());
    res.json(await sessionPayload(target.id));
  }),
);

authRouter.post('/logout', (_req, res) => {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.json({ ok: true });
});

authRouter.get(
  '/me',
  authenticate,
  ah(async (req, res) => {
    res.json(await sessionPayload(me(req).id));
  }),
);

/** Usuarios de demostración visibles en la pantalla de login (solo modo demo). */
authRouter.get(
  '/demo-users',
  ah(async (_req, res) => {
    if (!config.demoTools) return res.json([]);
    const users = await prisma.user.findMany({
      where: { email: { endsWith: '@hospital.demo' }, active: true },
      include: { role: true, employee: true },
    });
    const order = ['rrhh@hospital.demo', 'supervisora@hospital.demo', 'admin@hospital.demo', 'enfermero@hospital.demo'];
    res.json(
      users
        .sort((a, b) => (order.indexOf(a.email) + 1 || 99) - (order.indexOf(b.email) + 1 || 99) || a.name.localeCompare(b.name))
        .map((u) => ({ email: u.email, name: u.name, role: u.role.key, roleName: u.role.name, position: u.employee?.position ?? null })),
    );
  }),
);
