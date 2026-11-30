import crypto from 'node:crypto';
import { categoryFor } from './apps.js';
import { localDateString } from './queries.js';
import { clock } from './clock.js';
import type { Store } from './db.js';
import type { DeviceIdentity } from './identity.js';
import type { Enforcer, LimitRule } from './enforcer.js';
import type { Tracker } from './tracker.js';

export const AGENT_VERSION = '0.2.0';
const BATCH = 500;

const K = {
  serverUrl: 'link.serverUrl',
  token: 'link.deviceToken',
  serial: 'link.serialNumber',
  employee: 'link.employeeName',
  linkedAt: 'link.linkedAt',
};

export interface LinkInfo {
  linked: boolean;
  serverUrl: string | null;
  serialNumber: string | null;
  employeeName: string | null;
  linkedAt: string | null;
}

export interface SyncStatus extends LinkInfo {
  lastSyncAt: string | null;
  lastAttemptAt: string | null;
  lastError: string | null;
  pending: number;
  syncing: boolean;
}

export class SyncError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

/**
 * Pushes locally recorded segments/events to the central server. The local
 * SQLite database doubles as an outbox: each segment carries a revision number,
 * so updates to the open segment and offline periods are delivered once the
 * server is reachable again. Upserts on the server make retries harmless.
 */
export class Syncer {
  private timer: NodeJS.Timeout | null = null;
  private syncing = false;
  private lastSyncAt: Date | null = null;
  private lastAttemptAt: Date | null = null;
  private lastError: string | null = null;
  private failures = 0;

  constructor(
    private readonly store: Store,
    private readonly tracker: Tracker,
    private readonly identity: () => DeviceIdentity | null,
    private readonly intervalMs: number,
    private readonly enforcer: Enforcer,
  ) {}

  link(): LinkInfo {
    const token = this.store.getSetting(K.token);
    return {
      linked: !!token,
      serverUrl: this.store.getSetting(K.serverUrl) ?? null,
      serialNumber: this.store.getSetting(K.serial) ?? null,
      employeeName: this.store.getSetting(K.employee) ?? null,
      linkedAt: this.store.getSetting(K.linkedAt) ?? null,
    };
  }

  status(): SyncStatus {
    return {
      ...this.link(),
      lastSyncAt: this.lastSyncAt?.toISOString() ?? null,
      lastAttemptAt: this.lastAttemptAt?.toISOString() ?? null,
      lastError: this.lastError,
      pending: this.store.pendingCount(),
      syncing: this.syncing,
    };
  }

  /** Verifies the token with the server, then stores the link and starts syncing. */
  async connect(serverUrl: string, deviceToken: string): Promise<SyncStatus> {
    const url = serverUrl.replace(/\/+$/, '');
    const me = await this.request<{ device: { serialNumber: string; employeeName: string } }>(url, deviceToken, 'GET', '/api/device/me');
    const wasLinked = this.link().linked;
    this.store.setSetting(K.serverUrl, url);
    this.store.setSetting(K.token, deviceToken);
    this.store.setSetting(K.serial, me.device.serialNumber);
    this.store.setSetting(K.employee, me.device.employeeName);
    this.store.setSetting(K.linkedAt, new Date().toISOString());
    if (!wasLinked) this.store.clearBuffer(); // nothing recorded before registration is uploaded
    this.lastError = null;
    this.failures = 0;
    console.log(`[sync] linked to ${url} as ${me.device.serialNumber} (${me.device.employeeName})`);
    void this.syncNow();
    return this.status();
  }

  disconnect(): SyncStatus {
    for (const key of Object.values(K)) this.store.deleteSetting(key);
    this.enforcer.clearPolicy();
    this.store.clearBuffer();
    this.lastError = null;
    console.log('[sync] unlinked from server');
    return this.status();
  }

  start(): void {
    const loop = () => {
      void this.syncNow().finally(() => {
        // Exponential backoff while the server is unreachable, capped at 5 minutes.
        const delay = this.failures > 0 ? Math.min(300_000, this.intervalMs * 2 ** Math.min(this.failures, 4)) : this.intervalMs;
        this.timer = setTimeout(loop, delay);
        this.timer.unref?.();
      });
    };
    this.timer = setTimeout(loop, 3000);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  async syncNow(): Promise<void> {
    const link = this.link();
    const token = this.store.getSetting(K.token);
    if (!link.linked || !link.serverUrl || !token) {
      // Not registered: nothing may accumulate on the laptop.
      if (this.store.pendingCount() > 0) this.store.clearBuffer();
      return;
    }
    if (this.syncing) return;
    const install = this.installId();
    this.syncing = true;
    this.lastAttemptAt = new Date();
    try {
      // Drain the outbox in batches; always send at least one request as a heartbeat.
      for (let round = 0; round < 20; round++) {
        const segments = this.store.unsyncedSegments(BATCH);
        const events = this.store.unsyncedEvents(BATCH);
        const usage = this.store.unsyncedUsage();
        const live = this.tracker.status();
        const sentAt = Date.now();
        const result = await this.request<{ policy?: { rules: LimitRule[] }; serverTime?: string }>(link.serverUrl, token, 'POST', '/api/ingest', {
          agentVersion: AGENT_VERSION,
          clientTime: new Date(sentAt).toISOString(),
          status: {
            state: live.state,
            appName: live.currentApp?.appName ?? null,
            processName: live.currentApp?.processName ?? null,
            since: live.segmentStartedAt,
          },
          segments: segments.map((s) => ({
            clientId: `${install}:${s.id}`,
            appName: s.app_name,
            processName: s.process_name,
            category: categoryFor(s.process_name),
            context: s.context,
            state: s.state,
            startTime: s.start_time,
            endTime: s.end_time,
            durationSeconds: s.duration_seconds,
            open: s.is_open === 1,
          })),
          events: events.map((e) => ({ clientId: `${install}:${e.id}`, type: e.type, time: e.time, detail: e.detail })),
          ruleUsage: usage
            .filter((u) => /^[a-f0-9]{24}$/i.test(u.rule_id))
            .map((u) => ({
              ruleId: u.rule_id,
              date: u.date,
              seconds: Math.round(u.seconds),
              blockCount: u.block_count,
              lastBlockedAt: u.last_blocked_at,
            })),
        });
        if (result.serverTime) clock.learn(Date.parse(result.serverTime), sentAt, Date.now());
        if (result.policy) this.enforcer.setPolicy(result.policy.rules);
        this.store.markUsageSynced(usage);
        this.store.markSegmentsSynced(segments.map((s) => ({ id: s.id, rev: s.rev })));
        this.store.markEventsSynced(events.map((e) => e.id));
        if (segments.length < BATCH && events.length < BATCH) break;
      }
      this.store.purgeSynced(localDateString());
      this.lastSyncAt = new Date();
      this.lastError = null;
      this.failures = 0;
    } catch (err) {
      // Token revoked: the admin released or deleted this device. Unlink so the
      // laptop can be registered again (tracking stops until then).
      if (err instanceof SyncError && err.status === 401) {
        console.warn('[sync] device token was revoked by an administrator; unlinking');
        this.disconnect();
        this.lastError = 'This laptop was removed by an administrator. Register it again.';
        return;
      }
      this.failures += 1;
      this.lastError = err instanceof Error ? err.message : String(err);
      if (this.failures === 1 || this.failures % 10 === 0) console.warn(`[sync] ${this.lastError}`);
    } finally {
      this.syncing = false;
    }
  }

  /**
   * Random id of this agent install. Server-side keys are "<install>:<local row id>",
   * so a reinstalled agent (whose local ids restart at 1) can never overwrite old records.
   */
  private installId(): string {
    let id = this.store.getSetting('agent.installId');
    if (!id) {
      id = crypto.randomBytes(6).toString('hex');
      this.store.setSetting('agent.installId', id);
    }
    return id;
  }

  /** Authenticated call to the server on behalf of the employee (attendance etc.). */
  async serverCall<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const link = this.link();
    const token = this.store.getSetting(K.token);
    if (!link.linked || !link.serverUrl || !token) throw new SyncError('This laptop is not registered yet.', 409);
    return this.request<T>(link.serverUrl, token, method, path, body);
  }

  /** Employee report read from the server (system of record) with this device's token. */
  async fetchReport<T>(kind: 'summary' | 'timeline', date: string): Promise<T> {
    const link = this.link();
    const token = this.store.getSetting(K.token);
    if (!link.linked || !link.serverUrl || !token) {
      throw new SyncError('This laptop is not registered yet.', 409);
    }
    // Push anything still buffered first so the report is up to date (bounded wait).
    if (this.store.pendingCount() > 0) await Promise.race([this.syncNow(), new Promise((r) => setTimeout(r, 3000))]);
    return this.request<T>(link.serverUrl, token, 'GET', `/api/device/${kind}?date=${encodeURIComponent(date)}`);
  }

  private async request<T>(serverUrl: string, token: string, method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(serverUrl + path, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      throw new SyncError(`Cannot reach the WorkLens server (${serverUrl}). It may be restarting or this laptop is on a different network. Your data is kept on this laptop and will be sent automatically when the server is back.`);
    }
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) throw new SyncError(data.error ?? `Server responded ${res.status}`, res.status);
    return data as T;
  }

  /** Called by identity-aware routes (kept here so the local API has one dependency). */
  get deviceIdentity(): DeviceIdentity | null {
    return this.identity();
  }
}
