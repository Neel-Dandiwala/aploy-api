import type { FastifyInstance } from 'fastify';
import { getRequestEnvironment, getOrgId, isValidObjectId } from '../../lib/env';
import { Project } from '../../models/Project';
import { ScriptVersion } from '../../models/ScriptVersion';
import { DatasetVersion } from '../../models/DatasetVersion';
import { Dataset } from '../../models/Dataset';
import { validateTrainingScript, type ScriptValidationResult } from '../../services/scriptValidation';

type ScriptDoc = {
  _id: unknown;
  version: number;
  source?: 'manual' | 'ai_chat' | 'auto_fix' | 'test_generated';
  parentVersionId?: string;
  code: string;
  config?: object;
  change_summary?: string;
  validation?: ScriptValidationResult;
  createdAt?: Date;
};

function toScriptResponse(script: ScriptDoc): Record<string, unknown> {
  return {
    id: String(script._id),
    version: script.version,
    source: script.source || 'manual',
    parent_version_id: script.parentVersionId,
    code: script.code,
    config: script.config,
    change_summary: script.change_summary,
    validation: script.validation || { passed: false, errors: [], warnings: [] },
    created_at: script.createdAt?.toISOString?.() || new Date().toISOString(),
  };
}

async function getDatasetSchemaRef(datasetVersionId: string | undefined): Promise<string | undefined> {
  if (!datasetVersionId || !isValidObjectId(datasetVersionId)) return undefined;
  const datasetVersion = await DatasetVersion.findById(datasetVersionId).lean();
  if (!datasetVersion) return undefined;
  const ds = await Dataset.findById((datasetVersion as { datasetId?: unknown }).datasetId).lean();
  return (ds as { schema_ref?: string })?.schema_ref;
}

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
      scripts: scripts.map((s) => toScriptResponse(s as ScriptDoc)),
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

    return reply.send(toScriptResponse(script as ScriptDoc));
  });

  fastify.post<{
    Params: { id: string };
    Body?: { code?: string; config?: object; dataset_version_id?: string };
  }>('/:id/scripts/validate', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;
    const { code = '', config = {}, dataset_version_id } = request.body || {};

    if (env === 'sandbox') {
      return reply.send({
        passed: true,
        errors: [],
        warnings: [],
        checks: {
          blocked_imports: true,
          blocked_calls: true,
          config_sanity: true,
          dataset_compatibility: true,
        },
      });
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });

    const project = await Project.findOne({ _id: id, orgId }).lean();
    if (!project) return reply.code(404).send({ error: 'Not found' });

    const datasetSchemaRef = await getDatasetSchemaRef(dataset_version_id);
    const validation = validateTrainingScript({
      code: typeof code === 'string' ? code : '',
      config: (config as Record<string, unknown>) || {},
      datasetSchemaRef,
    });

    if (!validation.passed) return reply.code(422).send(validation);
    return reply.send(validation);
  });

  fastify.post<{
    Params: { id: string };
    Body?: {
      code?: string;
      config?: object;
      dataset_version_id?: string;
      change_summary?: string;
      source?: 'manual' | 'ai_chat' | 'auto_fix' | 'test_generated';
      parent_version_id?: string;
    };
  }>('/:id/scripts', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;
    const {
      code = '',
      config = {},
      dataset_version_id,
      change_summary,
      source = 'manual',
      parent_version_id,
    } = request.body || {};

    if (env === 'sandbox') {
      const validation = validateTrainingScript({
        code: typeof code === 'string' ? code : '',
        config: (config as Record<string, unknown>) || {},
      });
      return reply.code(201).send({
        id: 'sv_' + Date.now(),
        version: 1,
        source,
        parent_version_id: parent_version_id || null,
        code: code || '# New script',
        config: config || { epochs: 3, lora_rank: 16 },
        validation,
        created_at: new Date().toISOString(),
      });
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });

    const project = await Project.findOne({ _id: id, orgId }).lean();
    if (!project) return reply.code(404).send({ error: 'Not found' });

    const datasetSchemaRef = await getDatasetSchemaRef(dataset_version_id);
    const validation = validateTrainingScript({
      code: typeof code === 'string' ? code : '',
      config: (config as Record<string, unknown>) || {},
      datasetSchemaRef,
    });

    const lastVersion = await ScriptVersion.findOne({ projectId: id, orgId }).sort({ version: -1 }).lean();
    const nextVersion = lastVersion ? ((lastVersion as { version: number }).version + 1) : 1;

    const script = await ScriptVersion.create({
      orgId,
      projectId: id,
      version: nextVersion,
      source,
      parentVersionId: parent_version_id,
      code: typeof code === 'string' ? code : '',
      config: config || {},
      change_summary: typeof change_summary === 'string' ? change_summary : undefined,
      validation,
    });

    return reply.code(201).send(toScriptResponse(script as unknown as ScriptDoc));
  });
}
