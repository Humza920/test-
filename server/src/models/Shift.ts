import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

/**
 * A flexible shift: employees may work any time inside [windowStart, windowEnd]
 * (local time of the device) but must complete `requiredMinutes` in that window.
 * A window whose end is before its start runs overnight (e.g. 21:00–06:00).
 */
const shiftSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    windowStart: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ }, // "09:00"
    windowEnd: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ }, // "21:00"
    requiredMinutes: { type: Number, required: true, min: 15, max: 1440 },
    /** 0 = Sunday ... 6 = Saturday */
    workDays: { type: [Number], default: [1, 2, 3, 4, 5] },
    /** Used for devices without an assigned shift. */
    isDefault: { type: Boolean, default: false },
  },
  { timestamps: true },
);

export type ShiftShape = InferSchemaType<typeof shiftSchema>;
export type ShiftDoc = HydratedDocument<ShiftShape>;
export const Shift = model('Shift', shiftSchema);
