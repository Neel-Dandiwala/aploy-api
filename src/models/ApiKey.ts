import crypto from 'crypto';
import mongoose from 'mongoose';

const COLLECTION_NAME = 'api_keys';
const KEY_PREFIX = 'aploy_';
const KEY_BYTES = 32;
const HASH_ALGO = 'sha256';

const apiKeySchema = new mongoose.Schema(
  {
    orgId: { type: mongoose.Schema.Types.ObjectId, ref: 'Org', required: true },
    name: { type: String, required: true },
    keyHash: { type: String, required: true },
    keyPrefix: { type: String, required: true },
    lastUsedAt: { type: Date },
  },
  { timestamps: true }
);

apiKeySchema.index({ orgId: 1 });
apiKeySchema.index({ keyHash: 1 }, { unique: true });

export const ApiKey = mongoose.model('ApiKey', apiKeySchema, COLLECTION_NAME);

export function hashKey(key: string): string {
  return crypto.createHash(HASH_ALGO).update(key, 'utf8').digest('hex');
}

export function generateRawKey(): string {
  return KEY_PREFIX + crypto.randomBytes(KEY_BYTES).toString('hex');
}

export function createApiKeyRecord(orgId: mongoose.Types.ObjectId, name: string): { rawKey: string; keyHash: string; keyPrefix: string } {
  const rawKey = generateRawKey();
  const keyHash = hashKey(rawKey);
  const keyPrefix = rawKey.slice(0, KEY_PREFIX.length + 8);
  return { rawKey, keyHash, keyPrefix };
}
