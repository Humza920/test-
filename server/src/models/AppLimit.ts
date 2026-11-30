import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

/**
 * A daily time limit set by an admin. `device: null` applies to every device.
 * A rule matches when the foreground process is in `processes`, or when the
 * foreground app is a web browser whose window title contains one of `keywords`
 * (e.g. "youtube"). Titles are only matched on the laptop, never uploaded.
 */
const appLimitSchema = new Schema(
  {
    device: { type: Schema.Types.ObjectId, ref: 'Device', default: null, index: true },
    name: { type: String, required: true, trim: true },
    processes: { type: [String], default: [] }, // lower-case, without .exe
    keywords: { type: [String], default: [] }, // lower-case title keywords (browsers only)
    dailyLimitMinutes: { type: Number, required: true, min: 0, max: 1440 }, // 0 = always blocked
    /** Warn the employee this many minutes before the limit (0 = no warning). */
    warnMinutesBefore: { type: Number, default: 5, min: 0, max: 120 },
    /** Optional text shown to the employee when the app is blocked. */
    message: { type: String, default: null, trim: true },
    enabled: { type: Boolean, default: true },
  },
  { timestamps: true },
);

export type AppLimitShape = InferSchemaType<typeof appLimitSchema>;
export type AppLimitDoc = HydratedDocument<AppLimitShape>;
export const AppLimit = model('AppLimit', appLimitSchema);
