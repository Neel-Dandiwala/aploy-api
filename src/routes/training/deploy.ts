import type { FastifyInstance } from 'fastify';
import { getRequestEnvironment, getOrgId, isValidObjectId } from '../../lib/env';
import { Deployment } from '../../models/Deployment';

export async function register(fastify: FastifyInstance): Promise<void> {
  fastify.post('/', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { model_version_id, type, config } = (request.body || {}) as Record<string, unknown>;

    if (env === 'sandbox') {
      const id = `dep_${Date.now().toString(36)}`;
      return reply.code(201).send({
        id,
        model_version_id: model_version_id || 'mv_1',
        type: type || 'api',
        config: config || { region: 'us-east-1' },
        status: 'deploying',
        endpoint_url: null,
        created_at: new Date().toISOString(),
      });
    }

    const orgId = getOrgId(request);
    const userId = (request.user as { _id: import('mongoose').Types.ObjectId })?._id;
    if (!orgId || !userId) {
      return reply.code(400).send({ error: 'No workspace; ensure user has default org' });
    }
    const deployment = await Deployment.create({
      orgId,
      modelVersionId: String(model_version_id || 'mv_1'),
      type: type || 'api',
      config: (config as object) || { region: 'us-east-1' },
      status: 'deploying',
      endpoint_url: null,
    });

    return reply.code(201).send({
      id: String(deployment._id),
      model_version_id: deployment.modelVersionId,
      type: deployment.type,
      config: deployment.config,
      status: deployment.status,
      endpoint_url: deployment.endpoint_url,
      created_at: (deployment as unknown as { createdAt: Date }).createdAt?.toISOString?.() || new Date().toISOString(),
    });
  });

  fastify.get('/', async (request, reply) => {
    const env = getRequestEnvironment(request);

    if (env === 'sandbox') {
      return reply.send({
        deployments: [
          {
            id: 'dep_1',
            model_version_id: 'mv_1',
            type: 'api',
            status: 'ready',
            endpoint_url: 'https://api.aploy.io/v1/models/mv_1/invoke',
            created_at: new Date().toISOString(),
          },
        ],
      });
    }

    const orgId = getOrgId(request);
    if (!orgId) return reply.send({ deployments: [] });
    const list = await Deployment.find({ orgId }).sort({ createdAt: -1 }).lean();
    return reply.send({
      deployments: list.map((d) => {
        const doc = d as { _id: unknown; modelVersionId: string; type?: string; status: string; endpoint_url?: string | null; createdAt?: Date };
        return {
          id: String(doc._id),
          model_version_id: doc.modelVersionId,
          type: doc.type || 'api',
          status: doc.status,
          endpoint_url: doc.endpoint_url,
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
        model_version_id: 'mv_1',
        type: 'api',
        status: 'ready',
        endpoint_url: 'https://api.aploy.io/v1/models/mv_1/invoke',
        created_at: new Date().toISOString(),
      });
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const deployment = await Deployment.findOne({ _id: id, orgId }).lean();
    if (!deployment) return reply.code(404).send({ error: 'Not found' });
    const d = deployment as { _id: unknown; modelVersionId: string; type?: string; config?: object; status: string; endpoint_url?: string | null; createdAt?: Date };
    return reply.send({
      id: String(d._id),
      model_version_id: d.modelVersionId,
      type: d.type || 'api',
      config: d.config || {},
      status: d.status,
      endpoint_url: d.endpoint_url,
      created_at: d.createdAt?.toISOString?.() || new Date().toISOString(),
    });
  });

  fastify.patch<{
    Params: { id: string };
    Body?: { status?: string; endpoint_url?: string };
  }>('/:id', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;
    const body = request.body || {};

    if (env === 'sandbox') {
      return reply.send({
        id,
        model_version_id: 'mv_1',
        type: 'api',
        status: body.status || 'ready',
        endpoint_url: body.endpoint_url || 'https://api.aploy.io/v1/models/mv_1/invoke',
        created_at: new Date().toISOString(),
      });
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const deployment = await Deployment.findOneAndUpdate(
      { _id: id, orgId },
      { $set: body as Record<string, unknown> },
      { new: true }
    ).lean();
    if (!deployment) return reply.code(404).send({ error: 'Not found' });
    const d = deployment as { _id: unknown; modelVersionId: string; type?: string; status: string; endpoint_url?: string | null; createdAt?: Date };
    return reply.send({
      id: String(d._id),
      model_version_id: d.modelVersionId,
      type: d.type || 'api',
      status: d.status,
      endpoint_url: d.endpoint_url,
      created_at: d.createdAt?.toISOString?.() || new Date().toISOString(),
    });
  });

  fastify.delete<{ Params: { id: string } }>('/:id', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;

    if (env === 'sandbox') return reply.code(204).send();

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const deleted = await Deployment.findOneAndDelete({ _id: id, orgId });
    if (!deleted) return reply.code(404).send({ error: 'Not found' });
    return reply.code(204).send();
  });
}
