import { Schema, model, type InferSchemaType } from 'mongoose';

const geoSchema = new Schema(
  {
    latitude: Number,
    longitude: Number,
    accuracyMeters: Number,
    distanceMeters: Number,
    location: { type: Schema.Types.ObjectId, ref: 'WorkLocation', default: null },
    locationName: { type: String, default: null },
    /** How the place was verified: 'gps' (OS location in the geofence) or 'wifi' (office Wi-Fi seen). */
    method: { type: String, default: null },
    wifiMatches: { type: Number, default: null },
  },
  { _id: false },
);

/**
 * One check-in / check-out pair. Several per day are allowed (e.g. lunch break).
 * A pair with a forgotten punch is kept and flagged, so the day shows as MISSING:
 *  - missedCheckIn:  the employee only checked out (checkInAt is null).
 *  - missedCheckOut: the session was still open when its shift ended; it is closed
 *    automatically at the shift end (checkOutAt) but that time is not a real punch.
 */
const attendanceSchema = new Schema(
  {
    device: { type: Schema.Types.ObjectId, ref: 'Device', required: true },
    date: { type: String, required: true }, // local YYYY-MM-DD of the first punch
    checkInAt: { type: Date, default: null },
    checkInGeo: { type: geoSchema, default: null },
    checkOutAt: { type: Date, default: null },
    checkOutGeo: { type: geoSchema, default: null },
    missedCheckIn: { type: Boolean, default: false },
    missedCheckOut: { type: Boolean, default: false },
  },
  { timestamps: true },
);

attendanceSchema.index({ device: 1, date: 1 });
attendanceSchema.index({ device: 1, checkOutAt: 1 });

export type AttendanceShape = InferSchemaType<typeof attendanceSchema>;
export const Attendance = model('Attendance', attendanceSchema);
