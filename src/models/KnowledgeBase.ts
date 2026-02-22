import mongoose from 'mongoose';

const COLLECTION_NAME = 'knowledge_bases';

const knowledgeBaseSchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Org', required: true },
    name: { type: String, required: true },
    source: {
      type: { type: String, default: 'upload' },
      bucket: String,
      prefix: String,
      credentialId: mongoose.Schema.Types.ObjectId,
    },
    chunkConfig: {
      size: { type: Number, default: 512 },
      overlap: { type: Number, default: 64 },
    },
    embeddingModel: { type: String, default: 'text-embedding-3-small' },
    embeddingDimension: { type: Number, default: 1536 },
    status: { type: String, default: 'pending', enum: ['pending', 'ingesting', 'ready', 'failed'] },
    chunkCount: { type: Number },
    errorMessage: { type: String },
  },
  { timestamps: true }
);

knowledgeBaseSchema.index({ orgId: 1 });

export const KnowledgeBase = mongoose.model('KnowledgeBase', knowledgeBaseSchema, COLLECTION_NAME);
