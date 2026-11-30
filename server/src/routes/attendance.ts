import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  attendanceReport,
  checkGeofence,
  locationView,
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
import { todayIn, weekday } from '../time.js';
import { MAX_SKEW_MS } from '../integrity.js';

// ============================================================================
// Device (agent) endpoints: the agent reads Windows Location and calls these.
// ============================================================================

export const deviceAttendanceRouter = Router();

const positionSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracy: z.number().min(0).max(100_000).default(0),
});

deviceAttendanceRouter.get('/device/attendance', requireDevice, async (req, res) => {
  const report = await attendanceReport(req.device!, req.query.date);
  if (!report) {
    res.status(400).json({ error: 'date must be a valid YYYY-MM-DD' });
    return;
  }
  res.json(report);
});

/** Closes a session left open on an earlier day at that day's shift end (missed check-out). */
async function closeStaleSession(deviceId: unknown, timezone: string, today: string): Promise<void> {
  const stale = await Attendance.findOne({ device: deviceId, checkOutAt: null, date: { $lt: today } });
  if (!stale) return;
  const device = await Device.findById(deviceId);
  const shift = device ? await shiftFor(device) : null;
  const end = shift ? shiftWindow(shift, stale.date, timezone).to : new Date(stale.checkInAt.getTime());
  stale.checkOutAt = new Date(Math.max(stale.checkInAt.getTime(), end.getTime()));
  stale.checkOutGeo = { locationName: 'Auto: missed check-out' } as never;
  await stale.save();
}

async function punch(req: Request, res: Response, kind: 'in' | 'out'): Promise<void> {
  const parsed = positionSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'A valid location is required to check in or out.' });
    return;
  }
  const device = req.device!;
  const tz = device.timezone ?? 'UTC';
  const today = todayIn(tz);
  const now = new Date();
  const { latitude, longitude, accuracy } = parsed.data;

  if (typeof device.clockSkewMs === 'number' && Math.abs(device.clockSkewMs) > MAX_SKEW_MS) {
    res.status(403).json({
      error: "This laptop's date or time is wrong. Turn on \"Set time automatically\" in Windows Settings > Time & language, then try again.",
    });
    return;
  }
  const geo = await checkGeofence(device, latitude, longitude, accuracy);
  if (!geo.ok) {
    res.status(403).json({ error: geo.message, distanceMeters: geo.distanceMeters, place: geo.location?.name ?? null });
    return;
  }
  const geoDoc = {
    latitude,
    longitude,
    accuracyMeters: Math.round(accuracy),
    distanceMeters: geo.distanceMeters,
    location: geo.location?._id ?? null,
    locationName: geo.location?.name ?? null,
  };

  await closeStaleSession(device._id, tz, today);
  const open = await Attendance.findOne({ device: device._id, checkOutAt: null }).sort({ checkInAt: -1 });

  if (kind === 'in') {
    if (open) {
      res.status(409).json({ error: 'You are already checked in. Check out first.' });
      return;
    }
    const shift = await shiftFor(device);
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
  } else {
    if (!open) {
      res.status(409).json({ error: 'You are not checked in.' });
      return;
    }
    open.checkOutAt = now;
    open.checkOutGeo = geoDoc as never;
    await open.save();
  }
  console.log(`[attendance] ${device.serialNumber} checked ${kind} at ${geo.location?.name} (${geo.distanceMeters} m)`);
  res.json({ ok: true, place: geo.location?.name ?? null, report: await attendanceReport(device, today) });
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
  const loc = await WorkLocation.create(parsed.data);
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
  loc.set(parsed.data);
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
adminAttendanceRouter.get('/attendance', async (req, res) => {
  const devices = await Device.find({ status: { $ne: 'released' } }).sort({ employeeName: 1 });
  const rows = await Promise.all(
    devices.map(async (d) => {
      const report = await attendanceReport(d, req.query.date);
      const first = report?.sessions[0];
      const last = report?.sessions[report.sessions.length - 1];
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
        place: first?.checkInPlace ?? null,
      };
    }),
  );
  res.json({ rows });
});
