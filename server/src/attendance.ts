import type { Types } from 'mongoose';
import { dayTotals } from './aggregate.js';
import { Attendance } from './models/Attendance.js';
import { Device, type DeviceDoc } from './models/Device.js';
import { WorkLocation, type LocationDoc } from './models/Location.js';
import { Shift, type ShiftDoc } from './models/Shift.js';
import { addDays, parseDay, safeTimeZone, todayIn, weekday, zonedTime } from './time.js';
import { AttendanceDay } from './models/AttendanceDay.js';

/** Great-circle distance in meters. */
export function distanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6_371_000;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** GPS/Wi-Fi accuracy tolerance credited toward the radius, capped so a vague fix can't pass from far away. */
const MAX_ACCURACY_CREDIT_M = 100;

export interface GeoCheck {
  ok: boolean;
  location: LocationDoc | null;
  distanceMeters: number | null;
  message: string;
}

/** Is the reported position inside the device's assigned place (or any active place)? */
export async function checkGeofence(device: DeviceDoc, lat: number, lng: number, accuracy: number): Promise<GeoCheck> {
  const places = device.location
    ? await WorkLocation.find({ _id: device.location, active: true })
    : await WorkLocation.find({ active: true });
  if (places.length === 0) {
    return {
      ok: false,
      location: null,
      distanceMeters: null,
      message: device.location
        ? 'The work place assigned to this laptop is not active. Contact your administrator.'
        : 'No work place has been set up yet. Contact your administrator.',
    };
  }
  let nearest: { place: LocationDoc; d: number } | null = null;
  for (const place of places) {
    const d = distanceMeters(lat, lng, place.latitude, place.longitude);
    if (!nearest || d < nearest.d) nearest = { place, d };
  }
  const credit = Math.min(Math.max(0, accuracy || 0), MAX_ACCURACY_CREDIT_M);
  const inside = nearest!.d <= nearest!.place.radiusMeters + credit;
  const away = Math.round(nearest!.d);
  return {
    ok: inside,
    location: nearest!.place,
    distanceMeters: away,
    message: inside
      ? `Inside ${nearest!.place.name}`
      : `You are not at ${nearest!.place.name} (about ${away >= 1000 ? `${(away / 1000).toFixed(1)} km` : `${away} m`} away). Check-in and check-out are only allowed at your work place.`,
  };
}

// ---- Office Wi-Fi ---------------------------------------------------------------
//
// Fallback for laptops whose OS cannot produce a position (e.g. Linux where the
// public Wi-Fi database does not know the office): the laptop reports the access
// points it can see, and the check-in is accepted when one of them belongs to
// the work place. Access points come from the admin, or are learned from
// laptops that were verified inside the geofence by position.

export interface SeenAccessPoint {
  bssid: string;
  ssid?: string | null;
  /** dBm, e.g. -60. */
  signal?: number | null;
}

/** A learned access point is trusted once this many different laptops saw it inside the geofence. */
export const LEARN_MIN_DEVICES = 2;
/** Only strong signals are learned, so neighbours' networks across the street are not. */
const LEARN_MIN_SIGNAL_DBM = -75;
/** A matching access point must be at least this strong (far-away glimpses do not count). */
const MATCH_MIN_SIGNAL_DBM = -88;
const MAX_LEARNED = 300;
const MAX_DEVICES_PER_AP = 20;

const MAC_SOURCE = String.raw`\b([0-9a-f]{2})[:-]([0-9a-f]{2})[:-]([0-9a-f]{2})[:-]([0-9a-f]{2})[:-]([0-9a-f]{2})[:-]([0-9a-f]{2})\b`;
const MAC_RE = new RegExp(MAC_SOURCE, 'i');

/** Canonical lower-case aa:bb:cc:dd:ee:ff, or null. */
export function normalizeBssid(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const m = MAC_RE.exec(value.trim());
  if (!m) return null;
  const mac = m.slice(1, 7).join(':').toLowerCase();
  return mac === '00:00:00:00:00:00' || mac === 'ff:ff:ff:ff:ff:ff' ? null : mac;
}

/** Every MAC address found in free text (pasted nmcli / netsh output, one per line, ...). */
export function extractBssids(values: string[]): string[] {
  const out = new Set<string>();
  for (const v of values) {
    for (const m of v.matchAll(new RegExp(MAC_SOURCE, 'gi'))) {
      const mac = normalizeBssid(m[0]);
      if (mac) out.add(mac);
    }
  }
  return [...out];
}

/** Locally administered MACs are randomised (phone hotspots, private MACs) and never learned. */
function isLocallyAdministered(mac: string): boolean {
  return (parseInt(mac.slice(0, 2), 16) & 0x02) !== 0;
}

function trustedBssids(place: LocationDoc): Set<string> {
  const set = new Set<string>(place.wifiBssids ?? []);
  for (const ap of place.learnedWifi ?? []) {
    if ((ap.devices?.length ?? 0) >= LEARN_MIN_DEVICES) set.add(ap.bssid);
  }
  return set;
}

/** The work place whose Wi-Fi this laptop can see (most matching access points wins). */
export async function matchWifi(device: DeviceDoc, seen: SeenAccessPoint[]): Promise<{ place: LocationDoc; matches: number } | null> {
  if (seen.length === 0) return null;
  const places = device.location
    ? await WorkLocation.find({ _id: device.location, active: true })
    : await WorkLocation.find({ active: true });
  const usable = seen.filter((ap) => typeof ap.signal !== 'number' || ap.signal >= MATCH_MIN_SIGNAL_DBM);
  let best: { place: LocationDoc; matches: number } | null = null;
  for (const place of places) {
    const trusted = trustedBssids(place);
    const matches = usable.filter((ap) => trusted.has(ap.bssid)).length;
    if (matches > 0 && (!best || matches > best.matches)) best = { place, matches };
  }
  return best;
}

/** Remembers the access points a laptop sees while verified inside a work place by position. */
export async function learnWifi(placeId: unknown, deviceId: string, seen: SeenAccessPoint[]): Promise<void> {
  const strong = seen.filter(
    (ap) =>
      typeof ap.signal === 'number' &&
      ap.signal >= LEARN_MIN_SIGNAL_DBM &&
      !isLocallyAdministered(ap.bssid) &&
      !(ap.ssid ?? '').endsWith('_nomap'),
  );
  if (strong.length === 0) return;
  const place = await WorkLocation.findById(placeId);
  if (!place) return;
  const now = new Date();
  const list = place.learnedWifi ?? [];
  for (const ap of strong) {
    const existing = list.find((x) => x.bssid === ap.bssid);
    if (existing) {
      existing.lastSeenAt = now;
      if (ap.ssid) existing.ssid = ap.ssid;
      if (!existing.devices.includes(deviceId)) {
        existing.devices.push(deviceId);
        if (existing.devices.length > MAX_DEVICES_PER_AP) existing.devices.splice(0, existing.devices.length - MAX_DEVICES_PER_AP);
      }
    } else {
      list.push({ bssid: ap.bssid, ssid: ap.ssid ?? null, devices: [deviceId], lastSeenAt: now });
    }
  }
  if (list.length > MAX_LEARNED) {
    list.sort((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime());
    list.splice(MAX_LEARNED);
  }
  place.set('learnedWifi', list);
  await place.save();
}

export async function shiftFor(device: DeviceDoc): Promise<ShiftDoc | null> {
  if (device.shift) {
    const s = await Shift.findById(device.shift);
    if (s) return s;
  }
  return Shift.findOne({ isDefault: true });
}

export function shiftView(s: ShiftDoc) {
  return {
    id: String(s._id),
    name: s.name,
    windowStart: s.windowStart,
    windowEnd: s.windowEnd,
    requiredMinutes: s.requiredMinutes,
    workDays: s.workDays,
    isDefault: s.isDefault,
  };
}

export function locationView(l: LocationDoc) {
  return {
    id: String(l._id),
    name: l.name,
    address: l.address ?? null,
    latitude: l.latitude,
    longitude: l.longitude,
    radiusMeters: l.radiusMeters,
    active: l.active,
    wifiBssids: l.wifiBssids ?? [],
    learnedWifi: {
      total: l.learnedWifi?.length ?? 0,
      trusted: (l.learnedWifi ?? []).filter((ap) => (ap.devices?.length ?? 0) >= LEARN_MIN_DEVICES).length,
    },
  };
}

/** Shift window [from, to) for a calendar date in the device's time zone. */
export function shiftWindow(shift: ShiftDoc, date: string, timeZone: string): { from: Date; to: Date } {
  const overnight = shift.windowEnd <= shift.windowStart;
  return {
    from: zonedTime(date, shift.windowStart, timeZone),
    to: zonedTime(date, shift.windowEnd, timeZone, overnight ? 1 : 0),
  };
}

export type DayStatus =
  | 'OFF_DAY'
  | 'NOT_STARTED'
  | 'CHECKED_IN'
  | 'IN_PROGRESS'
  | 'COMPLETE'
  | 'SHORT'
  | 'MISSING'
  | 'ABSENT'
  | 'NO_SHIFT';

/** [from, to) of the attendance day `date`: the shift window, or the calendar day without a shift. */
function dayWindow(shift: ShiftDoc | null, date: string, tz: string): { from: Date; to: Date } {
  if (shift) return shiftWindow(shift, date, tz);
  const d = parseDay(date, tz)!;
  return { from: d.from, to: d.to };
}

/** After the shift ends, a check-out is still accepted for this long (leaving a bit late). */
const CHECKOUT_GRACE_MS = 4 * 3600_000;

/**
 * Until when an open session of `date` can still be checked out normally: the
 * shift end plus a grace period, but never past the start of the next shift.
 * After that the check-out counts as forgotten.
 */
export function checkoutDeadline(shift: ShiftDoc | null, date: string, tz: string): Date {
  const w = dayWindow(shift, date, tz);
  const next = dayWindow(shift, addDays(date, 1), tz).from;
  return new Date(Math.max(w.to.getTime(), Math.min(w.to.getTime() + CHECKOUT_GRACE_MS, next.getTime())));
}

/**
 * The attendance day a punch at `now` belongs to: yesterday while an overnight
 * shift that started yesterday is still running, otherwise today.
 */
export function shiftDayFor(shift: ShiftDoc | null, tz: string, now = new Date()): string {
  const today = todayIn(safeTimeZone(tz));
  if (shift && shift.windowEnd <= shift.windowStart) {
    const yesterday = addDays(today, -1);
    const w = shiftWindow(shift, yesterday, tz);
    if (now >= w.from && now < w.to) return yesterday;
  }
  return today;
}

/**
 * Closes sessions still open after their shift ended (a forgotten check-out).
 * They are closed at the shift end and flagged, so the day shows as MISSING and
 * the made-up end time never counts as attended time.
 */
export async function closeStaleSessions(device: DeviceDoc, now = new Date()): Promise<number> {
  const open = await Attendance.find({ device: device._id, checkOutAt: null });
  if (open.length === 0) return 0;
  const tz = safeTimeZone(device.timezone);
  const shift = await shiftFor(device);
  let closed = 0;
  for (const s of open) {
    if (now < checkoutDeadline(shift, s.date, tz)) continue; // a normal check-out is still possible
    const w = dayWindow(shift, s.date, tz);
    const start = s.checkInAt?.getTime() ?? w.to.getTime();
    s.checkOutAt = new Date(Math.max(start, w.to.getTime()));
    s.checkOutGeo = { locationName: 'Auto: missed check-out' } as never;
    s.missedCheckOut = true;
    await s.save();
    closed++;
  }
  return closed;
}

type SessionLean = {
  _id: unknown;
  checkInAt?: Date | null;
  checkOutAt?: Date | null;
  missedCheckIn?: boolean | null;
  missedCheckOut?: boolean | null;
  checkInGeo?: { locationName?: string | null; distanceMeters?: number | null; method?: string | null } | null;
  checkOutGeo?: { locationName?: string | null; distanceMeters?: number | null; method?: string | null } | null;
};

/** Attendance + shift compliance for one device and day. */
export async function attendanceReport(device: DeviceDoc, dateInput?: unknown) {
  const tz = safeTimeZone(device.timezone);
  const day = parseDay(dateInput, tz);
  if (!day) return null;
  const shift = await shiftFor(device);
  const place = device.location ? await WorkLocation.findById(device.location).select('name address').lean() : null;
  const raw = (await Attendance.find({ device: device._id as Types.ObjectId, date: day.date }).lean()) as SessionLean[];
  const sessions = raw.sort((a, b) => ((a.checkInAt ?? a.checkOutAt)?.getTime() ?? 0) - ((b.checkInAt ?? b.checkOutAt)?.getTime() ?? 0));
  const now = Date.now();

  const isWorkDay = shift ? shift.workDays.includes(weekday(day.date)) : true;
  const window = dayWindow(shift, day.date, tz);
  const windowOver = now >= window.to.getTime();
  const windowStarted = now >= window.from.getTime();
  // Past the check-out deadline nothing can change any more for this day.
  const settled = now >= checkoutDeadline(shift, day.date, tz).getTime();

  // A punch is missing when the employee only checked out, or when the session
  // was still open at the end of its shift (closed automatically, or not yet).
  const missingIn = (s: SessionLean) => !!s.missedCheckIn || !s.checkInAt;
  const missingOut = (s: SessionLean) => !!s.missedCheckOut || (!s.checkOutAt && settled);
  const missedCheckIns = sessions.filter(missingIn).length;
  const missedCheckOuts = sessions.filter(missingOut).length;

  // Attended time = real check-in..check-out, clipped to the shift window. Sessions
  // with a forgotten punch are not counted: their length is unknown.
  let attendedMs = 0;
  for (const s of sessions) {
    if (missingIn(s) || missingOut(s) || !s.checkInAt) continue;
    const start = Math.max(s.checkInAt.getTime(), window.from.getTime());
    const end = Math.min((s.checkOutAt ?? new Date(now)).getTime(), window.to.getTime(), now);
    if (end > start) attendedMs += end - start;
  }
  // Tracked active computer time inside the shift window.
  const active = await dayTotals(device._id as Types.ObjectId, { date: day.date, from: window.from, to: window.to });

  // "Checked in" = an open session that can still be checked out normally.
  const openSessions = (await Attendance.find({ device: device._id, checkOutAt: null }).lean()) as (SessionLean & { date: string })[];
  const openSession = openSessions
    .filter((s) => now < checkoutDeadline(shift, s.date, tz).getTime())
    .sort((a, b) => (b.checkInAt?.getTime() ?? 0) - (a.checkInAt?.getTime() ?? 0))[0];
  const checkedIn = !!openSession;

  let requiredSeconds = shift ? shift.requiredMinutes * 60 : 0;
  let attendedSeconds = Math.round(attendedMs / 1000);
  const anyMissing = missedCheckIns + missedCheckOuts > 0;

  let status: DayStatus;
  if (!shift) status = sessions.length === 0 ? 'NO_SHIFT' : anyMissing ? 'MISSING' : checkedIn ? 'CHECKED_IN' : 'IN_PROGRESS';
  else if (!isWorkDay && sessions.length === 0) status = 'OFF_DAY';
  else if (sessions.length === 0) status = windowOver ? 'ABSENT' : 'NOT_STARTED';
  else if (anyMissing) status = 'MISSING';
  else if (attendedSeconds >= requiredSeconds) status = 'COMPLETE';
  else if (windowOver) status = 'SHORT';
  else status = checkedIn ? 'CHECKED_IN' : 'IN_PROGRESS';

  // A finalized past day keeps the result it had (even if the shift changes later).
  const saved = await AttendanceDay.findOne({ device: device._id, date: day.date }).lean();
  if (saved) {
    status = saved.status as DayStatus;
    requiredSeconds = saved.requiredSeconds ?? requiredSeconds;
    attendedSeconds = saved.attendedSeconds ?? attendedSeconds;
  }

  return {
    date: day.date,
    timezone: tz,
    shift: shift ? shiftView(shift) : null,
    /** The laptop's assigned work place (null = any active place). */
    place: place ? { id: String(place._id), name: place.name, address: place.address ?? null } : null,
    isWorkDay,
    window: { start: window.from.toISOString(), end: window.to.toISOString(), started: windowStarted, over: windowOver, settled },
    requiredSeconds,
    attendedSeconds,
    remainingSeconds: Math.max(0, requiredSeconds - attendedSeconds),
    activeSecondsInWindow: saved?.activeSecondsInWindow ?? active.activeSeconds,
    checkedIn,
    openSince: openSession?.checkInAt?.toISOString() ?? null,
    status,
    missedCheckIns,
    missedCheckOuts,
    finalized: !!saved,
    sessions: sessions.map((s) => ({
      id: String(s._id),
      checkInAt: s.checkInAt?.toISOString() ?? null,
      checkOutAt: s.checkOutAt?.toISOString() ?? null,
      missedCheckIn: missingIn(s),
      missedCheckOut: missingOut(s),
      checkInPlace: s.checkInGeo?.locationName ?? null,
      checkOutPlace: s.checkOutGeo?.locationName ?? null,
      checkInDistance: s.checkInGeo?.distanceMeters ?? null,
      checkOutDistance: s.checkOutGeo?.distanceMeters ?? null,
      checkInMethod: s.checkInGeo?.method ?? null,
      checkOutMethod: s.checkOutGeo?.method ?? null,
    })),
  };
}

// ---- Daily history ----------------------------------------------------------------
//
// Once a day is over its result is written to `attendancedays`, so every date
// keeps a record (absent days included) and later shift edits do not rewrite
// history. Runs at server start and periodically.

/** Never backfill further than this on one run. */
const MAX_BACKFILL_DAYS = 400;

function toDateString(d: Date, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** Writes the result of every finished, not yet saved day of one device. Returns how many were saved. */
export async function finalizeDevice(device: DeviceDoc): Promise<number> {
  const tz = safeTimeZone(device.timezone);
  const today = todayIn(tz);
  const last = await AttendanceDay.findOne({ device: device._id }).sort({ date: -1 }).select('date').lean();
  const created = (device as unknown as { createdAt?: Date }).createdAt;
  let date = last ? addDays(last.date, 1) : created ? toDateString(created, tz) : addDays(today, -1);
  const oldest = addDays(today, -MAX_BACKFILL_DAYS);
  if (date < oldest) date = oldest;
  await closeStaleSessions(device);
  let saved = 0;
  for (; date < today; date = addDays(date, 1)) {
    const r = await attendanceReport(device, date);
    if (!r || !r.window.settled) break; // shift (or its check-out grace) still running: try again later
    if (r.finalized) continue;
    const firstIn = r.sessions.find((s) => s.checkInAt && !s.missedCheckIn)?.checkInAt ?? null;
    const lastOut = [...r.sessions].reverse().find((s) => s.checkOutAt && !s.missedCheckOut)?.checkOutAt ?? null;
    await AttendanceDay.updateOne(
      { device: device._id, date },
      {
        $setOnInsert: {
          status: r.status,
          requiredSeconds: r.requiredSeconds,
          attendedSeconds: r.attendedSeconds,
          activeSecondsInWindow: r.activeSecondsInWindow,
          firstCheckIn: firstIn ? new Date(firstIn) : null,
          lastCheckOut: lastOut ? new Date(lastOut) : null,
          sessionCount: r.sessions.length,
          missedCheckIns: r.missedCheckIns,
          missedCheckOuts: r.missedCheckOuts,
          place: r.sessions.find((s) => s.checkInPlace)?.checkInPlace ?? r.sessions[0]?.checkOutPlace ?? null,
          shiftName: r.shift?.name ?? null,
          shiftWindow: r.shift ? `${r.shift.windowStart}–${r.shift.windowEnd}` : null,
          finalizedAt: new Date(),
        },
      },
      { upsert: true },
    );
    saved++;
  }
  return saved;
}

let finalizing = false;

/** Finalizes finished days for every active device (sequential, never overlapping). */
export async function finalizeAllDevices(): Promise<void> {
  if (finalizing) return;
  finalizing = true;
  try {
    const devices = await Device.find({ status: { $ne: 'released' } });
    let total = 0;
    for (const d of devices) {
      try {
        total += await finalizeDevice(d);
      } catch (err) {
        console.error(`[attendance] finalize ${d.serialNumber}:`, err);
      }
    }
    if (total > 0) console.log(`[attendance] saved ${total} day record(s)`);
  } finally {
    finalizing = false;
  }
}
