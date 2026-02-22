import mongoose from 'mongoose';

const COLLECTION_NAME = 'users';

const userSchema = new mongoose.Schema(
  {
    googleId: { type: String, required: true, unique: true },
    email: { type: String, required: true },
    name: { type: String },
    picture: { type: String },
    mfaEnabled: { type: Boolean, default: false },
    mfaSecret: { type: String },
    defaultOrgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Org' },
  },
  { timestamps: true }
);

export const User = mongoose.model('User', userSchema, COLLECTION_NAME);
