import { meters } from '../lib/format';

/**
 * Vista esquemática de geocerca: sede, radio autorizado y punto registrado.
 * Intencionalmente simple (sin mapa de calles) para que se lea en un segundo.
 */
export function GeoMap({ site, point, height = 260 }: { site: { name: string; lat: number; lng: number; radiusMeters: number }; point?: { lat?: number | null; lng?: number | null; distance?: number | null; accuracy?: number | null } | null; height?: number }) {
  const W = 560;
  const H = height;
  const mPerDegLat = 111320;
  const mPerDegLng = 111320 * Math.cos((site.lat * Math.PI) / 180);
  const dx = point?.lng != null ? (point.lng - site.lng) * mPerDegLng : 0;
  const dy = point?.lat != null ? (point.lat - site.lat) * mPerDegLat : 0;
  const dist = Math.sqrt(dx * dx + dy * dy);
  const extent = Math.max(site.radiusMeters * 1.7, dist * 1.25, 120);
  const scale = (Math.min(W, H) / 2 - 18) / extent;
  const cx = W / 2 - (dist > site.radiusMeters * 1.7 ? (dx * scale) / 2 : 0);
  const cy = H / 2 + (dist > site.radiusMeters * 1.7 ? (dy * scale) / 2 : 0);
  const px = cx + dx * scale;
  const py = cy - dy * scale;
  const inside = dist <= site.radiusMeters;
  const r = site.radiusMeters * scale;
  return (
    <figure style={{ margin: 0 }}>
      <svg className="geo" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Ubicación respecto de ${site.name}`}>
        <defs>
          <pattern id="grid" width="28" height="28" patternUnits="userSpaceOnUse">
            <path d="M 28 0 L 0 0 0 28" fill="none" stroke="#e2e8f0" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width={W} height={H} fill="url(#grid)" />
        <circle cx={cx} cy={cy} r={r} fill="rgba(29,78,216,0.08)" stroke="#1d4ed8" strokeWidth="1.5" strokeDasharray="5 4" />
        <rect x={cx - 9} y={cy - 9} width="18" height="18" rx="4" fill="#1d4ed8" />
        <path d={`M${cx - 4} ${cy + 4}v-6l4-3 4 3v6z`} fill="#fff" />
        <text x={cx} y={cy + r + 16 > H - 4 ? cy - r - 8 : cy + r + 16} textAnchor="middle" fontSize="12" fill="#1e3a8a" fontWeight="600">
          {site.name} · radio {site.radiusMeters} m
        </text>
        {point?.lat != null && (
          <>
            <line x1={cx} y1={cy} x2={px} y2={py} stroke={inside ? '#15803d' : '#b91c1c'} strokeWidth="1.5" strokeDasharray="4 4" />
            {point.accuracy ? <circle cx={px} cy={py} r={Math.max(4, point.accuracy * scale)} fill={inside ? 'rgba(21,128,61,0.12)' : 'rgba(185,28,28,0.12)'} /> : null}
            <circle cx={px} cy={py} r="7" fill={inside ? '#15803d' : '#b91c1c'} stroke="#fff" strokeWidth="2.5" />
            <rect x={(cx + px) / 2 - 34} y={(cy + py) / 2 - 11} width="68" height="20" rx="10" fill="#fff" stroke="#e2e8f0" />
            <text x={(cx + px) / 2} y={(cy + py) / 2 + 3} textAnchor="middle" fontSize="11.5" fontWeight="600" fill={inside ? '#15803d' : '#b91c1c'}>
              {meters(point.distance ?? Math.round(dist))}
            </text>
          </>
        )}
      </svg>
      <figcaption className="xs muted" style={{ marginTop: 6 }}>
        Vista esquemática de la geocerca. {point?.lat != null ? (inside ? 'El punto registrado está dentro del área autorizada.' : 'El punto registrado está fuera del área autorizada.') : ''}
      </figcaption>
    </figure>
  );
}
