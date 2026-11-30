import { Schema, model, type InferSchemaType } from 'mongoose';

/** Per device, per rule, per local day: how long the limited app was used and how often it was blocked. */
const ruleUsageSchema = new Schema(
  {
    device: { type: Schema.Types.ObjectId, ref: 'Device', required: true },
    rule: { type: Schema.Types.ObjectId, ref: 'AppLimit', required: true },
    date: { type: String, required: true }, // YYYY-MM-DD in the device's time zone
    seconds: { type: Number, default: 0 },
    blockCount: { type: Number, default: 0 },
    lastBlockedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

ruleUsageSchema.index({ device: 1, rule: 1, date: 1 }, { unique: true });

export type RuleUsageShape = InferSchemaType<typeof ruleUsageSchema>;
export const RuleUsage = model('RuleUsage', ruleUsageSchema);
