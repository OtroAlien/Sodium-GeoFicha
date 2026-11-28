import type { EvidenceKind, Prisma } from '@prisma/client';
import { prisma } from '../db';
import { addDays } from '../lib/time';

/**
 * Almacenamiento privado de evidencias.
 * Las evidencias nunca se exponen con URL pública: se sirven solo vía /api/evidence/:id
 * con sesión, permisos y registro de acceso. En la demo se generan imágenes simuladas.
 */
export async function createEvidence(
  params: { companyId: string; employeeId: string; kind: EvidenceKind; retentionDays: number; at?: Date },
  tx: Prisma.TransactionClient = prisma,
) {
  const at = params.at ?? new Date();
  const ev = await tx.evidence.create({
    data: {
      companyId: params.companyId,
      employeeId: params.employeeId,
      kind: params.kind,
      storageKey: `demo/${params.companyId}/${params.kind.toLowerCase()}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      isPlaceholder: true,
      createdAt: at,
      expiresAt: addDays(at, params.retentionDays),
    },
  });
  return ev;
}

export function placeholderSvg(name: string, color: string, label: string, flagged = false) {
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');
  const border = flagged ? '#dc2626' : '#cbd5e1';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="400" viewBox="0 0 320 400">
  <rect width="320" height="400" rx="16" fill="#f1f5f9" stroke="${border}" stroke-width="4"/>
  <circle cx="160" cy="150" r="70" fill="${color}" opacity="0.9"/>
  <text x="160" y="172" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="60" font-weight="600" fill="#fff">${initials}</text>
  <path d="M60 330c10-60 55-95 100-95s90 35 100 95" fill="${color}" opacity="0.35"/>
  <rect x="16" y="352" width="288" height="32" rx="8" fill="#0f172a" opacity="0.85"/>
  <text x="160" y="373" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="13" fill="#fff">${label}</text>
</svg>`;
}
