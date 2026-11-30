import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { prisma } from '../db';
import { HttpError, forbidden } from '../lib/http';
import type { Permission } from '../lib/permissions';

export const SESSION_COOKIE = 'gf_session';

export interface AuthUser {
  id: string;
  companyId: string;
  name: string;
  email: string;
  roleKey: string;
  roleName: string;
  permissions: string[];
  employeeId: string | null;
  /** Sectores visibles. null = todos (RRHH / Admin). */
  sectorIds: string[] | null;
  timezone: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signSession(userId: string, companyId: string) {
  return jwt.sign({ uid: userId, cid: companyId }, config.jwtSecret, { expiresIn: `${config.sessionHours}h` });
}

export async function loadAuthUser(userId: string): Promise<AuthUser | null> {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    include: { role: true, supervisedSectors: { select: { id: true } }, company: { select: { timezone: true } } },
  });
  if (!u || !u.active) return null;
  const scoped = u.role.key === 'SUPERVISOR';
  return {
    id: u.id,
    companyId: u.companyId,
    name: u.name,
    email: u.email,
    roleKey: u.role.key,
    roleName: u.role.name,
    permissions: u.role.permissions,
    employeeId: u.employeeId,
    sectorIds: scoped ? u.supervisedSectors.map((s) => s.id) : null,
    timezone: u.company.timezone,
  };
}

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization;
    const token = req.cookies?.[SESSION_COOKIE] ?? (header?.startsWith('Bearer ') ? header.slice(7) : undefined);
    if (!token) throw new HttpError(401, 'Sesión no iniciada');
    let payload: { uid: string };
    try {
      payload = jwt.verify(token, config.jwtSecret) as { uid: string };
    } catch {
      throw new HttpError(401, 'La sesión expiró. Iniciá sesión nuevamente.');
    }
    const user = await loadAuthUser(payload.uid);
    if (!user) throw new HttpError(401, 'Usuario inactivo o inexistente');
    req.user = user;
    next();
  } catch (e) {
    next(e);
  }
}

export function requirePerm(...perms: Permission[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const u = req.user;
    if (!u) return next(new HttpError(401, 'Sesión no iniciada'));
    if (!perms.every((p) => u.permissions.includes(p))) return next(forbidden());
    next();
  };
}

export function me(req: Request): AuthUser {
  if (!req.user) throw new HttpError(401, 'Sesión no iniciada');
  return req.user;
}

/** Filtro Prisma de empleados visibles para el usuario (separación por empresa y por sector). */
export function employeeScope(u: AuthUser) {
  return {
    companyId: u.companyId,
    ...(u.sectorIds ? { sectorId: { in: u.sectorIds } } : {}),
  };
}

export async function assertEmployeeInScope(u: AuthUser, employeeId: string) {
  const emp = await prisma.employee.findFirst({ where: { id: employeeId, ...employeeScope(u) }, select: { id: true } });
  if (!emp) throw new HttpError(404, 'Empleado no encontrado');
}
