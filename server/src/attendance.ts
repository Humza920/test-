import type { Types } from 'mongoose';
import { dayTotals } from './aggregate.js';
import { Attendance } from './models/Attendance.js';
import type { DeviceDoc } from './models/Device.js';
import { WorkLocation, type LocationDoc } from './models/Location.js';
import { Shift, type ShiftDoc } from './models/Shift.js';
import { parseDay, weekday, zonedTime } from './time.js';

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

export type DayStatus = 'OFF_DAY' | 'NOT_STARTED' | 'CHECKED_IN' | 'IN_PROGRESS' | 'COMPLETE' | 'SHORT' | 'ABSENT' | 'NO_SHIFT';

/** Attendance + shift compliance for one device and day. */
export async function attendanceReport(device: DeviceDoc, dateInput?: unknown) {
  const tz = device.timezone ?? 'UTC';
  const day = parseDay(dateInput, tz);
  if (!day) return null;
  const shift = await shiftFor(device);
  const place = device.location ? await WorkLocation.findById(device.location).select('name address').lean() : null;
  const sessions = await Attendance.find({ device: device._id as Types.ObjectId, date: day.date }).sort({ checkInAt: 1 }).lean();
  const openSession = await Attendance.findOne({ device: device._id, checkOutAt: null }).sort({ checkInAt: -1 }).lean();
  const now = Date.now();

  const isWorkDay = shift ? shift.workDays.includes(weekday(day.date)) : true;
  const window = shift ? shiftWindow(shift, day.date, tz) : { from: day.from, to: day.to };

  // Attended time = check-in..check-out, clipped to the shift window.
  let attendedMs = 0;
  for (const s of sessions) {
    const start = Math.max(s.checkInAt.getTime(), window.from.getTime());
    const end = Math.min((s.checkOutAt ?? new Date(now)).getTime(), window.to.getTime(), now);
    if (end > start) attendedMs += end - start;
  }
  // Tracked active computer time inside the shift window.
  const active = await dayTotals(device._id as Types.ObjectId, { date: day.date, from: window.from, to: window.to });

  const requiredSeconds = shift ? shift.requiredMinutes * 60 : 0;
  const attendedSeconds = Math.round(attendedMs / 1000);
  const windowOver = now >= window.to.getTime();
  const windowStarted = now >= window.from.getTime();
  const checkedIn = !!openSession;

  let status: DayStatus;
  if (!shift) status = sessions.length ? (checkedIn ? 'CHECKED_IN' : 'IN_PROGRESS') : 'NO_SHIFT';
  else if (!isWorkDay && sessions.length === 0) status = 'OFF_DAY';
  else if (attendedSeconds >= requiredSeconds) status = 'COMPLETE';
  else if (sessions.length === 0) status = windowOver ? 'ABSENT' : 'NOT_STARTED';
  else if (windowOver) status = 'SHORT';
  else status = checkedIn ? 'CHECKED_IN' : 'IN_PROGRESS';

  return {
    date: day.date,
    timezone: tz,
    shift: shift ? shiftView(shift) : null,
    /** The laptop's assigned work place (null = any active place). */
    place: place ? { id: String(place._id), name: place.name, address: place.address ?? null } : null,
    isWorkDay,
    window: { start: window.from.toISOString(), end: window.to.toISOString(), started: windowStarted, over: windowOver },
    requiredSeconds,
    attendedSeconds,
    remainingSeconds: Math.max(0, requiredSeconds - attendedSeconds),
    activeSecondsInWindow: active.activeSeconds,
    checkedIn,
    openSince: openSession?.checkInAt.toISOString() ?? null,
    status,
    sessions: sessions.map((s) => ({
      id: String(s._id),
      checkInAt: s.checkInAt.toISOString(),
      checkOutAt: s.checkOutAt?.toISOString() ?? null,
      checkInPlace: s.checkInGeo?.locationName ?? null,
      checkOutPlace: s.checkOutGeo?.locationName ?? null,
      checkInDistance: s.checkInGeo?.distanceMeters ?? null,
      checkOutDistance: s.checkOutGeo?.distanceMeters ?? null,
    })),
  };
}
