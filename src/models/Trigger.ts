import mongoose from 'mongoose';

const COLLECTION_NAME = 'triggers';

const triggerSchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Org', required: true },
    pipelineId: { type: mongoose.Schema.Types.ObjectId, ref: 'Pipeline', required: true },
    name: { type: String, required: true },
    type: { type: String, required: true, enum: ['webhook', 'schedule'] },
    config: {
      webhookSecret: { type: String },
      cron: { type: String },
    },
    status: { type: String, default: 'active', enum: ['active', 'paused'] },
  },
  { timestamps: true }
);

triggerSchema.index({ orgId: 1 });
triggerSchema.index({ type: 1 });

export const Trigger = mongoose.model('Trigger', triggerSchema, COLLECTION_NAME);
