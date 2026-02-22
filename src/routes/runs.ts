import type { FastifyInstance } from 'fastify';
import { getRequestEnvironment, getOrgId, isValidObjectId } from '../lib/env';
import { Run } from '../models/Run';

export async function register(fastify: FastifyInstance): Promise<void> {
  fastify.post('/', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { project_id, dataset_version_id, config, compute } = (request.body || {}) as Record<string, unknown>;

    if (env === 'sandbox') {
      const id = `run_${Date.now().toString(36)}`;
      return reply.code(201).send({
        id,
        project_id: project_id || 'proj_demo1',
        dataset_version_id: dataset_version_id || 'dsv_1',
        config: config || { epochs: 3, lora_rank: 16 },
        compute: compute || { mode: 'auto' },
        status: 'queued',
        estimated_cost_usd: 14.5,
        estimated_duration_sec: 7200,
        created_at: new Date().toISOString(),
      });
    }

    const orgId = getOrgId(request);
    const userId = (request.user as { _id: import('mongoose').Types.ObjectId })?._id;
    if (!orgId || !userId) {
      return reply.code(400).send({ error: 'No workspace; ensure user has default org' });
    }
    const run = await Run.create({
      orgId,
      projectId: String(project_id || ''),
      datasetVersionId: String(dataset_version_id || ''),
      config: (config as object) || { epochs: 3, lora_rank: 16 },
      compute: (compute as object) || { mode: 'auto' },
      status: 'queued',
      estimated_cost_usd: 14.5,
      estimated_duration_sec: 7200,
    });
    return reply.code(201).send({
      id: String(run._id),
      project_id: run.projectId,
      dataset_version_id: run.datasetVersionId,
      config: run.config,
      compute: run.compute,
      status: run.status,
      estimated_cost_usd: run.estimated_cost_usd,
      estimated_duration_sec: run.estimated_duration_sec,
      created_at: (run as unknown as { createdAt: Date }).createdAt?.toISOString?.() ?? new Date().toISOString(),
    });
  });

  fastify.get('/', async (request, reply) => {
    const env = getRequestEnvironment(request);

    if (env === 'sandbox') {
      return reply.send({
        runs: [
          { id: 'run_1', project_id: 'proj_demo1', status: 'succeeded', duration_sec: 10800, cost_usd: 14.2, created_at: new Date().toISOString() },
          { id: 'run_2', project_id: 'proj_demo1', status: 'running', created_at: new Date().toISOString() },
        ],
      });
    }

    const orgId = getOrgId(request);
    if (!orgId) return reply.send({ runs: [] });
    const list = await Run.find({ orgId }).sort({ createdAt: -1 }).lean();
    return reply.send({
      runs: list.map((r) => {
        const doc = r as { _id: unknown; projectId: string; status: string; duration_sec?: number; cost_usd?: number; createdAt?: Date };
        return {
          id: String(doc._id),
          project_id: doc.projectId,
          status: doc.status,
          duration_sec: doc.duration_sec,
          cost_usd: doc.cost_usd,
          created_at: doc.createdAt?.toISOString?.() ?? new Date().toISOString(),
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
        project_id: 'proj_demo1',
        dataset_version_id: 'dsv_1',
        status: 'succeeded',
        config: { epochs: 3, lora_rank: 16 },
        metrics: { loss: 0.42, throughput_tokens_per_sec: 1200 },
        checkpoints: [
          { step: 1000, created_at: new Date().toISOString(), url: 'https://storage.../ckpt-1000' },
          { step: 2000, created_at: new Date().toISOString(), url: 'https://storage.../ckpt-2000' },
        ],
        duration_sec: 10800,
        cost_usd: 14.2,
        log_stream_url: '/api/runs/' + id + '/logs',
        created_at: new Date().toISOString(),
      });
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const run = await Run.findOne({ _id: id, orgId }).lean();
    if (!run) return reply.code(404).send({ error: 'Not found' });
    const r = run as { _id: unknown; projectId: string; datasetVersionId?: string; status: string; config?: object; metrics?: object; checkpoints?: unknown[]; duration_sec?: number; cost_usd?: number; createdAt?: Date };
    return reply.send({
      id: String(r._id),
      project_id: r.projectId,
      dataset_version_id: r.datasetVersionId,
      status: r.status,
      config: r.config ?? {},
      metrics: r.metrics ?? {},
      checkpoints: r.checkpoints ?? [],
      duration_sec: r.duration_sec,
      cost_usd: r.cost_usd,
      log_stream_url: '/api/runs/' + id + '/logs',
      created_at: r.createdAt?.toISOString?.() ?? new Date().toISOString(),
    });
  });

  fastify.patch<{
    Params: { id: string };
    Body?: { status?: string; metrics?: object; checkpoints?: unknown[]; duration_sec?: number; cost_usd?: number };
  }>('/:id', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;
    const body = request.body || {};

    if (env === 'sandbox') {
      return reply.send({
        id,
        project_id: 'proj_demo1',
        dataset_version_id: 'dsv_1',
        status: body.status ?? 'succeeded',
        config: {},
        metrics: body.metrics ?? {},
        checkpoints: body.checkpoints ?? [],
        duration_sec: body.duration_sec,
        cost_usd: body.cost_usd,
        created_at: new Date().toISOString(),
      });
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const run = await Run.findOneAndUpdate(
      { _id: id, orgId },
      { $set: body as Record<string, unknown> },
      { new: true }
    ).lean();
    if (!run) return reply.code(404).send({ error: 'Not found' });
    const r = run as { _id: unknown; projectId: string; datasetVersionId?: string; status: string; config?: object; metrics?: object; checkpoints?: unknown[]; duration_sec?: number; cost_usd?: number; createdAt?: Date };
    return reply.send({
      id: String(r._id),
      project_id: r.projectId,
      dataset_version_id: r.datasetVersionId,
      status: r.status,
      config: r.config ?? {},
      metrics: r.metrics ?? {},
      checkpoints: r.checkpoints ?? [],
      duration_sec: r.duration_sec,
      cost_usd: r.cost_usd,
      created_at: r.createdAt?.toISOString?.() ?? new Date().toISOString(),
    });
  });

  fastify.delete<{ Params: { id: string } }>('/:id', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;

    if (env === 'sandbox') return reply.code(204).send();

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const deleted = await Run.findOneAndDelete({ _id: id, orgId });
    if (!deleted) return reply.code(404).send({ error: 'Not found' });
    return reply.code(204).send();
  });

  fastify.get<{ Params: { id: string } }>('/:id/logs', async (request, reply) => {
    const env = getRequestEnvironment(request);
    if (env === 'sandbox') {
      return reply.send({
        logs: [
          { ts: new Date().toISOString(), level: 'info', message: 'Provisioning 1x A100 40GB' },
          { ts: new Date().toISOString(), level: 'info', message: 'Training started, step 0' },
          { ts: new Date().toISOString(), level: 'info', message: 'Checkpoint saved at step 1000' },
        ],
      });
    }
    return reply.send({ logs: [] });
  });
}
