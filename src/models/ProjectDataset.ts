import mongoose from 'mongoose';

const COLLECTION_NAME = 'project_datasets';

const projectDatasetSchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Org', required: true },
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true },
    datasetId: { type: mongoose.Schema.Types.ObjectId, ref: 'Dataset', required: true },
  },
  { timestamps: true }
);

projectDatasetSchema.index({ projectId: 1 });
projectDatasetSchema.index({ projectId: 1, datasetId: 1 }, { unique: true });
projectDatasetSchema.index({ orgId: 1 });

export const ProjectDataset = mongoose.model('ProjectDataset', projectDatasetSchema, COLLECTION_NAME);
