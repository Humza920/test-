import { Schema, model, type InferSchemaType } from 'mongoose';

/**
 * Final attendance result of one device for one past day (PRESENT/COMPLETE,
 * SHORT, MISSING, ABSENT, OFF_DAY...). Written once the day is over, so the
 * history stays as it was even if the shift is changed later, and absent days
 * have a record too. Punches themselves stay in the `attendances` collection.
 */
const attendanceDaySchema = new Schema(
  {
    device: { type: Schema.Types.ObjectId, ref: 'Device', required: true },
    date: { type: String, required: true }, // YYYY-MM-DD in the device's time zone
    status: { type: String, required: true },
    requiredSeconds: { type: Number, default: 0 },
    attendedSeconds: { type: Number, default: 0 },
    activeSecondsInWindow: { type: Number, default: 0 },
    firstCheckIn: { type: Date, default: null },
    lastCheckOut: { type: Date, default: null },
    sessionCount: { type: Number, default: 0 },
    missedCheckIns: { type: Number, default: 0 },
    missedCheckOuts: { type: Number, default: 0 },
    place: { type: String, default: null },
    shiftName: { type: String, default: null },
    shiftWindow: { type: String, default: null }, // "09:00–21:00"
    finalizedAt: { type: Date, required: true },
  },
  { timestamps: true },
);

attendanceDaySchema.index({ device: 1, date: 1 }, { unique: true });
attendanceDaySchema.index({ date: 1 });

export type AttendanceDayShape = InferSchemaType<typeof attendanceDaySchema>;
export const AttendanceDay = model('AttendanceDay', attendanceDaySchema, 'attendancedays');
