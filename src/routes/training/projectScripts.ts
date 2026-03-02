import type { FastifyInstance } from 'fastify';
import { getRequestEnvironment, getOrgId, isValidObjectId } from '../../lib/env';
import { Project } from '../../models/Project';
import { ScriptVersion } from '../../models/ScriptVersion';

export async function register(fastify: FastifyInstance): Promise<void> {
  fastify.get<{ Params: { id: string } }>('/:id/scripts', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;

    if (env === 'sandbox') {
      return reply.send({
        scripts: [
          { id: 'sv_1', version: 1, code: '# Default script', config: { epochs: 3, lora_rank: 16 }, created_at: new Date().toISOString() },
        ],
      });
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });

    const project = await Project.findOne({ _id: id, orgId }).lean();
    if (!project) return reply.code(404).send({ error: 'Not found' });

    const scripts = await ScriptVersion.find({ projectId: id, orgId }).sort({ version: -1 }).lean();
    return reply.send({
      scripts: scripts.map((s) => ({
        id: String((s as { _id: unknown })._id),
        version: (s as { version: number }).version,
        code: (s as { code: string }).code,
        config: (s as { config?: object }).config,
        change_summary: (s as { change_summary?: string }).change_summary,
        created_at: (s as { createdAt?: Date }).createdAt?.toISOString?.() || new Date().toISOString(),
      })),
    });
  });

  fastify.get<{ Params: { id: string; scriptId: string } }>('/:id/scripts/:scriptId', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id, scriptId } = request.params;

    if (env === 'sandbox') {
      return reply.send({
        id: scriptId,
        version: 1,
        code: '# Default training script',
        config: { epochs: 3, lora_rank: 16 },
        created_at: new Date().toISOString(),
      });
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id) || !isValidObjectId(scriptId)) return reply.code(404).send({ error: 'Not found' });

    const project = await Project.findOne({ _id: id, orgId }).lean();
    if (!project) return reply.code(404).send({ error: 'Not found' });

    const script = await ScriptVersion.findOne({ _id: scriptId, projectId: id, orgId }).lean();
    if (!script) return reply.code(404).send({ error: 'Not found' });

    const s = script as { _id: unknown; version: number; code: string; config?: object; change_summary?: string; createdAt?: Date };
    return reply.send({
      id: String(s._id),
      version: s.version,
      code: s.code,
      config: s.config,
      change_summary: s.change_summary,
      created_at: s.createdAt?.toISOString?.() || new Date().toISOString(),
    });
  });

  fastify.post<{
    Params: { id: string };
    Body?: { code?: string; config?: object; dataset_version_id?: string; change_summary?: string };
  }>('/:id/scripts', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;
    const { code = '', config = {}, change_summary } = request.body || {};

    if (env === 'sandbox') {
      return reply.code(201).send({
        id: 'sv_' + Date.now(),
        version: 1,
        code: code || '# New script',
        config: config || { epochs: 3, lora_rank: 16 },
        created_at: new Date().toISOString(),
      });
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });

    const project = await Project.findOne({ _id: id, orgId }).lean();
    if (!project) return reply.code(404).send({ error: 'Not found' });

    const lastVersion = await ScriptVersion.findOne({ projectId: id }).sort({ version: -1 }).lean();
    const nextVersion = lastVersion ? ((lastVersion as { version: number }).version + 1) : 1;

    const script = await ScriptVersion.create({
      orgId,
      projectId: id,
      version: nextVersion,
      code: typeof code === 'string' ? code : '',
      config: config || {},
      change_summary: typeof change_summary === 'string' ? change_summary : undefined,
    });

    const s = script as { _id: unknown; version: number; code: string; config?: object; change_summary?: string; createdAt: Date };
    return reply.code(201).send({
      id: String(s._id),
      version: s.version,
      code: s.code,
      config: s.config,
      change_summary: s.change_summary,
      created_at: s.createdAt?.toISOString?.() || new Date().toISOString(),
    });
  });
}
