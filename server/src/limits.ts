import type { Types } from 'mongoose';
import { AppLimit, type AppLimitDoc } from './models/AppLimit.js';
import { RuleUsage } from './models/RuleUsage.js';

export function normalizeProcess(p: string): string {
  return p.trim().toLowerCase().replace(/\.exe$/, '');
}

export function limitView(l: AppLimitDoc) {
  return {
    id: String(l._id),
    scope: l.device ? ('device' as const) : ('global' as const),
    name: l.name,
    processes: l.processes,
    keywords: l.keywords,
    dailyLimitMinutes: l.dailyLimitMinutes,
    warnMinutesBefore: l.warnMinutesBefore ?? 5,
    message: l.message ?? null,
    enabled: l.enabled,
    updatedAt: (l as unknown as { updatedAt?: Date }).updatedAt?.toISOString() ?? null,
  };
}

/** Rules in force for a device: its own rules plus global ones. */
export async function rulesForDevice(deviceId: Types.ObjectId) {
  const rules = await AppLimit.find({ $or: [{ device: deviceId }, { device: null }] }).sort({ device: -1, name: 1 });
  return rules;
}

/** Compact policy sent to the agent with every sync. */
export async function policyForDevice(deviceId: Types.ObjectId) {
  const rules = await rulesForDevice(deviceId);
  return {
    rules: rules
      .filter((r) => r.enabled)
      .map((r) => ({
        id: String(r._id),
        name: r.name,
        processes: r.processes,
        keywords: r.keywords,
        dailyLimitMinutes: r.dailyLimitMinutes,
        warnMinutesBefore: r.warnMinutesBefore ?? 5,
        message: r.message ?? null,
      })),
  };
}

/** Rules for a device with that day's usage, for the admin panel. */
export async function limitsWithUsage(deviceId: Types.ObjectId, date: string) {
  const rules = await rulesForDevice(deviceId);
  const usage = await RuleUsage.find({ device: deviceId, date }).lean();
  const byRule = new Map(usage.map((u) => [String(u.rule), u]));
  return rules.map((r) => {
    const u = byRule.get(String(r._id));
    const usedSeconds = Math.round(u?.seconds ?? 0);
    return {
      ...limitView(r),
      usage: {
        date,
        usedSeconds,
        blockCount: u?.blockCount ?? 0,
        lastBlockedAt: u?.lastBlockedAt?.toISOString() ?? null,
        blocked: r.enabled && usedSeconds >= r.dailyLimitMinutes * 60,
      },
    };
  });
}
