import type { FastifyInstance } from 'fastify';
import { ensureAuth, ensureMFA } from '../auth';
import { register as registerProjects } from './training/projects';
import { register as registerProjectChats } from './training/projectChats';
import { register as registerProjectScripts } from './training/projectScripts';
import { register as registerProjectDatasets } from './training/projectDatasets';
import { register as registerProjectDeployments } from './training/projectDeployments';
import { register as registerDatasets } from './training/datasets';
import { register as registerRuns } from './training/runs';
import { register as registerTest } from './training/test';
import { register as registerEvaluate } from './training/evaluate';
import { register as registerDeploy } from './training/deploy';
import { register as registerRegistry } from './training/registry';
import { register as registerRecommend } from './training/recommend';
import { register as registerKnowledgeBases } from './rag/knowledgeBases';
import { register as registerBilling } from './billing/billing';
import { register as registerPipelines } from './automation/pipelines';
import { register as registerTriggers } from './automation/triggers';
import { register as registerOrg } from './org/org';
import { register as registerChat } from './chat/chat';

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
  await fastify.register(registerProjectChats, { prefix: '/projects' });
  await fastify.register(registerProjectScripts, { prefix: '/projects' });
  await fastify.register(registerProjectDatasets, { prefix: '/projects' });
  await fastify.register(registerProjectDeployments, { prefix: '/projects' });
  await fastify.register(registerRuns, { prefix: '/runs' });
  await fastify.register(registerTest, { prefix: '/runs' });
  await fastify.register(registerEvaluate, { prefix: '/evaluate' });
  await fastify.register(registerDeploy, { prefix: '/deploy' });
  await fastify.register(registerRegistry, { prefix: '/registry' });
  await fastify.register(registerOrg, { prefix: '/org' });
  await fastify.register(registerBilling, { prefix: '/billing' });
  await fastify.register(registerPipelines, { prefix: '/pipelines' });
  await fastify.register(registerTriggers, { prefix: '/triggers' });
  await fastify.register(registerKnowledgeBases, { prefix: '/knowledge-bases' });
}
