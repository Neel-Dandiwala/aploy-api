import mongoose from 'mongoose';

const COLLECTION_NAME = 'datasets';

const datasetSchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Org', required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true },
    source: { type: mongoose.Schema.Types.Mixed, default: { type: 'upload' } },
    schema_ref: { type: String, default: 'chat' },
    status: { type: String, default: 'ingesting' },
    row_count: { type: Number },
    quality: { type: mongoose.Schema.Types.Mixed },
  },
  { timestamps: true }
);

datasetSchema.index({ orgId: 1 });

export const Dataset = mongoose.model('Dataset', datasetSchema, COLLECTION_NAME);
