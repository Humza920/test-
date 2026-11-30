import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

/** An office / work place defined by the admin. Check-in and check-out must happen inside it. */
const locationSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    address: { type: String, default: null, trim: true },
    latitude: { type: Number, required: true, min: -90, max: 90 },
    longitude: { type: Number, required: true, min: -180, max: 180 },
    radiusMeters: { type: Number, required: true, min: 25, max: 5000, default: 150 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);

export type LocationShape = InferSchemaType<typeof locationSchema>;
export type LocationDoc = HydratedDocument<LocationShape>;
export const WorkLocation = model('WorkLocation', locationSchema, 'locations');
