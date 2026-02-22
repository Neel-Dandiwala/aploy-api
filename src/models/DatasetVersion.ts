import mongoose from 'mongoose';

const COLLECTION_NAME = 'dataset_versions';

const datasetVersionSchema = new mongoose.Schema(
  {
    datasetId: { type: mongoose.Schema.Types.ObjectId, ref: 'Dataset', required: true },
    tag: { type: String, default: 'v1' },
    status: { type: String, required: true, enum: ['ingesting', 'ready', 'failed'] },
    row_count: { type: Number },
    sourceSnapshot: { type: mongoose.Schema.Types.Mixed },
    errorMessage: { type: String },
  },
  { timestamps: true }
);

datasetVersionSchema.index({ datasetId: 1 });
datasetVersionSchema.index({ datasetId: 1, tag: 1 }, { unique: true });

export const DatasetVersion = mongoose.model('DatasetVersion', datasetVersionSchema, COLLECTION_NAME);
