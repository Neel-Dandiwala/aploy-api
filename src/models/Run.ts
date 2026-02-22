import mongoose from 'mongoose';

const COLLECTION_NAME = 'runs';

const runSchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Org', required: true },
    projectId: { type: String, required: true },
    datasetVersionId: { type: String },
    config: { type: mongoose.Schema.Types.Mixed },
    compute: { type: mongoose.Schema.Types.Mixed },
    status: { type: String, required: true },
    metrics: { type: mongoose.Schema.Types.Mixed },
    checkpoints: { type: [mongoose.Schema.Types.Mixed] },
    duration_sec: { type: Number },
    cost_usd: { type: Number },
    estimated_cost_usd: { type: Number },
    estimated_duration_sec: { type: Number },
  },
  { timestamps: true }
);

runSchema.index({ orgId: 1 });
runSchema.index({ projectId: 1 });

export const Run = mongoose.model('Run', runSchema, COLLECTION_NAME);
