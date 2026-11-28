import { Prisma } from '@prisma/client';
import { prisma } from '../db';

const FROM = 'áàäâãéèëêíìïîóòöôõúùüûñç';
const TO = 'aaaaaeeeeiiiiooooouuuunc';

/** Minúsculas y sin acentos, igual que la normalización que hace la base. */
export function normalize(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
}

/**
 * Ids de empleados que coinciden con una búsqueda libre.
 * Ignora mayúsculas y acentos ("lopez" encuentra a "López") y separa por palabras:
 * "maria lopez" exige que ambas aparezcan en nombre, apellido, legajo, DNI o cargo.
 */
export async function employeeIdsMatching(companyId: string, q: string): Promise<string[]> {
  const words = normalize(q).split(/\s+/).filter(Boolean).slice(0, 6);
  if (!words.length) return [];
  const hay = Prisma.sql`translate(lower("firstName" || ' ' || "lastName" || ' ' || "legajo" || ' ' || "dni" || ' ' || "position"), ${FROM}, ${TO})`;
  const conds = words.map((w) => Prisma.sql`${hay} LIKE ${'%' + w.replace(/[%_\\]/g, (c) => '\\' + c) + '%'}`);
  const rows = await prisma.$queryRaw<{ id: string }[]>`SELECT id FROM "Employee" WHERE "companyId" = ${companyId} AND ${Prisma.join(conds, ' AND ')}`;
  return rows.map((r) => r.id);
}
