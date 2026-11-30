export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="8" fill="#1d4ed8" />
      <path d="M16 6.5c-4.1 0-7.3 3.2-7.3 7.2 0 5.3 7.3 11.8 7.3 11.8s7.3-6.5 7.3-11.8c0-4-3.2-7.2-7.3-7.2z" fill="#fff" />
      <path d="m12.8 13.6 2.3 2.3 4.2-4.4" fill="none" stroke="#1d4ed8" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Logo({ sub }: { sub?: string }) {
  return (
    <div className="brand">
      <LogoMark />
      <div>
        <div className="brand-name">
          Sodium <span>GeoFicha</span>
        </div>
        {sub && <div className="brand-sub">{sub}</div>}
      </div>
    </div>
  );
}
