import type { FastifyInstance } from 'fastify';
import { getRequestEnvironment, getOrgId, isValidObjectId } from '../../lib/env';
import { Run } from '../../models/Run';
import { Project } from '../../models/Project';
import { Dataset } from '../../models/Dataset';
import { DatasetVersion } from '../../models/DatasetVersion';
import { ScriptVersion } from '../../models/ScriptVersion';
import { ProjectDataset } from '../../models/ProjectDataset';
import { enqueueRun, getQueueConnection } from '../../queue';
import { validateTrainingScript } from '../../services/scriptValidation';

export async function register(fastify: FastifyInstance): Promise<void> {
  fastify.post('/', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { project_id, script_version_id, dataset_version_id, config, compute } = (request.body || {}) as Record<string, unknown>;

    if (env === 'sandbox') {
      const id = `run_${Date.now().toString(36)}`;
      return reply.code(201).send({
        id,
        project_id: project_id || 'proj_demo1',
        script_version_id: script_version_id || null,
        dataset_version_id: dataset_version_id || 'dsv_1',
        type: 'training',
        config: config || { epochs: 3, lora_rank: 16 },
        compute: compute || { mode: 'auto' },
        status: 'queued',
        estimated_cost_usd: 14.5,
        estimated_duration_sec: 7200,
        created_at: new Date().toISOString(),
      });
    }

    const orgId = getOrgId(request);
    const userId = (request.user as { _id: import('mongoose').Types.ObjectId })?._id;
    if (!orgId || !userId) {
      return reply.code(400).send({ error: 'No workspace; ensure user has default org' });
    }

    if (
      !isValidObjectId(String(project_id || '')) ||
      !isValidObjectId(String(dataset_version_id || ''))
    ) {
      return reply.code(400).send({ error: 'project_id and dataset_version_id are required and must be valid IDs' });
    }

    const project = await Project.findOne({ _id: String(project_id), orgId }).lean();
    if (!project) return reply.code(404).send({ error: 'Project not found' });

    const datasetVersion = await DatasetVersion.findById(String(dataset_version_id)).lean();
    if (!datasetVersion || (datasetVersion as { status?: string }).status !== 'ready') {
      return reply.code(400).send({ error: 'Dataset version not found or not ready' });
    }

    const dataset = await Dataset.findById((datasetVersion as { datasetId?: unknown }).datasetId).lean();
    if (!dataset) return reply.code(404).send({ error: 'Dataset not found for dataset version' });

    const datasetLinked = await ProjectDataset.findOne({
      projectId: String(project_id),
      datasetId: String((dataset as { _id: unknown })._id),
      orgId,
    }).lean();
    if (!datasetLinked) {
      return reply.code(400).send({ error: 'Dataset is not linked to this project' });
    }

    let script = null as null | { _id: unknown; code: string; config?: object };
    if (script_version_id) {
      if (!isValidObjectId(String(script_version_id))) {
        return reply.code(400).send({ error: 'script_version_id must be a valid ID when provided' });
      }
      script = await ScriptVersion.findOne({
        _id: String(script_version_id),
        projectId: String(project_id),
        orgId,
      }).lean() as { _id: unknown; code: string; config?: object } | null;
    } else {
      script = await ScriptVersion.findOne({
        projectId: String(project_id),
        orgId,
      }).sort({ version: -1 }).lean() as { _id: unknown; code: string; config?: object } | null;
    }
    if (!script) return reply.code(400).send({ error: 'No script version available for this project' });

    const effectiveConfig = ((config as object) || script.config || { epochs: 3, lora_rank: 16 }) as Record<string, unknown>;
    const datasetSchemaRef = (dataset as { schema_ref?: string }).schema_ref;
    const validation = validateTrainingScript({
      code: script.code,
      config: effectiveConfig,
      datasetSchemaRef,
    });
    if (!validation.passed) {
      return reply.code(422).send({
        error: 'Validation failed',
        stage: 'validation_failed',
        script_version_id: String(script._id),
        validation,
      });
    }

    const run = await Run.create({
      orgId,
      projectId: String(project_id || ''),
      scriptVersionId: String(script._id),
      datasetVersionId: String(dataset_version_id || ''),
      type: 'training',
      config: effectiveConfig,
      compute: (compute as object) || { mode: 'auto' },
      status: 'queued',
      workflow_state: 'validation_passed',
      validation,
      estimated_cost_usd: 14.5,
      estimated_duration_sec: 7200,
    });

    const apiBase = (process.env.API_URL || 'http://localhost:4000').replace(/\/$/, '');
    const connected = await getQueueConnection();
    if (connected) {
      try {
        const p = project as { base_model?: string; objective?: string };
        const dv = datasetVersion as { row_count?: number };
        const ds = dataset as { source?: object; schema_ref?: string };
        const runPayload = {
          run_id: String(run._id),
          project_id: String(project_id),
          script_version_id: String(script._id),
          script_code: script.code,
          base_model: p?.base_model || 'mistralai/Mistral-7B-v0.2',
          objective: p?.objective || 'sft',
          dataset: {
            version_id: String(dataset_version_id),
            source: ds?.source || { type: 'upload' },
            schema_ref: ds?.schema_ref || 'chat',
            row_count: dv?.row_count,
          },
          config: effectiveConfig,
          compute: (compute as object) || { mode: 'auto' },
          callback_url: `${apiBase}/internal/runs/${run._id}/callback`,
          is_safeguard: false,
        };
        await enqueueRun(runPayload);
      } catch (err) {
        fastify.log.warn(err, 'Queue enqueue failed; run created but worker may not pick it up');
      }
    }

    return reply.code(201).send({
      id: String(run._id),
      project_id: run.projectId,
      script_version_id: run.scriptVersionId,
      dataset_version_id: run.datasetVersionId,
      type: run.type || 'training',
      config: run.config,
      compute: run.compute,
      status: run.status,
      workflow_state: run.workflow_state || 'validation_passed',
      validation,
      estimated_cost_usd: run.estimated_cost_usd,
      estimated_duration_sec: run.estimated_duration_sec,
      created_at: (run as unknown as { createdAt: Date }).createdAt?.toISOString?.() || new Date().toISOString(),
    });
  });

  fastify.get<{ Querystring: { project_id?: string } }>('/', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const project_id = (request.query as { project_id?: string }).project_id;

    if (env === 'sandbox') {
      return reply.send({
        runs: [
          { id: 'run_1', project_id: 'proj_demo1', type: 'training', status: 'succeeded', test_passed: null, duration_sec: 10800, cost_usd: 14.2, created_at: new Date().toISOString() },
          { id: 'run_2', project_id: 'proj_demo1', type: 'safeguard', status: 'succeeded', test_passed: true, created_at: new Date().toISOString() },
        ],
      });
    }

    const orgId = getOrgId(request);
    if (!orgId) return reply.send({ runs: [] });
    const filter: Record<string, unknown> = { orgId };
    if (project_id) filter.projectId = project_id;
    const list = await Run.find(filter).sort({ createdAt: -1 }).lean();
    return reply.send({
      runs: list.map((r) => {
        const doc = r as {
          _id: unknown;
          projectId: string;
          type?: string;
          status: string;
          test_passed?: boolean;
          duration_sec?: number;
          cost_usd?: number;
          workflow_state?: string;
          validation?: object;
          createdAt?: Date;
        };
        const isGreen = doc.type === 'safeguard' ? doc.test_passed === true : doc.status === 'succeeded';
        const isRed = doc.status === 'failed' || (doc.type === 'safeguard' && doc.test_passed === false);
        return {
          id: String(doc._id),
          project_id: doc.projectId,
          script_version_id: (r as { scriptVersionId?: string }).scriptVersionId,
          type: doc.type || 'training',
          status: doc.status,
          test_passed: doc.test_passed,
          status_color: isGreen ? 'green' : isRed ? 'red' : 'gray',
          workflow_state: doc.workflow_state || doc.status,
          validation: doc.validation || null,
          duration_sec: doc.duration_sec,
          cost_usd: doc.cost_usd,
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
        dataset_version_id: 'dsv_1',
        status: 'succeeded',
        config: { epochs: 3, lora_rank: 16 },
        metrics: { loss: 0.42, throughput_tokens_per_sec: 1200 },
        checkpoints: [
          { step: 1000, created_at: new Date().toISOString(), url: 'https://storage.../ckpt-1000' },
          { step: 2000, created_at: new Date().toISOString(), url: 'https://storage.../ckpt-2000' },
        ],
        duration_sec: 10800,
        cost_usd: 14.2,
        log_stream_url: '/api/runs/' + id + '/logs',
        created_at: new Date().toISOString(),
      });
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const run = await Run.findOne({ _id: id, orgId }).lean();
    if (!run) return reply.code(404).send({ error: 'Not found' });
    const r = run as {
      _id: unknown;
      projectId: string;
      scriptVersionId?: string;
      datasetVersionId?: string;
      type?: string;
      test_passed?: boolean;
      status: string;
      workflow_state?: string;
      validation?: object;
      config?: object;
      metrics?: object;
      checkpoints?: unknown[];
      duration_sec?: number;
      cost_usd?: number;
      log_tail?: string[];
      attempts?: unknown[];
      createdAt?: Date;
    };
    const isGreen = r.type === 'safeguard' ? r.test_passed === true : r.status === 'succeeded';
    const isRed = r.status === 'failed' || (r.type === 'safeguard' && r.test_passed === false);
    return reply.send({
      id: String(r._id),
      project_id: r.projectId,
      script_version_id: r.scriptVersionId,
      dataset_version_id: r.datasetVersionId,
      type: r.type || 'training',
      test_passed: r.test_passed,
      status: r.status,
      status_color: isGreen ? 'green' : isRed ? 'red' : 'gray',
      workflow_state: r.workflow_state || r.status,
      validation: r.validation || null,
      config: r.config || {},
      metrics: r.metrics || {},
      checkpoints: r.checkpoints || [],
      duration_sec: r.duration_sec,
      cost_usd: r.cost_usd,
      log_tail: r.log_tail || [],
      attempts: r.attempts || [],
      log_stream_url: '/api/runs/' + id + '/logs',
      created_at: r.createdAt?.toISOString?.() || new Date().toISOString(),
    });
  });

  fastify.patch<{
    Params: { id: string };
    Body?: { status?: string; metrics?: object; checkpoints?: unknown[]; duration_sec?: number; cost_usd?: number };
  }>('/:id', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;
    const body = request.body || {};

    if (env === 'sandbox') {
      return reply.send({
        id,
        project_id: 'proj_demo1',
        dataset_version_id: 'dsv_1',
        status: body.status || 'succeeded',
        config: {},
        metrics: body.metrics || {},
        checkpoints: body.checkpoints || [],
        duration_sec: body.duration_sec,
        cost_usd: body.cost_usd,
        created_at: new Date().toISOString(),
      });
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const run = await Run.findOneAndUpdate(
      { _id: id, orgId },
      { $set: body as Record<string, unknown> },
      { new: true }
    ).lean();
    if (!run) return reply.code(404).send({ error: 'Not found' });
    const r = run as { _id: unknown; projectId: string; datasetVersionId?: string; status: string; config?: object; metrics?: object; checkpoints?: unknown[]; duration_sec?: number; cost_usd?: number; createdAt?: Date };
    return reply.send({
      id: String(r._id),
      project_id: r.projectId,
      dataset_version_id: r.datasetVersionId,
      status: r.status,
      config: r.config || {},
      metrics: r.metrics || {},
      checkpoints: r.checkpoints || [],
      duration_sec: r.duration_sec,
      cost_usd: r.cost_usd,
      created_at: r.createdAt?.toISOString?.() || new Date().toISOString(),
    });
  });

  fastify.delete<{ Params: { id: string } }>('/:id', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;

    if (env === 'sandbox') return reply.code(204).send();

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const deleted = await Run.findOneAndDelete({ _id: id, orgId });
    if (!deleted) return reply.code(404).send({ error: 'Not found' });
    return reply.code(204).send();
  });

  fastify.get<{ Params: { id: string } }>('/:id/logs', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;
    if (env === 'sandbox') {
      return reply.send({
        logs: [
          { ts: new Date().toISOString(), level: 'info', message: 'Provisioning 1x A100 40GB' },
          { ts: new Date().toISOString(), level: 'info', message: 'Training started, step 0' },
          { ts: new Date().toISOString(), level: 'info', message: 'Checkpoint saved at step 1000' },
        ],
      });
    }
    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const run = await Run.findOne({ _id: id, orgId }).lean();
    if (!run) return reply.code(404).send({ error: 'Not found' });
    const tail = (run as { log_tail?: string[] }).log_tail || [];
    const logs = tail.map((msg) => ({ ts: new Date().toISOString(), level: 'info' as const, message: msg }));
    return reply.send({ logs });
  });
}
