import type { CompanySettings } from '@prisma/client';
import { prisma } from '../db';

export interface PresenceCheckConfig {
  enabled: boolean;
  perShift: number;
  responseMinutes: number;
  retries: number;
  randomWindow: { fromMinutesAfterStart: number; untilMinutesBeforeEnd: number };
  sectorIds: string[]; // vacío = todos
  shiftTypes: string[]; // vacío = todos
  mode: 'SELFIE_Y_UBICACION' | 'SOLO_UBICACION' | 'CONFIRMACION';
}

export interface ChannelConfig {
  enabled: boolean;
  configured: boolean; // hay un proveedor real configurado
  provider?: string | null;
}

export type ChannelsConfig = Record<'INTERNA' | 'PUSH' | 'EMAIL' | 'WHATSAPP', ChannelConfig>;

export const DEFAULT_PRESENCE: PresenceCheckConfig = {
  enabled: true,
  perShift: 2,
  responseMinutes: 10,
  retries: 1,
  randomWindow: { fromMinutesAfterStart: 60, untilMinutesBeforeEnd: 60 },
  sectorIds: [],
  shiftTypes: [],
  mode: 'SELFIE_Y_UBICACION',
};

export const DEFAULT_CHANNELS: ChannelsConfig = {
  INTERNA: { enabled: true, configured: true, provider: 'Sodium GeoFicha' },
  PUSH: { enabled: true, configured: false, provider: null },
  EMAIL: { enabled: true, configured: false, provider: null },
  WHATSAPP: { enabled: false, configured: false, provider: null },
};

export const DEFAULT_INTEGRATIONS = {
  biometria: { provider: 'SIMULADO', future: 'Amazon Rekognition Face Liveness', status: 'SIMULADO' },
  almacenamiento: { provider: 'SIMULADO', future: 'Bucket privado (S3 / Cloudflare R2)', status: 'SIMULADO' },
  nomina: { provider: 'EXPORTACION', future: 'Exportación Excel/CSV para el sistema de sueldos', status: 'ACTIVO' },
  integridadDispositivo: { provider: 'SIMULADO', future: 'Play Integrity API / App Attest', status: 'SIMULADO' },
  api: { provider: 'REST', future: 'API pública con tokens por empresa', status: 'PREPARADO' },
};

export async function getSettings(companyId: string): Promise<CompanySettings & {
  presence: PresenceCheckConfig;
  channelCfg: ChannelsConfig;
}> {
  const s = await prisma.companySettings.findUniqueOrThrow({ where: { companyId } });
  return {
    ...s,
    presence: { ...DEFAULT_PRESENCE, ...((s.presenceChecks as object) ?? {}) } as PresenceCheckConfig,
    channelCfg: { ...DEFAULT_CHANNELS, ...((s.channels as object) ?? {}) } as ChannelsConfig,
  };
}
