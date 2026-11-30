import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { buildSummary, buildTimeline, dayTotals } from '../aggregate.js';
import { requireAdmin } from '../auth.js';
import { config } from '../config.js';
import { Device, type DeviceDoc } from '../models/Device.js';
import { ActivityEvent } from '../models/Event.js';
import { Segment } from '../models/Segment.js';
import { AppLimit } from '../models/AppLimit.js';
import { RuleUsage } from '../models/RuleUsage.js';
import { Attendance } from '../models/Attendance.js';
import { Incident } from '../models/Incident.js';
import { limitsWithUsage, limitView, normalizeProcess } from '../limits.js';
import { deviceView, normalizeSerial } from '../serialize.js';
import { parseDay, todayIn } from '../time.js';

export const adminRouter = Router();
adminRouter.use(requireAdmin);

// ---- App time limits --------------------------------------------------------

const limitSchema = z
  .object({
    name: z.string().trim().min(1, 'Give the limit a name').max(60),
    processes: z
      .array(z.string().trim().min(1).max(80))
      .max(20)
      .default([])
      .transform((list) => [...new Set(list.map(normalizeProcess).filter(Boolean))]),
    keywords: z
      .array(z.string().trim().min(2).max(60))
      .max(20)
      .default([])
      .transform((list) => [...new Set(list.map((k) => k.toLowerCase()))]),
    dailyLimitMinutes: z.number().int().min(0).max(1440),
    warnMinutesBefore: z.number().int().min(0).max(120).default(5),
    message: z.string().trim().max(200).nullable().optional(),
    enabled: z.boolean().default(true),
  })
  .refine((v) => v.processes.length > 0 || v.keywords.length > 0, {
    message: 'Add at least one app process (e.g. WhatsApp.exe) or website keyword (e.g. youtube)',
  });

function bad(res: Response, err: z.ZodError): void {
  res.status(400).json({ error: err.issues[0]?.message ?? 'Invalid request' });
}

/** Limits that apply to every device. */
adminRouter.get('/limits', async (_req, res) => {
  const rules = await AppLimit.find({ device: null }).sort({ name: 1 });
  res.json({ limits: rules.map(limitView) });
});

adminRouter.post('/limits', async (req, res) => {
  const parsed = limitSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, parsed.error);
  const rule = await AppLimit.create({ ...parsed.data, device: null });
  res.status(201).json({ limit: limitView(rule) });
});

/** Limits in force for one device (its own + global) with that day's usage. */
adminRouter.get('/devices/:serial/limits', async (req, res) => {
  const device = await findBySerial(req, res);
  if (!device) return;
  const tz = device.timezone ?? 'UTC';
  const date = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : todayIn(tz);
  res.json({ date, limits: await limitsWithUsage(device._id, date) });
});

adminRouter.post('/devices/:serial/limits', async (req, res) => {
  const parsed = limitSchema.safeParse(req.body ?? {});
  if (!parsed.success) return bad(res, parsed.error);
  const device = await findBySerial(req, res);
  if (!device) return;
  const rule = await AppLimit.create({ ...parsed.data, device: device._id });
  res.status(201).json({ limit: limitView(rule) });
});

adminRouter.patch('/limits/:id', async (req, res) => {
  if (!/^[a-f0-9]{24}$/i.test(String(req.params.id))) {
    res.status(404).json({ error: 'Limit not found' });
    return;
  }
  const partial = z
    .object({
      name: z.string().trim().min(1).max(60).optional(),
      processes: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
      keywords: z.array(z.string().trim().min(2).max(60)).max(20).optional(),
      dailyLimitMinutes: z.number().int().min(0).max(1440).optional(),
      warnMinutesBefore: z.number().int().min(0).max(120).optional(),
      message: z.string().trim().max(200).nullable().optional(),
      enabled: z.boolean().optional(),
    })
    .safeParse(req.body ?? {});
  if (!partial.success) return bad(res, partial.error);
  const rule = await AppLimit.findById(req.params.id);
  if (!rule) {
    res.status(404).json({ error: 'Limit not found' });
    return;
  }
  const p = partial.data;
  rule.set({
    ...p,
    ...(p.processes ? { processes: [...new Set(p.processes.map(normalizeProcess))] } : {}),
    ...(p.keywords ? { keywords: [...new Set(p.keywords.map((k) => k.toLowerCase()))] } : {}),
  });
  if (rule.processes.length === 0 && rule.keywords.length === 0) {
    res.status(400).json({ error: 'A limit needs at least one process or keyword' });
    return;
  }
  await rule.save();
  res.json({ limit: limitView(rule) });
});

adminRouter.delete('/limits/:id', async (req, res) => {
  if (!/^[a-f0-9]{24}$/i.test(String(req.params.id))) {
    res.status(404).json({ error: 'Limit not found' });
    return;
  }
  const rule = await AppLimit.findByIdAndDelete(req.params.id);
  if (!rule) {
    res.status(404).json({ error: 'Limit not found' });
    return;
  }
  await RuleUsage.deleteMany({ rule: rule._id });
  res.json({ ok: true });
});

adminRouter.get('/session', (_req, res) => {
  res.json({ ok: true });
});

async function findBySerial(req: Request, res: Response): Promise<DeviceDoc | null> {
  const serial = normalizeSerial(String(req.params.serial ?? ''));
  const device = await Device.findOne({ serialNumber: serial });
  if (!device) {
    res.status(404).json({ error: `No device registered with serial number "${serial}"` });
    return null;
  }
  return device;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** All devices with today's totals (each device's "today" in its own time zone). */
adminRouter.get('/devices', async (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const filter = search
    ? {
        $or: ['serialNumber', 'employeeName', 'employeeEmail', 'department', 'hostname'].map((field) => ({
          [field]: { $regex: escapeRegex(search), $options: 'i' },
        })),
      }
    : {};
  const devices = await Device.find(filter).sort({ lastSeenAt: -1, registeredAt: -1 }).limit(500);
  const rows = await Promise.all(
    devices.map(async (d) => {
      const day = parseDay(req.query.date, d.timezone ?? 'UTC')!;
      const totals = day ? await dayTotals(d._id, day) : { activeSeconds: 0, idleSeconds: 0 };
      return { ...deviceView(d), today: { date: day?.date ?? null, ...totals } };
    }),
  );
  const online = rows.filter((r) => r.online).length;
  res.json({
    devices: rows,
    totals: {
      registered: rows.length,
      online,
      activeSeconds: rows.reduce((n, r) => n + r.today.activeSeconds, 0),
      idleSeconds: rows.reduce((n, r) => n + r.today.idleSeconds, 0),
    },
    dailyTargetSeconds: config.dailyTargetSeconds,
  });
});

adminRouter.get('/devices/:serial', async (req, res) => {
  const device = await findBySerial(req, res);
  if (!device) return;
  const [segmentCount, eventCount, firstSegment] = await Promise.all([
    Segment.countDocuments({ device: device._id }),
    ActivityEvent.countDocuments({ device: device._id }),
    Segment.findOne({ device: device._id }).sort({ startTime: 1 }).select('startTime').lean(),
  ]);
  res.json({
    device: deviceView(device),
    stats: { segmentCount, eventCount, trackingSince: firstSegment?.startTime?.toISOString() ?? null },
    dailyTargetSeconds: config.dailyTargetSeconds,
  });
});

adminRouter.get('/devices/:serial/summary', async (req, res) => {
  const device = await findBySerial(req, res);
  if (!device) return;
  const day = parseDay(req.query.date, device.timezone ?? 'UTC');
  if (!day) {
    res.status(400).json({ error: 'date must be a valid YYYY-MM-DD' });
    return;
  }
  res.json(await buildSummary(device._id, day, config.dailyTargetSeconds, device.timezone ?? 'UTC'));
});

adminRouter.get('/devices/:serial/timeline', async (req, res) => {
  const device = await findBySerial(req, res);
  if (!device) return;
  const day = parseDay(req.query.date, device.timezone ?? 'UTC');
  if (!day) {
    res.status(400).json({ error: 'date must be a valid YYYY-MM-DD' });
    return;
  }
  res.json(await buildTimeline(device._id, day));
});

const patchSchema = z.object({
  status: z.enum(['active', 'disabled']).optional(),
  employeeName: z.string().trim().min(2).max(80).optional(),
  employeeEmail: z.string().trim().email().max(120).nullable().optional().or(z.literal('').transform(() => null)),
  department: z.string().trim().max(60).nullable().optional(),
});

adminRouter.patch('/devices/:serial', async (req, res) => {
  const parsed = patchSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' });
    return;
  }
  const device = await findBySerial(req, res);
  if (!device) return;
  if (device.status === 'released' && parsed.data.status) {
    res.status(409).json({ error: 'This device was released. The employee must register it again.' });
    return;
  }
  device.set(parsed.data);
  await device.save();
  res.json({ device: deviceView(device) });
});

/** Integrity alerts (e.g. clock changed) for a device, newest first. */
adminRouter.get('/devices/:serial/incidents', async (req, res) => {
  const device = await findBySerial(req, res);
  if (!device) return;
  const list = await Incident.find({ device: device._id }).sort({ at: -1 }).limit(100).lean();
  res.json({
    incidents: list.map((i) => ({
      id: String(i._id),
      type: i.type,
      at: i.at.toISOString(),
      skewMs: i.skewMs ?? null,
      previousSkewMs: i.previousSkewMs ?? null,
      autoCheckedOut: !!i.autoCheckedOut,
      detail: i.detail ?? null,
    })),
  });
});

/** Revokes the device token but keeps the history, so the serial can be registered again. */
adminRouter.post('/devices/:serial/release', async (req, res) => {
  const device = await findBySerial(req, res);
  if (!device) return;
  device.set({ tokenHash: null, status: 'released', live: {} });
  await device.save();
  res.json({ device: deviceView(device) });
});

/** Deletes the device and all of its activity data. */
adminRouter.delete('/devices/:serial', async (req, res) => {
  const device = await findBySerial(req, res);
  if (!device) return;
  const [segments, events] = await Promise.all([
    Segment.deleteMany({ device: device._id }),
    ActivityEvent.deleteMany({ device: device._id }),
    AppLimit.deleteMany({ device: device._id }),
    RuleUsage.deleteMany({ device: device._id }),
    Attendance.deleteMany({ device: device._id }),
    Incident.deleteMany({ device: device._id }),
  ]);
  await device.deleteOne();
  res.json({ ok: true, deleted: { segments: segments.deletedCount, events: events.deletedCount } });
});

