import type { FastifyRequest } from 'fastify';
import mongoose from 'mongoose';

export type RequestEnvironment = 'sandbox' | 'production';

/**
 * Reads X-Environment header. Defaults to 'sandbox' so missing header = mock data.
 */
export function getRequestEnvironment(request: FastifyRequest): RequestEnvironment {
  const raw = request.headers['x-environment'];
  if (raw === 'production') {
    return 'production';
  }
  return 'sandbox';
}

/**
 * Returns the current user's org (workspace) ID for scoping DB queries.
 * Requires request.user to be set (ensureAuth already ran).
 */
export function getOrgId(request: FastifyRequest): mongoose.Types.ObjectId | null {
  const user = request.user as { defaultOrgId?: mongoose.Types.ObjectId } | undefined;
  if (user?.defaultOrgId) {
    return user.defaultOrgId;
  }
  return null;
}

/**
 * Returns true if the string is a valid MongoDB ObjectId (so findOne won't throw).
 */
export function isValidObjectId(id: string): boolean {
  if (typeof id !== 'string') {
    return false;
  }
  if (id.length !== 24) {
    return false;
  }
  if (!/^[a-f0-9]{24}$/i.test(id)) {
    return false;
  }
  return true;
}
