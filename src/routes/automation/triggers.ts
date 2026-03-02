import type { FastifyInstance } from 'fastify';
import { getRequestEnvironment, getOrgId, isValidObjectId } from '../../lib/env';
import { Trigger } from '../../models/Trigger';
import { Pipeline } from '../../models/Pipeline';

export async function register(fastify: FastifyInstance): Promise<void> {
  fastify.get('/', async (request, reply) => {
    const env = getRequestEnvironment(request);
    if (env === 'sandbox') {
      return reply.send({
        triggers: [
          { id: 'trig_1', pipeline_id: 'pipe_1', name: 'Webhook', type: 'webhook', status: 'active', webhook_url: null },
        ],
      });
    }
    const orgId = getOrgId(request);
    if (!orgId) return reply.send({ triggers: [] });
    const list = await Trigger.find({ orgId }).sort({ createdAt: -1 }).lean();
    const apiBase = (process.env.API_URL || 'http://localhost:4000').replace(/\/$/, '');
    return reply.send({
      triggers: list.map((t) => {
        const doc = t as { _id: unknown; pipelineId: unknown; name: string; type: string; status: string };
        return {
          id: String(doc._id),
          pipeline_id: String(doc.pipelineId),
          name: doc.name,
          type: doc.type,
          status: doc.status,
          webhook_url: doc.type === 'webhook' ? `${apiBase}/v1/triggers/webhook/${doc._id}` : null,
        };
      }),
    });
  });

  fastify.post<{ Body?: { pipeline_id: string; name?: string; type: 'webhook' | 'schedule'; webhook_secret?: string; cron?: string } }>('/', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { pipeline_id, name, type, webhook_secret, cron } = request.body || {};

    if (env === 'sandbox') {
      return reply.code(201).send({
        id: 'trig_sandbox',
        pipeline_id: pipeline_id || 'pipe_1',
        name: name || 'Webhook',
        type: type || 'webhook',
        status: 'active',
        webhook_url: 'https://api.aploy.io/v1/triggers/webhook/trig_sandbox',
        created_at: new Date().toISOString(),
      });
    }

    const orgId = getOrgId(request);
    if (!orgId) return reply.code(400).send({ error: 'No workspace' });
    if (!pipeline_id || !isValidObjectId(pipeline_id)) return reply.code(400).send({ error: 'Valid pipeline_id required' });
    const pipeline = await Pipeline.findOne({ _id: pipeline_id, orgId });
    if (!pipeline) return reply.code(404).send({ error: 'Pipeline not found' });

    const trigger = await Trigger.create({
      orgId,
      pipelineId: pipeline_id,
      name: name || (type === 'webhook' ? 'Webhook' : 'Schedule'),
      type: type || 'webhook',
      config: type === 'webhook' ? { webhookSecret: webhook_secret } : { cron: cron },
      status: 'active',
    });
    const apiBase = (process.env.API_URL || 'http://localhost:4000').replace(/\/$/, '');
    return reply.code(201).send({
      id: String(trigger._id),
      pipeline_id: pipeline_id,
      name: trigger.name,
      type: trigger.type,
      status: trigger.status,
      webhook_url: type === 'webhook' ? `${apiBase}/v1/triggers/webhook/${trigger._id}` : null,
      created_at: (trigger as unknown as { createdAt: Date }).createdAt?.toISOString?.() || new Date().toISOString(),
    });
  });

  fastify.get<{ Params: { id: string } }>('/:id', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;
    if (env === 'sandbox') {
      return reply.send({
        id,
        pipeline_id: 'pipe_1',
        name: 'Webhook',
        type: 'webhook',
        status: 'active',
        webhook_url: `https://api.aploy.io/v1/triggers/webhook/${id}`,
      });
    }
    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const trigger = await Trigger.findOne({ _id: id, orgId }).lean();
    if (!trigger) return reply.code(404).send({ error: 'Not found' });
    const t = trigger as { _id: unknown; pipelineId: unknown; name: string; type: string; status: string };
    const apiBase = (process.env.API_URL || 'http://localhost:4000').replace(/\/$/, '');
    return reply.send({
      id: String(t._id),
      pipeline_id: String(t.pipelineId),
      name: t.name,
      type: t.type,
      status: t.status,
      webhook_url: t.type === 'webhook' ? `${apiBase}/v1/triggers/webhook/${t._id}` : null,
    });
  });

  fastify.delete<{ Params: { id: string } }>('/:id', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;
    if (env === 'sandbox') return reply.code(204).send();
    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const deleted = await Trigger.findOneAndDelete({ _id: id, orgId });
    if (!deleted) return reply.code(404).send({ error: 'Not found' });
    return reply.code(204).send();
  });
}
