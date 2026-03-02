import mongoose from 'mongoose';

const COLLECTION_NAME = 'chats';

const chatSchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Org', required: true },
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true },
    title: { type: String, default: 'New chat' },
  },
  { timestamps: true }
);

chatSchema.index({ projectId: 1, createdAt: -1 });
chatSchema.index({ orgId: 1 });

export const Chat = mongoose.model('Chat', chatSchema, COLLECTION_NAME);
