import { Router } from 'express';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { config } from '../config';
import { prisma } from '../db';
import { ah, HttpError } from '../lib/http';
import { incidentCode } from '../lib/labels';
import { empName } from '../lib/serialize';
import { workDate } from '../lib/time';
import { me, requirePerm, type AuthUser } from '../middleware/auth';
import { ON_SITE_STATUSES } from '../services/attendance';
import { audit } from '../services/audit';
import { registerClock } from '../services/clock';
import { runEngine } from '../services/engine';
import { expireOverdueChecks, requestPresenceCheck, respondPresenceCheck } from '../services/presence';
import { seedDemo } from '../seed/seed';

/**
 * SIMULADOR DE ESCENARIOS — herramienta de demostración comercial.
 * No es una función operativa: genera datos marcados como simulados.
 */
export const demoRouter = Router();
demoRouter.use((req, _res, next) => (config.demoTools ? next() : next(new HttpError(404, 'No disponible'))));
demoRouter.use(requirePerm('demo.run'));

const SCENARIOS = [
  'ausencia', 'fichaje_correcto', 'tardanza', 'fuera_de_sede', 'gps_sospechoso', 'foto_sospechosa',
  'control_incumplido', 'control_respondido', 'control_fuera_de_sede', 'salida_anticipada',
] as const;
type Scenario = (typeof SCENARIOS)[number];

const floor5 = (d: DateTime) => d.set({ minute: d.minute - (d.minute % 5), second: 0, millisecond: 0 });

/** Elige un empleado libre (sin turno ahora) para crear una cobertura simulada. */
async function pickFreeEmployee(u: AuthUser, sectorId?: string, employeeId?: string) {
  const now = new Date();
  if (employeeId) {
    const e = await prisma.employee.findFirst({ where: { id: employeeId, companyId: u.companyId } });
    if (!e) throw new HttpError(404, 'Empleado no encontrado');
    const busy = await prisma.shiftAssignment.findFirst({ where: { employeeId, status: { not: 'CANCELADO' }, startAt: { lt: new Date(now.getTime() + 9 * 3600000) }, endAt: { gt: new Date(now.getTime() - 3600000) } } });
    if (busy) throw new HttpError(409, `${empName(e)} ya tiene un turno en este horario. Elegí otra persona o dejá que el simulador elija.`);
    return e;
  }
  const candidates = await prisma.employee.findMany({
    where: {
      companyId: u.companyId,
      status: 'ACTIVO',
      user: { is: null },
      ...(sectorId ? { sectorId } : {}),
      type: { notIn: ['RRHH', 'DIRECCION'] },
      assignments: { none: { status: { not: 'CANCELADO' }, startAt: { lt: new Date(now.getTime() + 9 * 3600000) }, endAt: { gt: new Date(now.getTime() - 3600000) } } },
      incidents: { none: { status: { in: ['NUEVA', 'PENDIENTE_REVISION', 'EN_REVISION', 'ESPERANDO_EMPLEADO'] } } },
    },
  });
  if (candidates.length === 0) throw new HttpError(409, 'No hay empleados libres en ese sector para simular. Probá con otro sector.');
  return candidates[Math.floor(Math.random() * candidates.length)];
}

async function createCoverage(u: AuthUser, employeeId: string, sectorId: string, start: DateTime, hours = 8) {
  const shift = await prisma.shift.findFirstOrThrow({ where: { companyId: u.companyId, code: 'COB' } });
  return prisma.shiftAssignment.create({
    data: {
      companyId: u.companyId,
      employeeId,
      shiftId: shift.id,
      sectorId,
      date: workDate(start),
      startAt: start.toJSDate(),
      endAt: start.plus({ hours }).toJSDate(),
      notes: '[simulador] Cobertura programada para la demostración',
      attendance: { create: { companyId: u.companyId, employeeId, date: workDate(start) } },
    },
    include: { attendance: true },
  });
}

async function pickOnSite(u: AuthUser, sectorId?: string, employeeId?: string, opts: { minRemainingMin?: number } = {}) {
  const now = new Date();
  const rows = await prisma.attendance.findMany({
    where: {
      companyId: u.companyId,
      status: { in: ['PRESENTE'] },
      lastOutAt: null,
      firstInAt: { not: null },
      ...(employeeId ? { employeeId } : {}),
      assignment: { ...(sectorId ? { sectorId } : {}), startAt: { lte: now }, endAt: { gt: new Date(now.getTime() + (opts.minRemainingMin ?? 30) * 60000) } },
      ...(employeeId ? {} : { employee: { user: { is: null } } }),
    },
    include: { employee: true, assignment: true },
  });
  if (rows.length === 0) throw new HttpError(409, employeeId ? 'Ese empleado no está presente en un turno en curso.' : 'No hay empleados presentes en ese sector en este momento. Probá con otro sector.');
  return rows[Math.floor(Math.random() * rows.length)];
}

demoRouter.post(
  '/simulate/:scenario',
  ah(async (req, res) => {
    const u = me(req);
    const scenario = z.enum(SCENARIOS).parse(req.params.scenario) as Scenario;
    const body = z.object({ sectorId: z.string().optional(), employeeId: z.string().optional() }).parse(req.body ?? {});
    // Las incidencias del escenario pueden tener fecha en el pasado (ej. control vencido): se identifican por número.
    const before = (await prisma.attendanceIncident.aggregate({ where: { companyId: u.companyId }, _max: { number: true } }))._max.number ?? 0;
    const now = DateTime.now().setZone(u.timezone);
    let employeeId = '';
    let summary = '';
    const sim = { isSimulated: true, companyId: u.companyId };

    const deviceFor = (id: string, extra: Record<string, unknown> = {}) => ({ fingerprint: `dev-${id}`, platform: 'Android', model: 'Teléfono personal', ...extra });

    if (['ausencia', 'fichaje_correcto', 'tardanza', 'fuera_de_sede', 'gps_sospechoso', 'foto_sospechosa'].includes(scenario)) {
      const emp = await pickFreeEmployee(u, body.sectorId, body.employeeId);
      employeeId = emp.id;
      const sectorId = body.sectorId ?? emp.sectorId;
      const start = scenario === 'ausencia' ? floor5(now.minus({ minutes: 45 })) : scenario === 'tardanza' ? floor5(now.minus({ minutes: 25 })) : floor5(now);
      const asg = await createCoverage(u, emp.id, sectorId, start);
      const attendanceId = asg.attendance!.id;
      if (scenario === 'ausencia') {
        await runEngine(u.companyId);
        summary = `${empName(emp)} tenía turno desde las ${start.toFormat('HH:mm')} y no registró su entrada.`;
      } else {
        const opts = {
          fichaje_correcto: { simLocation: 'DENTRO' as const, face: 'APROBADO' as const, device: deviceFor(emp.id) },
          tardanza: { simLocation: 'DENTRO' as const, face: 'APROBADO' as const, device: deviceFor(emp.id) },
          fuera_de_sede: { simLocation: 'FUERA' as const, face: 'APROBADO' as const, device: deviceFor(emp.id) },
          gps_sospechoso: { simLocation: 'GPS_FALSO' as const, face: 'APROBADO' as const, device: deviceFor(emp.id, { mockLocationApp: true, isRooted: true }) },
          foto_sospechosa: { simLocation: 'DENTRO' as const, face: 'SOSPECHOSO' as const, device: deviceFor(emp.id) },
        }[scenario as 'fichaje_correcto'];
        const r = await registerClock({ ...sim, employeeId: emp.id, type: 'ENTRADA', source: 'APP', attendanceId, ...opts });
        summary = {
          fichaje_correcto: `${empName(emp)} fichó entrada a las ${now.toFormat('HH:mm')} dentro de la sede, con identidad verificada.`,
          tardanza: `${empName(emp)} tenía entrada a las ${start.toFormat('HH:mm')} y fichó a las ${now.toFormat('HH:mm')}.`,
          fuera_de_sede: `${empName(emp)} fichó a ${((r.distance ?? 0) / 1000).toFixed(1)} km de ${r.siteName}.`,
          gps_sospechoso: `${empName(emp)} fichó con señales de ubicación simulada. Puntaje de riesgo ${r.riskScore}/100.`,
          foto_sospechosa: `${empName(emp)} intentó fichar y la prueba de vida detectó una posible foto reproducida.`,
        }[scenario as 'fichaje_correcto'];
      }
    } else if (scenario === 'control_incumplido') {
      const att = await pickOnSite(u, body.sectorId, body.employeeId);
      employeeId = att.employeeId;
      const requestedAt = new Date(Date.now() - 11 * 60000);
      await requestPresenceCheck({ ...sim, employeeId, triggeredBy: 'SIMULADOR', at: requestedAt, responseMinutes: 10 });
      await expireOverdueChecks(u.companyId);
      summary = `Se envió un control a ${empName(att.employee)} a las ${DateTime.fromJSDate(requestedAt).setZone(u.timezone).toFormat('HH:mm')} y no respondió en 10 minutos.`;
    } else if (scenario === 'control_respondido' || scenario === 'control_fuera_de_sede') {
      const att = await pickOnSite(u, body.sectorId, body.employeeId);
      employeeId = att.employeeId;
      const c = await requestPresenceCheck({ ...sim, employeeId, triggeredBy: 'SIMULADOR', responseMinutes: 10 });
      const r = await respondPresenceCheck({ ...sim, checkId: c.id, simLocation: scenario === 'control_respondido' ? 'DENTRO' : 'FUERA', face: 'APROBADO' });
      summary =
        scenario === 'control_respondido'
          ? `${empName(att.employee)} respondió el control con selfie validada dentro de la sede.`
          : `${empName(att.employee)} respondió el control a ${((r.distanceMeters ?? 0) / 1000).toFixed(1)} km de la sede.`;
    } else if (scenario === 'salida_anticipada') {
      const att = await pickOnSite(u, body.sectorId, body.employeeId, { minRemainingMin: 45 });
      employeeId = att.employeeId;
      await registerClock({ ...sim, employeeId, type: 'SALIDA', source: 'APP', simLocation: 'DENTRO', face: 'APROBADO', attendanceId: att.id, device: deviceFor(employeeId) });
      summary = `${empName(att.employee)} registró su salida a las ${now.toFormat('HH:mm')}; su turno terminaba a las ${DateTime.fromJSDate(att.assignment.endAt).setZone(u.timezone).toFormat('HH:mm')}.`;
    }

    const incidents = await prisma.attendanceIncident.findMany({
      where: { companyId: u.companyId, employeeId, number: { gt: before } },
      include: { notifications: { include: { user: { select: { name: true, role: { select: { name: true } } } }, deliveries: true } } },
    });
    const employee = await prisma.employee.findUniqueOrThrow({ where: { id: employeeId }, include: { sector: true } });
    await audit({ companyId: u.companyId, userId: u.id, action: 'SIMULADOR', entity: 'Simulador', summary: `Ejecutó el escenario de demo "${scenario.replace(/_/g, ' ')}" con ${empName(employee)}` });
    res.json({
      scenario,
      summary,
      employee: { id: employee.id, name: empName(employee), sector: employee.sector.name },
      incidents: incidents.map((i) => ({
        id: i.id, code: incidentCode(i.number), title: i.title, severity: i.severity, type: i.type,
        notifications: i.notifications.map((n) => ({ to: n.user.name, role: n.user.role.name, deliveries: n.deliveries.map((d) => ({ channel: d.channel, status: d.status })) })),
      })),
    });
  }),
);

demoRouter.get(
  '/candidates',
  ah(async (req, res) => {
    const u = me(req);
    const now = new Date();
    const onSite = await prisma.attendance.findMany({
      where: { companyId: u.companyId, status: { in: ON_SITE_STATUSES }, lastOutAt: null, assignment: { startAt: { lte: now }, endAt: { gt: now } } },
      include: { employee: { include: { sector: true } } },
      orderBy: { employee: { lastName: 'asc' } },
    });
    res.json(onSite.map((a) => ({ id: a.employeeId, name: empName(a.employee), sector: a.employee.sector.name, status: a.status })));
  }),
);

/** Reinicia todos los datos de demostración en relación con la hora actual. */
demoRouter.post(
  '/reset',
  requirePerm('settings.view'),
  ah(async (_req, res) => {
    const result = await seedDemo({ quiet: true });
    res.json({ ok: true, ...result });
  }),
);
