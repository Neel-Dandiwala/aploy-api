import type { FastifyInstance } from 'fastify';
import { getRequestEnvironment, getOrgId, isValidObjectId } from '../../lib/env';
import { Project } from '../../models/Project';
import { ScriptVersion } from '../../models/ScriptVersion';
import { Run } from '../../models/Run';
import { ModelVersion } from '../../models/ModelVersion';
import { Deployment } from '../../models/Deployment';

export type ProjectStatus = 'no_script' | 'needs_test' | 'test_failed' | 'ready_to_train' | 'training' | 'deployed';

async function getProjectStatus(projectId: string): Promise<ProjectStatus> {
  const hasScript = (await ScriptVersion.countDocuments({ projectId })) > 0;
  if (!hasScript) return 'no_script';

  const runs = await Run.find({ projectId }).sort({ createdAt: -1 }).lean();
  const hasRunning = runs.some((r) => (r as { status?: string }).status === 'running' || (r as { status?: string }).status === 'queued');
  if (hasRunning) return 'training';

  const mvIds = (await ModelVersion.find({ projectId }).lean()).map((m) => String((m as { _id: unknown })._id));
  const deployed = mvIds.length > 0 && (await Deployment.findOne({ modelVersionId: { $in: mvIds } }).lean());
  if (deployed) return 'deployed';

  const latestSafeguard = runs.find((r) => (r as { type?: string }).type === 'safeguard');
  if (latestSafeguard) {
    const passed = (latestSafeguard as { test_passed?: boolean }).test_passed;
    if (passed === true) return 'ready_to_train';
    if (passed === false) return 'test_failed';
  }
  return 'needs_test';
}

function toProjectResponse(doc: { _id: unknown; name: string; description?: string; base_model: string; objective: string; visibility?: string; auto_fix_enabled?: boolean; createdAt: Date }) {
  return {
    id: String(doc._id),
    name: doc.name,
    description: doc.description || '',
    base_model: doc.base_model,
    objective: doc.objective,
    visibility: doc.visibility || 'private',
    auto_fix_enabled: doc.auto_fix_enabled === true,
    created_at: doc.createdAt?.toISOString?.() || new Date().toISOString(),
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
      description: description || '',
      base_model: base_model || 'mistralai/Mistral-7B-v0.2',
      objective: objective || 'sft',
      visibility: 'private',
    });
    return reply.code(201).send(toProjectResponse(project));
  });

  fastify.get<{ Querystring: { search?: string } }>('/', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const search = (request.query as { search?: string }).search?.trim();

    if (env === 'sandbox') {
      return reply.send({
        projects: [
          { id: 'proj_demo1', name: 'Support Bot', base_model: 'mistralai/Mistral-7B-v0.2', objective: 'dpo', status: 'ready_to_train', status_badge: 'Ready to Train', created_at: new Date(Date.now() - 86400000).toISOString() },
        ],
      });
    }

    const orgId = getOrgId(request);
    if (!orgId) return reply.send({ projects: [] });

    const filter: Record<string, unknown> = { orgId };
    if (search) {
      filter.$or = [
        { name: new RegExp(search, 'i') },
        { description: new RegExp(search, 'i') },
      ];
    }
    const list = await Project.find(filter).sort({ createdAt: -1 }).lean();
    const projects = await Promise.all(
      list.map(async (p) => {
        const status = await getProjectStatus(String(p._id));
        const statusBadge = {
          no_script: 'No Script',
          needs_test: 'Needs Test',
          test_failed: 'Test Failed',
          ready_to_train: 'Ready to Train',
          training: 'Training',
          deployed: 'Deployed',
        }[status];
        return {
          id: String(p._id),
          name: (p as { name: string }).name,
          base_model: (p as { base_model: string }).base_model,
          objective: (p as { objective: string }).objective,
          status,
          status_badge: statusBadge,
          created_at: (p as { createdAt?: Date }).createdAt?.toISOString?.() || new Date().toISOString(),
        };
      })
    );
    return reply.send({ projects });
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
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const project = await Project.findOne({ _id: id, orgId }).lean();
    if (!project) return reply.code(404).send({ error: 'Not found' });
    const p = project as { _id: unknown; name: string; description?: string; base_model: string; objective: string; visibility?: string; createdAt: Date };
    const status = await getProjectStatus(String(p._id));
    const statusBadge = {
      no_script: 'No Script',
      needs_test: 'Needs Test',
      test_failed: 'Test Failed',
      ready_to_train: 'Ready to Train',
      training: 'Training',
      deployed: 'Deployed',
    }[status];
    return reply.send({
      ...toProjectResponse(p),
      id: String(p._id),
      status,
      status_badge: statusBadge,
      runs: [],
    });
  });

  fastify.patch<{
    Params: { id: string };
    Body?: { name?: string; description?: string; base_model?: string; objective?: string; visibility?: string; auto_fix_enabled?: boolean };
  }>('/:id', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;
    const body = request.body || {};

    if (env === 'sandbox') {
      return reply.send({
        id,
        name: body.name || 'Support Bot',
        description: body.description || '',
        base_model: body.base_model || 'mistralai/Mistral-7B-v0.2',
        objective: body.objective || 'dpo',
        visibility: body.visibility || 'private',
        created_at: new Date().toISOString(),
      });
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const allowed = ['name', 'description', 'base_model', 'objective', 'visibility', 'auto_fix_enabled'] as const;
    const updates: Record<string, unknown> = {};
    for (const k of allowed) {
      if ((body as Record<string, unknown>)[k] !== undefined) updates[k] = (body as Record<string, unknown>)[k];
    }
    const project = await Project.findOneAndUpdate(
      { _id: id, orgId },
      { $set: updates },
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
