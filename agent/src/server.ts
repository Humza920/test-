import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { clock } from './clock.js';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { Config } from './config.js';
import type { Store } from './db.js';
import { localDateString, parseDay } from './queries.js';
import { AGENT_VERSION, SyncError, type Syncer } from './syncer.js';
import type { Tracker } from './tracker.js';
import type { Enforcer } from './enforcer.js';
import { readLocationEvidence } from './location.js';

/**
 * Local agent API (127.0.0.1 only). The dashboard (served by the central server)
 * calls it from the browser for the employee's own live view and to link this
 * laptop after registration.
 */
export function createServer(store: Store, tracker: Tracker, syncer: Syncer, enforcer: Enforcer, cfg: Config) {
  const app = express();
  app.disable('x-powered-by');

  // CORS: only the configured dashboard origins may call the agent from a browser.
  app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    // The portal served by this agent (same origin) is always allowed.
    const sameOrigin = !!origin && ['127.0.0.1', 'localhost'].some((h) => origin.toLowerCase() === `http://${h}:${cfg.port}`);
    if (origin) {
      if (!sameOrigin && !cfg.allowedOrigins.includes(origin.toLowerCase())) {
        res.status(403).json({ error: `Origin ${origin} is not allowed. Add it to WORKLENS_DASHBOARD_ORIGINS.` });
        return;
      }
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      // Chrome Private Network Access: a dashboard on a LAN/public host calling localhost.
      if (req.headers['access-control-request-private-network']) {
        res.setHeader('Access-Control-Allow-Private-Network', 'true');
      }
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Reject non-local Host headers (blocks DNS rebinding) and non-JSON POSTs
  // (forces a CORS preflight, so other websites cannot trigger actions).
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const host = (req.headers.host ?? '').replace(/:\d+$/, '').toLowerCase();
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(host)) {
      res.status(403).json({ error: 'Forbidden host' });
      return;
    }
    if (req.method === 'POST' && !req.is('application/json')) {
      res.status(415).json({ error: 'Content-Type must be application/json' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json({ limit: '8kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, agentVersion: AGENT_VERSION, time: new Date().toISOString() });
  });

  app.get('/api/status', (_req, res) => {
    res.json({
      ...tracker.status(),
      platform: process.platform,
      today: localDateString(clock.date()),
      dailyTargetSeconds: cfg.dailyTargetSeconds,
      sync: syncer.status(),
    });
  });

  // The employee's report is read from the server (system of record) using this
  // laptop's device token, so the browser never needs the token itself.
  for (const kind of ['summary', 'timeline'] as const) {
    app.get(`/api/${kind}`, async (req, res) => {
      const day = parseDay(req.query.date);
      if (!day) {
        res.status(400).json({ error: 'date must be a valid YYYY-MM-DD' });
        return;
      }
      try {
        res.json(await syncer.fetchReport(kind, day.date));
      } catch (err) {
        const status = err instanceof SyncError && err.status === 409 ? 409 : 502;
        res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
      }
    });
  }

  // ---- Attendance: location comes from the OS on this laptop, never from the browser ----

  app.get('/api/attendance', async (req, res) => {
    const day = parseDay(req.query.date);
    if (!day) {
      res.status(400).json({ error: 'date must be a valid YYYY-MM-DD' });
      return;
    }
    try {
      res.json(await syncer.serverCall('GET', `/api/device/attendance?date=${day.date}`));
    } catch (err) {
      const status = err instanceof SyncError && err.status === 409 ? 409 : 502;
      res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  for (const kind of ['check-in', 'check-out'] as const) {
    app.post(`/api/attendance/${kind}`, async (_req, res) => {
      let evidence;
      try {
        evidence = await readLocationEvidence();
      } catch (err) {
        res.status(422).json({ error: err instanceof Error ? err.message : String(err) });
        return;
      }
      try {
        res.json(await syncer.serverCall('POST', `/api/device/attendance/${kind}`, evidence));
      } catch (err) {
        // Server refusals (outside the work place, outside the shift...) are passed through.
        const status = err instanceof SyncError && err.status ? (err.status === 401 ? 409 : err.status) : 502;
        res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
      }
    });
  }

  // ---- Device identity & server link ---------------------------------------

  app.get('/api/local/identity', (_req, res) => {
    res.json({ identity: syncer.deviceIdentity, agentVersion: AGENT_VERSION, sync: syncer.status() });
  });

  app.post('/api/local/link', async (req, res) => {
    const { serverUrl, deviceToken } = (req.body ?? {}) as { serverUrl?: unknown; deviceToken?: unknown };
    if (typeof serverUrl !== 'string' || !/^https?:\/\/[^\s/]+/i.test(serverUrl)) {
      res.status(400).json({ error: 'serverUrl must be an http(s) URL' });
      return;
    }
    if (typeof deviceToken !== 'string' || deviceToken.length < 20 || deviceToken.length > 200) {
      res.status(400).json({ error: 'deviceToken is missing or invalid' });
      return;
    }
    try {
      res.json({ sync: await syncer.connect(serverUrl, deviceToken) });
    } catch (err) {
      const status = err instanceof SyncError && err.status ? 400 : 502;
      res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  /** App limits set by the admin for this laptop, with today's usage. */
  app.get('/api/local/limits', (_req, res) => {
    res.json({ limits: enforcer.status() });
  });

  app.post('/api/local/sync', async (_req, res) => {
    await syncer.syncNow();
    res.json({ sync: syncer.status() });
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // Employee portal served by the agent itself at http://127.0.0.1:<port>.
  // Browsers block pages on a network address from calling 127.0.0.1 (Local
  // Network Access), so the portal must come from the same local origin as the API.
  const webDist = process.env.WORKLENS_WEB_DIST ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');
  if (fs.existsSync(path.join(webDist, 'index.html'))) {
    app.use(
      express.static(webDist, {
        setHeaders: (res, filePath) => {
          res.setHeader('Cache-Control', filePath.endsWith('.html') ? 'no-cache' : 'public, max-age=31536000, immutable');
        },
      }),
    );
    app.get('/{*splat}', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(webDist, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.type('text/plain').send('WorkLens agent is running. Build the portal with "npm run build -w web" to open it here.');
    });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if ((err as { type?: string }).type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Malformed JSON body' });
      return;
    }
    console.error('[api]', err);
    res.status(500).json({ error: 'Internal error' });
  });

  return app;
}
