import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDb } from '../core/db';
import { models } from '../models';

/** Legacy collection names that were renamed to snake_case; drop them so only the new name exists. */
const LEGACY_COLLECTIONS_TO_DROP = ['modelversions'];

async function syncDb(): Promise<void> {
  await connectDb();

  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB connection has no db');

  for (const legacyName of LEGACY_COLLECTIONS_TO_DROP) {
    try {
      await db.collection(legacyName).drop();
      console.log(`Dropped legacy collection "${legacyName}"`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('ns not found') || msg.includes('collection not found')) {
        console.log(`Legacy collection "${legacyName}" not found (already removed)`);
      } else {
        console.warn(`Dropping legacy "${legacyName}":`, msg);
      }
    }
  }

  for (const model of models) {
    const name = model.collection.name;
    try {
      await model.createCollection();
      console.log(`Collection "${name}" created or already exists`);
    } catch (err) {
      console.warn(`createCollection "${name}":`, (err as Error).message);
    }
    try {
      await model.syncIndexes();
      console.log(`Indexes synced for "${name}"`);
    } catch (err) {
      console.error(`syncIndexes "${name}":`, err);
      throw err;
    }
  }

  await mongoose.disconnect();
  console.log('MongoDB disconnected');
}

syncDb().catch((err) => {
  console.error(err);
  process.exit(1);
});
