import mongoose from 'mongoose';

const COLLECTION_NAME = 'orgs';

const orgSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    stripeCustomerId: { type: String },
  },
  { timestamps: true }
);

export const Org = mongoose.model('Org', orgSchema, COLLECTION_NAME);
