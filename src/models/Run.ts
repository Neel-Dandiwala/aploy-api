import mongoose from 'mongoose';

const COLLECTION_NAME = 'runs';

const runSchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Org', required: true },
    projectId: { type: String, required: true },
    scriptVersionId: { type: String },
    datasetVersionId: { type: String },
    type: { type: String, default: 'training', enum: ['training', 'safeguard'] },
    test_passed: { type: Boolean },
    config: { type: mongoose.Schema.Types.Mixed },
    compute: { type: mongoose.Schema.Types.Mixed },
    status: { type: String, required: true },
    workflow_state: { type: String, default: 'queued' },
    validation: { type: mongoose.Schema.Types.Mixed },
    metrics: { type: mongoose.Schema.Types.Mixed },
    checkpoints: { type: [mongoose.Schema.Types.Mixed] },
    duration_sec: { type: Number },
    cost_usd: { type: Number },
    estimated_cost_usd: { type: Number },
    estimated_duration_sec: { type: Number },
    log_tail: { type: [String], default: [] },
    current_step: { type: Number },
    auto_fix_attempts: { type: Number, default: 0 },
    last_error_signature: { type: String },
    attempts: {
      type: [{
        script_version_id: String,
        error_signature: String,
        diff: String,
        reason: String,
        outcome: String,
      }],
      default: [],
    },
  },
  { timestamps: true }
);

runSchema.index({ orgId: 1 });
runSchema.index({ projectId: 1 });

export const Run = mongoose.model('Run', runSchema, COLLECTION_NAME);
