import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { ah, HttpError, notFound } from '../lib/http';
import { empName } from '../lib/serialize';
import { me, requirePerm } from '../middleware/auth';
import { findAttendanceFor } from '../services/attendance';
import { audit } from '../services/audit';
import { registerClock } from '../services/clock';

/**
 * Modo kiosco: tablet fija en una entrada o sector sin celulares.
 * En producción el kiosco se autentica como dispositivo (token de dispositivo) y no con un usuario.
 */
export const kioskRouter = Router();
kioskRouter.use(requirePerm('kiosk.use'));

kioskRouter.get(
  '/identify',
  ah(async (req, res) => {
    const u = me(req);
    const q = String(req.query.q ?? '').trim();
    if (q.length < 3) return res.json([]);
    const rows = await prisma.employee.findMany({
      where: { companyId: u.companyId, status: { not: 'BAJA' }, OR: [{ legajo: { contains: q } }, { dni: { startsWith: q } }] },
      include: { sector: true },
      take: 5,
    });
    const out = [];
    for (const e of rows) {
      const att = await findAttendanceFor(e.id, new Date());
      const events = att ? await prisma.clockEvent.findMany({ where: { attendanceId: att.id, status: { not: 'RECHAZADO' } }, orderBy: { timestamp: 'desc' }, take: 1 }) : [];
      out.push({
        id: e.id, name: empName(e), legajo: e.legajo, sector: e.sector.name, avatarColor: e.avatarColor,
        hasShift: !!att, shiftStart: att?.assignment.startAt ?? null, shiftEnd: att?.assignment.endAt ?? null,
        nextAction: !att ? 'ENTRADA' : events[0]?.type === 'ENTRADA' ? 'SALIDA' : 'ENTRADA',
      });
    }
    res.json(out);
  }),
);

kioskRouter.post(
  '/clock',
  ah(async (req, res) => {
    const u = me(req);
    const body = z.object({ employeeId: z.string(), type: z.enum(['ENTRADA', 'SALIDA']), face: z.enum(['APROBADO', 'FALLIDO', 'SOSPECHOSO']).default('APROBADO'), siteId: z.string().optional() }).parse(req.body);
    const emp = await prisma.employee.findFirst({ where: { id: body.employeeId, companyId: u.companyId }, include: { site: true } });
    if (!emp) throw notFound('Empleado');
    const site = body.siteId ? await prisma.site.findFirst({ where: { id: body.siteId, companyId: u.companyId } }) : emp.site;
    if (!site) throw new HttpError(400, 'Sede inválida');
    const result = await registerClock({
      companyId: u.companyId,
      employeeId: emp.id,
      type: body.type,
      source: 'KIOSCO',
      // El kiosco tiene ubicación fija: se usan las coordenadas de la sede donde está instalado.
      reading: { lat: site.lat, lng: site.lng, accuracy: 5 },
      device: { fingerprint: `kiosco-${site.id}`, platform: 'Tablet', model: `Kiosco ${site.code}`, wifiSsid: site.wifiSsids[0] ?? null },
      face: body.face,
      isSimulated: true,
    });
    await audit({ companyId: u.companyId, userId: u.id, action: 'FICHAJE', entity: 'Fichaje', entityId: result.eventId, summary: `${empName(emp)} registró ${body.type.toLowerCase()} en el kiosco de ${site.name}` });
    res.status(201).json({ ...result, employeeName: empName(emp) });
  }),
);
