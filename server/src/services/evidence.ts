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

/** Certificado simulado (la demo no guarda documentos reales). */
export function placeholderDocumentSvg(name: string, reason: string, issued: string) {
  const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const lines = esc(reason).match(/.{1,46}(\s|$)/g)?.slice(0, 4) ?? [];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="560" viewBox="0 0 420 560">
  <rect width="420" height="560" rx="10" fill="#ffffff" stroke="#cbd5e1" stroke-width="3"/>
  <rect x="0" y="0" width="420" height="70" rx="10" fill="#e0ecff"/>
  <text x="30" y="44" font-family="Inter,Arial,sans-serif" font-size="20" font-weight="700" fill="#1e3a8a">Certificado médico</text>
  <text x="30" y="110" font-family="Inter,Arial,sans-serif" font-size="14" fill="#475569">Paciente</text>
  <text x="30" y="134" font-family="Inter,Arial,sans-serif" font-size="18" font-weight="600" fill="#0f172a">${esc(name)}</text>
  <text x="30" y="176" font-family="Inter,Arial,sans-serif" font-size="14" fill="#475569">Fecha de emisión</text>
  <text x="30" y="200" font-family="Inter,Arial,sans-serif" font-size="16" fill="#0f172a">${esc(issued)}</text>
  <text x="30" y="242" font-family="Inter,Arial,sans-serif" font-size="14" fill="#475569">Indicación</text>
  ${lines.map((l, i) => `<text x="30" y="${268 + i * 24}" font-family="Inter,Arial,sans-serif" font-size="15" fill="#0f172a">${l.trim()}</text>`).join('')}
  <line x1="230" y1="440" x2="390" y2="440" stroke="#94a3b8"/>
  <text x="310" y="460" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="12" fill="#64748b">Firma y sello</text>
  <rect x="16" y="500" width="388" height="40" rx="8" fill="#0f172a" opacity="0.85"/>
  <text x="210" y="526" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="14" fill="#fff">SIMULACIÓN · documento de demostración</text>
</svg>`;
}
