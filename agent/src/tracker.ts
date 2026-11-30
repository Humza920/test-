import { clock } from './clock.js';
import { resolveApp, toExecutableName, type AppCategory } from './apps.js';
import type { Config } from './config.js';
import type { SegmentState, Store } from './db.js';
import type { ProbeSample, WindowsProbe } from './probe.js';
import { sanitizeContext } from './sanitize.js';

export type LiveState = 'UNREGISTERED' | 'STARTING' | 'ACTIVE' | 'IDLE' | 'LOCKED' | 'PAUSED' | 'UNSUPPORTED' | 'ERROR';

interface Observation {
  appName: string;
  processName: string;
  category: AppCategory;
  context: string | null;
  state: SegmentState;
  locked: boolean;
}

interface OpenSegment extends Observation {
  id: number;
  key: string;
  start: Date;
  end: Date;
}

export interface TrackerStatus {
  tracking: boolean;
  paused: boolean;
  state: LiveState;
  currentApp: { appName: string; processName: string; category: AppCategory; context: string | null } | null;
  segmentStartedAt: string | null;
  segmentSeconds: number;
  idleSeconds: number;
  idleThresholdSeconds: number;
  pollIntervalMs: number;
  agentStartedAt: string;
  lastSampleAt: string | null;
  lastError: string | null;
}

const PAUSED_KEY = 'tracking.paused';
const LAST_BOOT_KEY = 'system.lastBootAt';

function keyOf(o: Observation): string {
  return [o.state, o.processName, o.appName, o.context ?? '', o.locked ? 'L' : ''].join('|');
}

export class Tracker {
  private timer: NodeJS.Timeout | null = null;
  private current: OpenSegment | null = null;
  private lastTickAt: number | null = null;
  private lastIdleMs = 0;
  private wasLocked = false;
  private ticking = false;
  private paused: boolean;
  private state: LiveState;
  private lastSampleAt: Date | null = null;
  private lastError: string | null = null;
  private readonly agentStartedAt = clock.date();

  constructor(
    private readonly store: Store,
    private readonly cfg: Config,
    private readonly probe: WindowsProbe | null,
  ) {
    // Employees cannot pause tracking. Clear any pause left by an older version.
    this.paused = false;
    store.deleteSetting(PAUSED_KEY);
    this.state = !probe ? 'UNSUPPORTED' : this.paused ? 'PAUSED' : 'STARTING';
  }

  start(): void {
    const recovered = this.store.recoverAfterUncleanExit();
    if (recovered > 0) console.log(`[tracker] closed ${recovered} segment(s) left open by a previous run`);
    this.store.logEvent('AGENT_START', this.agentStartedAt, this.paused ? 'paused' : undefined);
    if (!this.probe) return;
    const loop = () => {
      void this.tick().finally(() => {
        this.timer = setTimeout(loop, this.cfg.pollIntervalMs);
        this.timer.unref?.();
      });
    };
    loop();
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.closeCurrent(new Date(this.lastTickAt ?? clock.now()));
    this.store.logEvent('AGENT_STOP');
    this.probe?.stop();
  }

  isPaused(): boolean {
    return this.paused;
  }

  setPaused(paused: boolean): TrackerStatus {
    if (paused === this.paused) return this.status();
    const now = clock.date();
    this.paused = paused;
    this.store.setSetting(PAUSED_KEY, paused ? '1' : '0');
    if (paused) {
      this.closeCurrent(now);
      this.store.logEvent('PAUSE', now);
      this.state = 'PAUSED';
    } else {
      this.store.logEvent('RESUME', now);
      this.lastTickAt = null; // a pause is not a sleep gap
      this.state = this.probe ? 'STARTING' : 'UNSUPPORTED';
      void this.tick();
    }
    return this.status();
  }

  status(): TrackerStatus {
    const now = clock.now();
    const seg = this.current;
    return {
      tracking: !!this.probe && !this.paused,
      paused: this.paused,
      state: this.state,
      currentApp: seg
        ? { appName: seg.appName, processName: seg.processName, category: seg.category, context: seg.context }
        : null,
      segmentStartedAt: seg ? seg.start.toISOString() : null,
      segmentSeconds: seg ? Math.max(0, Math.round((now - seg.start.getTime()) / 1000)) : 0,
      idleSeconds: Math.round(this.lastIdleMs / 1000),
      idleThresholdSeconds: this.cfg.idleThresholdSeconds,
      pollIntervalMs: this.cfg.pollIntervalMs,
      agentStartedAt: this.agentStartedAt.toISOString(),
      lastSampleAt: this.lastSampleAt?.toISOString() ?? null,
      lastError: this.lastError,
    };
  }

  private observe(sample: ProbeSample): Observation {
    if (sample.locked || /^lockapp$/i.test(sample.process)) {
      return {
        appName: 'Screen Locked',
        processName: 'LockApp.exe',
        category: 'system',
        context: null,
        state: 'IDLE',
        locked: true,
      };
    }
    const app = resolveApp(sample.process, sample.description);
    const idle = sample.idleMs >= this.cfg.idleThresholdSeconds * 1000;
    return {
      appName: app.name,
      processName: toExecutableName(sample.process),
      category: app.category,
      context: this.cfg.captureContext ? sanitizeContext(sample.process, sample.title) : null,
      state: idle ? 'IDLE' : 'ACTIVE',
      locked: false,
    };
  }

  /** Optional hook (app limits). Receives every sample, also while recording is paused. */
  onSample: ((sample: ProbeSample, nowMs: number) => Promise<void>) | null = null;
  /** Recording only happens while this returns true (i.e. the laptop is registered). */
  shouldRecord: () => boolean = () => true;
  /** When true, samples keep flowing to `onSample` during a pause (admin limits stay enforced). */
  enforceWhilePaused: () => boolean = () => false;

  private async tick(): Promise<void> {
    if (!this.probe || this.ticking) return;
    if (this.paused && !this.enforceWhilePaused()) return;
    this.ticking = true;
    try {
      const sample = await this.probe.sample();
      if (this.onSample) await this.onSample(sample, clock.now()).catch((err) => console.error('[limits]', err));
      if (this.paused) return; // paused: limits enforced above, nothing recorded
      if (!this.shouldRecord()) {
        // Not registered: track nothing, keep nothing.
        this.current = null;
        this.lastTickAt = null;
        this.state = 'UNREGISTERED';
        this.lastIdleMs = sample.idleMs;
        return;
      }
      const nowMs = clock.now();
      const now = new Date(nowMs);
      this.lastSampleAt = now;
      this.lastError = null;
      this.lastIdleMs = sample.idleMs;
      this.recordBoot(sample.uptimeMs, nowMs);

      // Sleep / hibernate / suspended-process gap: end the open segment at the last
      // sample we actually observed, so asleep time is never counted.
      if (this.lastTickAt !== null && nowMs - this.lastTickAt > this.cfg.gapThresholdMs) {
        const gapStart = new Date(this.lastTickAt);
        this.closeCurrent(gapStart);
        const minutes = Math.round((nowMs - this.lastTickAt) / 60000);
        this.store.logEvent('SLEEP', gapStart, `gap ${minutes}m`);
        this.store.logEvent('WAKE', now);
      }
      this.lastTickAt = nowMs;

      const obs = this.observe(sample);
      if (obs.locked !== this.wasLocked) {
        this.store.logEvent(obs.locked ? 'LOCK' : 'UNLOCK', now);
        this.wasLocked = obs.locked;
      }
      this.state = obs.locked ? 'LOCKED' : obs.state;
      this.apply(obs, now, sample.idleMs);
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      this.state = 'ERROR';
      console.error(`[tracker] ${this.lastError}`);
    } finally {
      this.ticking = false;
    }
  }

  private apply(obs: Observation, now: Date, idleMs: number): void {
    const key = keyOf(obs);
    const cur = this.current;
    if (cur && cur.key === key) {
      cur.end = now;
      this.store.updateSegmentEnd(cur.id, cur.start, now, true);
      return;
    }

    // Default boundary is "now". When the user just went idle, the idle period
    // really started at their last input, so move the boundary back and stop the
    // active segment there instead of counting the idle threshold as active time.
    let boundary = now;
    if (cur && obs.state === 'IDLE' && cur.state === 'ACTIVE' && !obs.locked) {
      const lastInput = now.getTime() - idleMs;
      boundary = new Date(Math.min(now.getTime(), Math.max(cur.start.getTime(), lastInput)));
    }
    this.closeCurrent(boundary);

    const id = this.store.insertSegment({
      appName: obs.appName,
      processName: obs.processName,
      context: obs.context,
      state: obs.state,
      start: boundary,
      end: now,
      open: true,
    });
    this.current = { ...obs, id, key, start: boundary, end: now };
  }

  private closeCurrent(at: Date): void {
    const cur = this.current;
    if (!cur) return;
    const end = new Date(Math.max(cur.start.getTime(), at.getTime()));
    this.store.updateSegmentEnd(cur.id, cur.start, end, false);
    this.current = null;
  }

  /** Logs a SYSTEM_BOOT event once per boot, derived from the system uptime. */
  private recordBoot(uptimeMs: number, nowMs: number): void {
    if (!uptimeMs) return;
    const bootAt = new Date(Math.floor((nowMs - uptimeMs) / 60000) * 60000); // minute precision
    const previous = this.store.getSetting(LAST_BOOT_KEY);
    if (previous && Math.abs(new Date(previous).getTime() - bootAt.getTime()) <= 120_000) return;
    this.store.setSetting(LAST_BOOT_KEY, bootAt.toISOString());
    this.store.logEvent('SYSTEM_BOOT', bootAt);
  }
}
