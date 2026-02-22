import mongoose from 'mongoose';
import { encryptCredentials } from '../lib/encrypt';

const COLLECTION_NAME = 'org_credentials';

const orgCredentialSchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Org', required: true },
    name: { type: String, required: true },
    type: { type: String, required: true, enum: ['s3', 'gcs', 'hf'] },
    encryptedPayload: { type: String, required: true },
    status: { type: String, default: 'pending', enum: ['pending', 'ok', 'error'] },
    lastTestedAt: { type: Date },
  },
  { timestamps: true }
);

orgCredentialSchema.index({ orgId: 1 });

export const OrgCredential = mongoose.model('OrgCredential', orgCredentialSchema, COLLECTION_NAME);

export interface OrgCredentialPayload {
  s3?: { accessKeyId: string; secretAccessKey: string; region?: string };
  gcs?: { serviceAccountKey: object };
  hf?: { token: string };
}

export function encryptCredentialPayload(type: string, payload: OrgCredentialPayload): string {
  const toStore = type === 's3' ? payload.s3 : type === 'gcs' ? payload.gcs : payload.hf;
  if (!toStore) throw new Error(`Missing payload for type ${type}`);
  return encryptCredentials(toStore);
}
