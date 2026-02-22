import { Pinecone } from '@pinecone-database/pinecone';

const INDEX_NAME = process.env.PINECONE_INDEX || 'aploy-rag';

let client: Pinecone | null = null;

function getClient(): Pinecone {
  if (client) return client;
  const apiKey = process.env.PINECONE_API_KEY;
  if (!apiKey) throw new Error('PINECONE_API_KEY is not set');
  client = new Pinecone({ apiKey });
  return client;
}

/**
 * Get the index host. Uses a single shared index (PINECONE_INDEX or "aploy-rag") with namespaces per knowledge base.
 * The index must already exist in Pinecone (create one with dimension 1536 for text-embedding-3-small).
 */
export async function getIndexHost(): Promise<string> {
  const pc = getClient();
  const indexModel = await pc.describeIndex(INDEX_NAME);
  const host = (indexModel as { host?: string }).host;
  if (!host) throw new Error(`Pinecone index ${INDEX_NAME} has no host; ensure the index exists and is ready.`);
  return host;
}

export interface ChunkRecord {
  id: string;
  values: number[];
  metadata?: { text?: string; source?: string; page?: number; [key: string]: unknown };
}

/**
 * Upsert vectors into the given namespace (typically knowledgeBaseId).
 */
export async function upsertVectors(
  namespace: string,
  records: ChunkRecord[]
): Promise<void> {
  const pc = getClient();
  const host = await getIndexHost();
  const index = pc.index({ host });
  await index.upsert({
    namespace,
    records: records.map((r) => ({
      id: r.id,
      values: r.values,
      metadata: (r.metadata ?? {}) as Record<string, string | number | boolean>,
    })),
  });
}

export interface QueryResult {
  id: string;
  score?: number;
  metadata?: { text?: string; [key: string]: unknown };
}

/**
 * Query by vector in the given namespace; returns topK matches with metadata.
 */
export async function queryVectors(
  namespace: string,
  vector: number[],
  topK: number
): Promise<QueryResult[]> {
  const pc = getClient();
  const host = await getIndexHost();
  const index = pc.index({ host });
  const res = await index.query({
    namespace,
    vector,
    topK,
    includeMetadata: true,
  });
  const matches = (res as { matches?: Array<{ id?: string; score?: number; metadata?: Record<string, unknown> }> }).matches ?? [];
  return matches.map((m) => ({
    id: m.id ?? '',
    score: m.score,
    metadata: m.metadata ?? {},
  }));
}

/**
 * Delete all vectors in a namespace (e.g. before re-ingesting a knowledge base).
 */
export async function deleteNamespace(namespace: string): Promise<void> {
  const pc = getClient();
  const host = await getIndexHost();
  const index = pc.index({ host });
  await index.deleteAll({ namespace });
}
