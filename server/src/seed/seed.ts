/**
 * Datos de demostración de Sodium GeoFicha.
 * Todo es ficticio. La jornada se genera en relación con la hora actual, para que la demo
 * siempre muestre una situación "en vivo" coherente. Se puede reiniciar desde el simulador.
 */
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { DateTime } from 'luxon';
import type { ClockStatus, EmployeeType, IncidentStatus, IncidentType, Prisma, Severity, ShiftType } from '@prisma/client';
import { prisma } from '../db';
import { offsetCoords } from '../lib/geo';
import { DEFAULT_ROLES } from '../lib/permissions';
import { workDate } from '../lib/time';
import { jornadaWhere, recomputeAttendance } from '../services/attendance';
import { registerClock } from '../services/clock';
import { runEngine } from '../services/engine';
import { openIncident } from '../services/incidents';
import { requestPresenceCheck, respondPresenceCheck, expireOverdueChecks } from '../services/presence';
import { DEFAULT_CHANNELS, DEFAULT_INTEGRATIONS, DEFAULT_PRESENCE } from '../services/settings';

const TZ = 'America/Argentina/Buenos_Aires';

// PRNG determinístico para que los nombres y la planificación sean estables entre reinicios
function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST_F = ['Lucía', 'Carolina', 'Florencia', 'Agustina', 'Romina', 'Paula', 'Julieta', 'Verónica', 'Lorena', 'Silvina', 'Mariela', 'Daniela', 'Camila', 'Melina', 'Soledad', 'Noelia', 'Vanesa', 'Cecilia', 'Milagros', 'Ana', 'Rocío', 'Belén', 'Gisela', 'Analía', 'Marina'];
const FIRST_M = ['Martín', 'Pablo', 'Gustavo', 'Leandro', 'Sebastián', 'Matías', 'Nicolás', 'Fernando', 'Alejandro', 'Hugo', 'Ezequiel', 'Damián', 'Gonzalo', 'Ariel', 'Cristian', 'Marcelo', 'Rodrigo', 'Walter', 'Facundo', 'Maximiliano', 'Iván', 'Claudio', 'Rubén', 'Emiliano', 'Tomás'];
const LAST = ['González', 'Rodríguez', 'Fernández', 'García', 'Martínez', 'Sánchez', 'Romero', 'Sosa', 'Álvarez', 'Torres', 'Ruiz', 'Ramírez', 'Flores', 'Acosta', 'Benítez', 'Medina', 'Suárez', 'Herrera', 'Aguirre', 'Pereyra', 'Gutiérrez', 'Giménez', 'Molina', 'Silva', 'Castro', 'Rojas', 'Ortiz', 'Núñez', 'Luna', 'Juárez', 'Cabrera', 'Ríos', 'Ferreyra', 'Godoy', 'Morales', 'Domínguez', 'Moreno', 'Peralta', 'Vega', 'Carrizo', 'Quiroga', 'Castillo', 'Ledesma', 'Muñoz', 'Ojeda', 'Ponce', 'Vera', 'Vázquez', 'Villalba', 'Cardozo'];
const COLORS = ['#2563eb', '#0891b2', '#7c3aed', '#db2777', '#059669', '#d97706', '#4f46e5', '#0d9488', '#9333ea', '#e11d48', '#65a30d', '#0284c7', '#c2410c', '#475569'];

interface SeedResult {
  companyId: string;
  employees: number;
  assignments: number;
  incidents: number;
}

export async function seedDemo(opts: { quiet?: boolean } = {}): Promise<SeedResult> {
  const log = (...a: unknown[]) => !opts.quiet && console.log('[seed]', ...a);
  const rnd = mulberry32(20261127);
  const pick = <T,>(arr: T[]) => arr[Math.floor(rnd() * arr.length)];
  const between = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));

  // ── Limpieza total (solo datos de demo)
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length) await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} CASCADE`);
  log('base limpia');

  const now = DateTime.now().setZone(TZ);
  const today = workDate(now);
  const passwordHash = await bcrypt.hash(process.env.SEED_DEMO_PASSWORD ?? 'demo1234', 10);

  // ── Empresa
  const company = await prisma.company.create({
    data: {
      name: 'Hospital Modelo Santa Clara',
      legalName: 'Hospital Modelo Santa Clara (institución ficticia de demostración)',
      slug: 'hospital-santa-clara',
      industry: 'Salud',
      plan: 'Demo — Etapa 1',
      timezone: TZ,
      settings: {
        create: {
          presenceChecks: DEFAULT_PRESENCE as unknown as Prisma.InputJsonValue,
          channels: DEFAULT_CHANNELS as unknown as Prisma.InputJsonValue,
          integrations: DEFAULT_INTEGRATIONS as unknown as Prisma.InputJsonValue,
        },
      },
    },
  });
  const cid = company.id;
  const roles: Record<string, string> = {};
  for (const r of DEFAULT_ROLES) {
    const role = await prisma.role.create({ data: { companyId: cid, key: r.key, name: r.name, description: r.description, permissions: r.permissions } });
    roles[r.key] = role.id;
  }

  // ── Sedes, edificios, departamentos
  const central = await prisma.site.create({
    data: {
      companyId: cid, name: 'Sede Central', code: 'CEN', address: 'Av. Directorio 3200, CABA (dirección ficticia)', lat: -34.6305, lng: -58.4632, radiusMeters: 180,
      managerName: 'Dirección Médica', wifiSsids: ['HSC-Staff', 'HSC-Guardia'], beaconIds: ['BCN-CEN-01', 'BCN-CEN-02'],
      buildings: { create: [{ name: 'Edificio A — Internación' }, { name: 'Edificio B — Consultorios y Administración' }, { name: 'Edificio C — Servicios Generales' }] },
    },
    include: { buildings: true },
  });
  const anexo = await prisma.site.create({
    data: {
      companyId: cid, name: 'Anexo Diagnóstico', code: 'ANX', address: 'Av. Eva Perón 2950, CABA (dirección ficticia)', lat: -34.6372, lng: -58.4545, radiusMeters: 120,
      managerName: 'Jefatura de Laboratorio', wifiSsids: ['HSC-Anexo'], beaconIds: ['BCN-ANX-01'],
      buildings: { create: [{ name: 'Laboratorio central' }, { name: 'Imágenes' }] },
    },
    include: { buildings: true },
  });
  const cap = await prisma.site.create({
    data: {
      companyId: cid, name: 'CAP Norte', code: 'CAP', address: 'Av. Rivadavia 6800, CABA (dirección ficticia)', lat: -34.6268, lng: -58.4701, radiusMeters: 100,
      managerName: 'Coordinación de Atención Primaria', wifiSsids: ['HSC-CAP'], beaconIds: [],
      buildings: { create: [{ name: 'Centro de Atención Primaria' }] },
    },
    include: { buildings: true },
  });
  const [bA, bB, bC] = central.buildings.sort((a, b) => a.name.localeCompare(b.name));
  const deptNames = ['Enfermería', 'Medicina', 'Emergencias', 'Diagnóstico', 'Administración', 'Servicios Generales', 'Atención Primaria'];
  const depts: Record<string, string> = {};
  for (const d of deptNames) depts[d] = (await prisma.department.create({ data: { companyId: cid, name: d } })).id;

  // ── Turnos
  const shiftDefs: { code: string; name: string; type: ShiftType; start: string; dur: number; days: number[]; color: string; notes?: string; tolIn?: number }[] = [
    { code: 'M', name: 'Mañana', type: 'MANANA', start: '07:00', dur: 420, days: [1, 2, 3, 4, 5, 6, 7], color: '#2563eb' },
    { code: 'T', name: 'Tarde', type: 'TARDE', start: '14:00', dur: 420, days: [1, 2, 3, 4, 5, 6, 7], color: '#0891b2' },
    { code: 'N', name: 'Noche', type: 'NOCHE', start: '21:00', dur: 600, days: [1, 2, 3, 4, 5, 6, 7], color: '#4f46e5' },
    { code: 'G12D', name: 'Guardia 12 h diurna', type: 'GUARDIA_12', start: '08:00', dur: 720, days: [1, 2, 3, 4, 5, 6, 7], color: '#7c3aed' },
    { code: 'G12N', name: 'Guardia 12 h nocturna', type: 'GUARDIA_12', start: '20:00', dur: 720, days: [1, 2, 3, 4, 5, 6, 7], color: '#6d28d9' },
    { code: 'G24', name: 'Guardia 24 h', type: 'GUARDIA_24', start: '08:00', dur: 1440, days: [1, 2, 3, 4, 5, 6, 7], color: '#9333ea', notes: 'Descanso mínimo de 48 h posterior' },
    { code: 'ADM', name: 'Jornada administrativa', type: 'MANANA', start: '08:00', dur: 480, days: [1, 2, 3, 4, 5], color: '#0d9488' },
    { code: 'FDS', name: 'Fin de semana 12 h', type: 'FIN_DE_SEMANA', start: '08:00', dur: 720, days: [6, 7], color: '#d97706' },
    { code: 'FER', name: 'Guardia mínima de feriado', type: 'FERIADO', start: '08:00', dur: 480, days: [], color: '#dc2626', notes: 'Solo días feriados' },
    { code: 'ROT', name: 'Rotativo (M-M-T-T-N-N-F-F)', type: 'ROTATIVO', start: '07:00', dur: 420, days: [1, 2, 3, 4, 5, 6, 7], color: '#64748b', notes: 'Patrón rotativo de 8 días' },
    { code: 'COB', name: 'Cobertura especial', type: 'ESPECIAL', start: '00:00', dur: 480, days: [], color: '#475569', notes: 'Horario definido en cada asignación' },
  ];
  const shifts: Record<string, Awaited<ReturnType<typeof prisma.shift.create>>> = {};
  for (const s of shiftDefs) {
    shifts[s.code] = await prisma.shift.create({
      data: {
        companyId: cid, code: s.code, name: s.name, type: s.type, startTime: s.start, durationMinutes: s.dur, weekdays: s.days, color: s.color, notes: s.notes,
        toleranceInMinutes: s.tolIn ?? 5, toleranceOutMinutes: 10, overtimeAfterMinutes: 30, breakMinutes: s.dur >= 720 ? 60 : 30,
      },
    });
  }
  await prisma.rotationPattern.create({ data: { companyId: cid, name: 'Rotativo enfermería', description: '2 mañanas, 2 tardes, 2 noches y 2 francos', sequence: ['M', 'M', 'T', 'T', 'N', 'N', 'F', 'F'] } });
  await prisma.rotationPattern.create({ data: { companyId: cid, name: 'Guardia 24 x 48', description: '1 guardia de 24 h y 2 días de descanso', sequence: ['G24', 'F', 'F'] } });
  const holidays = [{ date: DateTime.fromObject({ year: now.year, month: 12, day: 8 }), name: 'Inmaculada Concepción de María' }, { date: DateTime.fromObject({ year: now.year, month: 12, day: 25 }), name: 'Navidad' }];
  for (const h of holidays) await prisma.holiday.create({ data: { companyId: cid, date: workDate(h.date), name: h.name } });
  const holidaySet = new Set(holidays.map((h) => workDate(h.date).getTime()));

  // ── Usuarios de gestión (sin legajo) se crean después de los sectores
  const userBase = { companyId: cid, passwordHash };
  const admin = await prisma.user.create({ data: { ...userBase, email: 'admin@hospital.demo', name: 'Sergio Paz', roleId: roles.ADMIN } });

  // ── Sectores y dotación
  type SectorDef = {
    key: string; name: string; site: typeof central; building?: string; dept: string; restricted?: boolean;
    sup: { email: string; first: string; last: string; position: string; type: EmployeeType; gender: 'F' | 'M' } | null; supGroup?: string;
    staff: { n: number; type: EmployeeType; positions: string[]; shifts: string[] }[];
  };
  const sectorDefs: SectorDef[] = [
    { key: 'UTI', name: 'Enfermería — UTI', site: central, building: bA.id, dept: 'Enfermería', restricted: true,
      sup: { email: 'supervisora@hospital.demo', first: 'Claudia', last: 'Romero', position: 'Jefa de Enfermería', type: 'ENFERMERIA', gender: 'F' },
      staff: [{ n: 9, type: 'ENFERMERIA', positions: ['Enfermero/a de UTI', 'Licenciado/a en Enfermería'], shifts: ['ROT', 'G12D', 'G12N', 'M', 'N'] }] },
    { key: 'CLI', name: 'Enfermería — Clínica Médica', site: central, building: bA.id, dept: 'Enfermería', sup: null, supGroup: 'UTI',
      staff: [{ n: 9, type: 'ENFERMERIA', positions: ['Enfermero/a', 'Licenciado/a en Enfermería', 'Auxiliar de enfermería'], shifts: ['M', 'T', 'N', 'ROT'] }] },
    { key: 'PED', name: 'Pediatría', site: central, building: bA.id, dept: 'Medicina', sup: null, supGroup: 'UTI',
      staff: [{ n: 4, type: 'ENFERMERIA', positions: ['Enfermero/a pediátrico/a'], shifts: ['M', 'T', 'N'] }, { n: 2, type: 'MEDICO', positions: ['Médico/a pediatra'], shifts: ['ADM', 'G24'] }] },
    { key: 'QUI', name: 'Quirófano', site: central, building: bA.id, dept: 'Medicina', restricted: true, sup: null, supGroup: 'UTI',
      staff: [{ n: 3, type: 'MEDICO', positions: ['Médico/a cirujano/a', 'Médico/a anestesiólogo/a'], shifts: ['M', 'G12D'] }, { n: 3, type: 'TECNICO', positions: ['Instrumentador/a quirúrgico/a'], shifts: ['M', 'T'] }] },
    { key: 'GUA', name: 'Guardia clínica', site: central, building: bA.id, dept: 'Emergencias',
      sup: { email: 'guardia@hospital.demo', first: 'Martín', last: 'Acosta', position: 'Jefe de Guardia', type: 'MEDICO', gender: 'M' },
      staff: [{ n: 5, type: 'MEDICO', positions: ['Médico/a de guardia', 'Médico/a clínico/a'], shifts: ['G24', 'G12D', 'G12N'] }, { n: 3, type: 'ENFERMERIA', positions: ['Enfermero/a de guardia'], shifts: ['G12D', 'G12N'] }] },
    { key: 'CON', name: 'Consultorios externos', site: central, building: bB.id, dept: 'Medicina', sup: null, supGroup: 'GUA',
      staff: [{ n: 6, type: 'MEDICO', positions: ['Médico/a clínico/a', 'Médico/a cardiólogo/a', 'Médico/a traumatólogo/a', 'Médico/a ginecólogo/a'], shifts: ['ADM', 'M', 'T'] }] },
    { key: 'LAB', name: 'Laboratorio', site: anexo, building: anexo.buildings[0]?.id, dept: 'Diagnóstico',
      sup: { email: 'laboratorio@hospital.demo', first: 'Ricardo', last: 'Vega', position: 'Jefe de Laboratorio', type: 'TECNICO', gender: 'M' },
      staff: [{ n: 5, type: 'TECNICO', positions: ['Técnico/a de laboratorio', 'Bioquímico/a'], shifts: ['ADM', 'M', 'T', 'G12N'] }] },
    { key: 'IMG', name: 'Diagnóstico por imágenes', site: anexo, building: anexo.buildings[1]?.id, dept: 'Diagnóstico', restricted: true, sup: null, supGroup: 'LAB',
      staff: [{ n: 5, type: 'TECNICO', positions: ['Técnico/a radiólogo/a', 'Técnico/a en tomografía'], shifts: ['M', 'T', 'G12D'] }] },
    { key: 'ADM', name: 'Administración', site: central, building: bB.id, dept: 'Administración',
      sup: { email: 'administracion@hospital.demo', first: 'Patricia', last: 'Sosa', position: 'Jefa Administrativa', type: 'ADMINISTRATIVO', gender: 'F' },
      staff: [{ n: 4, type: 'ADMINISTRATIVO', positions: ['Administrativo/a', 'Auxiliar contable'], shifts: ['ADM'] }] },
    { key: 'ADI', name: 'Admisión y turnos', site: central, building: bB.id, dept: 'Administración', sup: null, supGroup: 'ADM',
      staff: [{ n: 5, type: 'ADMINISTRATIVO', positions: ['Administrativo/a de admisión'], shifts: ['M', 'T', 'FDS'] }] },
    { key: 'RRH', name: 'Recursos Humanos', site: central, building: bB.id, dept: 'Administración', sup: null, supGroup: 'ADM',
      staff: [{ n: 2, type: 'RRHH', positions: ['Analista de RRHH', 'Liquidador/a de sueldos'], shifts: ['ADM'] }] },
    { key: 'FAR', name: 'Farmacia', site: central, building: bC.id, dept: 'Diagnóstico', sup: null, supGroup: 'ADM',
      staff: [{ n: 4, type: 'TECNICO', positions: ['Farmacéutico/a', 'Auxiliar de farmacia'], shifts: ['M', 'T'] }] },
    { key: 'MAN', name: 'Mantenimiento', site: central, building: bC.id, dept: 'Servicios Generales',
      sup: { email: 'servicios@hospital.demo', first: 'Jorge', last: 'Benítez', position: 'Jefe de Servicios Generales', type: 'MANTENIMIENTO', gender: 'M' },
      staff: [{ n: 4, type: 'MANTENIMIENTO', positions: ['Técnico/a de mantenimiento', 'Electricista', 'Técnico/a en climatización'], shifts: ['ADM', 'G12D', 'G12N'] }] },
    { key: 'LIM', name: 'Limpieza', site: central, building: bC.id, dept: 'Servicios Generales', sup: null, supGroup: 'MAN',
      staff: [{ n: 7, type: 'LIMPIEZA', positions: ['Auxiliar de limpieza', 'Operario/a de higiene hospitalaria'], shifts: ['M', 'T', 'N'] }] },
    { key: 'SEG', name: 'Seguridad', site: central, building: bC.id, dept: 'Servicios Generales', sup: null, supGroup: 'MAN',
      staff: [{ n: 6, type: 'SEGURIDAD', positions: ['Vigilador/a', 'Control de accesos'], shifts: ['G12D', 'G12N', 'G24'] }] },
    { key: 'CAP', name: 'CAP Norte — Atención primaria', site: cap, building: cap.buildings[0]?.id, dept: 'Atención Primaria',
      sup: { email: 'cap@hospital.demo', first: 'Silvia', last: 'Méndez', position: 'Coordinadora del CAP', type: 'MEDICO', gender: 'F' },
      staff: [{ n: 2, type: 'MEDICO', positions: ['Médico/a generalista'], shifts: ['ADM', 'M'] }, { n: 2, type: 'ENFERMERIA', positions: ['Enfermero/a comunitario/a'], shifts: ['M', 'T'] }] },
  ];

  const sectors: Record<string, { id: string; siteId: string; restricted: boolean; supUserId?: string; supEmpId?: string }> = {};
  for (const s of sectorDefs) {
    const sec = await prisma.sector.create({
      data: { companyId: cid, name: s.name, siteId: s.site.id, buildingId: s.building, departmentId: depts[s.dept], phoneRestricted: !!s.restricted },
    });
    sectors[s.key] = { id: sec.id, siteId: s.site.id, restricted: !!s.restricted };
  }

  // ── Empleados
  type EmpRec = { id: string; key: string; sectorKey: string; shiftCode: string; offset: number; type: EmployeeType; first: string; last: string; usesKiosk: boolean; userId?: string };
  const emps: EmpRec[] = [];
  const usedNames = new Set<string>();
  let legajo = 10230;
  const dniBase = () => String(between(20, 44)) + String(between(100, 999)) + String(between(100, 999));

  async function createEmployee(params: {
    key?: string; sectorKey: string; first: string; last: string; position: string; type: EmployeeType; shiftCode: string; offset?: number; hireYearsAgo?: number; usesKiosk?: boolean; status?: 'ACTIVO' | 'LICENCIA';
  }) {
    const sec = sectors[params.sectorKey];
    const id = randomUUID();
    const slug = `${params.first}.${params.last}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '');
    usedNames.add(`${params.first} ${params.last}`);
    const usesKiosk = params.usesKiosk ?? (sec.restricted ? rnd() < 0.6 : params.type === 'LIMPIEZA' ? rnd() < 0.5 : rnd() < 0.08);
    await prisma.employee.create({
      data: {
        id, companyId: cid, legajo: String(legajo++), dni: dniBase(), firstName: params.first, lastName: params.last, position: params.position, type: params.type,
        status: params.status ?? 'ACTIVO', sectorId: sec.id, siteId: sec.siteId, usualShiftId: shifts[params.shiftCode].id,
        hireDate: workDate(now.minus({ years: params.hireYearsAgo ?? between(1, 18), days: between(0, 300) })),
        email: `${slug}@hospital.demo`, phone: `+54 11 5555-${String(between(1000, 9999))}`, avatarColor: pick(COLORS), usesKiosk,
        authorizedSites: params.sectorKey === 'MAN' || params.sectorKey === 'SEG' || params.sectorKey === 'LIM' ? { connect: [{ id: central.id }, { id: anexo.id }] } : undefined,
      },
    });
    const rec: EmpRec = { id, key: params.key ?? id, sectorKey: params.sectorKey, shiftCode: params.shiftCode, offset: params.offset ?? between(0, 23), type: params.type, first: params.first, last: params.last, usesKiosk };
    emps.push(rec);
    return rec;
  }
  function randomName(gender?: 'F' | 'M') {
    for (;;) {
      const g = gender ?? (rnd() < 0.62 ? 'F' : 'M');
      const first = pick(g === 'F' ? FIRST_F : FIRST_M);
      const last = pick(LAST);
      if (!usedNames.has(`${first} ${last}`)) return { first, last, g };
    }
  }
  const gp = (p: string, g: string) => {
    if (!p.includes('/')) return p;
    return p
      .split(' ')
      .map((w) => (w.includes('/') ? (g === 'F' ? w.replace(/(o)?\/a$/, 'a').replace(/or\/a$/, 'ora') : w.replace(/\/a$/, '')) : w))
      .join(' ');
  };

  // Casos de demostración (nombres fijos)
  const CASES: Record<string, { first: string; last: string; sector: string; position: string; type: EmployeeType; prefs: string[] }> = {
    lucas: { first: 'Lucas', last: 'Fernández', sector: 'CLI', position: 'Enfermero', type: 'ENFERMERIA', prefs: ['M', 'T', 'N', 'G12D', 'G12N'] },
    juan: { first: 'Juan', last: 'Pérez', sector: 'LAB', position: 'Técnico de laboratorio', type: 'TECNICO', prefs: ['ADM', 'M', 'T', 'G12D', 'G12N', 'N'] },
    esteban: { first: 'Esteban', last: 'Ruiz', sector: 'GUA', position: 'Médico de guardia', type: 'MEDICO', prefs: ['G24', 'G12D', 'G12N'] },
    maria: { first: 'María', last: 'López', sector: 'UTI', position: 'Enfermera de UTI', type: 'ENFERMERIA', prefs: ['M', 'G12D', 'T', 'G12N', 'N'] },
    roberto: { first: 'Roberto', last: 'Díaz', sector: 'UTI', position: 'Enfermero de UTI', type: 'ENFERMERIA', prefs: ['M', 'G12D', 'T', 'G12N', 'N'] },
    gabriela: { first: 'Gabriela', last: 'Torres', sector: 'ADM', position: 'Administrativa', type: 'ADMINISTRATIVO', prefs: ['ADM', 'M', 'T'] },
    diego: { first: 'Diego', last: 'Morales', sector: 'ADM', position: 'Auxiliar contable', type: 'ADMINISTRATIVO', prefs: ['ADM', 'M', 'T'] },
    natalia: { first: 'Natalia', last: 'Herrera', sector: 'LAB', position: 'Bioquímica', type: 'TECNICO', prefs: ['ADM', 'M', 'T', 'G12D', 'G12N', 'N'] },
    federico: { first: 'Federico', last: 'Castro', sector: 'SEG', position: 'Vigilador', type: 'SEGURIDAD', prefs: ['G12D', 'G12N', 'G24'] },
    ramon: { first: 'Ramón', last: 'Aguirre', sector: 'MAN', position: 'Técnico de mantenimiento', type: 'MANTENIMIENTO', prefs: ['ADM', 'G12D', 'G12N', 'M', 'N'] },
    sofia: { first: 'Sofía', last: 'Ramírez', sector: 'PED', position: 'Enfermera pediátrica', type: 'ENFERMERIA', prefs: ['M', 'T', 'N', 'G12D', 'G12N'] },
    hernan: { first: 'Hernán', last: 'Silva', sector: 'LIM', position: 'Auxiliar de limpieza', type: 'LIMPIEZA', prefs: ['M', 'T', 'N', 'G12D', 'G12N'] },
    paula: { first: 'Paula', last: 'Navarro', sector: 'QUI', position: 'Médica cirujana', type: 'MEDICO', prefs: ['M', 'G12D', 'ADM', 'T', 'N', 'G12N'] },
    andrea: { first: 'Andrea', last: 'Molina', sector: 'CLI', position: 'Licenciada en Enfermería', type: 'ENFERMERIA', prefs: ['M', 'T', 'N'] },
    oscar: { first: 'Oscar', last: 'Medina', sector: 'ADI', position: 'Administrativo de admisión', type: 'ADMINISTRATIVO', prefs: ['M', 'T', 'ADM', 'G12D'] },
    valeria: { first: 'Valeria', last: 'Rojas', sector: 'IMG', position: 'Técnica radióloga', type: 'TECNICO', prefs: ['M', 'T', 'G12D', 'G12N', 'N'] },
    carlos: { first: 'Carlos', last: 'Gómez', sector: 'LIM', position: 'Auxiliar de limpieza', type: 'LIMPIEZA', prefs: ['M', 'T', 'N'] },
    mariana: { first: 'Mariana', last: 'Ortiz', sector: 'FAR', position: 'Farmacéutica', type: 'TECNICO', prefs: ['M', 'T'] },
  };

  // ── Selección de turnos según la hora actual para que cada caso ocurra "hoy"
  const dayIndex = (d: Date) => Math.floor(d.getTime() / 86400000);
  const yesterday = workDate(now.minus({ days: 1 }));
  const allowedOn = (code: string, date: Date) => {
    const wd = DateTime.fromJSDate(date, { zone: 'utc' }).weekday;
    if (holidaySet.has(date.getTime())) return !['ADM'].includes(code);
    if (code === 'ADM') return wd <= 5;
    if (code === 'FDS') return wd >= 6;
    if (code === 'FER') return false;
    return true;
  };
  const span = (code: string, date: Date) => {
    const s = shifts[code];
    const [h, m] = s.startTime.split(':').map(Number);
    const start = DateTime.fromObject({ year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(), hour: h, minute: m }, { zone: TZ });
    return { start, end: start.plus({ minutes: s.durationMinutes }) };
  };
  type Pick = { code: string; date: Date; start: DateTime; end: DateTime };
  function pickShift(prefs: string[], ok: (p: Pick) => boolean, dates: Date[] = [today, yesterday]): Pick | null {
    for (const date of dates)
      for (const code of prefs) {
        if (!allowedOn(code, date)) continue;
        const p = { code, date, ...span(code, date) };
        if (ok(p)) return p;
      }
    return null;
  }
  const inProgress = (minElapsed: number, minRemaining: number) => (p: Pick) => p.start <= now.minus({ minutes: minElapsed }) && p.end >= now.plus({ minutes: minRemaining });
  const endedAgo = (minAgo: number, maxAgoH = 20) => (p: Pick) => p.end <= now.minus({ minutes: minAgo }) && p.end >= now.minus({ hours: maxAgoH });
  const anyCode = ['M', 'T', 'N', 'G12D', 'G12N', 'G24', 'ADM'];
  const need = (prefs: string[], ok: (p: Pick) => boolean, dates?: Date[]) =>
    pickShift(prefs, ok, dates) ??
    pickShift(anyCode, ok, dates) ??
    pickShift(anyCode, inProgress(15, 10)) ??
    pickShift(anyCode, (p) => p.end > now) ??
    pickShift(anyCode, () => true)!;

  const casePicks: Record<string, Pick> = {
    lucas: need(CASES.lucas.prefs, inProgress(60, 45)),
    juan: need(CASES.juan.prefs, inProgress(45, 30)),
    esteban: need(CASES.esteban.prefs, inProgress(45, 30)),
    maria: need(CASES.maria.prefs, inProgress(50, 30)),
    roberto: null as unknown as Pick,
    gabriela: need(CASES.gabriela.prefs, endedAgo(75)),
    diego: null as unknown as Pick,
    natalia: need(CASES.natalia.prefs, inProgress(30, 30)),
    federico: need(CASES.federico.prefs, inProgress(30, 30)),
    ramon: need(CASES.ramon.prefs, inProgress(110, 30)),
    sofia: need(CASES.sofia.prefs, inProgress(80, 30)),
    hernan: pickShift(CASES.hernan.prefs, inProgress(150, 60)) ?? need(CASES.hernan.prefs, endedAgo(40)),
    paula: need(CASES.paula.prefs, endedAgo(125)),
    andrea: need(CASES.andrea.prefs, (p) => p.end > now.minus({ hours: 2 })),
    oscar: need(CASES.oscar.prefs, inProgress(30, 30)),
    valeria: need(CASES.valeria.prefs, inProgress(30, 30)),
    carlos: need(CASES.carlos.prefs, (p) => p.end < now.minus({ hours: 2 }), [yesterday, workDate(now.minus({ days: 2 }))]),
    mariana: need(CASES.mariana.prefs, (p) => p.end < now.minus({ hours: 1 }), [yesterday, workDate(now.minus({ days: 2 }))]),
  };
  casePicks.roberto = casePicks.maria;
  casePicks.diego = casePicks.gabriela;

  /** Calcula un offset de patrón para que el empleado trabaje en la fecha elegida. */
  const offsetFor = (code: string, date: Date) => {
    const d = dayIndex(date);
    if (code === 'G24') return (3 - (d % 3)) % 3;
    if (code === 'G12D' || code === 'G12N') return (4 - (d % 4)) % 4;
    return (7 - (d % 7)) % 7;
  };

  // Supervisores (con usuario)
  const supervisorUserByKey: Record<string, string> = {};
  for (const s of sectorDefs) {
    if (!s.sup) continue;
    const rec = await createEmployee({ sectorKey: s.key, first: s.sup.first, last: s.sup.last, position: s.sup.position, type: s.sup.type, shiftCode: 'ADM', hireYearsAgo: between(8, 20), usesKiosk: false });
    const user = await prisma.user.create({ data: { ...userBase, email: s.sup.email, name: `${s.sup.first} ${s.sup.last}`, roleId: roles.SUPERVISOR, employeeId: rec.id } });
    rec.userId = user.id;
    supervisorUserByKey[s.key] = user.id;
    sectors[s.key].supUserId = user.id;
    sectors[s.key].supEmpId = rec.id;
  }
  for (const s of sectorDefs) {
    const group = s.sup ? s.key : s.supGroup!;
    sectors[s.key].supUserId = supervisorUserByKey[group];
    sectors[s.key].supEmpId = sectors[group].supEmpId;
    await prisma.sector.update({ where: { id: sectors[s.key].id }, data: { supervisorUserId: supervisorUserByKey[group] } });
  }
  // RRHH
  const laura = await createEmployee({ sectorKey: 'RRH', first: 'Laura', last: 'Giménez', position: 'Responsable de Recursos Humanos', type: 'RRHH', shiftCode: 'ADM', hireYearsAgo: 9, usesKiosk: false });
  const rrhhUser = await prisma.user.create({ data: { ...userBase, email: 'rrhh@hospital.demo', name: 'Laura Giménez', roleId: roles.RRHH, employeeId: laura.id } });
  laura.userId = rrhhUser.id;

  // Casos
  const caseEmp: Record<string, EmpRec> = {};
  for (const [k, c] of Object.entries(CASES)) {
    const p = casePicks[k];
    caseEmp[k] = await createEmployee({ key: k, sectorKey: c.sector, first: c.first, last: c.last, position: c.position, type: c.type, shiftCode: p.code, offset: offsetFor(p.code, p.date), usesKiosk: false, status: k === 'andrea' ? 'LICENCIA' : 'ACTIVO' });
  }
  const lucasUser = await prisma.user.create({ data: { ...userBase, email: 'enfermero@hospital.demo', name: 'Lucas Fernández', roleId: roles.EMPLEADO, employeeId: caseEmp.lucas.id } });
  caseEmp.lucas.userId = lucasUser.id;

  // Resto de la dotación
  for (const s of sectorDefs) {
    const already = emps.filter((e) => e.sectorKey === s.key).length - (s.sup ? 1 : 0);
    let remaining = s.staff.reduce((a, g) => a + g.n, 0) - already;
    for (const g of s.staff) {
      for (let i = 0; i < g.n && remaining > 0; i++, remaining--) {
        const n = randomName();
        await createEmployee({ sectorKey: s.key, first: n.first, last: n.last, position: gp(pick(g.positions), n.g), type: g.type, shiftCode: g.shifts[i % g.shifts.length] });
      }
    }
  }
  // Supervisor (empleado) de cada persona
  for (const e of emps) {
    const supEmp = sectors[e.sectorKey].supEmpId;
    if (supEmp && supEmp !== e.id) await prisma.employee.update({ where: { id: e.id }, data: { supervisorId: supEmp } });
  }
  log(`${emps.length} empleados`);

  // ── Planificación: −14 … +14 días
  const ROT = ['M', 'M', 'T', 'T', 'N', 'N', 'F', 'F'];
  const assignments: Prisma.ShiftAssignmentCreateManyInput[] = [];
  const attendances: Prisma.AttendanceCreateManyInput[] = [];
  const caseIds = new Set(Object.values(caseEmp).map((e) => e.id));
  const asgByEmpDate = new Map<string, { id: string; start: DateTime; end: DateTime; code: string; date: Date }>();

  for (let off = -14; off <= 14; off++) {
    const date = workDate(now.plus({ days: off }));
    const d = dayIndex(date);
    const wd = DateTime.fromJSDate(date, { zone: 'utc' }).weekday;
    const isHoliday = holidaySet.has(date.getTime());
    for (const e of emps) {
      let code: string | null = null;
      let forced = false;
      const base = e.shiftCode;
      if (base === 'ROT') code = ROT[(d + e.offset) % 8] === 'F' ? null : ROT[(d + e.offset) % 8];
      else if (base === 'G24') code = (d + e.offset) % 3 === 0 ? 'G24' : null;
      else if (base === 'G12D' || base === 'G12N') code = (d + e.offset) % 4 < 2 ? base : null;
      else if (base === 'ADM') code = wd <= 5 && !isHoliday ? 'ADM' : null;
      else if (base === 'FDS') code = wd >= 6 ? 'FDS' : (d + e.offset) % 7 < 2 ? 'M' : null;
      else code = (d + e.offset) % 7 < 5 ? base : null;
      if (isHoliday && code && ['ADM'].includes(base)) code = null;
      if (isHoliday && !code && e.type === 'ADMINISTRATIVO' && e.offset % 3 === 0) code = 'FER';
      // Casos: el día elegido siempre trabaja con el turno elegido; Carlos y Mariana no trabajan hoy
      for (const [k, p] of Object.entries(casePicks)) {
        if (caseEmp[k]?.id !== e.id) continue;
        if (p.date.getTime() === date.getTime()) {
          code = p.code;
          forced = true;
        }
        else if (date.getTime() === today.getTime() && (k === 'carlos' || k === 'mariana' || p.date.getTime() === yesterday.getTime())) code = null;
        else if (Math.abs(date.getTime() - p.date.getTime()) <= 86400000 && code && (p.code === 'G24' || code === 'G24')) code = null;
      }
      if (!code) continue;
      const { start, end } = span(code, date);
      // Evitar superposición con el turno del día anterior (guardias largas)
      const prev = asgByEmpDate.get(`${e.id}:${d - 1}`);
      if (prev && prev.end > start.minus({ hours: 8 })) {
        if (!forced) continue;
        const idx = assignments.findIndex((x) => x.id === prev.id);
        if (idx >= 0) assignments.splice(idx, 1);
      }
      const id = randomUUID();
      assignments.push({ id, companyId: cid, employeeId: e.id, shiftId: shifts[code].id, sectorId: sectors[e.sectorKey].id, date, startAt: start.toJSDate(), endAt: end.toJSDate(), status: 'PROGRAMADO' });
      asgByEmpDate.set(`${e.id}:${d}`, { id, start, end, code, date });
    }
  }
  // Reemplazos / cambios / turnos sin cubrir
  const uncovered: Prisma.ShiftAssignmentCreateManyInput[] = [];
  const mkUncovered = (code: string, off: number, sectorKey: string, notes: string) => {
    const date = workDate(now.plus({ days: off }));
    const { start, end } = span(code, date);
    uncovered.push({ id: randomUUID(), companyId: cid, employeeId: null, shiftId: shifts[code].id, sectorId: sectors[sectorKey].id, date, startAt: start.toJSDate(), endAt: end.toJSDate(), status: 'SIN_CUBRIR', notes });
  };
  mkUncovered('N', 1, 'UTI', 'Vacante por licencia por maternidad');
  mkUncovered('G24', 3, 'GUA', 'Guardia sin médico asignado');
  mkUncovered('T', 2, 'CLI', 'Refuerzo por aumento de internaciones');
  mkUncovered('G12N', 5, 'SEG', 'Cobertura de vacaciones');
  // Marcar algunos futuros como reemplazo o cambio de turno
  const futureAsg = assignments.filter((a) => (a.date as Date) > today && !caseIds.has(a.employeeId!));
  futureAsg.slice(0, 40).forEach((a, i) => {
    if (i % 9 === 0) { a.status = 'CAMBIO_TURNO'; a.notes = 'Cambio de turno acordado con el supervisor'; }
    if (i % 13 === 4) { a.status = 'REEMPLAZO'; a.notes = 'Reemplaza a personal con licencia'; }
  });
  await prisma.shiftAssignment.createMany({ data: [...assignments, ...uncovered] });
  log(`${assignments.length} turnos asignados`);

  // ── Historial de asistencia (días anteriores y turnos de hoy ya iniciados de personal sin caso)
  const clockRows: Prisma.ClockEventCreateManyInput[] = [];
  const evidenceRows: Prisma.EvidenceCreateManyInput[] = [];
  const checkRows: Prisma.PresenceCheckCreateManyInput[] = [];
  const histIncidents: { data: Prisma.AttendanceIncidentCreateManyInput; resolvedBy?: string; resolution?: string }[] = [];
  let incNumber = 0;
  const empById = new Map(emps.map((e) => [e.id, e]));
  const siteOf = (e: EmpRec) => [central, anexo, cap].find((s) => s.id === sectors[e.sectorKey].siteId)!;
  const nowJs = now.toJSDate();
  const shiftById = new Map(Object.values(shifts).map((x) => [x.id, x]));

  for (const a of assignments) {
    const e = empById.get(a.employeeId!)!;
    const start = DateTime.fromJSDate(a.startAt as Date).setZone(TZ);
    const end = DateTime.fromJSDate(a.endAt as Date).setZone(TZ);
    const date = a.date as Date;
    const isCaseDay = caseIds.has(e.id) && Object.entries(casePicks).some(([k, p]) => caseEmp[k].id === e.id && p.date.getTime() === date.getTime());
    attendances.push({ id: randomUUID(), companyId: cid, employeeId: e.id, assignmentId: a.id!, date, status: 'PROGRAMADO' });
    const att = attendances[attendances.length - 1];
    if (isCaseDay) continue; // se generan con los servicios reales más abajo
    if (start > now.minus({ minutes: 1 })) continue; // aún no comenzó
    if (caseEmp.andrea.id === e.id && date >= workDate(now.minus({ days: 3 }))) continue; // licencia

    const isToday = date.getTime() === today.getTime() || end > now;
    const r = rnd();
    // Ausencias históricas (~2,5 %) — hoy solo los casos definidos
    if (!isToday && r < 0.025) {
      att.status = 'AUSENTE';
      const justified = rnd() < 0.6;
      histIncidents.push({
        data: {
          id: randomUUID(), number: ++incNumber, companyId: cid, employeeId: e.id, attendanceId: att.id, type: 'AUSENCIA', severity: 'ALTA',
          status: justified ? 'JUSTIFICADA' : 'CERRADA', title: 'Ausencia detectada', description: `Turno ${shiftById.get(a.shiftId)?.name ?? ''}: ${start.toFormat('HH:mm')} a ${end.toFormat('HH:mm')}. No registró su entrada.`,
          occurredAt: start.plus({ minutes: 30 }).toJSDate(), expectedValue: start.toFormat('HH:mm'), registeredValue: 'Sin entrada',
          createdAt: start.plus({ minutes: 30 }).toJSDate(), resolvedAt: start.plus({ hours: between(3, 30) }).toJSDate(),
          resolution: justified ? pick(['Presentó certificado médico', 'Licencia por enfermedad de familiar', 'Trámite personal autorizado por el supervisor']) : 'Ausencia sin aviso. Se registró la novedad para liquidación.',
          dedupeKey: `ABS:${att.id}`,
        },
        resolvedBy: rrhhUser.id,
      });
      continue;
    }
    // Hoy, tardanzas leves (≤ 14 min, sin regla de notificación); los casos graves son los de demo
    const late = rnd() < (isToday ? 0.07 : 0.09) ? (isToday ? between(6, 14) : between(6, 22)) : 0;
    const inAt = late ? start.plus({ minutes: late, seconds: between(0, 59) }) : start.minus({ minutes: between(0, 12), seconds: between(0, 59) });
    const ended = end <= now;
    const ot = ended && !isToday && rnd() < 0.05 ? between(35, 120) : 0;
    const outAt = ended ? end.plus({ minutes: ot || between(0, 9), seconds: between(0, 59) }) : null;
    const site = siteOf(e);
    const kiosk = e.usesKiosk;
    const mkEvent = (type: 'ENTRADA' | 'SALIDA', at: DateTime) => {
      const p = offsetCoords(site.lat, site.lng, kiosk ? 0 : site.radiusMeters * (0.1 + rnd() * 0.5), rnd() * 360);
      const recent = at > now.minus({ days: 2 });
      const evId = recent ? randomUUID() : null;
      if (evId) evidenceRows.push({ id: evId, companyId: cid, employeeId: e.id, kind: 'SELFIE', storageKey: `demo/${cid}/selfie/${evId}`, createdAt: at.toJSDate(), expiresAt: at.plus({ days: 90 }).toJSDate() });
      clockRows.push({
        id: randomUUID(), companyId: cid, employeeId: e.id, attendanceId: att.id, type, timestamp: at.toJSDate(), siteId: site.id,
        lat: kiosk ? site.lat : p.lat, lng: kiosk ? site.lng : p.lng, accuracyMeters: kiosk ? 5 : between(6, 25), distanceMeters: kiosk ? 0 : Math.round(site.radiusMeters * (0.1 + rnd() * 0.5)),
        geofenceStatus: 'DENTRO', source: kiosk ? 'KIOSCO' : 'APP', faceResult: 'APROBADO', faceScore: 94 + rnd() * 5, livenessResult: 'APROBADO',
        riskScore: 0, riskSignals: [], status: 'CORRECTO' as ClockStatus, evidenceId: evId, createdAt: at.toJSDate(),
      });
    };
    mkEvent('ENTRADA', inAt);
    if (outAt) mkEvent('SALIDA', outAt);
    const worked = Math.round(((outAt ?? (end < now ? end : now)).toMillis() - inAt.toMillis()) / 60000);
    att.firstInAt = inAt.toJSDate();
    att.lastOutAt = outAt?.toJSDate() ?? null;
    att.lateMinutes = late;
    att.overtimeMinutes = ot > 30 ? ot : 0;
    att.workedMinutes = Math.max(0, worked);
    att.status = outAt ? 'SALIDA_REGISTRADA' : late ? 'TARDE' : 'PRESENTE';
    // Controles de presencia respondidos (historial)
    if (worked > 150 && rnd() < 0.4 && !kiosk) {
      const reqAt = inAt.plus({ minutes: between(90, Math.max(91, worked - 40)) });
      if (reqAt < now) {
        checkRows.push({
          id: randomUUID(), companyId: cid, employeeId: e.id, attendanceId: att.id, requestedAt: reqAt.toJSDate(), dueAt: reqAt.plus({ minutes: 10 }).toJSDate(),
          respondedAt: reqAt.plus({ minutes: between(1, 6) }).toJSDate(), status: 'RESPONDIDO', triggeredBy: 'AUTOMATICO', geofenceStatus: 'DENTRO', distanceMeters: between(10, 90), faceResult: 'APROBADO',
        });
        att.lastCheckAt = reqAt.toJSDate();
        att.lastCheckStatus = 'RESPONDIDO';
      }
    }
    // Incidencias históricas asociadas
    if (late) {
      const closed = !isToday;
      const sev: Severity = late > 15 ? 'ATENCION' : 'INFORMATIVA';
      histIncidents.push({
        data: {
          id: randomUUID(), number: ++incNumber, companyId: cid, employeeId: e.id, attendanceId: att.id, type: 'TARDANZA', severity: sev,
          status: closed ? (rnd() < 0.3 ? 'JUSTIFICADA' : 'CERRADA') : 'NUEVA', title: 'Llegada tarde',
          description: `Entrada prevista ${start.toFormat('HH:mm')}, registrada ${inAt.toFormat('HH:mm')}. Demora: ${late} minutos.`,
          occurredAt: inAt.toJSDate(), expectedValue: start.toFormat('HH:mm'), registeredValue: inAt.toFormat('HH:mm'), minutes: late,
          createdAt: inAt.toJSDate(), resolvedAt: closed ? inAt.plus({ hours: between(2, 40) }).toJSDate() : null,
          resolution: closed ? pick(['Se registró la tardanza en el legajo.', 'Demora por transporte público, informada al supervisor.', 'Tardanza dentro de lo tolerado por el convenio del sector.']) : null,
          dedupeKey: `LATE:${att.id}`,
        },
        resolvedBy: closed ? (late > 15 ? rrhhUser.id : sectors[e.sectorKey].supUserId) : undefined,
      });
    }
    if (att.overtimeMinutes) {
      const st: IncidentStatus = rnd() < 0.8 ? 'APROBADA' : 'RECHAZADA';
      histIncidents.push({
        data: {
          id: randomUUID(), number: ++incNumber, companyId: cid, employeeId: e.id, attendanceId: att.id, type: 'HORAS_EXTRA', severity: 'INFORMATIVA', status: st,
          title: 'Horas extra para aprobar', description: `Salida prevista ${end.toFormat('HH:mm')}, registrada ${outAt!.toFormat('HH:mm')}. Tiempo adicional: ${ot} min.`,
          occurredAt: outAt!.toJSDate(), expectedValue: end.toFormat('HH:mm'), registeredValue: outAt!.toFormat('HH:mm'), minutes: ot, createdAt: outAt!.toJSDate(),
          resolvedAt: outAt!.plus({ hours: between(4, 30) }).toJSDate(), resolution: st === 'APROBADA' ? 'Horas extra autorizadas por cobertura del servicio.' : 'No estaban autorizadas previamente.',
          dedupeKey: `OT:${att.id}`,
        },
        resolvedBy: sectors[e.sectorKey].supUserId,
      });
    }
  }
  await prisma.attendance.createMany({ data: attendances });
  await prisma.evidence.createMany({ data: evidenceRows });
  for (let i = 0; i < clockRows.length; i += 2000) await prisma.clockEvent.createMany({ data: clockRows.slice(i, i + 2000) });
  await prisma.presenceCheck.createMany({ data: checkRows });
  await prisma.attendanceIncident.createMany({ data: histIncidents.map((h) => h.data) });
  await prisma.incidentActivity.createMany({
    data: histIncidents.flatMap((h) => [
      { incidentId: h.data.id!, kind: 'SISTEMA', message: 'Incidencia detectada automáticamente por el sistema', toStatus: 'NUEVA' as IncidentStatus, createdAt: h.data.createdAt },
      ...(h.data.resolvedAt
        ? [{ incidentId: h.data.id!, userId: h.resolvedBy ?? rrhhUser.id, kind: 'ESTADO', message: `${h.data.status === 'JUSTIFICADA' ? 'Justificó' : h.data.status === 'APROBADA' ? 'Aprobó' : h.data.status === 'RECHAZADA' ? 'Rechazó' : 'Cerró la incidencia'}: ${h.data.resolution}`, fromStatus: 'NUEVA' as IncidentStatus, toStatus: h.data.status as IncidentStatus, createdAt: h.data.resolvedAt }]
        : []),
    ]),
  });
  // Notificaciones (ya leídas) de las tardanzas de hoy que superan reglas
  log(`${clockRows.length} fichajes históricos, ${histIncidents.length} incidencias históricas`);

  // ── Reglas de notificación
  const rules: { incidentType: IncidentType; minMinutes?: number; minRiskScore?: number; notifyRoles: string[]; channels: ('INTERNA' | 'PUSH' | 'EMAIL' | 'WHATSAPP')[]; requiresApproval?: boolean; active?: boolean; description: string }[] = [
    { incidentType: 'AUSENCIA', notifyRoles: ['RRHH', 'SUPERVISOR'], channels: ['INTERNA', 'PUSH', 'EMAIL'], description: 'Ausencia: notificar a RRHH y al supervisor' },
    { incidentType: 'TARDANZA', minMinutes: 15, notifyRoles: ['SUPERVISOR'], channels: ['INTERNA', 'PUSH'], description: 'Tardanza mayor a 15 minutos: notificar al supervisor' },
    { incidentType: 'TARDANZA', minMinutes: 30, notifyRoles: ['RRHH'], channels: ['INTERNA', 'EMAIL'], description: 'Tardanza mayor a 30 minutos: notificar a RRHH' },
    { incidentType: 'GPS_SOSPECHOSO', minRiskScore: 50, notifyRoles: ['RRHH'], channels: ['INTERNA', 'EMAIL'], description: 'GPS sospechoso (riesgo ≥ 50): notificar a RRHH' },
    { incidentType: 'FICHAJE_SOSPECHOSO', minRiskScore: 50, notifyRoles: ['RRHH'], channels: ['INTERNA', 'EMAIL'], description: 'Fichaje sospechoso (riesgo ≥ 50): notificar a RRHH' },
    { incidentType: 'CONTROL_NO_RESPONDIDO', notifyRoles: ['SUPERVISOR'], channels: ['INTERNA', 'PUSH'], description: 'Control no respondido: notificar al supervisor' },
    { incidentType: 'FICHAJE_INCOMPLETO', notifyRoles: ['RRHH'], channels: ['INTERNA'], description: 'Fichaje incompleto: notificar a RRHH' },
    { incidentType: 'SALIDA_ANTICIPADA', notifyRoles: ['SUPERVISOR'], channels: ['INTERNA', 'PUSH'], description: 'Salida anticipada: notificar al supervisor' },
    { incidentType: 'HORAS_EXTRA', notifyRoles: ['SUPERVISOR'], channels: ['INTERNA'], requiresApproval: true, description: 'Horas extra: enviar al supervisor para aprobación' },
    { incidentType: 'FUERA_DE_GEOCERCA', notifyRoles: ['SUPERVISOR', 'RRHH'], channels: ['INTERNA', 'PUSH'], description: 'Fichaje o control fuera de sede: notificar al supervisor y a RRHH' },
    { incidentType: 'ERROR_RECONOCIMIENTO', notifyRoles: ['RRHH'], channels: ['INTERNA'], description: 'Reconocimiento facial no concluyente: enviar a revisión de RRHH' },
    { incidentType: 'DISPOSITIVO_NO_VALIDO', notifyRoles: ['RRHH'], channels: ['INTERNA', 'EMAIL'], description: 'Dispositivo no válido: notificar a RRHH' },
    { incidentType: 'FICHAJE_DUPLICADO', notifyRoles: ['RRHH'], channels: ['INTERNA'], active: false, description: 'Fichaje duplicado: solo visible en la bandeja (sin notificación)' },
  ];
  await prisma.notificationRule.createMany({ data: rules.map((r) => ({ ...r, companyId: cid, minMinutes: r.minMinutes ?? null, minRiskScore: r.minRiskScore ?? null, active: r.active ?? true, requiresApproval: r.requiresApproval ?? false })) });

  // ── Dispositivos y enrolamiento facial
  const deviceRows: Prisma.DeviceCreateManyInput[] = [];
  for (const e of emps) {
    if (!e.usesKiosk) deviceRows.push({ companyId: cid, employeeId: e.id, platform: rnd() < 0.7 ? 'Android' : 'iOS', model: pick(['Samsung Galaxy A34', 'Motorola Moto G54', 'iPhone 12', 'Xiaomi Redmi Note 12', 'iPhone 14', 'Samsung Galaxy S21']), fingerprint: `dev-${e.id}`, firstSeenAt: now.minus({ days: between(30, 400) }).toJSDate(), lastSeenAt: nowJs });
  }
  for (const s of [central, anexo, cap]) deviceRows.push({ companyId: cid, kind: 'KIOSCO', platform: 'Tablet', model: `Kiosco ${s.code}`, fingerprint: `kiosco-${s.id}`, firstSeenAt: now.minus({ days: 120 }).toJSDate(), lastSeenAt: nowJs });
  await prisma.device.createMany({ data: deviceRows });
  await prisma.device.updateMany({ where: { fingerprint: `dev-${caseEmp.federico.id}` }, data: { isRooted: true, mockLocationApp: true, integrity: 'DUDOSA', trusted: false } });

  const enrollRows: Prisma.FaceEnrollmentCreateManyInput[] = emps.map((e, i) => ({
    companyId: cid, employeeId: e.id, status: e.id === caseEmp.valeria.id ? 'REENROLAMIENTO_SOLICITADO' : i % 41 === 7 ? 'PENDIENTE' : 'APROBADO',
    consentAt: now.minus({ days: between(40, 300) }).toJSDate(), supervisedById: rrhhUser.id, templateRef: `sim-${e.id.slice(0, 8)}`,
    approvedAt: now.minus({ days: between(30, 290) }).toJSDate(), notes: e.id === caseEmp.valeria.id ? 'Re-enrolamiento solicitado tras fallas por iluminación del sector' : 'Enrolamiento presencial supervisado por RRHH (simulado)',
  }));
  await prisma.faceEnrollment.createMany({ data: enrollRows });

  // ── Casos de demostración con los servicios reales
  const attFor = async (k: string) => {
    const p = casePicks[k];
    const a = await prisma.attendance.findFirst({ where: { employeeId: caseEmp[k].id, date: p.date } });
    if (!a) throw new Error(`Sin asistencia para el caso ${k}`);
    return a;
  };
  const dev = (k: string, extra: Record<string, unknown> = {}) => ({ fingerprint: `dev-${caseEmp[k].id}`, platform: 'Android', model: 'Teléfono personal', ...extra });
  const clock = (k: string, type: 'ENTRADA' | 'SALIDA', at: DateTime, extra: Partial<Parameters<typeof registerClock>[0]> = {}) =>
    attFor(k).then((a) =>
      registerClock({ companyId: cid, employeeId: caseEmp[k].id, type, source: 'APP', simLocation: 'DENTRO', face: 'APROBADO', device: dev(k), attendanceId: a.id, at: at.toJSDate(), ...extra }),
    );

  const safe = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (err) {
      console.warn('[seed] un caso de demo no pudo generarse en este horario:', (err as Error).message);
    }
  };
  // 1. Correcto (Lucas, usuario de la app de empleado)
  await safe(() => clock('lucas', 'ENTRADA', casePicks.lucas.start.minus({ minutes: 4 })));
  // 2. Tardanzas
  await safe(() => clock('juan', 'ENTRADA', casePicks.juan.start.plus({ minutes: 27, seconds: 12 })));
  await safe(() => clock('esteban', 'ENTRADA', casePicks.esteban.start.plus({ minutes: 28, seconds: 40 })));
  // 3. Ausentes (María y Roberto): sin fichaje → el motor detecta la ausencia
  // 4. Entrada sin salida (Gabriela y Diego)
  await safe(() => clock('gabriela', 'ENTRADA', casePicks.gabriela.start.minus({ minutes: 6 })));
  await safe(() => clock('diego', 'ENTRADA', casePicks.diego.start.minus({ minutes: 2 })));
  // 5. Fuera de geocerca (Natalia)
  await safe(() => clock('natalia', 'ENTRADA', casePicks.natalia.start.plus({ minutes: 2 }), { simLocation: 'FUERA' }));
  // 6. GPS sospechoso (Federico)
  await safe(() => clock('federico', 'ENTRADA', casePicks.federico.start.minus({ minutes: 1 }), { simLocation: 'GPS_FALSO', device: dev('federico', { mockLocationApp: true, isRooted: true }) }));
  // 7. No respondió el control (Ramón)
  await safe(() => clock('ramon', 'ENTRADA', casePicks.ramon.start.minus({ minutes: 7 })));
  await safe(() => requestPresenceCheck({ companyId: cid, employeeId: caseEmp.ramon.id, triggeredBy: 'AUTOMATICO', at: now.minus({ minutes: 52 }).toJSDate(), responseMinutes: 10 }));
  await safe(() => expireOverdueChecks(cid, now.minus({ minutes: 41 }).toJSDate()));
  // 8. Respondió el control correctamente (Sofía)
  await safe(() => clock('sofia', 'ENTRADA', casePicks.sofia.start.minus({ minutes: 3 })));
  await safe(async () => {
    const sc = await requestPresenceCheck({ companyId: cid, employeeId: caseEmp.sofia.id, triggeredBy: 'AUTOMATICO', at: now.minus({ minutes: 38 }).toJSDate(), responseMinutes: 10 });
    await respondPresenceCheck({ companyId: cid, checkId: sc.id, simLocation: 'DENTRO', face: 'APROBADO', at: now.minus({ minutes: 35 }).toJSDate() });
  });
  // 9. Salida anticipada (Hernán)
  const hp = casePicks.hernan;
  await safe(() => clock('hernan', 'ENTRADA', hp.start.minus({ minutes: 5 })));
  const hernanOut = hp.end > now ? now.minus({ minutes: 25 }) : hp.end.minus({ minutes: 75 });
  await safe(() => clock('hernan', 'SALIDA', hernanOut));
  // 10. Horas extra pendientes (Paula)
  await safe(() => clock('paula', 'ENTRADA', casePicks.paula.start.minus({ minutes: 8 })));
  await safe(() => clock('paula', 'SALIDA', casePicks.paula.end.plus({ minutes: 112 })));
  // 11. Licencia (Andrea)
  await prisma.leaveRequest.create({
    data: { companyId: cid, employeeId: caseEmp.andrea.id, type: 'VACACIONES', startDate: workDate(now.minus({ days: 3 })), endDate: workDate(now.plus({ days: 8 })), reason: 'Vacaciones anuales (período 2026)', status: 'APROBADA', reviewerId: rrhhUser.id, reviewedAt: now.minus({ days: 20 }).toJSDate(), createdAt: now.minus({ days: 25 }).toJSDate() },
  });
  // 12. Duplicado (Oscar)
  await clock('oscar', 'ENTRADA', casePicks.oscar.start.minus({ minutes: 4 }));
  await clock('oscar', 'ENTRADA', casePicks.oscar.start.minus({ minutes: 2 }));
  // 13. Pendiente de revisión por reconocimiento facial (Valeria)
  await clock('valeria', 'ENTRADA', casePicks.valeria.start.minus({ minutes: 1 }), { face: 'FALLIDO' });
  // 14. Justificación pendiente (Carlos): ausencia de un día anterior
  const ca = await attFor('carlos');
  await prisma.attendance.update({ where: { id: ca.id }, data: { status: 'AUSENTE' } });
  const cp = casePicks.carlos;
  const { incident: carlosInc } = await openIncident({
    companyId: cid, employeeId: caseEmp.carlos.id, attendanceId: ca.id, type: 'AUSENCIA', title: 'Ausencia detectada',
    description: `Turno ${shifts[cp.code].name}: ${cp.start.toFormat('HH:mm')} a ${cp.end.toFormat('HH:mm')}. No registró su entrada.`,
    expectedValue: cp.start.toFormat('HH:mm'), registeredValue: 'Sin entrada', occurredAt: cp.start.plus({ minutes: 30 }).toJSDate(), createdAt: cp.start.plus({ minutes: 30 }).toJSDate(), dedupeKey: `ABS:${ca.id}`,
  });
  await prisma.notification.updateMany({ where: { incidentId: carlosInc.id }, data: { readAt: cp.start.plus({ hours: 2 }).toJSDate() } });
  const carlosDoc = await prisma.evidence.create({ data: { companyId: cid, employeeId: caseEmp.carlos.id, kind: 'DOCUMENTO', storageKey: `demo/${cid}/documento/certificado-carlos`, mimeType: 'application/pdf', createdAt: now.minus({ hours: 3 }).toJSDate(), expiresAt: now.plus({ days: 90 }).toJSDate() } });
  await prisma.leaveRequest.create({
    data: { companyId: cid, employeeId: caseEmp.carlos.id, type: 'JUSTIFICACION', startDate: cp.date, endDate: cp.date, reason: 'Estuve con fiebre y fui a la guardia de mi obra social. Adjunto certificado médico.', status: 'PENDIENTE', incidentId: carlosInc.id, evidenceId: carlosDoc.id, createdAt: now.minus({ hours: 3 }).toJSDate() },
  });
  await prisma.attendanceIncident.update({ where: { id: carlosInc.id }, data: { status: 'EN_REVISION' } });
  await prisma.incidentActivity.create({ data: { incidentId: carlosInc.id, userId: null, kind: 'COMENTARIO', message: 'El empleado presentó una justificación con certificado médico adjunto.', toStatus: 'EN_REVISION', createdAt: now.minus({ hours: 3 }).toJSDate() } });
  // 15. Incidencia resuelta (Mariana)
  const mp = casePicks.mariana;
  const ma = await attFor('mariana');
  await registerClock({ companyId: cid, employeeId: caseEmp.mariana.id, type: 'ENTRADA', source: 'APP', simLocation: 'DENTRO', device: dev('mariana'), attendanceId: ma.id, at: mp.start.plus({ minutes: 19 }).toJSDate() });
  await registerClock({ companyId: cid, employeeId: caseEmp.mariana.id, type: 'SALIDA', source: 'APP', simLocation: 'DENTRO', device: dev('mariana'), attendanceId: ma.id, at: mp.end.plus({ minutes: 4 }).toJSDate() });
  const mInc = await prisma.attendanceIncident.findFirst({ where: { employeeId: caseEmp.mariana.id, type: 'TARDANZA' } });
  if (mInc) {
    const resolvedAt = mp.end.plus({ hours: 1 }).toJSDate();
    await prisma.attendanceIncident.update({ where: { id: mInc.id }, data: { status: 'RESUELTA', resolvedAt, resolution: 'Demora por corte del subte informada a las 07:10. Se conversó con la empleada.', assignedToId: rrhhUser.id } });
    await prisma.incidentActivity.createMany({
      data: [
        { incidentId: mInc.id, userId: rrhhUser.id, kind: 'ESTADO', message: 'Tomó la incidencia para revisión', fromStatus: 'NUEVA', toStatus: 'EN_REVISION', createdAt: new Date(resolvedAt.getTime() - 30 * 60000) },
        { incidentId: mInc.id, userId: rrhhUser.id, kind: 'COMENTARIO', message: 'Contacto telefónico con la empleada: confirmó el corte del servicio de subte.', createdAt: new Date(resolvedAt.getTime() - 10 * 60000) },
        { incidentId: mInc.id, userId: rrhhUser.id, kind: 'ESTADO', message: 'Marcó como resuelta: Demora por corte del subte informada a las 07:10. Se conversó con la empleada.', fromStatus: 'EN_REVISION', toStatus: 'RESUELTA', createdAt: resolvedAt },
      ],
    });
    await prisma.notification.updateMany({ where: { incidentId: mInc.id }, data: { readAt: resolvedAt } });
  }
  // Controles automáticos de hoy (respondidos) para Lucas y otros
  try {
    const lc = await requestPresenceCheck({ companyId: cid, employeeId: caseEmp.lucas.id, triggeredBy: 'AUTOMATICO', at: now.minus({ minutes: 30 }).toJSDate(), responseMinutes: 10 });
    await respondPresenceCheck({ companyId: cid, checkId: lc.id, simLocation: 'DENTRO', at: now.minus({ minutes: 27 }).toJSDate() });
  } catch {
    /* turno muy reciente */
  }
  log('casos de demostración creados');

  // ── Solicitudes adicionales
  const generic = emps.filter((e) => !caseIds.has(e.id) && !e.userId);
  const reqs: Prisma.LeaveRequestCreateManyInput[] = [
    { companyId: cid, employeeId: generic[3].id, type: 'VACACIONES', startDate: workDate(now.plus({ days: 20 })), endDate: workDate(now.plus({ days: 34 })), reason: 'Vacaciones de verano con la familia', status: 'PENDIENTE', createdAt: now.minus({ days: 1 }).toJSDate() },
    { companyId: cid, employeeId: generic[11].id, type: 'CAMBIO_TURNO', startDate: workDate(now.plus({ days: 4 })), endDate: workDate(now.plus({ days: 4 })), reason: 'Solicito cambiar mi turno tarde por la mañana del mismo día; lo cubre una compañera del sector.', status: 'PENDIENTE', createdAt: now.minus({ hours: 20 }).toJSDate() },
    { companyId: cid, employeeId: caseEmp.diego.id, type: 'CORRECCION_FICHAJE', startDate: casePicks.diego.date, endDate: casePicks.diego.date, reason: `Me olvidé de fichar la salida. Me retiré a las ${casePicks.diego.end.plus({ minutes: 5 }).toFormat('HH:mm')}.`, status: 'PENDIENTE', createdAt: now.minus({ minutes: 35 }).toJSDate() },
    { companyId: cid, employeeId: generic[19].id, type: 'PERMISO', startDate: workDate(now.plus({ days: 2 })), endDate: workDate(now.plus({ days: 2 })), reason: 'Trámite personal por la mañana', status: 'REQUIERE_INFO', reviewerId: rrhhUser.id, reviewComment: 'Indicá el horario aproximado de ausencia para coordinar la cobertura.', reviewedAt: now.minus({ hours: 5 }).toJSDate(), createdAt: now.minus({ days: 1 }).toJSDate() },
    { companyId: cid, employeeId: generic[27].id, type: 'ENFERMEDAD', startDate: workDate(now.minus({ days: 10 })), endDate: workDate(now.minus({ days: 8 })), reason: 'Gripe con certificado médico', status: 'APROBADA', reviewerId: rrhhUser.id, reviewedAt: now.minus({ days: 10 }).toJSDate(), createdAt: now.minus({ days: 10 }).toJSDate() },
    { companyId: cid, employeeId: generic[33].id, type: 'PERMISO', startDate: workDate(now.minus({ days: 6 })), endDate: workDate(now.minus({ days: 6 })), reason: 'Salida anticipada por turno médico', status: 'RECHAZADA', reviewerId: sectors[generic[33].sectorKey].supUserId, reviewComment: 'Ese día no había cobertura disponible en el sector.', reviewedAt: now.minus({ days: 7 }).toJSDate(), createdAt: now.minus({ days: 8 }).toJSDate() },
    { companyId: cid, employeeId: generic[41].id, type: 'LICENCIA', startDate: workDate(now.plus({ days: 10 })), endDate: workDate(now.plus({ days: 12 })), reason: 'Licencia por examen (carrera de Licenciatura en Enfermería)', status: 'PENDIENTE', createdAt: now.minus({ hours: 6 }).toJSDate() },
  ];
  await prisma.leaveRequest.createMany({ data: reqs });

  // ── Recalcular la jornada y ejecutar el motor (ausencias / incompletos)
  const jornada = await prisma.attendance.findMany({ where: jornadaWhere(cid, nowJs, TZ), select: { id: true } });
  for (const a of jornada) await recomputeAttendance(a.id, prisma, nowJs);
  const andreaAtts = await prisma.attendance.findMany({ where: { employeeId: caseEmp.andrea.id } });
  for (const a of andreaAtts) await recomputeAttendance(a.id, prisma, nowJs);
  await runEngine(cid, nowJs);

  // Algunas notificaciones antiguas quedan leídas para que el centro de notificaciones no esté saturado
  await prisma.notification.updateMany({ where: { companyId: cid, createdAt: { lt: now.minus({ hours: 6 }).toJSDate() } }, data: { readAt: nowJs } });

  // Controles automáticos en curso (pendientes) para personal presente
  const present = await prisma.attendance.findMany({
    where: { ...jornadaWhere(cid, nowJs, TZ), status: 'PRESENTE', employee: { user: { is: null }, usesKiosk: false }, employeeId: { notIn: Array.from(caseIds) }, assignment: { startAt: { lt: now.minus({ minutes: 90 }).toJSDate() }, endAt: { gt: now.plus({ minutes: 30 }).toJSDate() } } },
    take: 3,
  });
  for (const [i, p] of present.entries()) {
    await requestPresenceCheck({ companyId: cid, employeeId: p.employeeId, triggeredBy: 'AUTOMATICO', at: now.minus({ minutes: 3 - i }).toJSDate(), responseMinutes: 10 });
  }

  // ── Bitácora inicial
  await prisma.auditLog.createMany({
    data: [
      { companyId: cid, userId: admin.id, action: 'CONFIGURACION', entity: 'Configuración', summary: 'Configuró la retención de fotografías en 90 días', before: { photoRetentionDays: 30 }, after: { photoRetentionDays: 90 }, createdAt: now.minus({ days: 12 }).toJSDate() },
      { companyId: cid, userId: admin.id, action: 'SEDE_MODIFICAR', entity: 'Sede', summary: 'Modificó la geocerca de Sede Central', before: { radiusMeters: 150 }, after: { radiusMeters: 180 }, createdAt: now.minus({ days: 9 }).toJSDate() },
      { companyId: cid, userId: admin.id, action: 'PERMISOS', entity: 'Rol', summary: 'Modificó los permisos del rol Supervisor', before: { quitados: [] }, after: { agregados: ['Ejecutar controles de presencia'] }, createdAt: now.minus({ days: 8 }).toJSDate() },
      { companyId: cid, userId: rrhhUser.id, action: 'TURNO_MODIFICAR', entity: 'Turno', summary: 'Modificó el turno Guardia 24 h', before: { toleranceInMinutes: 10 }, after: { toleranceInMinutes: 5 }, createdAt: now.minus({ days: 6 }).toJSDate() },
      { companyId: cid, userId: rrhhUser.id, action: 'LOGIN', entity: 'Usuario', summary: 'Inicio de sesión de Laura Giménez', createdAt: now.minus({ hours: 2 }).toJSDate() },
    ],
  });

  // ── Segunda empresa (demuestra separación multiempresa: sus datos nunca se ven desde el hospital)
  const other = await prisma.company.create({
    data: {
      name: 'Minera Andina Demo', slug: 'minera-andina-demo', industry: 'Minería', plan: 'Prueba',
      settings: { create: { presenceChecks: DEFAULT_PRESENCE as unknown as Prisma.InputJsonValue, channels: DEFAULT_CHANNELS as unknown as Prisma.InputJsonValue, integrations: DEFAULT_INTEGRATIONS as unknown as Prisma.InputJsonValue } },
    },
  });
  const oRoles: Record<string, string> = {};
  for (const r of DEFAULT_ROLES) oRoles[r.key] = (await prisma.role.create({ data: { companyId: other.id, key: r.key, name: r.name, description: r.description, permissions: r.permissions } })).id;
  const oSite = await prisma.site.create({ data: { companyId: other.id, name: 'Yacimiento Norte', code: 'YAC', address: 'Ruta provincial 40 km 120 (ficticio)', lat: -24.21, lng: -66.32, radiusMeters: 800, wifiSsids: [], beaconIds: [] } });
  const oSector = await prisma.sector.create({ data: { companyId: other.id, name: 'Operaciones', siteId: oSite.id } });
  await prisma.user.create({ data: { companyId: other.id, passwordHash, email: 'admin@minera.demo', name: 'Admin Minera', roleId: oRoles.ADMIN } });
  for (let i = 0; i < 4; i++) {
    const n = randomName();
    await prisma.employee.create({ data: { companyId: other.id, legajo: String(500 + i), dni: dniBase(), firstName: n.first, lastName: n.last, position: 'Operario/a', type: 'TECNICO', sectorId: oSector.id, siteId: oSite.id, hireDate: workDate(now.minus({ years: 2 })) } });
  }

  const incidents = await prisma.attendanceIncident.count({ where: { companyId: cid } });
  log(`listo: ${incidents} incidencias en total`);
  return { companyId: cid, employees: emps.length, assignments: assignments.length, incidents };
}

if (require.main === module) {
  seedDemo()
    .then(() => prisma.$disconnect())
    .catch(async (e) => {
      console.error(e);
      await prisma.$disconnect();
      process.exit(1);
    });
}
