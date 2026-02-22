import mongoose from 'mongoose';

const COLLECTION_NAME = 'deployments';

const deploymentSchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Org', required: true },
    modelVersionId: { type: String, required: true },
    type: { type: String, default: 'api' },
    config: { type: mongoose.Schema.Types.Mixed },
    status: { type: String, required: true },
    endpoint_url: { type: String },
  },
  { timestamps: true }
);

deploymentSchema.index({ orgId: 1 });

export const Deployment = mongoose.model('Deployment', deploymentSchema, COLLECTION_NAME);
