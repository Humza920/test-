import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Optional agent/.env (src/ and dist/ are one level below the agent folder).
const envFile = process.env.WORKLENS_ENV_FILE ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

function num(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

/**
 * Default data directory is %LOCALAPPDATA%\WorkLens on Windows. That keeps the
 * database out of OneDrive/Desktop sync folders, so activity data never leaves
 * the machine by accident.
 */
const defaultDataDir =
  process.platform === 'win32'
    ? path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'), 'WorkLens')
    : path.join(os.homedir(), '.worklens');

const dataDir = process.env.WORKLENS_DATA_DIR ?? defaultDataDir;

export const config = {
  host: '127.0.0.1',
  port: num('WORKLENS_PORT', 4317, 1, 65535),
  /** Foreground/idle sampling interval. */
  pollIntervalMs: num('WORKLENS_POLL_MS', 2500, 1000, 10000),
  /** No keyboard/mouse input for this long => IDLE. */
  idleThresholdSeconds: num('WORKLENS_IDLE_SECONDS', 300, 30, 3600),
  /** Daily working target used for progress. */
  dailyTargetSeconds: Math.round(num('WORKLENS_TARGET_HOURS', 8, 0.5, 24) * 3600),
  /** If two samples are further apart than this, the PC was asleep/suspended. */
  gapThresholdMs: num('WORKLENS_GAP_SECONDS', 30, 10, 600) * 1000,
  /** Keep a sanitized project/workspace name for IDEs (never raw titles). */
  captureContext: process.env.WORKLENS_CAPTURE_CONTEXT !== '0',
  /** How often linked agents push data to the central server. */
  syncIntervalMs: num('WORKLENS_SYNC_SECONDS', 30, 5, 3600) * 1000,
  /** Browser origins of the dashboard that may call this local agent. */
  allowedOrigins: (
    process.env.WORKLENS_DASHBOARD_ORIGINS ??
    'http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173'
  )
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, '').toLowerCase())
    .filter(Boolean),
  dataDir,
  /** Local outbox only: rows are deleted once the server has them. */
  dbFile: path.join(dataDir, 'worklens.db'),
  trackerEnabled: process.platform === 'win32' || process.platform === 'linux',
};

export type Config = typeof config;
