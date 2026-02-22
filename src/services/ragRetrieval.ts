import type { Types } from 'mongoose';
import OpenAI from 'openai';
import { KnowledgeBase } from '../models/KnowledgeBase';
import { queryVectors } from '../lib/pinecone';

const OPENAI_KEY = process.env.OPENAI_API_KEY;

export interface RetrievedChunk {
  text: string;
  metadata?: { source?: string; page?: number; [key: string]: unknown };
}

export interface RetrieveResult {
  chunks: RetrievedChunk[];
}

export async function retrieveChunks(
  knowledgeBaseId: Types.ObjectId,
  query: string,
  topK: number,
  orgId: Types.ObjectId
): Promise<RetrieveResult> {
  const kb = await KnowledgeBase.findOne({ _id: knowledgeBaseId, orgId }).lean();
  if (!kb) throw new Error('Knowledge base not found');

  if (!OPENAI_KEY) throw new Error('OPENAI_API_KEY is not set');
  const openai = new OpenAI({ apiKey: OPENAI_KEY });
  const model = (kb as { embeddingModel?: string }).embeddingModel ?? 'text-embedding-3-small';
  const res = await openai.embeddings.create({
    model,
    input: query,
  });
  const vector = res.data[0]?.embedding;
  if (!vector || vector.length === 0) throw new Error('Failed to embed query');

  const namespace = String(knowledgeBaseId);
  const matches = await queryVectors(namespace, vector, topK);

  const chunks: RetrievedChunk[] = matches.map((m) => ({
    text: (m.metadata?.text as string) ?? '',
    metadata: m.metadata as Record<string, unknown> | undefined,
  }));

  return { chunks };
}
