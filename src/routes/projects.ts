import type { FastifyInstance } from 'fastify';
import { getRequestEnvironment, getOrgId, isValidObjectId } from '../lib/env';
import { Project } from '../models/Project';

function toProjectResponse(doc: { _id: unknown; name: string; description?: string; base_model: string; objective: string; visibility?: string; createdAt: Date }) {
  return {
    id: String(doc._id),
    name: doc.name,
    description: doc.description ?? '',
    base_model: doc.base_model,
    objective: doc.objective,
    visibility: doc.visibility ?? 'private',
    created_at: doc.createdAt?.toISOString?.() ?? new Date().toISOString(),
  };
}

export async function register(fastify: FastifyInstance): Promise<void> {
  fastify.post<{
    Body?: { name?: string; base_model?: string; objective?: string; description?: string };
  }>('/', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { name, base_model, objective, description } = request.body || {};

    if (env === 'sandbox') {
      const id = `proj_${Date.now().toString(36)}`;
      return reply.code(201).send({
        id,
        name: name || 'Untitled project',
        description: description || '',
        base_model: base_model || 'mistralai/Mistral-7B-v0.2',
        objective: objective || 'sft',
        visibility: 'private',
        created_at: new Date().toISOString(),
      });
    }

    const orgId = getOrgId(request);
    const userId = (request.user as { _id: import('mongoose').Types.ObjectId })?._id;
    if (!orgId || !userId) {
      return reply.code(400).send({ error: 'No workspace; ensure user has default org' });
    }
    const project = await Project.create({
      orgId,
      userId,
      name: name || 'Untitled project',
      description: description ?? '',
      base_model: base_model || 'mistralai/Mistral-7B-v0.2',
      objective: objective || 'sft',
      visibility: 'private',
    });
    return reply.code(201).send(toProjectResponse(project));
  });

  fastify.get('/', async (request, reply) => {
    const env = getRequestEnvironment(request);

    if (env === 'sandbox') {
      return reply.send({
        projects: [
          {
            id: 'proj_demo1',
            name: 'Support Bot',
            base_model: 'mistralai/Mistral-7B-v0.2',
            objective: 'dpo',
            created_at: new Date(Date.now() - 86400000).toISOString(),
          },
        ],
      });
    }

    const orgId = getOrgId(request);
    if (!orgId) {
      return reply.send({ projects: [] });
    }
    const list = await Project.find({ orgId }).sort({ createdAt: -1 }).lean();
    return reply.send({
      projects: list.map((p) => ({
        id: String(p._id),
        name: p.name,
        base_model: p.base_model,
        objective: p.objective,
        created_at: (p as { createdAt?: Date }).createdAt?.toISOString?.() ?? new Date().toISOString(),
      })),
    });
  });

  fastify.get<{ Params: { id: string } }>('/:id', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;

    if (env === 'sandbox') {
      return reply.send({
        id,
        name: 'Support Bot',
        description: 'DPO tuning for support chat',
        base_model: 'mistralai/Mistral-7B-v0.2',
        objective: 'dpo',
        visibility: 'private',
        runs: [{ id: 'run_1', status: 'succeeded', created_at: new Date().toISOString() }],
        created_at: new Date().toISOString(),
      });
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) {
      return reply.code(404).send({ error: 'Not found' });
    }
    const project = await Project.findOne({ _id: id, orgId }).lean();
    if (!project) {
      return reply.code(404).send({ error: 'Not found' });
    }
    const p = project as { _id: unknown; name: string; description?: string; base_model: string; objective: string; visibility?: string; createdAt: Date };
    return reply.send({
      ...toProjectResponse(p),
      id: String(p._id),
      runs: [],
    });
  });

  fastify.patch<{
    Params: { id: string };
    Body?: { name?: string; description?: string; base_model?: string; objective?: string; visibility?: string };
  }>('/:id', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;
    const body = request.body || {};

    if (env === 'sandbox') {
      return reply.send({
        id,
        name: body.name ?? 'Support Bot',
        description: body.description ?? '',
        base_model: body.base_model ?? 'mistralai/Mistral-7B-v0.2',
        objective: body.objective ?? 'dpo',
        visibility: body.visibility ?? 'private',
        created_at: new Date().toISOString(),
      });
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const project = await Project.findOneAndUpdate(
      { _id: id, orgId },
      { $set: body as Record<string, unknown> },
      { new: true }
    ).lean();
    if (!project) return reply.code(404).send({ error: 'Not found' });
    const p = project as { _id: unknown; name: string; description?: string; base_model: string; objective: string; visibility?: string; createdAt: Date };
    return reply.send({ ...toProjectResponse(p), id: String(p._id) });
  });

  fastify.delete<{ Params: { id: string } }>('/:id', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;

    if (env === 'sandbox') {
      return reply.code(204).send();
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const deleted = await Project.findOneAndDelete({ _id: id, orgId });
    if (!deleted) return reply.code(404).send({ error: 'Not found' });
    return reply.code(204).send();
  });
}
