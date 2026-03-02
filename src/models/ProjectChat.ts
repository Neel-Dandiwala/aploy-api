import mongoose from 'mongoose';

const COLLECTION_NAME = 'project_chats';

const projectChatSchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Org', required: true },
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true },
    role: { type: String, required: true, enum: ['user', 'assistant', 'system'] },
    content: { type: String, required: true },
  },
  { timestamps: true }
);

projectChatSchema.index({ projectId: 1, createdAt: 1 });
projectChatSchema.index({ orgId: 1 });

export const ProjectChat = mongoose.model('ProjectChat', projectChatSchema, COLLECTION_NAME);
