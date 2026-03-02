export interface MongoSessionStore {
  set(sessionId: string, session: Record<string, unknown>, callback: (err?: Error) => void): void;
  get(sessionId: string, callback: (err: Error | null, session?: Record<string, unknown> | null) => void): void;
  destroy(sessionId: string, callback: (err?: Error) => void): void;
}
