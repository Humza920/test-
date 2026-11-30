import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The backend's own .env lives in server/.env (src/ and dist/ are one level below).
const here = path.dirname(fileURLToPath(import.meta.url));
for (const candidate of [path.resolve(here, '../.env'), path.resolve(process.cwd(), '.env')]) {
  if (fs.existsSync(candidate)) {
    process.loadEnvFile(candidate);
    break;
  }
}

const DEFAULT_ADMIN_KEY = 'change-me-admin-key';

export const config = {
  mongoUri: process.env.MONGODB_URI?.trim() ?? '',
  mongoDb: process.env.MONGODB_DB?.trim() || 'worklens',
  port: Number(process.env.PORT) || 4000,
  host: process.env.HOST?.trim() || '0.0.0.0',
  adminApiKey: process.env.ADMIN_API_KEY?.trim() ?? '',
  /** A device counts as online when it synced within this window. */
  onlineWindowMs: 2 * 60_000,
  dailyTargetSeconds: Math.round((Number(process.env.DAILY_TARGET_HOURS) || 8) * 3600),
  /** Browser origins of the separately hosted frontend. */
  corsOrigins: (process.env.CORS_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173,http://127.0.0.1:4317,http://localhost:4317')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, '').toLowerCase())
    .filter(Boolean),
};

export function validateConfig(): void {
  if (!config.mongoUri) {
    console.error('[server] MONGODB_URI is empty. Copy .env.example to .env and add your MongoDB connection string.');
    process.exit(1);
  }
  if (!config.adminApiKey) {
    console.error('[server] ADMIN_API_KEY is empty. Set it in .env.');
    process.exit(1);
  }
  if (config.adminApiKey === DEFAULT_ADMIN_KEY) {
    console.warn('[server] WARNING: ADMIN_API_KEY is still the default "change-me-admin-key". Change it in .env.');
  }
}
