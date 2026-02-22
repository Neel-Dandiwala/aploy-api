import mongoose from 'mongoose';

const COLLECTION_NAME = 'model_versions';

const modelVersionSchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Org', required: true },
    projectId: { type: String, required: true },
    runId: { type: String, required: true },
    datasetVersionId: { type: String },
    lineage: { type: mongoose.Schema.Types.Mixed },
    metrics_summary: { type: mongoose.Schema.Types.Mixed },
  },
  { timestamps: true }
);

modelVersionSchema.index({ orgId: 1 });

export const ModelVersion = mongoose.model('ModelVersion', modelVersionSchema, COLLECTION_NAME);
