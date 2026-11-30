import express, { type NextFunction, type Request, type Response } from 'express';
import mongoose from 'mongoose';
import { config, validateConfig } from './config.js';
import { adminRouter } from './routes/admin.js';
import { devicesRouter } from './routes/devices.js';
import { adminAttendanceRouter, deviceAttendanceRouter } from './routes/attendance.js';
import { finalizeAllDevices } from './attendance.js';

validateConfig();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback');

// CORS for the separately hosted frontend (CORS_ORIGINS). Agents call the API
// server-to-server, so they send no Origin header and are unaffected.
app.use((req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;
  if (origin && config.corsOrigins.includes(origin.toLowerCase())) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-admin-key');
    res.setHeader('Access-Control-Max-Age', '600');
  }
  if (req.method === 'OPTIONS') {
    res.status(origin && config.corsOrigins.includes(origin.toLowerCase()) ? 204 : 403).end();
    return;
  }
  next();
});

app.use(express.json({ limit: '2mb' }));
app.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

app.get('/', (_req, res) => {
  res.json({ name: 'WorkLens backend', docs: 'See README.md', health: '/api/health' });
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: mongoose.connection.readyState === 1,
    database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    time: new Date().toISOString(),
  });
});

app.use('/api', devicesRouter);
app.use('/api', deviceAttendanceRouter);
app.use('/api/admin', adminAttendanceRouter);
app.use('/api/admin', adminRouter);

app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if ((err as { type?: string }).type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Malformed JSON body' });
    return;
  }
  console.error('[server]', err);
  res.status(500).json({ error: 'Internal server error' });
});

mongoose.set('strictQuery', true);
try {
  await mongoose.connect(config.mongoUri, { dbName: config.mongoDb, serverSelectionTimeoutMS: 15_000 });
} catch (err) {
  console.error(`[server] could not connect to MongoDB: ${(err as Error).message}`);
  console.error('[server] check MONGODB_URI in server/.env and that your IP is allowed in Atlas > Network Access.');
  process.exit(1);
}
console.log(`[server] connected to MongoDB database "${config.mongoDb}"`);

const server = app.listen(config.port, config.host, () => {
  console.log(`[server] API listening on http://localhost:${config.port}`);
  console.log(`[server] CORS origins: ${config.corsOrigins.join(', ')}`);
});

// Save the result of every finished day (absent days included) so attendance history
// is complete and stays as it was. Shortly after start, then every 30 minutes.
const finalizeRun = () => void finalizeAllDevices().catch((err) => console.error('[attendance] finalize', err));
setTimeout(finalizeRun, 10_000).unref();
setInterval(finalizeRun, 30 * 60_000).unref();

async function shutdown(): Promise<void> {
  server.close();
  await mongoose.disconnect();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
