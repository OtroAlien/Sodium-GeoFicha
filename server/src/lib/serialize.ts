import type { Employee, Sector, Site } from '@prisma/client';

export const empName = (e: { firstName: string; lastName: string }) => `${e.firstName} ${e.lastName}`;

export function empSummary(e: Employee & { sector?: Sector | null; site?: Site | null }) {
  return {
    id: e.id,
    name: empName(e),
    firstName: e.firstName,
    lastName: e.lastName,
    legajo: e.legajo,
    position: e.position,
    type: e.type,
    status: e.status,
    avatarColor: e.avatarColor,
    sectorId: e.sectorId,
    sectorName: e.sector?.name ?? null,
    siteId: e.siteId,
    siteName: e.site?.name ?? null,
  };
}

export const empInclude = { sector: true, site: true } as const;
