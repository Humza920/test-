import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

const liveSchema = new Schema(
  {
    state: { type: String, default: 'UNKNOWN' }, // ACTIVE | IDLE | LOCKED | PAUSED | ...
    appName: { type: String, default: null },
    processName: { type: String, default: null },
    since: { type: Date, default: null },
  },
  { _id: false },
);

const deviceSchema = new Schema(
  {
    /** Normalized (trimmed, upper-case) serial number. The lookup key for admins. */
    serialNumber: { type: String, required: true, unique: true, index: true },
    /** Serial the agent read from the BIOS, if it differs from what the user typed. */
    detectedSerial: { type: String, default: null },

    employeeName: { type: String, required: true, trim: true },
    employeeEmail: { type: String, default: null, trim: true, lowercase: true },
    department: { type: String, default: null, trim: true },

    hostname: { type: String, default: null },
    windowsUser: { type: String, default: null },
    manufacturer: { type: String, default: null },
    model: { type: String, default: null },
    osVersion: { type: String, default: null },
    timezone: { type: String, default: 'UTC' },
    agentVersion: { type: String, default: null },

    /** Assigned shift (falls back to the default shift when null). */
    shift: { type: Schema.Types.ObjectId, ref: 'Shift', default: null },
    /** Work place this laptop must check in at (any active place when null). */
    location: { type: Schema.Types.ObjectId, ref: 'WorkLocation', default: null },

    /** sha256 of the device token. The raw token is only ever held by the agent. */
    tokenHash: { type: String, default: null, select: false },
    status: { type: String, enum: ['active', 'disabled', 'released'], default: 'active' },

    /** Laptop clock minus server clock at the last sync (ms). */
    clockSkewMs: { type: Number, default: null },
    lastClockTamperAt: { type: Date, default: null },

    registeredAt: { type: Date, default: () => new Date() },
    lastSeenAt: { type: Date, default: null },
    lastSyncAt: { type: Date, default: null },
    live: { type: liveSchema, default: () => ({}) },
  },
  { timestamps: true },
);

deviceSchema.index({ employeeName: 'text', serialNumber: 'text', hostname: 'text' });

export type DeviceShape = InferSchemaType<typeof deviceSchema>;
export type DeviceDoc = HydratedDocument<DeviceShape>;
export const Device = model('Device', deviceSchema);
