import 'dotenv/config';

function required(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (!v) throw new Error(`Falta la variable de entorno ${name}`);
  return v;
}

const isProd = process.env.NODE_ENV === 'production';

export const config = {
  isProd,
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: required('DATABASE_URL'),
  // En producción el secreto es obligatorio; en local se usa un valor de desarrollo.
  jwtSecret: isProd ? required('JWT_SECRET') : process.env.JWT_SECRET ?? 'dev-only-insecure-secret',
  sessionHours: Number(process.env.SESSION_HOURS ?? 12),
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
  // Motor de demo: genera fichajes "normales" al inicio/fin de cada turno para que la demo se sienta viva.
  demoLive: (process.env.DEMO_LIVE ?? 'true') === 'true',
  // Habilita el simulador y el reinicio de la demo. Desactivar en clientes reales.
  demoTools: (process.env.DEMO_TOOLS ?? 'true') === 'true',
  engineIntervalSeconds: Number(process.env.ENGINE_INTERVAL_SECONDS ?? 60),
  // Almacenamiento privado de evidencias (futuro: S3/R2). En la demo se generan imágenes simuladas.
  evidenceStorage: process.env.EVIDENCE_STORAGE ?? 'demo',
};
