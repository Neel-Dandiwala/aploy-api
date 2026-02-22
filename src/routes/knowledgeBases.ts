import type { FastifyInstance } from 'fastify';
import multipart from '@fastify/multipart';
import { getRequestEnvironment, getOrgId, isValidObjectId } from '../lib/env';
import { KnowledgeBase } from '../models/KnowledgeBase';
import { runKnowledgeBaseIngestion } from '../services/ragIngestion';

type KBDoc = {
  _id: unknown;
  name: string;
  source?: { type?: string; bucket?: string; prefix?: string; credentialId?: unknown };
  chunkConfig?: { size?: number; overlap?: number };
  embeddingModel?: string;
  embeddingDimension?: number;
  status?: string;
  chunkCount?: number;
  errorMessage?: string;
  createdAt?: Date;
};

function toApi(kb: KBDoc) {
  return {
    id: String(kb._id),
    name: kb.name,
    source: kb.source ?? { type: 'upload' },
    chunk_config: kb.chunkConfig ?? { size: 512, overlap: 64 },
    embedding_model: kb.embeddingModel ?? 'text-embedding-3-small',
    embedding_dimension: kb.embeddingDimension ?? 1536,
    status: kb.status ?? 'pending',
    chunk_count: kb.chunkCount ?? null,
    error_message: kb.errorMessage ?? null,
    created_at: kb.createdAt?.toISOString?.() ?? new Date().toISOString(),
  };
}

export async function register(fastify: FastifyInstance): Promise<void> {
  await fastify.register(multipart, { limits: { fileSize: 20 * 1024 * 1024 } }); // 20 MB per file

  fastify.post<{
    Body?: {
      name?: string;
      source?: { type?: string; bucket?: string; prefix?: string; credentialId?: string };
      chunk_config?: { size?: number; overlap?: number };
      embedding_model?: string;
      embedding_dimension?: number;
    };
  }>('/', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const body = request.body || {};
    if (env === 'sandbox') {
      const id = `kb_${Date.now().toString(36)}`;
      return reply.code(201).send({
        id,
        name: body.name ?? 'Untitled knowledge base',
        source: body.source ?? { type: 'upload' },
        chunk_config: body.chunk_config ?? { size: 512, overlap: 64 },
        embedding_model: body.embedding_model ?? 'text-embedding-3-small',
        embedding_dimension: body.embedding_dimension ?? 1536,
        status: 'pending',
        chunk_count: null,
        error_message: null,
        created_at: new Date().toISOString(),
      });
    }
    const orgId = getOrgId(request);
    if (!orgId) return reply.code(400).send({ error: 'No workspace' });
    const kb = await KnowledgeBase.create({
      orgId,
      name: body.name ?? 'Untitled knowledge base',
      source: body.source ?? { type: 'upload' },
      chunkConfig: body.chunk_config ?? { size: 512, overlap: 64 },
      embeddingModel: body.embedding_model ?? 'text-embedding-3-small',
      embeddingDimension: body.embedding_dimension ?? 1536,
      status: 'pending',
    });
    return reply.code(201).send(toApi(kb as KBDoc));
  });

  fastify.get('/', async (request, reply) => {
    const env = getRequestEnvironment(request);
    if (env === 'sandbox') {
      return reply.send({
        knowledge_bases: [
          {
            id: 'kb_demo',
            name: 'Docs KB',
            source: { type: 'upload' },
            chunk_config: { size: 512, overlap: 64 },
            embedding_model: 'text-embedding-3-small',
            embedding_dimension: 1536,
            status: 'ready',
            chunk_count: 42,
            error_message: null,
            created_at: new Date().toISOString(),
          },
        ],
      });
    }
    const orgId = getOrgId(request);
    if (!orgId) return reply.send({ knowledge_bases: [] });
    const list = await KnowledgeBase.find({ orgId }).sort({ createdAt: -1 }).lean();
    return reply.send({ knowledge_bases: list.map((kb) => toApi(kb as KBDoc)) });
  });

  fastify.get<{ Params: { id: string } }>('/:id', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;
    if (env === 'sandbox') {
      return reply.send({
        id,
        name: 'Docs KB',
        source: { type: 'upload' },
        chunk_config: { size: 512, overlap: 64 },
        embedding_model: 'text-embedding-3-small',
        embedding_dimension: 1536,
        status: 'ready',
        chunk_count: 42,
        error_message: null,
        created_at: new Date().toISOString(),
      });
    }
    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const kb = await KnowledgeBase.findOne({ _id: id, orgId }).lean();
    if (!kb) return reply.code(404).send({ error: 'Not found' });
    return reply.send(toApi(kb as KBDoc));
  });

  fastify.patch<{
    Params: { id: string };
    Body?: {
      name?: string;
      source?: { type?: string; bucket?: string; prefix?: string; credentialId?: string };
      chunk_config?: { size?: number; overlap?: number };
      embedding_model?: string;
      embedding_dimension?: number;
    };
  }>('/:id', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;
    const body = request.body || {};
    if (env === 'sandbox') {
      return reply.send({
        id,
        name: body.name ?? 'Docs KB',
        source: body.source ?? { type: 'upload' },
        chunk_config: body.chunk_config ?? { size: 512, overlap: 64 },
        embedding_model: body.embedding_model ?? 'text-embedding-3-small',
        embedding_dimension: body.embedding_dimension ?? 1536,
        status: 'ready',
        chunk_count: 42,
        error_message: null,
        created_at: new Date().toISOString(),
      });
    }
    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const update: Record<string, unknown> = {};
    if (body.name !== undefined) update.name = body.name;
    if (body.source !== undefined) update.source = body.source;
    if (body.chunk_config !== undefined) update.chunkConfig = body.chunk_config;
    if (body.embedding_model !== undefined) update.embeddingModel = body.embedding_model;
    if (body.embedding_dimension !== undefined) update.embeddingDimension = body.embedding_dimension;
    const kb = await KnowledgeBase.findOneAndUpdate(
      { _id: id, orgId },
      { $set: update },
      { new: true }
    ).lean();
    if (!kb) return reply.code(404).send({ error: 'Not found' });
    return reply.send(toApi(kb as KBDoc));
  });

  fastify.delete<{ Params: { id: string } }>('/:id', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;
    if (env === 'sandbox') return reply.code(204).send();
    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const deleted = await KnowledgeBase.findOneAndDelete({ _id: id, orgId });
    if (!deleted) return reply.code(404).send({ error: 'Not found' });
    return reply.code(204).send();
  });

  fastify.post<{ Params: { id: string } }>('/:id/ingest', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;
    if (env === 'sandbox') {
      return reply.send({ status: 'ready', chunk_count: 42, error_message: null });
    }
    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const kb = await KnowledgeBase.findOne({ _id: id, orgId });
    if (!kb) return reply.code(404).send({ error: 'Not found' });

    const fileBuffers: { filename: string; buffer: Buffer; mime?: string }[] = [];
    try {
      let part = await request.file();
      while (part) {
        const buf = await part.toBuffer();
        fileBuffers.push({
          filename: part.filename ?? 'file',
          buffer: buf,
          mime: part.mimetype,
        });
        part = await request.file();
      }
    } catch {
      // Not multipart or no file; fileBuffers stays empty
    }

    try {
      const result = await runKnowledgeBaseIngestion(
        kb._id as import('mongoose').Types.ObjectId,
        orgId,
        fileBuffers.length > 0 ? fileBuffers : undefined
      );
      return reply.send({
        status: result.status,
        chunk_count: result.chunkCount,
        error_message: result.errorMessage ?? null,
      });
    } catch (err) {
      const e = err as Error;
      request.log.warn(e);
      return reply.code(400).send({ error: e.message || 'Ingestion failed' });
    }
  });
}
