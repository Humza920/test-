import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  attendanceReport,
  checkGeofence,
  closeStaleSessions,
  finalizeDevice,
  shiftDayFor,
  extractBssids,
  learnWifi,
  locationView,
  matchWifi,
  normalizeBssid,
  type SeenAccessPoint,
  shiftFor,
  shiftView,
  shiftWindow,
} from '../attendance.js';
import { requireAdmin, requireDevice } from '../auth.js';
import { Attendance } from '../models/Attendance.js';
import { Device } from '../models/Device.js';
import { WorkLocation } from '../models/Location.js';
import { Shift } from '../models/Shift.js';
import { normalizeSerial, deviceView } from '../serialize.js';
import { addDays, parseDay, safeTimeZone, todayIn, weekday } from '../time.js';
import { AttendanceDay } from '../models/AttendanceDay.js';
import { MAX_SKEW_MS } from '../integrity.js';

// ============================================================================
// Device (agent) endpoints: the agent reads Windows Location and calls these.
// ============================================================================

export const deviceAttendanceRouter = Router();

/**
 * Evidence from the agent: an OS position (Windows Location / Linux Wi-Fi
 * geolocation) and/or the Wi-Fi access points the laptop can see. Older agents
 * send only the position.
 */
const punchSchema = z.object({
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  accuracy: z.number().min(0).max(100_000).default(0),
  wifi: z
    .array(
      z.object({
        bssid: z.string().max(40),
        ssid: z.string().max(64).nullable().optional(),
        signal: z.number().min(-130).max(0).nullable().optional(),
      }),
    )
    .max(120)
    .default([]),
  /** Why the agent could not read a position (shown when Wi-Fi does not match either). */
  positionError: z.string().max(300).nullable().optional(),
});

function cleanWifi(list: { bssid: string; ssid?: string | null; signal?: number | null }[]): SeenAccessPoint[] {
  const seen = new Map<string, SeenAccessPoint>();
  for (const ap of list) {
    const bssid = normalizeBssid(ap.bssid);
    if (!bssid) continue;
    const prev = seen.get(bssid);
    if (!prev || (ap.signal ?? -999) > (prev.signal ?? -999)) seen.set(bssid, { bssid, ssid: ap.ssid ?? null, signal: ap.signal ?? null });
  }
  return [...seen.values()];
}

deviceAttendanceRouter.get('/device/attendance', requireDevice, async (req, res) => {
  const report = await attendanceReport(req.device!, req.query.date);
  if (!report) {
    res.status(400).json({ error: 'date must be a valid YYYY-MM-DD' });
    return;
  }
  res.json(report);
});

async function punch(req: Request, res: Response, kind: 'in' | 'out'): Promise<void> {
  const parsed = punchSchema.safeParse(req.body ?? {});
  const hasPosition = parsed.success && typeof parsed.data.latitude === 'number' && typeof parsed.data.longitude === 'number';
  const wifi = parsed.success ? cleanWifi(parsed.data.wifi) : [];
  if (!parsed.success || (!hasPosition && wifi.length === 0)) {
    res.status(400).json({ error: parsed.success && parsed.data.positionError ? parsed.data.positionError : 'A valid location is required to check in or out.' });
    return;
  }
  const device = req.device!;
  const tz = safeTimeZone(device.timezone);
  const now = new Date();
  const shift = await shiftFor(device);
  // The attendance day of this punch (yesterday while an overnight shift is still running).
  const today = shiftDayFor(shift, tz, now);
  const { latitude, longitude, accuracy, positionError } = parsed.data;

  if (typeof device.clockSkewMs === 'number' && Math.abs(device.clockSkewMs) > MAX_SKEW_MS) {
    res.status(403).json({
      error: "This laptop's date or time is wrong. Turn on automatic date & time in your system settings, then try again.",
    });
    return;
  }
  // 1) Position inside the geofence.  2) Otherwise: office Wi-Fi in range.
  const geo = hasPosition ? await checkGeofence(device, latitude!, longitude!, accuracy) : null;
  let place = geo?.ok ? geo.location : null;
  let method: 'gps' | 'wifi' = 'gps';
  let wifiMatches: number | null = null;
  if (!geo?.ok) {
    const match = await matchWifi(device, wifi);
    if (match) {
      place = match.place;
      method = 'wifi';
      wifiMatches = match.matches;
    }
  }
  if (!place) {
    const base = geo?.message ?? positionError ?? 'Could not determine your location.';
    const hint =
      wifi.length > 0
        ? ' The Wi-Fi networks around this laptop are not registered for your work place either. Ask your administrator to add the office Wi-Fi on the Locations page.'
        : geo
          ? ''
          : ' Turn on Wi-Fi (you do not need to connect) so the office network can be recognised.';
    res.status(403).json({ error: `${base}${hint}`, distanceMeters: geo?.distanceMeters ?? null, place: geo?.location?.name ?? null });
    return;
  }
  // Teach the work place its Wi-Fi from laptops verified there by a decent position fix.
  if (method === 'gps' && wifi.length > 0 && accuracy <= 150) {
    void learnWifi(place._id, String(device._id), wifi).catch((err) => console.error('[attendance] learnWifi', err));
  }
  const geoDoc = {
    latitude: hasPosition ? latitude : null,
    longitude: hasPosition ? longitude : null,
    accuracyMeters: hasPosition ? Math.round(accuracy) : null,
    distanceMeters: geo?.ok ? geo.distanceMeters : null,
    location: place._id,
    locationName: place.name,
    method,
    wifiMatches,
  };

  // Sessions left open after their shift ended become "missed check-out" first.
  await closeStaleSessions(device, now);
  const open = await Attendance.findOne({ device: device._id, checkOutAt: null }).sort({ checkInAt: -1 });

  if (kind === 'in') {
    if (open) {
      res.status(409).json({ error: 'You are already checked in. Check out first.' });
      return;
    }
    if (shift) {
      if (!shift.workDays.includes(weekday(today))) {
        res.status(403).json({ error: `Today is not a working day for the "${shift.name}" shift.` });
        return;
      }
      const w = shiftWindow(shift, today, tz);
      if (now < w.from || now >= w.to) {
        res.status(403).json({ error: `Check-in is only allowed during your shift window (${shift.windowStart}–${shift.windowEnd}).` });
        return;
      }
    }
    await Attendance.create({ device: device._id, date: today, checkInAt: now, checkInGeo: geoDoc });
  } else if (open) {
    open.checkOutAt = now;
    open.checkOutGeo = geoDoc as never;
    await open.save();
  } else {
    // No open check-in. If nothing was punched today the employee forgot to check in:
    // record the check-out anyway (the day shows as MISSING). Otherwise it is a repeat.
    const punchedToday = await Attendance.exists({ device: device._id, date: today });
    if (punchedToday) {
      res.status(409).json({ error: 'You are not checked in. Check in first.' });
      return;
    }
    await Attendance.create({ device: device._id, date: today, checkInAt: null, checkInGeo: null, checkOutAt: now, checkOutGeo: geoDoc, missedCheckIn: true });
  }
  console.log(
    `[attendance] ${device.serialNumber} checked ${kind} at ${place.name} (${method === 'wifi' ? `Wi-Fi, ${wifiMatches} AP` : `${geo?.distanceMeters} m`})`,
  );
  res.json({ ok: true, place: place.name, method, report: await attendanceReport(device, today) });
}

deviceAttendanceRouter.post('/device/attendance/check-in', requireDevice, (req, res) => punch(req, res, 'in'));
deviceAttendanceRouter.post('/device/attendance/check-out', requireDevice, (req, res) => punch(req, res, 'out'));

// ============================================================================
// Admin endpoints
// ============================================================================

export const adminAttendanceRouter = Router();
adminAttendanceRouter.use(requireAdmin);

const ID = /^[a-f0-9]{24}$/i;
function bad(res: Response, err: z.ZodError): void {
  res.status(400).json({ error: err.issues[0]?.message ?? 'Invalid request' });
}

// ---- Locations ----------------------------------------------------------------

const locationSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(60),
  address: z.string().trim().max(160).nullable().optional(),
  latitude: z.number({ invalid_type_error: 'Latitude must be a number' }).min(-90).max(90),
  longitude: z.number({ invalid_type_error: 'Longitude must be a number' }).min(-180).max(180),
  radiusMeters: z.number().int().min(25, 'Radius must be at least 25 m').max(5000),
  active: z.boolean().default(true),
  /** Office Wi-Fi BSSIDs. Free text is accepted (pasted nmcli / netsh output); MACs are extracted. */
  wifiBssids: z
    .array(z.string().max(20_000))
    .max(500)
    .transform((v) => extractBssids(v).slice(0, 200))
    .optional(),
  /** true = forget the access points learned automatically. */
  clearLearnedWifi: z.boolean().optional(),
});

adminAttendanceRouter.get('/locations', async (_req, res) => {
  const list = await WorkLocation.find().sort({ name: 1 });
  const counts = await Device.aggregate<{ _id: unknown; n: number }>([{ $match: { location: { $ne: null } } }, { $group: { _id: '$location', n: { $sum: 1 } } }]);
  const byId = new Map(counts.map((c) => [String(c._id), c.n]));
  res.json({ locations: list.map((l) => ({ ...locationView(l), deviceCount: byId.get(String(l._id)) ?? 0 })) });
});

adminAttendanceRouter.post('/locations', async (req, res) => {
  const parsed = locationSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, parsed.error);
  const { clearLearnedWifi: _ignored, ...data } = parsed.data;
  const loc = await WorkLocation.create(data);
  res.status(201).json({ location: locationView(loc) });
});

adminAttendanceRouter.patch('/locations/:id', async (req, res) => {
  const parsed = locationSchema.partial().safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, parsed.error);
  const loc = ID.test(String(req.params.id)) ? await WorkLocation.findById(req.params.id) : null;
  if (!loc) {
    res.status(404).json({ error: 'Location not found' });
    return;
  }
  const { clearLearnedWifi, ...data } = parsed.data;
  loc.set(data);
  if (clearLearnedWifi) loc.set('learnedWifi', []);
  await loc.save();
  res.json({ location: locationView(loc) });
});

adminAttendanceRouter.delete('/locations/:id', async (req, res) => {
  const loc = ID.test(String(req.params.id)) ? await WorkLocation.findByIdAndDelete(req.params.id) : null;
  if (!loc) {
    res.status(404).json({ error: 'Location not found' });
    return;
  }
  await Device.updateMany({ location: loc._id }, { $set: { location: null } });
  res.json({ ok: true });
});

// ---- Shifts -------------------------------------------------------------------

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const shiftSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(60),
  windowStart: z.string().regex(HHMM, 'Start time must be HH:MM'),
  windowEnd: z.string().regex(HHMM, 'End time must be HH:MM'),
  requiredMinutes: z.number().int().min(15, 'Required time must be at least 15 minutes').max(1440),
  workDays: z.array(z.number().int().min(0).max(6)).min(1, 'Pick at least one working day').max(7),
  isDefault: z.boolean().default(false),
});

function windowMinutes(start: string, end: string): number {
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const diff = toMin(end) - toMin(start);
  return diff > 0 ? diff : diff + 1440;
}

adminAttendanceRouter.get('/shifts', async (_req, res) => {
  const list = await Shift.find().sort({ isDefault: -1, name: 1 });
  const counts = await Device.aggregate<{ _id: unknown; n: number }>([{ $match: { shift: { $ne: null } } }, { $group: { _id: '$shift', n: { $sum: 1 } } }]);
  const byId = new Map(counts.map((c) => [String(c._id), c.n]));
  res.json({ shifts: list.map((s) => ({ ...shiftView(s), deviceCount: byId.get(String(s._id)) ?? 0 })) });
});

async function saveShift(res: Response, data: z.infer<typeof shiftSchema>, id?: string): Promise<void> {
  if (data.requiredMinutes > windowMinutes(data.windowStart, data.windowEnd)) {
    res.status(400).json({ error: 'Required hours are longer than the shift window.' });
    return;
  }
  if (data.isDefault) await Shift.updateMany(id ? { _id: { $ne: id } } : {}, { $set: { isDefault: false } });
  const workDays = [...new Set(data.workDays)].sort();
  if (id) {
    const s = await Shift.findById(id);
    if (!s) {
      res.status(404).json({ error: 'Shift not found' });
      return;
    }
    s.set({ ...data, workDays });
    await s.save();
    res.json({ shift: shiftView(s) });
  } else {
    const s = await Shift.create({ ...data, workDays });
    res.status(201).json({ shift: shiftView(s) });
  }
}

adminAttendanceRouter.post('/shifts', async (req, res) => {
  const parsed = shiftSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, parsed.error);
  await saveShift(res, parsed.data);
});

adminAttendanceRouter.put('/shifts/:id', async (req, res) => {
  const parsed = shiftSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, parsed.error);
  if (!ID.test(String(req.params.id))) {
    res.status(404).json({ error: 'Shift not found' });
    return;
  }
  await saveShift(res, parsed.data, String(req.params.id));
});

adminAttendanceRouter.delete('/shifts/:id', async (req, res) => {
  const s = ID.test(String(req.params.id)) ? await Shift.findByIdAndDelete(req.params.id) : null;
  if (!s) {
    res.status(404).json({ error: 'Shift not found' });
    return;
  }
  await Device.updateMany({ shift: s._id }, { $set: { shift: null } });
  res.json({ ok: true });
});

// ---- Assignment & reports -------------------------------------------------------

adminAttendanceRouter.put('/devices/:serial/assignment', async (req, res) => {
  const parsed = z
    .object({ shiftId: z.string().regex(ID).nullable(), locationId: z.string().regex(ID).nullable() })
    .partial()
    .safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, parsed.error);
  const device = await Device.findOne({ serialNumber: normalizeSerial(String(req.params.serial)) });
  if (!device) {
    res.status(404).json({ error: 'Device not found' });
    return;
  }
  const { shiftId, locationId } = parsed.data;
  if (shiftId !== undefined) {
    if (shiftId && !(await Shift.exists({ _id: shiftId }))) {
      res.status(400).json({ error: 'Shift not found' });
      return;
    }
    device.set({ shift: shiftId });
  }
  if (locationId !== undefined) {
    if (locationId && !(await WorkLocation.exists({ _id: locationId }))) {
      res.status(400).json({ error: 'Location not found' });
      return;
    }
    device.set({ location: locationId });
  }
  await device.save();
  res.json({ device: deviceView(device), shiftId: device.shift ? String(device.shift) : null, locationId: device.location ? String(device.location) : null });
});

adminAttendanceRouter.get('/devices/:serial/attendance', async (req, res) => {
  const device = await Device.findOne({ serialNumber: normalizeSerial(String(req.params.serial)) });
  if (!device) {
    res.status(404).json({ error: 'Device not found' });
    return;
  }
  const report = await attendanceReport(device, req.query.date);
  if (!report) {
    res.status(400).json({ error: 'date must be a valid YYYY-MM-DD' });
    return;
  }
  res.json({
    ...report,
    assignment: { shiftId: device.shift ? String(device.shift) : null, locationId: device.location ? String(device.location) : null },
  });
});

/** Attendance for every device on a day (each in its own time zone). */
/**
 * Day-by-day attendance history of one laptop: every date in the range has a row
 * (absent days included). Finished days come from the saved daily records,
 * the current day is computed live. ?from=YYYY-MM-DD&to=YYYY-MM-DD (max 366 days).
 */
adminAttendanceRouter.get('/devices/:serial/attendance/history', async (req, res) => {
  const device = await Device.findOne({ serialNumber: normalizeSerial(String(req.params.serial)) });
  if (!device) {
    res.status(404).json({ error: 'Device not found' });
    return;
  }
  const tz = safeTimeZone(device.timezone);
  const today = todayIn(tz);
  const to = typeof req.query.to === 'string' && req.query.to ? req.query.to : today;
  const from = typeof req.query.from === 'string' && req.query.from ? req.query.from : addDays(to, -29);
  if (!parseDay(from, tz) || !parseDay(to, tz) || from > to) {
    res.status(400).json({ error: 'from and to must be valid YYYY-MM-DD dates (from <= to)' });
    return;
  }
  if (addDays(from, 366) <= to) {
    res.status(400).json({ error: 'The range can be at most 366 days.' });
    return;
  }
  await finalizeDevice(device).catch((err) => console.error('[attendance] finalize', err));
  const saved = new Map((await AttendanceDay.find({ device: device._id, date: { $gte: from, $lte: to } }).lean()).map((d) => [d.date, d]));
  const days = [];
  for (let date = to; date >= from; date = addDays(date, -1)) {
    const d = saved.get(date);
    if (d) {
      days.push({
        date,
        status: d.status,
        requiredSeconds: d.requiredSeconds ?? 0,
        attendedSeconds: d.attendedSeconds ?? 0,
        activeSecondsInWindow: d.activeSecondsInWindow ?? 0,
        firstCheckIn: d.firstCheckIn?.toISOString() ?? null,
        lastCheckOut: d.lastCheckOut?.toISOString() ?? null,
        missedCheckIns: d.missedCheckIns ?? 0,
        missedCheckOuts: d.missedCheckOuts ?? 0,
        place: d.place ?? null,
        shift: d.shiftName ? `${d.shiftName} · ${d.shiftWindow ?? ''}` : null,
        finalized: true,
      });
      continue;
    }
    if (date > today) continue;
    // Before the laptop was registered nothing can be known about the day.
    const created = (device as unknown as { createdAt?: Date }).createdAt;
    if (created && date < new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(created)) continue;
    const r = await attendanceReport(device, date);
    if (!r) continue;
    days.push({
      date,
      status: r.status,
      requiredSeconds: r.requiredSeconds,
      attendedSeconds: r.attendedSeconds,
      activeSecondsInWindow: r.activeSecondsInWindow,
      firstCheckIn: r.sessions.find((s) => s.checkInAt && !s.missedCheckIn)?.checkInAt ?? null,
      lastCheckOut: [...r.sessions].reverse().find((s) => s.checkOutAt && !s.missedCheckOut)?.checkOutAt ?? null,
      missedCheckIns: r.missedCheckIns,
      missedCheckOuts: r.missedCheckOuts,
      place: r.sessions.find((s) => s.checkInPlace)?.checkInPlace ?? null,
      shift: r.shift ? `${r.shift.name} · ${r.shift.windowStart}–${r.shift.windowEnd}` : null,
      finalized: false,
    });
  }
  res.json({ serialNumber: device.serialNumber, employeeName: device.employeeName, timezone: tz, from, to, days });
});

adminAttendanceRouter.get('/attendance', async (req, res) => {
  const devices = await Device.find({ status: { $ne: 'released' } }).sort({ employeeName: 1 });
  const rows = await Promise.all(
    devices.map(async (d) => {
      const report = await attendanceReport(d, req.query.date);
      const first = report?.sessions.find((s) => s.checkInAt && !s.missedCheckIn);
      const last = report ? [...report.sessions].reverse().find((s) => s.checkOutAt && !s.missedCheckOut) : undefined;
      return {
        device: deviceView(d),
        date: report?.date ?? null,
        shift: report?.shift ?? null,
        status: report?.status ?? 'NO_SHIFT',
        requiredSeconds: report?.requiredSeconds ?? 0,
        attendedSeconds: report?.attendedSeconds ?? 0,
        activeSecondsInWindow: report?.activeSecondsInWindow ?? 0,
        firstCheckIn: first?.checkInAt ?? null,
        lastCheckOut: last?.checkOutAt ?? null,
        checkedIn: report?.checkedIn ?? false,
        missedCheckIns: report?.missedCheckIns ?? 0,
        missedCheckOuts: report?.missedCheckOuts ?? 0,
        place: first?.checkInPlace ?? report?.sessions[0]?.checkOutPlace ?? null,
      };
    }),
  );
  res.json({ rows });
});
