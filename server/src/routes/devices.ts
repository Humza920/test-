import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { hashToken, newDeviceToken, requireDevice } from '../auth.js';
import { Device } from '../models/Device.js';
import { WorkLocation } from '../models/Location.js';
import { ActivityEvent } from '../models/Event.js';
import { Segment } from '../models/Segment.js';
import { RuleUsage } from '../models/RuleUsage.js';
import { policyForDevice } from '../limits.js';
import { checkClock } from '../integrity.js';
import { Types } from 'mongoose';
import { deviceView, normalizeSerial } from '../serialize.js';
import { parseDay, safeTimeZone } from '../time.js';
import { buildSummary, buildTimeline } from '../aggregate.js';
import { config } from '../config.js';

export const devicesRouter = Router();

/** Tiny fixed-window limiter so the public registration endpoint can't be brute-forced. */
function rateLimit(max: number, windowMs: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip ?? 'unknown';
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || entry.resetAt < now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      if (hits.size > 10_000) hits.clear();
      return next();
    }
    entry.count += 1;
    if (entry.count > max) {
      res.status(429).json({ error: 'Too many attempts. Try again in a minute.' });
      return;
    }
    next();
  };
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

const registerSchema = z.object({
  serialNumber: z
    .string()
    .trim()
    .min(3, 'Serial number must be at least 3 characters')
    .max(64)
    .regex(/^[A-Za-z0-9][A-Za-z0-9 ._\-/]*$/, 'Serial number may only contain letters, digits, spaces and . _ - /'),
  employeeName: z.string().trim().min(2, 'Enter your full name').max(80),
  employeeEmail: z
    .string()
    .trim()
    .max(120)
    .email('Enter a valid email')
    .optional()
    .nullable()
    .or(z.literal('').transform(() => null)),
  department: optionalText(60),
  hostname: optionalText(80),
  windowsUser: optionalText(80),
  manufacturer: optionalText(80),
  model: optionalText(80),
  osVersion: optionalText(80),
  timezone: optionalText(64),
  detectedSerial: optionalText(64),
  agentVersion: optionalText(20),
  /** Work place chosen by the employee (check-in/out is verified against it). */
  locationId: z.string().regex(/^[a-f0-9]{24}$/i, 'Select your work place').optional().nullable(),
});

/** Active work places for the registration dropdown (names only, no coordinates). */
devicesRouter.get('/locations', rateLimit(60, 60_000), async (_req, res) => {
  const list = await WorkLocation.find({ active: true }).sort({ name: 1 }).select('name address').lean();
  res.json({ locations: list.map((l) => ({ id: String(l._id), name: l.name, address: l.address ?? null })) });
});

/**
 * Registers a laptop by serial number and returns a device token (shown once).
 * A serial that is already registered can only be registered again after an
 * admin releases it, so nobody can take over another employee's device.
 */
devicesRouter.post('/devices/register', rateLimit(10, 60_000), async (req, res) => {
  const parsed = registerSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' });
    return;
  }
  const input = parsed.data;
  const serialNumber = normalizeSerial(input.serialNumber);
  const detectedSerial = input.detectedSerial ? normalizeSerial(input.detectedSerial) : null;
  const token = newDeviceToken();

  // A work place is required once the admin has created at least one.
  let locationId: string | null = null;
  if (input.locationId) {
    const place = await WorkLocation.findOne({ _id: input.locationId, active: true });
    if (!place) {
      res.status(400).json({ error: 'The selected work place does not exist. Reload and choose again.' });
      return;
    }
    locationId = String(place._id);
  } else if (await WorkLocation.exists({ active: true })) {
    res.status(400).json({ error: 'Select your work place.' });
    return;
  }

  const fields = {
    employeeName: input.employeeName,
    employeeEmail: input.employeeEmail ?? null,
    department: input.department,
    hostname: input.hostname,
    windowsUser: input.windowsUser,
    manufacturer: input.manufacturer,
    model: input.model,
    osVersion: input.osVersion,
    timezone: safeTimeZone(input.timezone),
    agentVersion: input.agentVersion,
    detectedSerial: detectedSerial && detectedSerial !== serialNumber ? detectedSerial : null,
    tokenHash: hashToken(token),
    status: 'active' as const,
    registeredAt: new Date(),
    location: locationId,
  };

  const existing = await Device.findOne({ serialNumber });
  if (existing && existing.status !== 'released') {
    res.status(409).json({
      error:
        existing.status === 'disabled'
          ? 'This serial number is disabled. Contact your administrator.'
          : 'This serial number is already registered. Ask your administrator to release it first.',
    });
    return;
  }

  let device;
  if (existing) {
    existing.set(fields);
    device = await existing.save();
  } else {
    try {
      device = await Device.create({ serialNumber, ...fields });
    } catch (err) {
      if ((err as { code?: number }).code === 11000) {
        res.status(409).json({ error: 'This serial number is already registered.' });
        return;
      }
      throw err;
    }
  }
  console.log(`[server] device registered: ${serialNumber} (${input.employeeName})`);
  res.status(201).json({ device: deviceView(device), deviceToken: token });
});

/** Lets an agent verify its token and fetch its own registration. */
devicesRouter.get('/device/me', requireDevice, (req, res) => {
  res.json({ device: deviceView(req.device!) });
});

const isoDate = z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid date');

const ingestSchema = z.object({
  agentVersion: z.string().max(20).optional(),
  clientTime: isoDate.optional(),
  status: z
    .object({
      state: z.string().max(20),
      appName: z.string().max(120).nullable().optional(),
      processName: z.string().max(120).nullable().optional(),
      since: isoDate.nullable().optional(),
    })
    .optional(),
  segments: z
    .array(
      z.object({
        clientId: z.string().min(1).max(64).regex(/^[A-Za-z0-9:_-]+$/),
        appName: z.string().min(1).max(120),
        processName: z.string().min(1).max(120),
        category: z.string().max(30).optional(),
        context: z.string().max(80).nullable().optional(),
        state: z.enum(['ACTIVE', 'IDLE']),
        startTime: isoDate,
        endTime: isoDate,
        durationSeconds: z.number().nonnegative(),
        open: z.boolean().optional(),
      }),
    )
    .max(1000)
    .default([]),
  events: z
    .array(
      z.object({
        clientId: z.string().min(1).max(64).regex(/^[A-Za-z0-9:_-]+$/),
        type: z.string().min(1).max(30),
        time: isoDate,
        detail: z.string().max(200).nullable().optional(),
      }),
    )
    .max(1000)
    .default([]),
  /** Cumulative per-day usage of each limited app (absolute values, so retries are safe). */
  ruleUsage: z
    .array(
      z.object({
        ruleId: z.string().regex(/^[a-f0-9]{24}$/i),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        seconds: z.number().nonnegative().max(86400 * 2),
        blockCount: z.number().int().nonnegative().max(100000),
        lastBlockedAt: isoDate.nullable().optional(),
      }),
    )
    .max(500)
    .default([]),
});

/**
 * The employee's own report, read from MongoDB (the single source of truth).
 * The agent calls these with its device token on behalf of the employee's browser.
 */
devicesRouter.get('/device/summary', requireDevice, async (req, res) => {
  const device = req.device!;
  const day = parseDay(req.query.date, device.timezone ?? 'UTC');
  if (!day) {
    res.status(400).json({ error: 'date must be a valid YYYY-MM-DD' });
    return;
  }
  res.json(await buildSummary(device._id, day, config.dailyTargetSeconds, device.timezone ?? 'UTC'));
});

devicesRouter.get('/device/timeline', requireDevice, async (req, res) => {
  const device = req.device!;
  const day = parseDay(req.query.date, device.timezone ?? 'UTC');
  if (!day) {
    res.status(400).json({ error: 'date must be a valid YYYY-MM-DD' });
    return;
  }
  res.json(await buildTimeline(device._id, day));
});

/** Policy (app limits) for the calling agent. Also returned by every ingest. */
devicesRouter.get('/device/policy', requireDevice, async (req, res) => {
  res.json(await policyForDevice(req.device!._id));
});

/** Agents push batches of segments/events. Upserts make retries safe. */
devicesRouter.post('/ingest', requireDevice, async (req, res) => {
  const parsed = ingestSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid payload' });
    return;
  }
  const device = req.device!;
  const { segments, events, status, agentVersion, ruleUsage, clientTime } = parsed.data;
  if (clientTime) await checkClock(device, new Date(clientTime), new Date());

  if (ruleUsage.length > 0) {
    await RuleUsage.bulkWrite(
      ruleUsage.map((u) => ({
        updateOne: {
          filter: { device: device._id, rule: new Types.ObjectId(u.ruleId), date: u.date },
          update: {
            $max: {
              seconds: u.seconds,
              blockCount: u.blockCount,
              ...(u.lastBlockedAt ? { lastBlockedAt: new Date(u.lastBlockedAt) } : {}),
            },
          },
          upsert: true,
        },
      })),
      { ordered: false },
    );
  }

  if (segments.length > 0) {
    await Segment.bulkWrite(
      segments.map((s) => ({
        updateOne: {
          filter: { device: device._id, clientId: s.clientId },
          update: {
            $set: {
              appName: s.appName,
              processName: s.processName,
              category: s.category ?? 'other',
              context: s.context ?? null,
              state: s.state,
              startTime: new Date(s.startTime),
              endTime: new Date(s.endTime),
              durationSeconds: s.durationSeconds,
              open: s.open ?? false,
            },
          },
          upsert: true,
        },
      })),
      { ordered: false },
    );
  }
  if (events.length > 0) {
    await ActivityEvent.bulkWrite(
      events.map((e) => ({
        updateOne: {
          filter: { device: device._id, clientId: e.clientId },
          update: { $setOnInsert: { type: e.type, time: new Date(e.time), detail: e.detail ?? null } },
          upsert: true,
        },
      })),
      { ordered: false },
    );
  }

  const now = new Date();
  await Device.updateOne(
    { _id: device._id },
    {
      $set: {
        lastSeenAt: now,
        lastSyncAt: now,
        ...(agentVersion ? { agentVersion } : {}),
        ...(status
          ? {
              live: {
                state: status.state,
                appName: status.appName ?? null,
                processName: status.processName ?? null,
                since: status.since ? new Date(status.since) : null,
              },
            }
          : {}),
      },
    },
  );
  res.json({
    ok: true,
    accepted: { segments: segments.length, events: events.length, ruleUsage: ruleUsage.length },
    serverTime: now.toISOString(),
    policy: await policyForDevice(device._id),
  });
});
