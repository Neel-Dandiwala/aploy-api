import type { FastifyInstance } from 'fastify';
import { isValidObjectId } from '../../lib/env';
import { Trigger } from '../../models/Trigger';
import { runPipeline } from '../../services/pipelineExecutor';

/**
 * Public webhook endpoint. No session/API key required.
 * Optional X-Webhook-Secret header must match trigger config if set.
 */
export async function register(fastify: FastifyInstance): Promise<void> {
  fastify.post<{ Params: { id: string }; Body: unknown }>('/webhook/:id', async (request, reply) => {
    const { id } = request.params;
    if (!isValidObjectId(id)) {
      return reply.code(404).send({ error: 'Not found' });
    }
    const trigger = await Trigger.findOne({ _id: id, status: 'active' }).lean();
    if (!trigger) {
      return reply.code(404).send({ error: 'Not found' });
    }
    const t = trigger as { orgId: import('mongoose').Types.ObjectId; pipelineId: import('mongoose').Types.ObjectId; config?: { webhookSecret?: string } };
    const secret = request.headers['x-webhook-secret'] as string | undefined;
    const expectedSecret = t.config?.webhookSecret;
    if (expectedSecret && expectedSecret !== secret) {
      return reply.code(401).send({ error: 'Invalid webhook secret' });
    }
    const input = request.body || {};
    try {
      const result = await runPipeline(
        t.pipelineId.toString(),
        t.orgId,
        input
      );
      if (result.error) {
        return reply.code(500).send({
          error: result.error,
          output: result.output,
          steps: result.steps,
        });
      }
      return reply.send({ output: result.output, steps: result.steps });
    } catch (err) {
      fastify.log.error(err);
      return reply.code(500).send({
        error: (err as Error).message,
        code: 'PIPELINE_ERROR',
      });
    }
  });
}
