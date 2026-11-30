import type { Types } from 'mongoose';
import { ActivityEvent } from './models/Event.js';
import { Segment } from './models/Segment.js';

/** Back-to-back segments closer than this are one continuous session (agent polls every 2.5s). */
const JOIN_GAP_MS = 6_000;
const LOCK_PROCESS = 'LockApp.exe';

interface Day {
  date: string;
  from: Date;
  to: Date;
}

interface Clipped {
  id: string;
  appName: string;
  processName: string;
  category: string;
  context: string | null;
  state: 'ACTIVE' | 'IDLE';
  start: number;
  end: number;
  seconds: number;
  open: boolean;
}

async function clippedSegments(deviceId: Types.ObjectId, day: Day): Promise<Clipped[]> {
  const rows = await Segment.find({ device: deviceId, endTime: { $gt: day.from }, startTime: { $lt: day.to } })
    .sort({ startTime: 1 })
    .lean();
  const lo = day.from.getTime();
  const hi = Math.min(day.to.getTime(), Date.now());
  const out: Clipped[] = [];
  for (const r of rows) {
    const start = Math.max(lo, r.startTime.getTime());
    const end = Math.min(hi, r.endTime.getTime());
    if (end <= start) continue;
    out.push({
      id: String(r._id),
      appName: r.appName,
      processName: r.processName,
      category: r.category ?? 'other',
      context: r.context ?? null,
      state: r.state as 'ACTIVE' | 'IDLE',
      start,
      end,
      seconds: (end - start) / 1000,
      open: !!r.open,
    });
  }
  return out;
}

export async function buildSummary(deviceId: Types.ObjectId, day: Day, targetSeconds: number, timezone: string) {
  const segs = await clippedSegments(deviceId, day);
  let activeSeconds = 0;
  let idleSeconds = 0;
  let lockedSeconds = 0;
  let firstActivity: number | null = null;
  let lastActivity: number | null = null;
  let switches = 0;
  let prevApp: string | null = null;
  let prevEnd = 0;
  const apps = new Map<
    string,
    { appName: string; category: string; processes: Set<string>; activeSeconds: number; idleSeconds: number; sessions: number }
  >();

  for (const s of segs) {
    if (s.state === 'IDLE') {
      idleSeconds += s.seconds;
      if (s.processName === LOCK_PROCESS) lockedSeconds += s.seconds;
    } else {
      activeSeconds += s.seconds;
      firstActivity ??= s.start;
      lastActivity = s.end;
    }
    if (s.processName === LOCK_PROCESS) continue;

    let app = apps.get(s.appName);
    if (!app) {
      app = { appName: s.appName, category: s.category, processes: new Set(), activeSeconds: 0, idleSeconds: 0, sessions: 0 };
      apps.set(s.appName, app);
    }
    app.processes.add(s.processName);
    if (s.state === 'IDLE') {
      app.idleSeconds += s.seconds;
      continue;
    }
    app.activeSeconds += s.seconds;
    const continues = prevApp === s.appName && s.start - prevEnd <= JOIN_GAP_MS;
    if (!continues) {
      app.sessions += 1;
      if (prevApp !== null && prevApp !== s.appName) switches += 1;
    }
    prevApp = s.appName;
    prevEnd = s.end;
  }

  const topApps = [...apps.values()]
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
    timezone,
    rangeStart: day.from.toISOString(),
    rangeEnd: day.to.toISOString(),
    activeSeconds: active,
    idleSeconds: Math.round(idleSeconds),
    lockedSeconds: Math.round(lockedSeconds),
    targetSeconds,
    targetProgress: targetSeconds > 0 ? active / targetSeconds : 0,
    remainingSeconds: Math.max(0, targetSeconds - active),
    firstActivityAt: firstActivity !== null ? new Date(firstActivity).toISOString() : null,
    lastActivityAt: lastActivity !== null ? new Date(lastActivity).toISOString() : null,
    sessionCount: topApps.reduce((n, a) => n + a.sessions, 0),
    appSwitches: switches,
    topApps,
    generatedAt: new Date().toISOString(),
  };
}

export async function buildTimeline(deviceId: Types.ObjectId, day: Day) {
  const segs = await clippedSegments(deviceId, day);
  type Block = {
    id: string;
    appName: string;
    processName: string;
    category: string;
    state: 'ACTIVE' | 'IDLE';
    locked: boolean;
    contexts: string[];
    startTime: string;
    endTime: string;
    durationSeconds: number;
    open: boolean;
    _end: number;
  };
  const blocks: Block[] = [];
  for (const s of segs) {
    const last = blocks[blocks.length - 1];
    if (last && last.appName === s.appName && last.state === s.state && s.start - last._end <= JOIN_GAP_MS) {
      last._end = Math.max(last._end, s.end);
      last.endTime = new Date(last._end).toISOString();
      last.durationSeconds += s.seconds;
      last.open ||= s.open;
      if (s.context && !last.contexts.includes(s.context)) last.contexts.push(s.context);
      continue;
    }
    blocks.push({
      id: s.id,
      appName: s.appName,
      processName: s.processName,
      category: s.category,
      state: s.state,
      locked: s.processName === LOCK_PROCESS,
      contexts: s.context ? [s.context] : [],
      startTime: new Date(s.start).toISOString(),
      endTime: new Date(s.end).toISOString(),
      durationSeconds: s.seconds,
      open: s.open,
      _end: s.end,
    });
  }
  const events = await ActivityEvent.find({ device: deviceId, time: { $gte: day.from, $lt: day.to } })
    .sort({ time: 1 })
    .lean();
  return {
    date: day.date,
    rangeStart: day.from.toISOString(),
    rangeEnd: day.to.toISOString(),
    segments: blocks.map(({ _end, ...b }) => ({ ...b, durationSeconds: Math.round(b.durationSeconds) })),
    events: events.map((e) => ({ id: String(e._id), type: e.type, time: e.time.toISOString(), detail: e.detail ?? null })),
  };
}

/** Active / idle seconds for one device in a day, computed in MongoDB (used by the device list). */
export async function dayTotals(deviceId: Types.ObjectId, day: Day): Promise<{ activeSeconds: number; idleSeconds: number }> {
  const hi = new Date(Math.min(day.to.getTime(), Date.now()));
  const rows = await Segment.aggregate<{ _id: string; ms: number }>([
    { $match: { device: deviceId, endTime: { $gt: day.from }, startTime: { $lt: day.to } } },
    {
      $project: {
        state: 1,
        ms: {
          $max: [0, { $subtract: [{ $min: ['$endTime', hi] }, { $max: ['$startTime', day.from] }] }],
        },
      },
    },
    { $group: { _id: '$state', ms: { $sum: '$ms' } } },
  ]);
  const get = (s: string) => Math.round((rows.find((r) => r._id === s)?.ms ?? 0) / 1000);
  return { activeSeconds: get('ACTIVE'), idleSeconds: get('IDLE') };
}
