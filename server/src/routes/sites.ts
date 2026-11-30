import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { ah, notFound } from '../lib/http';
import { me, requirePerm } from '../middleware/auth';
import { jornadaWhere, ON_SITE_STATUSES } from '../services/attendance';
import { audit } from '../services/audit';

export const sitesRouter = Router();

sitesRouter.get(
  '/',
  requirePerm('sites.view'),
  ah(async (req, res) => {
    const u = me(req);
    const sites = await prisma.site.findMany({
      where: { companyId: u.companyId },
      include: {
        buildings: true,
        sectors: { include: { supervisorUser: { select: { name: true } }, _count: { select: { employees: true } } }, orderBy: { name: 'asc' } },
        _count: { select: { employees: true } },
      },
      orderBy: { name: 'asc' },
    });
    const live = await prisma.attendance.findMany({ where: jornadaWhere(u.companyId, new Date(), u.timezone), include: { assignment: { include: { sector: true } } } });
    const since = new Date(Date.now() - 7 * 86400000);
    const outside = await prisma.clockEvent.groupBy({ by: ['siteId'], where: { companyId: u.companyId, geofenceStatus: 'FUERA', timestamp: { gte: since } }, _count: true });
    res.json(
      sites.map((s) => {
        const rows = live.filter((a) => a.assignment.sector.siteId === s.id);
        return {
          ...s,
          employees: s._count.employees,
          presentes: rows.filter((r) => ON_SITE_STATUSES.includes(r.status)).length,
          programados: rows.length,
          fueraDeSedeHoy: rows.filter((r) => r.status === 'FUERA_DE_SEDE').length,
          fichajesFueraSemana: outside.find((o) => o.siteId === s.id)?._count ?? 0,
        };
      }),
    );
  }),
);

sitesRouter.patch(
  '/:id',
  requirePerm('sites.manage'),
  ah(async (req, res) => {
    const u = me(req);
    const body = z
      .object({
        radiusMeters: z.number().int().min(30).max(2000).optional(),
        active: z.boolean().optional(),
        managerName: z.string().optional(),
        address: z.string().optional(),
        wifiSsids: z.array(z.string()).optional(),
      })
      .parse(req.body);
    const before = await prisma.site.findFirst({ where: { id: req.params.id, companyId: u.companyId } });
    if (!before) throw notFound('Sede');
    const s = await prisma.site.update({ where: { id: before.id }, data: body });
    await audit({
      companyId: u.companyId, userId: u.id, action: 'SEDE_MODIFICAR', entity: 'Sede', entityId: s.id, summary: `Modificó la geocerca / datos de ${s.name}`,
      before: Object.fromEntries(Object.keys(body).map((k) => [k, (before as Record<string, unknown>)[k]])), after: body,
    });
    res.json(s);
  }),
);
