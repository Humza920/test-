import { Schema, model, type InferSchemaType } from 'mongoose';

const eventSchema = new Schema(
  {
    device: { type: Schema.Types.ObjectId, ref: 'Device', required: true },
    clientId: { type: String, required: true },
    type: { type: String, required: true }, // AGENT_START, LOCK, UNLOCK, SLEEP, WAKE, PAUSE, RESUME, ...
    time: { type: Date, required: true },
    detail: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

eventSchema.index({ device: 1, clientId: 1 }, { unique: true });
eventSchema.index({ device: 1, time: 1 });

export type EventShape = InferSchemaType<typeof eventSchema>;
export const ActivityEvent = model('ActivityEvent', eventSchema, 'events');
