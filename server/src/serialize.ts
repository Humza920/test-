import { config } from './config.js';
import type { DeviceDoc } from './models/Device.js';

export function normalizeSerial(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toUpperCase();
}

export function isOnline(lastSeenAt: Date | null | undefined): boolean {
  return !!lastSeenAt && Date.now() - lastSeenAt.getTime() <= config.onlineWindowMs;
}

/** Public shape of a device. Never includes the token hash. */
export function deviceView(d: DeviceDoc) {
  const online = d.status === 'active' && isOnline(d.lastSeenAt);
  return {
    id: String(d._id),
    serialNumber: d.serialNumber,
    detectedSerial: d.detectedSerial ?? null,
    employeeName: d.employeeName,
    employeeEmail: d.employeeEmail ?? null,
    department: d.department ?? null,
    hostname: d.hostname ?? null,
    windowsUser: d.windowsUser ?? null,
    manufacturer: d.manufacturer ?? null,
    model: d.model ?? null,
    osVersion: d.osVersion ?? null,
    timezone: d.timezone ?? 'UTC',
    agentVersion: d.agentVersion ?? null,
    status: d.status,
    online,
    registeredAt: d.registeredAt?.toISOString() ?? null,
    lastSeenAt: d.lastSeenAt?.toISOString() ?? null,
    lastSyncAt: d.lastSyncAt?.toISOString() ?? null,
    clockSkewMs: typeof d.clockSkewMs === 'number' ? d.clockSkewMs : null,
    lastClockTamperAt: d.lastClockTamperAt?.toISOString() ?? null,
    live: online
      ? {
          state: d.live?.state ?? 'UNKNOWN',
          appName: d.live?.appName ?? null,
          processName: d.live?.processName ?? null,
          since: d.live?.since?.toISOString() ?? null,
        }
      : null,
  };
}
