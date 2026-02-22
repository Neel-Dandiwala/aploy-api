import type { Types } from 'mongoose';

declare module 'fastify' {
  interface Session {
    userId?: Types.ObjectId;
    mfaVerified?: boolean;
  }
}

declare module 'fastify' {
  interface FastifyRequest {
    user?: {
      _id: Types.ObjectId;
      googleId: string;
      email: string;
      name?: string | null;
      picture?: string | null;
      mfaEnabled?: boolean;
      mfaSecret?: string | null;
      defaultOrgId?: Types.ObjectId;
      save(): Promise<unknown>;
    };
    orgId?: Types.ObjectId;
  }
}

export {};
