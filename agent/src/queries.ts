import { categoryFor, type AppCategory } from './apps.js';
import type { Config } from './config.js';
import type { EventRow, SegmentRow, SegmentState, Store } from './db.js';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function localDateString(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Parses YYYY-MM-DD as a local calendar day (the tracker's own machine time zone). */
export function parseDay(input: unknown): { date: string; from: Date; to: Date } | null {
  const date = typeof input === 'string' && input.trim() ? input.trim() : localDateString();
  const m = DATE_RE.exec(date);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  const from = new Date(y, mo, d, 0, 0, 0, 0);
  if (from.getFullYear() !== y || from.getMonth() !== mo || from.getDate() !== d) return null;
  const to = new Date(y, mo, d + 1, 0, 0, 0, 0); // handles DST-length days
  return { date, from, to };
}

interface Clipped {
  id: number;
  appName: string;
  processName: string;
  context: string | null;
  state: SegmentState;
  start: number;
  end: number;
  seconds: number;
  open: boolean;
}

function clip(rows: SegmentRow[], from: Date, to: Date): Clipped[] {
  const lo = from.getTime();
  const hi = Math.min(to.getTime(), Date.now());
  const out: Clipped[] = [];
  for (const r of rows) {
    const start = Math.max(lo, Date.parse(r.start_time));
    const end = Math.min(hi, Date.parse(r.end_time));
    if (end <= start) continue;
    out.push({
      id: r.id,
      appName: r.app_name,
      processName: r.process_name,
      context: r.context,
      state: r.state,
      start,
      end,
      seconds: (end - start) / 1000,
      open: r.is_open === 1,
    });
  }
  return out;
}

/** Consecutive segments closer than this are treated as one continuous session. */
function joinGapMs(cfg: Config): number {
  return cfg.pollIntervalMs * 2 + 1000;
}

export interface AppBreakdown {
  appName: string;
  processName: string;
  category: AppCategory;
  activeSeconds: number;
  idleSeconds: number;
  sessions: number;
  share: number;
}

export function buildSummary(store: Store, cfg: Config, day: { date: string; from: Date; to: Date }) {
  const segs = clip(store.segmentsBetween(day.from, day.to), day.from, day.to);
  const gap = joinGapMs(cfg);

  let activeSeconds = 0;
  let idleSeconds = 0;
  let lockedSeconds = 0;
  let firstActivity: number | null = null;
  let lastActivity: number | null = null;
  const apps = new Map<string, AppBreakdown & { processes: Set<string>; lastEnd: number }>();
  let switches = 0;
  let prevActiveApp: string | null = null;
  let prevActiveEnd = 0;

  for (const s of segs) {
    if (s.state === 'IDLE') {
      idleSeconds += s.seconds;
      if (s.processName === 'LockApp.exe') lockedSeconds += s.seconds;
    } else {
      activeSeconds += s.seconds;
      firstActivity ??= s.start;
      lastActivity = s.end;
    }

    // Idle time is reported as its own total and is not attributed to apps,
    // except for the per-app idle figure. The lock screen is not an app.
    if (s.processName === 'LockApp.exe') continue;

    let app = apps.get(s.appName);
    if (!app) {
      app = {
        appName: s.appName,
        processName: s.processName,
        category: categoryFor(s.processName),
        activeSeconds: 0,
        idleSeconds: 0,
        sessions: 0,
        share: 0,
        processes: new Set(),
        lastEnd: -Infinity,
      };
      apps.set(s.appName, app);
    }
    app.processes.add(s.processName);
    if (s.state === 'IDLE') {
      app.idleSeconds += s.seconds;
      continue;
    }
    app.activeSeconds += s.seconds;
    // A new session starts when this app was not the previous active app or
    // there was a gap (another app, idle, lock or sleep) in between.
    const continues = prevActiveApp === s.appName && s.start - prevActiveEnd <= gap;
    if (!continues) {
      app.sessions += 1;
      if (prevActiveApp !== null && prevActiveApp !== s.appName) switches += 1;
    }
    app.lastEnd = s.end;
    prevActiveApp = s.appName;
    prevActiveEnd = s.end;
  }

  const topApps: AppBreakdown[] = [...apps.values()]
    .filter((a) => a.activeSeconds >= 1)
    .map((a) => ({
      appName: a.appName,
      processName: [...a.processes].join(', '),
      category: a.category,
      activeSeconds: Math.round(a.activeSeconds),
      idleSeconds: Math.round(a.idleSeconds),
      sessions: a.sessions,
      share: activeSeconds > 0 ? a.activeSeconds / activeSeconds : 0,
    }))
    .sort((a, b) => b.activeSeconds - a.activeSeconds);

  const active = Math.round(activeSeconds);
  return {
    date: day.date,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    rangeStart: day.from.toISOString(),
    rangeEnd: day.to.toISOString(),
    activeSeconds: active,
    idleSeconds: Math.round(idleSeconds),
    lockedSeconds: Math.round(lockedSeconds),
    targetSeconds: cfg.dailyTargetSeconds,
    targetProgress: cfg.dailyTargetSeconds > 0 ? active / cfg.dailyTargetSeconds : 0,
    remainingSeconds: Math.max(0, cfg.dailyTargetSeconds - active),
    firstActivityAt: firstActivity !== null ? new Date(firstActivity).toISOString() : null,
    lastActivityAt: lastActivity !== null ? new Date(lastActivity).toISOString() : null,
    sessionCount: topApps.reduce((n, a) => n + a.sessions, 0),
    appSwitches: switches,
    topApps,
    generatedAt: new Date().toISOString(),
  };
}

export interface TimelineBlock {
  id: number;
  appName: string;
  processName: string;
  category: AppCategory;
  state: SegmentState;
  locked: boolean;
  contexts: string[];
  startTime: string;
  endTime: string;
  durationSeconds: number;
  open: boolean;
}

/**
 * Chronological blocks for a day. Raw segments that differ only by project
 * context (or were split by a restart) are merged into one block when they are
 * back to back, so the timeline stays readable.
 */
export function buildTimeline(store: Store, cfg: Config, day: { date: string; from: Date; to: Date }) {
  const segs = clip(store.segmentsBetween(day.from, day.to), day.from, day.to);
  const gap = joinGapMs(cfg);
  const blocks: (TimelineBlock & { _start: number; _end: number })[] = [];

  for (const s of segs) {
    const last = blocks[blocks.length - 1];
    if (last && last.appName === s.appName && last.state === s.state && s.start - last._end <= gap) {
      last._end = Math.max(last._end, s.end);
      last.endTime = new Date(last._end).toISOString();
      last.durationSeconds += s.seconds;
      last.open = last.open || s.open;
      if (s.context && !last.contexts.includes(s.context)) last.contexts.push(s.context);
      continue;
    }
    blocks.push({
      id: s.id,
      appName: s.appName,
      processName: s.processName,
      category: categoryFor(s.processName),
      state: s.state,
      locked: s.processName === 'LockApp.exe',
      contexts: s.context ? [s.context] : [],
      startTime: new Date(s.start).toISOString(),
      endTime: new Date(s.end).toISOString(),
      durationSeconds: s.seconds,
      open: s.open,
      _start: s.start,
      _end: s.end,
    });
  }

  const events: EventRow[] = store.eventsBetween(day.from, day.to);
  return {
    date: day.date,
    rangeStart: day.from.toISOString(),
    rangeEnd: day.to.toISOString(),
    segments: blocks.map(({ _start, _end, ...b }) => ({ ...b, durationSeconds: Math.round(b.durationSeconds) })),
    events: events.map((e) => ({ id: e.id, type: e.type, time: e.time, detail: e.detail })),
  };
}
