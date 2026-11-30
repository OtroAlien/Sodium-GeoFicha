import type { AttendanceIncident, NotificationChannel, Prisma, Severity } from '@prisma/client';
import { prisma } from '../db';
import { getSettings, type ChannelsConfig } from './settings';

const channelLabel: Record<NotificationChannel, string> = {
  INTERNA: 'interna',
  PUSH: 'push',
  EMAIL: 'email',
  WHATSAPP: 'WhatsApp',
};

/** Adaptadores de canal. Solo INTERNA es real en la demo; el resto se SIMULA y se informa como tal. */
function deliveryFor(channel: NotificationChannel, cfg: ChannelsConfig) {
  const c = cfg[channel];
  if (channel === 'INTERNA') return { status: 'ENTREGADA' as const, detail: 'Centro de notificaciones' };
  if (!c?.enabled) return { status: 'NO_CONFIGURADA' as const, detail: 'Canal desactivado en la configuración' };
  if (!c.configured)
    return {
      status: 'SIMULADA' as const,
      detail: `Simulación de demo: no hay proveedor de ${channelLabel[channel]} configurado. No se envió ningún mensaje real.`,
    };
  // Punto de extensión: aquí se invocaría al proveedor real (FCM/APNs, SMTP/SES, WhatsApp Business API).
  return { status: 'SIMULADA' as const, detail: `Proveedor ${c.provider ?? ''} pendiente de integración` };
}

export async function notifyUsers(params: {
  companyId: string;
  userIds: string[];
  incidentId?: string | null;
  employeeId?: string | null;
  type: string;
  priority: Severity;
  title: string;
  message: string;
  channels: NotificationChannel[];
  createdAt?: Date;
  readAt?: Date | null;
  tx?: Prisma.TransactionClient;
}) {
  const db = params.tx ?? prisma;
  const settings = await getSettings(params.companyId);
  const channels = Array.from(new Set<NotificationChannel>(['INTERNA', ...params.channels]));
  for (const userId of Array.from(new Set(params.userIds))) {
    await db.notification.create({
      data: {
        companyId: params.companyId,
        userId,
        incidentId: params.incidentId ?? null,
        employeeId: params.employeeId ?? null,
        type: params.type,
        priority: params.priority,
        title: params.title,
        message: params.message,
        createdAt: params.createdAt,
        readAt: params.readAt ?? null,
        deliveries: { create: channels.map((ch) => ({ channel: ch, ...deliveryFor(ch, settings.channelCfg) })) },
      },
    });
  }
  return channels;
}

/**
 * Aplica las reglas configuradas de notificación a una incidencia.
 * Evita duplicados: un mismo usuario recibe una sola notificación por incidencia.
 */
export async function notifyForIncident(
  incident: AttendanceIncident,
  opts: { riskScore?: number; createdAt?: Date; readAt?: Date | null; tx?: Prisma.TransactionClient } = {},
) {
  const db = opts.tx ?? prisma;
  const rules = await db.notificationRule.findMany({
    where: { companyId: incident.companyId, incidentType: incident.type, active: true },
  });
  const matching = rules.filter(
    (r) =>
      (r.minMinutes == null || (incident.minutes ?? 0) >= r.minMinutes) &&
      (r.minRiskScore == null || (opts.riskScore ?? 0) >= r.minRiskScore),
  );
  if (matching.length === 0) return [];

  const employee = await db.employee.findUniqueOrThrow({
    where: { id: incident.employeeId },
    include: { sector: { include: { supervisorUser: true } } },
  });

  const roles = new Set(matching.flatMap((r) => r.notifyRoles));
  const channels = Array.from(new Set(matching.flatMap((r) => r.channels)));
  const recipients: { id: string; name: string; role: string }[] = [];

  if (roles.has('SUPERVISOR') && employee.sector.supervisorUser) {
    recipients.push({ id: employee.sector.supervisorUser.id, name: employee.sector.supervisorUser.name, role: 'Supervisor' });
  }
  for (const key of ['RRHH', 'ADMIN'] as const) {
    if (!roles.has(key)) continue;
    const users = await db.user.findMany({ where: { companyId: incident.companyId, active: true, role: { key } } });
    users.forEach((u) => recipients.push({ id: u.id, name: u.name, role: key === 'RRHH' ? 'RRHH' : 'Administración' }));
  }
  const unique = recipients.filter((r, i, a) => a.findIndex((x) => x.id === r.id) === i);
  if (unique.length === 0) return [];

  const sentChannels = await notifyUsers({
    companyId: incident.companyId,
    userIds: unique.map((r) => r.id),
    incidentId: incident.id,
    employeeId: incident.employeeId,
    type: incident.type,
    priority: incident.severity,
    title: incident.title,
    message: `${employee.firstName} ${employee.lastName} — ${employee.sector.name}. ${incident.description}`,
    channels,
    createdAt: opts.createdAt,
    readAt: opts.readAt,
    tx: db,
  });

  const settings = await getSettings(incident.companyId);
  const chText = sentChannels
    .map((c) => (c === 'INTERNA' ? 'interna' : `${channelLabel[c]}${settings.channelCfg[c]?.configured ? '' : ' (simulado)'}`))
    .join(', ');
  await db.incidentActivity.create({
    data: {
      incidentId: incident.id,
      kind: 'NOTIFICACION',
      message: `Notificado a ${unique.map((r) => `${r.name} (${r.role})`).join(', ')} · Canales: ${chText}`,
      createdAt: opts.createdAt,
    },
  });
  return unique;
}
