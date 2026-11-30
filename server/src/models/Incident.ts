import { Schema, model, type InferSchemaType } from 'mongoose';

/** Security / integrity alerts shown to admins (e.g. the laptop clock was changed). */
const incidentSchema = new Schema(
  {
    device: { type: Schema.Types.ObjectId, ref: 'Device', required: true },
    type: { type: String, enum: ['CLOCK_CHANGED', 'CLOCK_OUT_OF_SYNC'], required: true },
    at: { type: Date, required: true }, // server time
    skewMs: { type: Number, default: null }, // laptop clock minus server clock
    previousSkewMs: { type: Number, default: null },
    autoCheckedOut: { type: Boolean, default: false },
    detail: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

incidentSchema.index({ device: 1, at: -1 });

export type IncidentShape = InferSchemaType<typeof incidentSchema>;
export const Incident = model('Incident', incidentSchema);
