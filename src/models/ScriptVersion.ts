import mongoose from 'mongoose';

const COLLECTION_NAME = 'script_versions';

const scriptVersionSchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Org', required: true },
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true },
    version: { type: Number, required: true },
    source: {
      type: String,
      enum: ['manual', 'ai_chat', 'auto_fix', 'test_generated'],
      default: 'manual',
    },
    parentVersionId: { type: String },
    code: { type: String, required: true, default: '' },
    config: { type: mongoose.Schema.Types.Mixed },
    change_summary: { type: String },
    validation: {
      type: mongoose.Schema.Types.Mixed,
      default: {
        passed: false,
        errors: [],
        warnings: [],
      },
    },
  },
  { timestamps: true }
);

scriptVersionSchema.index({ projectId: 1 });
scriptVersionSchema.index({ projectId: 1, version: 1 }, { unique: true });
scriptVersionSchema.index({ orgId: 1 });

export const ScriptVersion = mongoose.model('ScriptVersion', scriptVersionSchema, COLLECTION_NAME);
