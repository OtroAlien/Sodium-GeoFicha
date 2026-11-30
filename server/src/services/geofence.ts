import type { GeofenceStatus, Site } from '@prisma/client';
import { distanceMeters, offsetCoords } from '../lib/geo';

export interface GeoReading {
  lat: number;
  lng: number;
  accuracy: number;
}

/** Evalúa una lectura contra las sedes autorizadas del empleado. */
export function evaluateGeofence(reading: GeoReading | null, sites: Site[], minAccuracy: number) {
  if (!reading || sites.length === 0) {
    return { status: 'NO_DISPONIBLE' as GeofenceStatus, site: sites[0] ?? null, distance: null as number | null };
  }
  const ranked = sites
    .map((s) => ({ site: s, distance: distanceMeters(reading.lat, reading.lng, s.lat, s.lng) }))
    .sort((a, b) => a.distance - b.distance);
  const best = ranked[0];
  let status: GeofenceStatus;
  if (best.distance <= best.site.radiusMeters) status = 'DENTRO';
  else if (reading.accuracy > minAccuracy && best.distance <= best.site.radiusMeters + reading.accuracy) status = 'IMPRECISA';
  else status = 'FUERA';
  return { status, site: best.site, distance: best.distance };
}

export type SimLocation = 'DENTRO' | 'FUERA' | 'IMPRECISA' | 'SIN_UBICACION' | 'GPS_FALSO';

/** Genera una lectura GPS simulada (solo simulador / demo). */
export function simulatedReading(site: Site, mode: SimLocation): GeoReading | null {
  const bearing = Math.random() * 360;
  switch (mode) {
    case 'DENTRO': {
      const p = offsetCoords(site.lat, site.lng, site.radiusMeters * (0.15 + Math.random() * 0.5), bearing);
      return { ...p, accuracy: 8 + Math.round(Math.random() * 12) };
    }
    case 'FUERA': {
      const p = offsetCoords(site.lat, site.lng, 1400 + Math.round(Math.random() * 1600), bearing);
      return { ...p, accuracy: 12 + Math.round(Math.random() * 10) };
    }
    case 'IMPRECISA': {
      const p = offsetCoords(site.lat, site.lng, site.radiusMeters * 1.3, bearing);
      return { ...p, accuracy: 160 + Math.round(Math.random() * 60) };
    }
    case 'GPS_FALSO':
      // Coordenada exacta del centro de la sede con precisión "perfecta": patrón típico de ubicación simulada.
      return { lat: site.lat, lng: site.lng, accuracy: 1 };
    default:
      return null;
  }
}
