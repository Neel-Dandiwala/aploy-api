import { SessionModel } from './models/Session';

function toPlainSession(session: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(session)) {
    if (key === 'sessionId' || key === 'encryptedSessionId') {
      continue;
    }
    const val = session[key];
    if (key === 'cookie' && val && typeof (val as { toJSON?: () => unknown }).toJSON === 'function') {
      out[key] = (val as { toJSON: () => unknown }).toJSON();
    } else if (val instanceof Date) {
      out[key] = val.toISOString();
    } else if (val && typeof val === 'object' && typeof (val as { toString?: () => string }).toString === 'function' && (val as { toString: () => string }).toString().startsWith('ObjectId')) {
      out[key] = (val as { toString: () => string }).toString();
    } else {
      out[key] = val;
    }
  }
  return out;
}

function fromPlainSession(data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...data };
  if (out.cookie && typeof out.cookie === 'object' && out.cookie !== null && 'expires' in out.cookie && (out.cookie as { expires: string }).expires) {
    const c = out.cookie as Record<string, unknown>;
    if (typeof c.expires === 'string') c.expires = new Date(c.expires);
    if (typeof c.originalExpires === 'string') c.originalExpires = new Date(c.originalExpires);
  }
  return out;
}

export interface MongoSessionStore {
  set(sessionId: string, session: Record<string, unknown>, callback: (err?: Error) => void): void;
  get(sessionId: string, callback: (err: Error | null, session?: Record<string, unknown> | null) => void): void;
  destroy(sessionId: string, callback: (err?: Error) => void): void;
}

export function createMongoSessionStore(maxAgeMs: number): MongoSessionStore {
  return {
    set(sessionId: string, session: Record<string, unknown>, callback: (err?: Error) => void) {
      const data = toPlainSession(session);
      const expires = new Date(Date.now() + maxAgeMs);
      SessionModel.findOneAndUpdate(
        { sessionId },
        { sessionId, data, expires },
        { upsert: true, new: true }
      )
        .then(() => callback())
        .catch((err) => callback(err));
    },

    get(sessionId: string, callback: (err: Error | null, session?: Record<string, unknown> | null) => void) {
      SessionModel.findOne({ sessionId })
        .then((doc) => {
          if (!doc) return callback(null, null);
          if (doc.expires && new Date(doc.expires) <= new Date()) {
            return SessionModel.deleteOne({ sessionId }).then(() => callback(null, null));
          }
          const session = fromPlainSession(doc.data as Record<string, unknown>);
          callback(null, session);
        })
        .catch((err) => callback(err));
    },

    destroy(sessionId: string, callback: (err?: Error) => void) {
      SessionModel.deleteOne({ sessionId })
        .then(() => callback())
        .catch((err) => callback(err));
    },
  };
}
