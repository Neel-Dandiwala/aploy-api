import type { FastifyInstance } from 'fastify';
import axios from 'axios';
import mongoose from 'mongoose';
import { ensureAuth, ensureMFA } from '../../auth';
import { getOrgIdFromApiKey } from '../../auth/apiKeyAuth';
import { getOrgId, isValidObjectId } from '../../lib/env';
import { Deployment } from '../../models/Deployment';
import { runPipeline } from '../../services/pipelineExecutor';
import { retrieveChunks } from '../../services/ragRetrieval';

export async function v1Plugin(fastify: FastifyInstance): Promise<void> {
  fastify.addHook('preHandler', async (request, reply) => {
    const orgIdFromKey = await getOrgIdFromApiKey(request);
    if (orgIdFromKey) {
      request.orgId = orgIdFromKey;
      return;
    }
    await ensureAuth(request, reply);
    if (reply.sent) return;
    await ensureMFA(request, reply);
    if (reply.sent) return;
    const orgId = getOrgId(request);
    if (!orgId) {
      return reply.code(401).send({ error: 'Not authenticated', code: 'AUTH_REQUIRED' });
    }
    request.orgId = orgId;
  });

  fastify.post<{ Params: { id: string }; Body: unknown }>('/deployments/:id/invoke', async (request, reply) => {
    const { id } = request.params;
    const orgId = request.orgId;
    if (!orgId || !isValidObjectId(id)) {
      return reply.code(404).send({ error: 'Not found' });
    }
    const deployment = await Deployment.findOne({ _id: id, orgId }).lean();
    if (!deployment) {
      return reply.code(404).send({ error: 'Deployment not found' });
    }
    const d = deployment as { endpoint_url?: string | null; status: string };
    if (!d.endpoint_url) {
      return reply.code(503).send({
        error: 'Deployment not ready',
        code: 'DEPLOYMENT_NOT_READY',
        message: 'Inference endpoint is not available yet. Deploy your model first.',
      });
    }
    const body = request.body || {};
    try {
      const res = await axios.post(d.endpoint_url, body, {
        headers: { 'Content-Type': 'application/json' },
        validateStatus: () => true,
        transformResponse: [(r) => r],
      });
      let data: unknown;
      try {
        data = JSON.parse(res.data as string);
      } catch {
        data = { raw: res.data };
      }
      return reply.status(res.status).send(data);
    } catch (err) {
      fastify.log.error(err);
      return reply.code(502).send({
        error: 'Inference request failed',
        code: 'INVOKE_ERROR',
        message: (err as Error).message,
      });
    }
  });

  fastify.post<{ Params: { id: string }; Body: unknown }>('/pipelines/:id/invoke', async (request, reply) => {
    const { id } = request.params;
    const orgId = request.orgId;
    if (!orgId || !isValidObjectId(id)) {
      return reply.code(404).send({ error: 'Not found' });
    }
    const input = request.body || {};
    try {
      const result = await runPipeline(id, orgId, input);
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

  fastify.post<{
    Params: { id: string };
    Body: { query?: string; top_k?: number };
  }>('/knowledge-bases/:id/retrieve', async (request, reply) => {
    const { id } = request.params;
    const orgId = request.orgId;
    if (!orgId || !isValidObjectId(id)) {
      return reply.code(404).send({ error: 'Not found' });
    }
    const body = (request.body || {}) as { query?: string; top_k?: number };
    const query = body.query || '';
    const topK = Math.min(Math.max(Number(body.top_k) || 5, 1), 100);
    try {
      const result = await retrieveChunks(new mongoose.Types.ObjectId(id), query, topK, orgId);
      return reply.send(result);
    } catch (err) {
      fastify.log.error(err);
      return reply.code(500).send({
        error: (err as Error).message,
        code: 'RETRIEVE_ERROR',
      });
    }
  });
}
