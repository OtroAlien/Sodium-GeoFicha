import type { IncidentStatus, IncidentType, Prisma, Severity } from '@prisma/client';
import { prisma } from '../db';
import { notifyForIncident } from './notifications';

export const OPEN_STATUSES: IncidentStatus[] = ['NUEVA', 'PENDIENTE_REVISION', 'EN_REVISION', 'ESPERANDO_EMPLEADO'];
export const CLOSED_STATUSES: IncidentStatus[] = ['JUSTIFICADA', 'APROBADA', 'RECHAZADA', 'RESUELTA', 'CERRADA'];

export function defaultSeverity(type: IncidentType, minutes?: number | null, risk?: number, critical = false): Severity {
  switch (type) {
    case 'AUSENCIA':
      return critical ? 'URGENTE' : 'ALTA';
    case 'TARDANZA':
      return (minutes ?? 0) > 30 ? 'ALTA' : (minutes ?? 0) > 15 ? 'ATENCION' : 'INFORMATIVA';
    case 'GPS_SOSPECHOSO':
    case 'FICHAJE_SOSPECHOSO':
      return (risk ?? 0) >= 70 ? 'URGENTE' : 'ALTA';
    case 'FUERA_DE_GEOCERCA':
    case 'CONTROL_NO_RESPONDIDO':
    case 'DISPOSITIVO_NO_VALIDO':
      return 'ALTA';
    case 'FICHAJE_INCOMPLETO':
    case 'SALIDA_ANTICIPADA':
    case 'ERROR_RECONOCIMIENTO':
    case 'ERROR_UBICACION':
      return 'ATENCION';
    default:
      return 'INFORMATIVA';
  }
}

async function nextNumber(db: Prisma.TransactionClient, companyId: string) {
  const last = await db.attendanceIncident.findFirst({ where: { companyId }, orderBy: { number: 'desc' }, select: { number: true } });
  return (last?.number ?? 0) + 1;
}

export interface OpenIncidentInput {
  companyId: string;
  employeeId: string;
  type: IncidentType;
  title: string;
  description: string;
  occurredAt: Date;
  severity?: Severity;
  status?: IncidentStatus;
  attendanceId?: string | null;
  clockEventId?: string | null;
  presenceCheckId?: string | null;
  expectedValue?: string | null;
  registeredValue?: string | null;
  minutes?: number | null;
  dedupeKey?: string | null;
  isSimulated?: boolean;
  riskScore?: number;
  createdByUserId?: string | null;
  notify?: boolean;
  createdAt?: Date;
  tx?: Prisma.TransactionClient;
}

/** Crea una incidencia (idempotente por dedupeKey), registra su historial y dispara las notificaciones según reglas. */
export async function openIncident(input: OpenIncidentInput) {
  const db = input.tx ?? prisma;
  if (input.dedupeKey) {
    const existing = await db.attendanceIncident.findUnique({
      where: { companyId_dedupeKey: { companyId: input.companyId, dedupeKey: input.dedupeKey } },
    });
    if (existing) return { incident: existing, created: false };
  }
  let critical = false;
  if (input.type === 'AUSENCIA') {
    const emp = await db.employee.findUnique({ where: { id: input.employeeId }, include: { sector: true } });
    critical = !!emp?.sector.phoneRestricted || /guardia|uti|quir/i.test(emp?.sector.name ?? '');
  }
  const severity = input.severity ?? defaultSeverity(input.type, input.minutes, input.riskScore, critical);
  const status =
    input.status ?? (input.type === 'HORAS_EXTRA' || input.type === 'ERROR_RECONOCIMIENTO' ? 'PENDIENTE_REVISION' : 'NUEVA');

  let incident;
  for (let attempt = 0; ; attempt++) {
    try {
      incident = await db.attendanceIncident.create({
        data: {
          number: await nextNumber(db, input.companyId),
          companyId: input.companyId,
          employeeId: input.employeeId,
          attendanceId: input.attendanceId ?? null,
          clockEventId: input.clockEventId ?? null,
          presenceCheckId: input.presenceCheckId ?? null,
          type: input.type,
          severity,
          status,
          title: input.title,
          description: input.description,
          occurredAt: input.occurredAt,
          expectedValue: input.expectedValue ?? null,
          registeredValue: input.registeredValue ?? null,
          minutes: input.minutes ?? null,
          dedupeKey: input.dedupeKey ?? null,
          isSimulated: input.isSimulated ?? false,
          createdAt: input.createdAt,
          activity: {
            create: {
              kind: 'SISTEMA',
              userId: input.createdByUserId ?? null,
              message: input.createdByUserId
                ? 'Incidencia registrada manualmente'
                : input.isSimulated
                  ? 'Incidencia generada por el simulador de demostración'
                  : 'Incidencia detectada automáticamente por el sistema',
              toStatus: status,
              createdAt: input.createdAt,
            },
          },
        },
      });
      break;
    } catch (e: unknown) {
      if (attempt < 3 && (e as { code?: string }).code === 'P2002') continue;
      throw e;
    }
  }
  if (input.notify !== false) {
    await notifyForIncident(incident, { riskScore: input.riskScore, createdAt: input.createdAt, tx: db });
  }
  return { incident, created: true };
}
