import type { FastifyInstance } from 'fastify';
import { getRequestEnvironment, getOrgId, isValidObjectId } from '../../lib/env';
import { Pipeline } from '../../models/Pipeline';
import type { PipelineStep } from '../../models/Pipeline';

export async function register(fastify: FastifyInstance): Promise<void> {
  fastify.post<{ Body?: { name?: string; description?: string; steps?: PipelineStep[] } }>('/', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { name, description, steps } = request.body || {};

    if (env === 'sandbox') {
      return reply.code(201).send({
        id: 'pipe_sandbox',
        name: name || 'Untitled pipeline',
        description: description || '',
        steps: steps || [],
        created_at: new Date().toISOString(),
      });
    }

    const orgId = getOrgId(request);
    if (!orgId) return reply.code(400).send({ error: 'No workspace' });
    const pipeline = await Pipeline.create({
      orgId,
      name: name || 'Untitled pipeline',
      description: description || '',
      steps: steps || [],
    });
    return reply.code(201).send({
      id: String(pipeline._id),
      name: pipeline.name,
      description: pipeline.description,
      steps: pipeline.steps,
      created_at: (pipeline as unknown as { createdAt: Date }).createdAt?.toISOString?.() || new Date().toISOString(),
    });
  });

  fastify.get('/', async (request, reply) => {
    const env = getRequestEnvironment(request);
    if (env === 'sandbox') {
      return reply.send({
        pipelines: [
          { id: 'pipe_1', name: 'Support summarizer', description: '', steps: [], created_at: new Date().toISOString() },
        ],
      });
    }
    const orgId = getOrgId(request);
    if (!orgId) return reply.send({ pipelines: [] });
    const list = await Pipeline.find({ orgId }).sort({ createdAt: -1 }).lean();
    return reply.send({
      pipelines: list.map((p) => {
        const doc = p as { _id: unknown; name: string; description?: string; steps: PipelineStep[]; createdAt?: Date };
        return {
          id: String(doc._id),
          name: doc.name,
          description: doc.description || '',
          steps: doc.steps || [],
          created_at: doc.createdAt?.toISOString?.() || new Date().toISOString(),
        };
      }),
    });
  });

  fastify.get<{ Params: { id: string } }>('/:id', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;
    if (env === 'sandbox') {
      return reply.send({
        id,
        name: 'Support summarizer',
        description: '',
        steps: [],
        created_at: new Date().toISOString(),
      });
    }
    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const pipeline = await Pipeline.findOne({ _id: id, orgId }).lean();
    if (!pipeline) return reply.code(404).send({ error: 'Not found' });
    const p = pipeline as { _id: unknown; name: string; description?: string; steps: PipelineStep[]; createdAt?: Date };
    return reply.send({
      id: String(p._id),
      name: p.name,
      description: p.description || '',
      steps: p.steps || [],
      created_at: p.createdAt?.toISOString?.() || new Date().toISOString(),
    });
  });

  fastify.patch<{
    Params: { id: string };
    Body?: { name?: string; description?: string; steps?: PipelineStep[] };
  }>('/:id', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;
    const body = request.body || {};
    if (env === 'sandbox') {
      return reply.send({
        id,
        name: body.name || 'Pipeline',
        description: body.description || '',
        steps: body.steps || [],
        created_at: new Date().toISOString(),
      });
    }
    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const pipeline = await Pipeline.findOneAndUpdate(
      { _id: id, orgId },
      { $set: body as Record<string, unknown> },
      { new: true }
    ).lean();
    if (!pipeline) return reply.code(404).send({ error: 'Not found' });
    const p = pipeline as { _id: unknown; name: string; description?: string; steps: PipelineStep[]; createdAt?: Date };
    return reply.send({
      id: String(p._id),
      name: p.name,
      description: p.description || '',
      steps: p.steps || [],
      created_at: p.createdAt?.toISOString?.() || new Date().toISOString(),
    });
  });

  fastify.delete<{ Params: { id: string } }>('/:id', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;
    if (env === 'sandbox') return reply.code(204).send();
    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const deleted = await Pipeline.findOneAndDelete({ _id: id, orgId });
    if (!deleted) return reply.code(404).send({ error: 'Not found' });
    return reply.code(204).send();
  });
}
