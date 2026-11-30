import { Schema, model, type InferSchemaType } from 'mongoose';

const segmentSchema = new Schema(
  {
    device: { type: Schema.Types.ObjectId, ref: 'Device', required: true },
    /** "<agent install id>:<local row id>"; (device, clientId) makes ingest idempotent. */
    clientId: { type: String, required: true },
    appName: { type: String, required: true },
    processName: { type: String, required: true },
    category: { type: String, default: 'other' },
    context: { type: String, default: null },
    state: { type: String, enum: ['ACTIVE', 'IDLE'], required: true },
    startTime: { type: Date, required: true },
    endTime: { type: Date, required: true },
    durationSeconds: { type: Number, required: true, min: 0 },
    open: { type: Boolean, default: false },
  },
  { timestamps: true },
);

segmentSchema.index({ device: 1, clientId: 1 }, { unique: true });
segmentSchema.index({ device: 1, startTime: 1 });
segmentSchema.index({ device: 1, endTime: 1 });

export type SegmentShape = InferSchemaType<typeof segmentSchema>;
export const Segment = model('Segment', segmentSchema);
