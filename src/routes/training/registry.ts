import type { FastifyInstance } from 'fastify';
import { getRequestEnvironment, getOrgId, isValidObjectId } from '../../lib/env';
import { ModelVersion } from '../../models/ModelVersion';

export async function register(fastify: FastifyInstance): Promise<void> {
  fastify.post<{
    Body?: { project_id?: string; run_id?: string; dataset_version_id?: string; lineage?: object; metrics_summary?: object };
  }>('/', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const body = (request.body || {}) as Record<string, unknown>;

    if (env === 'sandbox') {
      const id = `mv_${Date.now().toString(36)}`;
      return reply.code(201).send({
        id,
        project_id: body.project_id || 'proj_demo1',
        run_id: body.run_id || 'run_1',
        dataset_version_id: body.dataset_version_id || 'dsv_1',
        metrics_summary: body.metrics_summary || {},
        created_at: new Date().toISOString(),
      });
    }

    const orgId = getOrgId(request);
    const userId = (request.user as { _id: import('mongoose').Types.ObjectId })?._id;
    if (!orgId || !userId) {
      return reply.code(400).send({ error: 'No workspace; ensure user has default org' });
    }
    const modelVersion = await ModelVersion.create({
      orgId,
      projectId: String(body.project_id || ''),
      runId: String(body.run_id || ''),
      datasetVersionId: body.dataset_version_id != null ? String(body.dataset_version_id) : undefined,
      lineage: body.lineage as object | undefined,
      metrics_summary: body.metrics_summary as object | undefined,
    });
    return reply.code(201).send({
      id: String(modelVersion._id),
      project_id: modelVersion.projectId,
      run_id: modelVersion.runId,
      dataset_version_id: modelVersion.datasetVersionId,
      metrics_summary: modelVersion.metrics_summary,
      created_at: (modelVersion as unknown as { createdAt: Date }).createdAt?.toISOString?.() || new Date().toISOString(),
    });
  });

  fastify.get('/', async (request, reply) => {
    const env = getRequestEnvironment(request);

    if (env === 'sandbox') {
      return reply.send({
        models: [
          {
            id: 'mv_1',
            project_id: 'proj_demo1',
            run_id: 'run_1',
            dataset_version_id: 'dsv_1',
            created_at: new Date().toISOString(),
            metrics_summary: { loss: 0.42, support_accuracy: 0.84 },
          },
        ],
      });
    }

    const orgId = getOrgId(request);
    if (!orgId) return reply.send({ models: [] });
    const list = await ModelVersion.find({ orgId }).sort({ createdAt: -1 }).lean();
    return reply.send({
      models: list.map((m) => {
        const doc = m as { _id: unknown; projectId: string; runId: string; datasetVersionId?: string; metrics_summary?: object; createdAt?: Date };
        return {
          id: String(doc._id),
          project_id: doc.projectId,
          run_id: doc.runId,
          dataset_version_id: doc.datasetVersionId,
          metrics_summary: doc.metrics_summary,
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
        project_id: 'proj_demo1',
        run_id: 'run_1',
        dataset_version_id: 'dsv_1',
        lineage: { config: {}, dataset_version: 'dsv_1' },
        created_at: new Date().toISOString(),
      });
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const model = await ModelVersion.findOne({ _id: id, orgId }).lean();
    if (!model) return reply.code(404).send({ error: 'Not found' });
    const m = model as { _id: unknown; projectId: string; runId: string; datasetVersionId?: string; lineage?: object; createdAt?: Date };
    return reply.send({
      id: String(m._id),
      project_id: m.projectId,
      run_id: m.runId,
      dataset_version_id: m.datasetVersionId,
      lineage: m.lineage || {},
      created_at: m.createdAt?.toISOString?.() || new Date().toISOString(),
    });
  });

  fastify.delete<{ Params: { id: string } }>('/:id', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;

    if (env === 'sandbox') return reply.code(204).send();

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const deleted = await ModelVersion.findOneAndDelete({ _id: id, orgId });
    if (!deleted) return reply.code(404).send({ error: 'Not found' });
    return reply.code(204).send();
  });
}
