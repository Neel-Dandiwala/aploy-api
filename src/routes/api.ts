import type { FastifyInstance } from 'fastify';
import { ensureAuth, ensureMFA } from '../auth';
import { register as registerDatasets } from './datasets';
import { register as registerProjects } from './projects';
import { register as registerRuns } from './runs';
import { register as registerEvaluate } from './evaluate';
import { register as registerDeploy } from './deploy';
import { register as registerRegistry } from './registry';
import { register as registerRecommend } from './recommend';
import { register as registerChat } from './chat';
import { register as registerOrg } from './org';
import { register as registerBilling } from './billing';
import { register as registerPipelines } from './pipelines';
import { register as registerTriggers } from './triggers';
import { register as registerKnowledgeBases } from './knowledgeBases';

export async function apiPlugin(fastify: FastifyInstance): Promise<void> {
  fastify.addHook('preHandler', async (request, reply) => {
    await ensureAuth(request, reply);
    if (reply.sent) return;
    await ensureMFA(request, reply);
  });

  await fastify.register(registerDatasets, { prefix: '/datasets' });
  await fastify.register(registerRecommend, { prefix: '/recommend' });
  await fastify.register(registerChat, { prefix: '/chat' });
  await fastify.register(registerProjects, { prefix: '/projects' });
  await fastify.register(registerRuns, { prefix: '/runs' });
  await fastify.register(registerEvaluate, { prefix: '/evaluate' });
  await fastify.register(registerDeploy, { prefix: '/deploy' });
  await fastify.register(registerRegistry, { prefix: '/registry' });
  await fastify.register(registerOrg, { prefix: '/org' });
  await fastify.register(registerBilling, { prefix: '/billing' });
  await fastify.register(registerPipelines, { prefix: '/pipelines' });
  await fastify.register(registerTriggers, { prefix: '/triggers' });
  await fastify.register(registerKnowledgeBases, { prefix: '/knowledge-bases' });
}
