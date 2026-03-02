import type { FastifyInstance } from 'fastify';
import { getRequestEnvironment, getOrgId, isValidObjectId } from '../../lib/env';
import { Evaluation } from '../../models/Evaluation';

export async function register(fastify: FastifyInstance): Promise<void> {
  fastify.post('/', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { run_id, eval_suite } = (request.body || {}) as Record<string, unknown>;

    if (env === 'sandbox') {
      const id = `eval_${Date.now().toString(36)}`;
      return reply.code(201).send({
        id,
        run_id: run_id || 'run_1',
        eval_suite: eval_suite || ['perplexity', 'mmlu'],
        status: 'running',
        created_at: new Date().toISOString(),
      });
    }

    const orgId = getOrgId(request);
    const userId = (request.user as { _id: import('mongoose').Types.ObjectId })?._id;
    if (!orgId || !userId) {
      return reply.code(400).send({ error: 'No workspace; ensure user has default org' });
    }
    const suite = Array.isArray(eval_suite) ? eval_suite as string[] : eval_suite ? [String(eval_suite)] : ['perplexity', 'mmlu'];
    const evaluation = await Evaluation.create({
      orgId,
      runId: String(run_id || ''),
      eval_suite: suite,
      status: 'running',
    });
    return reply.code(201).send({
      id: String(evaluation._id),
      run_id: evaluation.runId,
      eval_suite: evaluation.eval_suite,
      status: evaluation.status,
      created_at: (evaluation as unknown as { createdAt: Date }).createdAt?.toISOString?.() || new Date().toISOString(),
    });
  });

  fastify.get('/', async (request, reply) => {
    const env = getRequestEnvironment(request);

    if (env === 'sandbox') {
      return reply.send({
        evaluations: [
          { id: 'eval_1', run_id: 'run_1', status: 'completed', created_at: new Date().toISOString() },
        ],
      });
    }

    const orgId = getOrgId(request);
    if (!orgId) return reply.send({ evaluations: [] });
    const list = await Evaluation.find({ orgId }).sort({ createdAt: -1 }).lean();
    return reply.send({
      evaluations: list.map((e) => {
        const doc = e as { _id: unknown; runId: string; status: string; createdAt?: Date };
        return {
          id: String(doc._id),
          run_id: doc.runId,
          status: doc.status,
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
        run_id: 'run_1',
        status: 'completed',
        metrics: {
          perplexity: { baseline: 12.4, tuned: 10.1, delta_pct: -18.5 },
          support_accuracy: { baseline: 0.72, tuned: 0.84, delta_pct: 16.7 },
          safety_score: { baseline: 0.95, tuned: 0.94, delta_pct: -1.1 },
        },
        created_at: new Date().toISOString(),
      });
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const evaluation = await Evaluation.findOne({ _id: id, orgId }).lean();
    if (!evaluation) return reply.code(404).send({ error: 'Not found' });
    const e = evaluation as { _id: unknown; runId: string; status: string; metrics?: object; createdAt?: Date };
    return reply.send({
      id: String(e._id),
      run_id: e.runId,
      status: e.status,
      metrics: e.metrics || {},
      created_at: e.createdAt?.toISOString?.() || new Date().toISOString(),
    });
  });
}
