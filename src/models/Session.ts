import mongoose from 'mongoose';

const COLLECTION_NAME = 'sessions';

const sessionSchema = new mongoose.Schema(
  {
    sessionId: { type: String, required: true, unique: true },
    data: { type: mongoose.Schema.Types.Mixed, required: true },
    expires: { type: Date, required: true },
  },
  { timestamps: true }
);

sessionSchema.index({ expires: 1 }, { expireAfterSeconds: 0 });

export const SessionModel = mongoose.model('Session', sessionSchema, COLLECTION_NAME);
