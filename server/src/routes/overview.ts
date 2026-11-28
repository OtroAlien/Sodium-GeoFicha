import { Router } from 'express';
import type { AttendanceStatus, Prisma } from '@prisma/client';
import { prisma } from '../db';
import { employeeIdsMatching } from '../lib/search';
import { ah, str } from '../lib/http';
import { empName } from '../lib/serialize';
import { me, requirePerm, type AuthUser } from '../middleware/auth';
import { jornadaWhere, ON_SITE_STATUSES } from '../services/attendance';
import { OPEN_STATUSES } from '../services/incidents';

export const overviewRouter = Router();

const severityRank = { URGENTE: 4, ALTA: 3, ATENCION: 2, INFORMATIVA: 1 } as const;

/** Metadatos para filtros y formularios. */
overviewRouter.get(
  '/meta',
  ah(async (req, res) => {
    const u = me(req);
    const cid = u.companyId;
    const [sites, sectors, departments, shifts, supervisors, company] = await Promise.all([
      prisma.site.findMany({ where: { companyId: cid }, include: { buildings: true }, orderBy: { name: 'asc' } }),
      prisma.sector.findMany({
        where: { companyId: cid, ...(u.sectorIds ? { id: { in: u.sectorIds } } : {}) },
        include: { supervisorUser: { select: { id: true, name: true } } },
        orderBy: { name: 'asc' },
      }),
      prisma.department.findMany({ where: { companyId: cid }, orderBy: { name: 'asc' } }),
      prisma.shift.findMany({ where: { companyId: cid, active: true }, orderBy: { startTime: 'asc' } }),
      prisma.user.findMany({ where: { companyId: cid, role: { key: 'SUPERVISOR' } }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      prisma.company.findUniqueOrThrow({ where: { id: cid } }),
    ]);
    res.json({
      company: { id: company.id, name: company.name, timezone: company.timezone },
      sites: sites.map((s) => ({ id: s.id, name: s.name, code: s.code, buildings: s.buildings.map((b) => ({ id: b.id, name: b.name })) })),
      sectors: sectors.map((s) => ({ id: s.id, name: s.name, siteId: s.siteId, buildingId: s.buildingId, departmentId: s.departmentId, supervisor: s.supervisorUser })),
      departments,
      shifts: shifts.map((s) => ({ id: s.id, name: s.name, code: s.code, type: s.type, startTime: s.startTime, durationMinutes: s.durationMinutes, color: s.color })),
      supervisors,
    });
  }),
);

async function jornadaFilter(u: AuthUser, q: Record<string, unknown>): Promise<Prisma.AttendanceWhereInput> {
  const employee: Prisma.EmployeeWhereInput = {};
  if (u.sectorIds) employee.sectorId = { in: u.sectorIds };
  const sectorId = str(q.sectorId);
  const siteId = str(q.siteId);
  const sector: Prisma.SectorWhereInput = {};
  if (str(q.buildingId)) sector.buildingId = str(q.buildingId);
  if (str(q.departmentId)) sector.departmentId = str(q.departmentId);
  if (str(q.supervisorId)) sector.supervisorUserId = str(q.supervisorId);
  const assignment: Prisma.ShiftAssignmentWhereInput = {};
  if (sectorId) assignment.sectorId = sectorId;
  if (siteId) assignment.sector = { siteId, ...sector };
  else if (Object.keys(sector).length) assignment.sector = sector;
  if (str(q.shiftId)) assignment.shiftId = str(q.shiftId);
  if (str(q.type)) employee.type = str(q.type) as Prisma.EmployeeWhereInput['type'];
  const qq = str(q.q);
  if (qq) {
    employee.id = { in: await employeeIdsMatching(u.companyId, qq) };
  }
  const base = jornadaWhere(u.companyId, new Date(), u.timezone);
  return { ...base, AND: [{ employee }, { assignment }] };
}

async function loadJornada(u: AuthUser, q: Record<string, unknown>) {
  return prisma.attendance.findMany({
    where: await jornadaFilter(u, q),
    include: {
      employee: { include: { sector: true, site: true } },
      assignment: { include: { shift: true, sector: { include: { site: true, supervisorUser: { select: { id: true, name: true } } } } } },
      incidents: { select: { id: true, type: true, severity: true, number: true, status: true } },
      presenceChecks: { orderBy: { requestedAt: 'desc' }, take: 1 },
    },
    orderBy: [{ assignment: { startAt: 'asc' } }],
  });
}

const JUSTIFIED = ['JUSTIFICADA', 'APROBADA', 'RESUELTA', 'CERRADA'];
type JRow = Awaited<ReturnType<typeof loadJornada>>[number];
const openOf = (r: JRow) => r.incidents.filter((i) => OPEN_STATUSES.includes(i.status));
/** Ausencia ya justificada: no tiene una incidencia de ausencia abierta y sí una cerrada como justificada. */
const isJustified = (r: JRow) => r.status === 'AUSENTE' && !r.incidents.some((i) => i.type === 'AUSENCIA' && OPEN_STATUSES.includes(i.status)) && r.incidents.some((i) => i.type === 'AUSENCIA' && JUSTIFIED.includes(i.status));

function countsFrom(rows: JRow[], pendingChecks: number, employeesWithOpen: number, incompletosAnteriores = 0) {
  const now = Date.now();
  const by = (s: AttendanceStatus[]) => rows.filter((r) => s.includes(r.status)).length;
  const ausentesJustificadas = rows.filter(isJustified).length;
  return {
    programados: rows.length,
    presentes: by(ON_SITE_STATUSES),
    ausentes: by(['AUSENTE']),
    ausentesJustificadas,
    ausentesSinJustificar: by(['AUSENTE']) - ausentesJustificadas,
    incompletosHoy: by(['INCOMPLETO']),
    incompletosAnteriores,
    tarde: rows.filter((r) => r.lateMinutes > 0).length,
    incompletos: by(['INCOMPLETO']) + incompletosAnteriores,
    fueraDeSede: by(['FUERA_DE_SEDE']),
    sospechosos: by(['SOSPECHOSO']),
    controlesPendientes: pendingChecks,
    controlesIncumplidos: by(['CONTROL_INCUMPLIDO']),
    licencia: by(['LICENCIA']),
    retirados: by(['SALIDA_REGISTRADA']),
    noLlegaron: rows.filter((r) => r.status === 'PROGRAMADO' && r.assignment.startAt.getTime() <= now).length,
    porComenzar: rows.filter((r) => r.status === 'PROGRAMADO' && r.assignment.startAt.getTime() > now).length,
    conIncidencias: employeesWithOpen,
  };
}

function liveRow(r: JRow) {
  const check = r.presenceChecks[0];
  return {
    attendanceId: r.id,
    employee: {
      id: r.employee.id,
      name: empName(r.employee),
      legajo: r.employee.legajo,
      position: r.employee.position,
      type: r.employee.type,
      avatarColor: r.employee.avatarColor,
    },
    sector: { id: r.assignment.sector.id, name: r.assignment.sector.name },
    site: { id: r.assignment.sector.site.id, name: r.assignment.sector.site.name },
    supervisor: r.assignment.sector.supervisorUser?.name ?? null,
    shift: { id: r.assignment.shift.id, name: r.assignment.shift.name, type: r.assignment.shift.type, color: r.assignment.shift.color },
    startAt: r.assignment.startAt,
    endAt: r.assignment.endAt,
    status: r.status,
    firstInAt: r.firstInAt,
    lastOutAt: r.lastOutAt,
    lateMinutes: r.lateMinutes,
    earlyLeaveMinutes: r.earlyLeaveMinutes,
    overtimeMinutes: r.overtimeMinutes,
    lastCheck: check ? { id: check.id, at: check.requestedAt, status: check.status, dueAt: check.dueAt } : null,
    justified: isJustified(r),
    openIncidents: openOf(r)
      .sort((a, b) => severityRank[b.severity] - severityRank[a.severity])
      .map((i) => ({ id: i.id, type: i.type, severity: i.severity, number: i.number })),
  };
}

function matchStatus(row: ReturnType<typeof liveRow>, estado?: string) {
  if (!estado) return true;
  const now = Date.now();
  switch (estado) {
    case 'PRESENTES':
      return ON_SITE_STATUSES.includes(row.status);
    case 'TARDE':
      return row.lateMinutes > 0;
    case 'NO_LLEGO':
      return row.status === 'PROGRAMADO' && new Date(row.startAt).getTime() <= now;
    case 'POR_COMENZAR':
      return row.status === 'PROGRAMADO' && new Date(row.startAt).getTime() > now;
    case 'CON_ALERTA':
      return row.openIncidents.length > 0;
    default:
      return row.status === estado;
  }
}

overviewRouter.get(
  '/dashboard',
  requirePerm('dashboard.view'),
  ah(async (req, res) => {
    const u = me(req);
    const q = req.query as Record<string, unknown>;
    const rows = await loadJornada(u, q);
    const empIds = rows.map((r) => r.employeeId);
    const scopeEmp: Prisma.EmployeeWhereInput = {
      companyId: u.companyId,
      ...(u.sectorIds ? { sectorId: { in: u.sectorIds } } : {}),
      ...(str(q.sectorId) ? { sectorId: str(q.sectorId) } : {}),
      ...(str(q.siteId) ? { siteId: str(q.siteId) } : {}),
    };
    const [pendingChecks, openIncidents] = await Promise.all([
      prisma.presenceCheck.count({ where: { companyId: u.companyId, status: 'PENDIENTE', employeeId: { in: empIds } } }),
      prisma.attendanceIncident.findMany({
        where: { companyId: u.companyId, status: { in: OPEN_STATUSES }, employee: scopeEmp },
        include: { employee: { include: { sector: true, site: true } } },
      }),
    ]);
    const employeesWithOpen = new Set(openIncidents.map((i) => i.employeeId)).size;
    const todayAttendance = new Set(rows.map((r) => r.id));
    const incompletosAnteriores = openIncidents.filter((i) => i.type === 'FICHAJE_INCOMPLETO' && (!i.attendanceId || !todayAttendance.has(i.attendanceId))).length;
    const [reviewClocks, pendingRequests] = await Promise.all([
      prisma.clockEvent.count({ where: { companyId: u.companyId, status: { in: ['PENDIENTE', 'A_REVISAR', 'SOSPECHOSO'] }, employee: scopeEmp } }),
      prisma.leaveRequest.count({ where: { companyId: u.companyId, status: 'PENDIENTE', employee: scopeEmp } }),
    ]);
    const attention = openIncidents
      .sort((a, b) => severityRank[b.severity] - severityRank[a.severity] || b.occurredAt.getTime() - a.occurredAt.getTime())
      .slice(0, 12)
      .map((i) => ({
        id: i.id,
        number: i.number,
        type: i.type,
        severity: i.severity,
        status: i.status,
        assignedToId: i.assignedToId,
        title: i.title,
        description: i.description,
        occurredAt: i.occurredAt,
        isSimulated: i.isSimulated,
        employee: { id: i.employee.id, name: empName(i.employee), legajo: i.employee.legajo, avatarColor: i.employee.avatarColor, phone: i.employee.phone, email: i.employee.email },
        sector: i.employee.sector.name,
        site: i.employee.site.name,
      }));

    // Resumen por sector, ordenado por cantidad de problemas
    const sectorMap = new Map<string, { id: string; name: string; programados: number; presentes: number; ausentes: number; tarde: number; alertas: number }>();
    for (const r of rows) {
      const k = r.assignment.sectorId;
      const s = sectorMap.get(k) ?? { id: k, name: r.assignment.sector.name, programados: 0, presentes: 0, ausentes: 0, tarde: 0, alertas: 0 };
      s.programados++;
      if (ON_SITE_STATUSES.includes(r.status)) s.presentes++;
      if (r.status === 'AUSENTE') s.ausentes++;
      if (r.lateMinutes > 0) s.tarde++;
      if (openOf(r).length) s.alertas++;
      sectorMap.set(k, s);
    }
    const typeCounts: Record<string, number> = {};
    openIncidents.forEach((i) => (typeCounts[i.type] = (typeCounts[i.type] ?? 0) + 1));

    const cs = await prisma.companySettings.findUnique({ where: { companyId: u.companyId }, select: { outageFrom: true, outageTo: true } });
    const outage = cs?.outageFrom && cs.outageTo && Date.now() - cs.outageTo.getTime() < 24 * 3600000 ? { from: cs.outageFrom, to: cs.outageTo } : null;
    res.json({
      generatedAt: new Date(),
      outage,
      counts: countsFrom(rows, pendingChecks, employeesWithOpen, incompletosAnteriores),
      openIncidents: openIncidents.length,
      mine: openIncidents.filter((i) => i.assignedToId === u.id).length,
      reviewClocks,
      pendingRequests,
      suspicious: openIncidents.filter((i) => ['GPS_SOSPECHOSO', 'FICHAJE_SOSPECHOSO', 'DISPOSITIVO_NO_VALIDO', 'ERROR_RECONOCIMIENTO'].includes(i.type)).length,
      urgentIncidents: openIncidents.filter((i) => i.severity === 'URGENTE' || i.severity === 'ALTA').length,
      incidentTypes: typeCounts,
      attention,
      attentionTotal: openIncidents.length,
      bySector: Array.from(sectorMap.values()).sort((a, b) => b.ausentes + b.alertas - (a.ausentes + a.alertas) || b.programados - a.programados),
    });
  }),
);

overviewRouter.get(
  '/attendance/live',
  requirePerm('attendance.view'),
  ah(async (req, res) => {
    const u = me(req);
    const q = req.query as Record<string, unknown>;
    const raw = await loadJornada(u, q);
    const rows = raw.map(liveRow);
    const estado = str(q.estado);
    const filtered = rows.filter((r) => matchStatus(r, estado));
    const pending = await prisma.presenceCheck.count({ where: { companyId: u.companyId, status: 'PENDIENTE', employeeId: { in: rows.map((r) => r.employee.id) } } });
    const statusOrder: Record<string, number> = {
      AUSENTE: 0, SOSPECHOSO: 1, FUERA_DE_SEDE: 2, CONTROL_INCUMPLIDO: 3, INCOMPLETO: 4, CONTROL_PENDIENTE: 5, TARDE: 6, PROGRAMADO: 7, PRESENTE: 8, LICENCIA: 9, SALIDA_REGISTRADA: 10,
    };
    filtered.sort((a, b) => (statusOrder[a.status] ?? 99) - (statusOrder[b.status] ?? 99) || a.employee.name.localeCompare(b.employee.name));
    const limit = Number(q.limit) || undefined;
    // Resumen por sede para la vista geográfica
    const sites = await prisma.site.findMany({ where: { companyId: u.companyId } });
    const siteSummary = sites.map((s) => {
      const rs = rows.filter((r) => r.site.id === s.id);
      return {
        id: s.id, name: s.name, lat: s.lat, lng: s.lng, radiusMeters: s.radiusMeters,
        presentes: rs.filter((r) => ON_SITE_STATUSES.includes(r.status)).length,
        programados: rs.length,
        alertas: rs.filter((r) => r.openIncidents.length > 0).length,
        fueraDeSede: rs.filter((r) => r.status === 'FUERA_DE_SEDE').length,
      };
    });
    res.json({
      total: filtered.length,
      rows: limit ? filtered.slice(0, limit) : filtered,
      counts: countsFrom(
        raw,
        pending,
        new Set(rows.filter((r) => r.openIncidents.length).map((r) => r.employee.id)).size,
      ),
      sites: siteSummary,
    });
  }),
);


/** Contadores para la navegación lateral. */
overviewRouter.get(
  '/nav-counts',
  ah(async (req, res) => {
    const u = me(req);
    const scope = { companyId: u.companyId, ...(u.sectorIds ? { sectorId: { in: u.sectorIds } } : {}) };
    const isStaff = u.permissions.includes('incidents.view');
    const [incidents, urgent, requests, review, unread, mine] = await Promise.all([
      isStaff ? prisma.attendanceIncident.count({ where: { companyId: u.companyId, status: { in: OPEN_STATUSES }, employee: scope } }) : 0,
      isStaff ? prisma.attendanceIncident.count({ where: { companyId: u.companyId, status: { in: OPEN_STATUSES }, severity: { in: ['URGENTE', 'ALTA'] }, employee: scope } }) : 0,
      isStaff ? prisma.leaveRequest.count({ where: { companyId: u.companyId, status: 'PENDIENTE', employee: scope } }) : 0,
      isStaff ? prisma.clockEvent.count({ where: { companyId: u.companyId, status: { in: ['PENDIENTE', 'A_REVISAR', 'SOSPECHOSO'] }, employee: scope } }) : 0,
      prisma.notification.count({ where: { userId: u.id, readAt: null } }),
      isStaff ? prisma.attendanceIncident.count({ where: { companyId: u.companyId, status: { in: OPEN_STATUSES }, assignedToId: u.id, employee: scope } }) : 0,
    ]);
    res.json({ incidents, urgent, requests, review, unread, mine });
  }),
);
