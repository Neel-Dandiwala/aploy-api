import mongoose from 'mongoose';

const evaluationSchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Org', required: true },
    runId: { type: String, required: true },
    eval_suite: { type: [String], default: [] },
    status: { type: String, required: true },
    metrics: { type: mongoose.Schema.Types.Mixed },
  },
  { timestamps: true }
);

evaluationSchema.index({ orgId: 1 });
evaluationSchema.index({ runId: 1 });

export const Evaluation = mongoose.model('Evaluation', evaluationSchema, 'evaluations');
