import { Router } from 'express';
import { prisma } from '../db';
import { ah, notFound, str } from '../lib/http';
import { incidentCode } from '../lib/labels';
import { empName } from '../lib/serialize';
import { me } from '../middleware/auth';

export const notificationsRouter = Router();

notificationsRouter.get(
  '/',
  ah(async (req, res) => {
    const u = me(req);
    const q = req.query as Record<string, unknown>;
    const where = {
      userId: u.id,
      ...(str(q.unread) === 'true' ? { readAt: null } : {}),
      ...(str(q.priority) ? { priority: str(q.priority) as never } : {}),
    };
    const [rows, unread, urgentUnread] = await Promise.all([
      prisma.notification.findMany({
        where,
        include: { incident: { select: { id: true, number: true, status: true, type: true } }, employee: true, deliveries: true },
        orderBy: { createdAt: 'desc' },
        take: Number(q.limit) || 100,
      }),
      prisma.notification.count({ where: { userId: u.id, readAt: null } }),
      prisma.notification.count({ where: { userId: u.id, readAt: null, priority: 'URGENTE' } }),
    ]);
    res.json({
      unread,
      urgentUnread,
      rows: rows.map((n) => ({
        id: n.id,
        type: n.type,
        priority: n.priority,
        title: n.title,
        message: n.message,
        createdAt: n.createdAt,
        readAt: n.readAt,
        incident: n.incident ? { ...n.incident, code: incidentCode(n.incident.number) } : null,
        employee: n.employee ? { id: n.employee.id, name: empName(n.employee) } : null,
        deliveries: n.deliveries.map((d) => ({ channel: d.channel, status: d.status, detail: d.detail })),
      })),
    });
  }),
);

notificationsRouter.post(
  '/read-all',
  ah(async (req, res) => {
    const u = me(req);
    const r = await prisma.notification.updateMany({ where: { userId: u.id, readAt: null }, data: { readAt: new Date() } });
    res.json({ updated: r.count });
  }),
);

notificationsRouter.post(
  '/:id/read',
  ah(async (req, res) => {
    const u = me(req);
    const n = await prisma.notification.findFirst({ where: { id: req.params.id, userId: u.id } });
    if (!n) throw notFound('Notificación');
    await prisma.notification.update({ where: { id: n.id }, data: { readAt: n.readAt ?? new Date() } });
    res.json({ ok: true });
  }),
);
