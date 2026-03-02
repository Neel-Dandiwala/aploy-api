import mongoose from 'mongoose';

const COLLECTION_NAME = 'projects';

const projectSchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Org', required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true },
    description: { type: String, default: '' },
    base_model: { type: String, required: true },
    objective: { type: String, required: true },
    visibility: { type: String, default: 'private' },
    auto_fix_enabled: { type: Boolean, default: false },
  },
  { timestamps: true }
);

projectSchema.index({ orgId: 1 });

export const Project = mongoose.model('Project', projectSchema, COLLECTION_NAME);
