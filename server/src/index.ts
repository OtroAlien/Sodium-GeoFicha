import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';
import { config } from './config';
import { prisma } from './db';
import { errorHandler } from './lib/http';
import { authenticate } from './middleware/auth';
import { authRouter } from './routes/auth';
import { overviewRouter } from './routes/overview';
import { incidentsRouter } from './routes/incidents';
import { employeesRouter } from './routes/employees';
import { scheduleRouter } from './routes/schedule';
import { clockRouter } from './routes/clock';
import { checksRouter } from './routes/checks';
import { sitesRouter } from './routes/sites';
import { requestsRouter } from './routes/requests';
import { notificationsRouter } from './routes/notifications';
import { reportsRouter } from './routes/reports';
import { adminRouter } from './routes/admin';
import { meRouter } from './routes/me';
import { kioskRouter } from './routes/kiosk';
import { demoRouter } from './routes/demo';
import { startEngine } from './services/engine';

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: { 'img-src': ["'self'", 'data:', 'blob:'], 'script-src': ["'self'"] },
    },
    crossOriginEmbedderPolicy: false,
  }),
);
app.use(compression());
if (!config.isProd) app.use(cors({ origin: config.corsOrigin, credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(morgan(config.isProd ? 'combined' : 'dev', { skip: (req) => req.path === '/api/health' }));

// Healthcheck para Railway
app.get('/api/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok', db: 'ok', time: new Date().toISOString() });
  } catch {
    res.status(503).json({ status: 'error', db: 'unreachable' });
  }
});

const api = express.Router();
api.use('/auth', authRouter);
api.use(authenticate);
api.use(overviewRouter);
api.use('/incidents', incidentsRouter);
api.use('/employees', employeesRouter);
api.use(scheduleRouter);
api.use(clockRouter);
api.use('/presence-checks', checksRouter);
api.use('/sites', sitesRouter);
api.use('/requests', requestsRouter);
api.use('/notifications', notificationsRouter);
api.use('/reports', reportsRouter);
api.use(adminRouter);
api.use('/me', meRouter);
api.use('/kiosk', kioskRouter);
api.use('/demo', demoRouter);
app.use('/api', api);
app.use('/api', (_req, res) => res.status(404).json({ error: 'Recurso no encontrado' }));

// Frontend compilado (producción: un único servicio en Railway sirve API + SPA)
const clientDist = path.resolve(__dirname, '../../client/dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist, { index: false, maxAge: '1h' }));
  app.get('*', (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
}

app.use(errorHandler);

/** En un entorno de demo recién creado (base vacía) se cargan los datos de demostración automáticamente. */
async function seedIfEmpty() {
  if (!config.demoTools || process.env.SEED_IF_EMPTY === 'false') return;
  if ((await prisma.company.count()) > 0) return;
  console.log('[api] Base vacía: cargando datos de demostración…');
  const { seedDemo } = await import('./seed/seed');
  await seedDemo({ quiet: true });
}

const server = app.listen(config.port, () => {
  console.log(`[api] Sodium GeoFicha escuchando en :${config.port} (${config.isProd ? 'producción' : 'desarrollo'})`);
});
let engine: NodeJS.Timeout | undefined;
seedIfEmpty()
  .catch((e) => console.error('[api] No se pudieron cargar los datos de demostración', e))
  .finally(() => {
    engine = startEngine();
  });

const shutdown = async () => {
  if (engine) clearInterval(engine);
  server.close();
  await prisma.$disconnect();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
