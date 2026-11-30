import { Schema, model, type InferSchemaType } from 'mongoose';

const geoSchema = new Schema(
  {
    latitude: Number,
    longitude: Number,
    accuracyMeters: Number,
    distanceMeters: Number,
    location: { type: Schema.Types.ObjectId, ref: 'WorkLocation', default: null },
    locationName: { type: String, default: null },
  },
  { _id: false },
);

/** One check-in / check-out pair. Several per day are allowed (e.g. lunch break). */
const attendanceSchema = new Schema(
  {
    device: { type: Schema.Types.ObjectId, ref: 'Device', required: true },
    date: { type: String, required: true }, // local YYYY-MM-DD of the check-in
    checkInAt: { type: Date, required: true },
    checkInGeo: { type: geoSchema, required: true },
    checkOutAt: { type: Date, default: null },
    checkOutGeo: { type: geoSchema, default: null },
  },
  { timestamps: true },
);

attendanceSchema.index({ device: 1, date: 1 });
attendanceSchema.index({ device: 1, checkOutAt: 1 });

export type AttendanceShape = InferSchemaType<typeof attendanceSchema>;
export const Attendance = model('Attendance', attendanceSchema);
