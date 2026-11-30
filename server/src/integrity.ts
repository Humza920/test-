import { Attendance } from './models/Attendance.js';
import { Device, type DeviceDoc } from './models/Device.js';
import { Incident } from './models/Incident.js';

/** A laptop clock this far from server time is considered wrong. */
export const MAX_SKEW_MS = 5 * 60_000;
/** A jump of the laptop clock relative to the server by more than this = clock was changed. */
const JUMP_MS = 2 * 60_000;

function fmt(ms: number): string {
  const abs = Math.abs(ms);
  const sign = ms >= 0 ? 'ahead' : 'behind';
  if (abs >= 86_400_000) return `${(abs / 86_400_000).toFixed(1)} days ${sign}`;
  if (abs >= 3_600_000) return `${(abs / 3_600_000).toFixed(1)} h ${sign}`;
  return `${Math.round(abs / 60_000)} min ${sign}`;
}

/**
 * Compares the laptop's clock with the server's on every sync. Server time is
 * authoritative for attendance, so a changed laptop clock cannot move check-in
 * or check-out times. When a change is detected an incident is recorded for the
 * admin and any open check-in is closed immediately (at server time).
 */
export async function checkClock(device: DeviceDoc, clientTime: Date, serverNow: Date): Promise<void> {
  const skew = clientTime.getTime() - serverNow.getTime();
  const prev = typeof device.clockSkewMs === 'number' ? device.clockSkewMs : null;

  let type: 'CLOCK_CHANGED' | 'CLOCK_OUT_OF_SYNC' | null = null;
  if (prev === null) {
    if (Math.abs(skew) > MAX_SKEW_MS) type = 'CLOCK_OUT_OF_SYNC';
  } else if (Math.abs(skew - prev) > JUMP_MS) {
    type = 'CLOCK_CHANGED';
  }

  const update: Record<string, unknown> = { clockSkewMs: skew };
  if (type) {
    const open = await Attendance.findOne({ device: device._id, checkOutAt: null }).sort({ checkInAt: -1 });
    if (open) {
      open.checkOutAt = new Date(Math.max(open.checkInAt?.getTime() ?? 0, serverNow.getTime()));
      open.checkOutGeo = { locationName: 'Auto: laptop clock was changed' } as never;
      await open.save();
    }
    await Incident.create({
      device: device._id,
      type,
      at: serverNow,
      skewMs: skew,
      previousSkewMs: prev,
      autoCheckedOut: !!open,
      detail:
        type === 'CLOCK_CHANGED'
          ? `Laptop clock moved from ${prev === null ? 'unknown' : fmt(prev)} to ${fmt(skew)} compared with server time.`
          : `Laptop clock is ${fmt(skew)} compared with server time.`,
    });
    update.lastClockTamperAt = serverNow;
    console.warn(`[integrity] ${device.serialNumber}: ${type} (skew ${fmt(skew)})${open ? ', auto check-out' : ''}`);
  }
  await Device.updateOne({ _id: device._id }, { $set: update });
  device.set(update);
}
