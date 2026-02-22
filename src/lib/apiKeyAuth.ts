import type { FastifyRequest } from 'fastify';
import type { Types } from 'mongoose';
import { ApiKey, hashKey } from '../models/ApiKey';

/**
 * Extract API key from request: Authorization: Bearer <key> or X-API-Key: <key>.
 */
export function getApiKeyFromRequest(request: FastifyRequest): string | null {
  const auth = request.headers.authorization;
  if (auth?.startsWith('Bearer ')) {
    return auth.slice(7).trim() || null;
  }
  const xKey = request.headers['x-api-key'];
  if (typeof xKey === 'string') {
    return xKey.trim() || null;
  }
  return null;
}

/**
 * Resolve orgId from API key. Returns null if no key or key invalid.
 */
export async function getOrgIdFromApiKey(request: FastifyRequest): Promise<Types.ObjectId | null> {
  const key = getApiKeyFromRequest(request);
  if (!key) {
    return null;
  }
  const keyHash = hashKey(key);
  const doc = await ApiKey.findOne({ keyHash }).lean();
  if (!doc) {
    return null;
  }
  const d = doc as { orgId: Types.ObjectId; _id: Types.ObjectId };
  await ApiKey.updateOne({ _id: d._id }, { $set: { lastUsedAt: new Date() } }).catch(() => {});
  return d.orgId;
}
