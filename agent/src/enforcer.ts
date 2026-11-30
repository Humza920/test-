import { clock } from './clock.js';
import { execFile } from 'node:child_process';
import { categoryFor, linuxAppKey } from './apps.js';
import { killLinuxApp } from './probe-linux.js';
import type { Store } from './db.js';
import type { Probe, ProbeSample } from './probe.js';
import { localDateString } from './queries.js';

/** A daily limit pushed by the admin (see server AppLimit). */
export interface LimitRule {
  id: string;
  name: string;
  processes: string[]; // lower-case, no .exe
  keywords: string[]; // lower-case, matched against browser window titles
  dailyLimitMinutes: number; // 0 = always blocked
  /** Minutes before the limit to warn the employee (0 = no warning). Set by the admin. */
  warnMinutesBefore?: number;
  /** Optional admin text shown when the app is blocked. */
  message?: string | null;
}

const POLICY_KEY = 'policy.rules';
const NOTIFY_EVERY_MS = 60_000;
/** Never credit more than this per sample (protects against sleep gaps). */
const MAX_STEP_MS = 10_000;

export interface LimitStatus extends LimitRule {
  date: string;
  usedSeconds: number;
  limitSeconds: number;
  remainingSeconds: number;
  blocked: boolean;
  blockCount: number;
  lastBlockedAt: string | null;
  activeNow: boolean;
}

/**
 * Enforces admin-defined daily limits on this laptop. On every sample it adds
 * the elapsed time to each rule that matches the foreground window. Once a rule
 * is over its limit, the matching desktop app is terminated (all of its
 * processes) or, for a website rule, the active browser tab is closed.
 * Window titles are matched in memory only and never stored or uploaded.
 */
export class Enforcer {
  private rules: LimitRule[];
  private lastSampleAt: number | null = null;
  private lastNotified = new Map<string, number>();
  private activeRuleIds = new Set<string>();

  constructor(
    private readonly store: Store,
    private readonly probe: Probe | null,
  ) {
    try {
      this.rules = JSON.parse(store.getSetting(POLICY_KEY) ?? '[]') as LimitRule[];
    } catch {
      this.rules = [];
    }
  }

  hasRules(): boolean {
    return this.rules.length > 0;
  }

  setPolicy(rules: LimitRule[]): void {
    const normalized = rules.map((r) => ({
      ...r,
      processes: r.processes.map((p) => p.toLowerCase().replace(/\.exe$/, '')),
      keywords: r.keywords.map((k) => k.toLowerCase()),
    }));
    const next = JSON.stringify(normalized);
    if (next === JSON.stringify(this.rules)) return;
    this.rules = normalized;
    this.store.setSetting(POLICY_KEY, next);
    console.log(`[limits] policy updated: ${normalized.map((r) => `${r.name} ${r.dailyLimitMinutes}m`).join(', ') || 'no limits'}`);
  }

  clearPolicy(): void {
    this.setPolicy([]);
  }

  private matches(rule: LimitRule, sample: ProbeSample): 'process' | 'website' | null {
    const proc = sample.process.toLowerCase().replace(/\.exe$/, '');
    if (rule.processes.includes(proc)) return 'process';
    // Linux: the admin may have typed a Linux name ("google-chrome") for a canonical app ("chrome").
    if (process.platform === 'linux' && rule.processes.some((p) => linuxAppKey([p]) === proc)) return 'process';
    if (rule.keywords.length > 0 && categoryFor(sample.process) === 'browser') {
      const title = sample.title.toLowerCase();
      if (rule.keywords.some((k) => title.includes(k))) return 'website';
    }
    return null;
  }

  /** Called by the tracker for every sample, even while tracking is paused. */
  async onSample(sample: ProbeSample, nowMs: number): Promise<void> {
    const step = this.lastSampleAt === null ? 0 : Math.min(MAX_STEP_MS, Math.max(0, nowMs - this.lastSampleAt));
    this.lastSampleAt = nowMs;
    this.activeRuleIds.clear();
    if (this.rules.length === 0 || sample.locked) return;

    const date = localDateString(new Date(nowMs));
    const usage = this.store.usageFor(date);
    for (const rule of this.rules) {
      const kind = this.matches(rule, sample);
      if (!kind) continue;
      this.activeRuleIds.add(rule.id);
      const limit = rule.dailyLimitMinutes * 60;
      const before = usage.get(rule.id)?.seconds ?? 0;
      if (before < limit && step > 0) this.store.addUsage(date, rule.id, Math.min(step / 1000, limit - before));
      const used = Math.min(limit, before + step / 1000);

      if (used >= limit) {
        await this.block(rule, kind, sample, date, nowMs);
      } else if ((rule.warnMinutesBefore ?? 5) > 0 && limit - used <= (rule.warnMinutesBefore ?? 5) * 60 && !usage.get(rule.id)?.warned) {
        this.store.markWarned(date, rule.id);
        const left = Math.max(1, Math.ceil((limit - used) / 60));
        void this.probe?.notify(`${rule.name}: ${left} minute${left === 1 ? '' : 's'} left today.\n\nIt will be blocked on this laptop when your daily limit of ${rule.dailyLimitMinutes} minutes is used up.`).catch(() => {});
      }
    }
  }

  private async block(rule: LimitRule, kind: 'process' | 'website', sample: ProbeSample, date: string, nowMs: number): Promise<void> {
    let acted = false;
    if (kind === 'process' && process.platform === 'linux') {
      acted = killLinuxApp(sample.pid, rule.processes);
    } else if (kind === 'process') {
      try {
        process.kill(sample.pid);
        acted = true;
      } catch {
        /* elevated or already gone */
      }
      // Multi-process apps (e.g. WhatsApp) keep helpers alive; end all instances.
      for (const name of rule.processes) {
        execFile('taskkill', ['/IM', `${name}.exe`, '/F', '/T'], { windowsHide: true }, () => {});
      }
    } else if (this.probe) {
      acted = await this.probe.closeTab(sample.hwnd).catch(() => false);
    }
    if (!acted && kind === 'website') return;
    this.store.recordBlock(date, rule.id, new Date(nowMs));
    console.log(`[limits] blocked ${rule.name} (${kind === 'process' ? sample.process : 'browser tab'})`);
    const last = this.lastNotified.get(rule.id) ?? 0;
    if (nowMs - last >= NOTIFY_EVERY_MS) {
      this.lastNotified.set(rule.id, nowMs);
      const limitText = rule.dailyLimitMinutes === 0 ? 'is not allowed on this laptop.' : `is blocked for today. Your daily limit of ${rule.dailyLimitMinutes} minutes has been used.`;
      const extra = rule.message ? `\n\n${rule.message}` : '\n\nThis limit is set by your administrator and resets at midnight.';
      void this.probe?.notify(`${rule.name} ${limitText}${extra}`).catch(() => {});
    }
  }

  status(nowMs = clock.now()): LimitStatus[] {
    const date = localDateString(new Date(nowMs));
    const usage = this.store.usageFor(date);
    return this.rules.map((r) => {
      const u = usage.get(r.id);
      const limitSeconds = r.dailyLimitMinutes * 60;
      const usedSeconds = Math.round(Math.min(limitSeconds, u?.seconds ?? 0));
      return {
        ...r,
        date,
        usedSeconds,
        limitSeconds,
        remainingSeconds: Math.max(0, limitSeconds - usedSeconds),
        blocked: usedSeconds >= limitSeconds,
        blockCount: u?.block_count ?? 0,
        lastBlockedAt: u?.last_blocked_at ?? null,
        activeNow: this.activeRuleIds.has(r.id),
      };
    });
  }
}
