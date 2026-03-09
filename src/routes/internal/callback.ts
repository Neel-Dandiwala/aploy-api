import type { FastifyInstance } from 'fastify';
import { isValidObjectId } from '../../lib/env';
import { Run } from '../../models/Run';
import { ModelVersion } from '../../models/ModelVersion';
import { Project } from '../../models/Project';
import { ScriptVersion } from '../../models/ScriptVersion';
import { Dataset } from '../../models/Dataset';
import { DatasetVersion } from '../../models/DatasetVersion';
import { enqueueRun, getQueueConnection } from '../../queue';
import { canAutoRecover, getRecoveryResult } from '../../services/errorRecovery';
import { generateFix } from '../../services/aiGenerator';
import { validateTrainingScript } from '../../services/scriptValidation';

const WORKER_SECRET = process.env.WORKER_SECRET || process.env.SESSION_SECRET || 'dev-worker-secret';
const API_BASE = (process.env.API_URL || 'http://localhost:4000').replace(/\/$/, '');

function validateWorkerAuth(request: { headers?: { authorization?: string; 'x-worker-secret'?: string } }): boolean {
  const auth = request.headers?.['authorization'] || request.headers?.['x-worker-secret'];
  if (!auth) return false;
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : auth;
  return token === WORKER_SECRET;
}

function normalizeError(err: string): string {
  return err
    .toLowerCase()
    .replace(/\d+/g, 'N')
    .replace(/\s+/g, ' ')
    .slice(0, 100);
}

export async function register(fastify: FastifyInstance): Promise<void> {
  fastify.post<{
    Params: { id: string };
    Body?: {
      event: 'progress' | 'checkpoint' | 'succeeded' | 'failed';
      step?: number;
      metrics?: object;
      log_snippet?: string;
      checkpoint_url?: string;
      last_checkpoint_url?: string;
      final_metrics?: object;
      model_artifact_url?: string;
      error?: string;
      passed?: boolean;
    };
  }>('/runs/:id/callback', async (request, reply) => {
    if (!validateWorkerAuth(request)) {
      return reply.code(401).send({ error: 'Unauthorized' });
    }

    const { id } = request.params;
    const body = (request.body || {}) as {
      event?: 'progress' | 'checkpoint' | 'succeeded' | 'failed';
      step?: number;
      metrics?: object;
      log_snippet?: string;
      checkpoint_url?: string;
      last_checkpoint_url?: string;
      final_metrics?: object;
      model_artifact_url?: string;
      error?: string;
      passed?: boolean;
    };

    if (!isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });

    const run = await Run.findById(id).lean();
    if (!run) return reply.code(404).send({ error: 'Run not found' });

    const event = body.event;
    const updates: Record<string, unknown> = {};

    if (event === 'progress') {
      updates.status = 'running';
      updates.workflow_state = (run as { type?: string }).type === 'safeguard' ? 'test_running' : 'training_running';
      updates.current_step = body.step;
      updates.metrics = body.metrics;
      if (body.log_snippet) {
        const runDoc = await Run.findById(id);
        if (runDoc && Array.isArray(runDoc.log_tail)) {
          const tail = runDoc.log_tail as string[];
          tail.push(body.log_snippet);
          updates.log_tail = tail.slice(-100);
        }
      }
    } else if (event === 'checkpoint') {
      const runDoc = await Run.findById(id).lean();
      const checkpoints = ((runDoc as { checkpoints?: unknown[] })?.checkpoints || []).slice();
      checkpoints.push({ step: body.step, url: body.checkpoint_url });
      updates.checkpoints = checkpoints;
    } else if (event === 'succeeded') {
      updates.status = 'succeeded';
      updates.workflow_state = (run as { type?: string }).type === 'safeguard' ? 'test_passed' : 'training_completed';
      updates.metrics = body.final_metrics;
      updates.duration_sec = body.step;
      if (body.model_artifact_url) {
        const r = run as { projectId?: string; datasetVersionId?: string; orgId?: unknown };
        await ModelVersion.create({
          orgId: r.orgId,
          projectId: r.projectId,
          runId: id,
          datasetVersionId: r.datasetVersionId,
          lineage: { artifact_url: body.model_artifact_url },
          metrics_summary: body.final_metrics,
        });
      }
    } else if (event === 'failed') {
      const r = run as {
        projectId?: string;
        scriptVersionId?: string;
        datasetVersionId?: string;
        orgId?: unknown;
        type?: string;
        metrics?: object;
        auto_fix_attempts?: number;
        last_error_signature?: string;
        attempts?: Array<{ script_version_id?: string; error_signature?: string; diff?: string; reason?: string; outcome?: string }>;
      };
      const project = await Project.findOne({ _id: r.projectId }).lean();
      const autoFixEnabled = (project as { auto_fix_enabled?: boolean })?.auto_fix_enabled === true;
      const errorStr = body.error || 'Unknown error';
      const errorSig = normalizeError(errorStr);
      const attemptCount = (r.auto_fix_attempts ?? 0) + 1;
      const recentErrors = [...((r.attempts ?? []).map((a) => a.error_signature || '')), errorSig].slice(-5);
      const scriptVersionCount = await ScriptVersion.countDocuments({ projectId: r.projectId });

      const recoveryCtx = {
        runId: id,
        projectId: String(r.projectId),
        scriptVersionId: r.scriptVersionId,
        error: errorStr,
        attemptCount,
        scriptVersionCount,
        recentErrors,
      };
      const shouldRetry = canAutoRecover(recoveryCtx, autoFixEnabled);

      if (shouldRetry && r.scriptVersionId) {
        const recovery = getRecoveryResult(recoveryCtx, autoFixEnabled);
        if (recovery.shouldRetry) {
          const currentScript = await ScriptVersion.findOne({ _id: r.scriptVersionId }).lean();
          if (currentScript) {
            const sc = currentScript as { version: number; code: string; config?: object };
            const fix = generateFix({
              projectId: String(r.projectId),
              baseModel: (project as { base_model?: string })?.base_model || 'mistralai/Mistral-7B-v0.2',
              currentCode: sc.code,
              currentConfig: (sc.config as Record<string, unknown>) || {},
              currentVersion: sc.version,
              error: errorStr,
              errorSignature: errorSig,
              logs: (run as { log_tail?: string[] }).log_tail || [],
            });

            const fixValidation = validateTrainingScript({
              code: fix.code,
              config: fix.config,
            });
            if (!fixValidation.passed) {
              updates.status = 'failed';
              updates.workflow_state = r.type === 'safeguard' ? 'test_failed' : 'training_failed';
              updates.metrics = {
                ...(r.metrics as object),
                error: errorStr,
                escalation: 'Auto-fix generated invalid script; manual review required',
                validation: fixValidation,
              };
              await Run.findByIdAndUpdate(id, { $set: updates });
              return reply.send({ ok: true });
            }

            const newScript = await ScriptVersion.create({
              orgId: run.orgId,
              projectId: r.projectId,
              version: sc.version + 1,
              source: 'auto_fix',
              parentVersionId: String(r.scriptVersionId),
              code: fix.code,
              config: fix.config,
              change_summary: fix.change_summary,
              validation: fixValidation,
            });

            const attempts = (r.attempts ?? []).slice();
            attempts.push({
              script_version_id: String(newScript._id),
              error_signature: errorSig,
              diff: '',
              reason: fix.suggestedReason,
              outcome: 'retrying',
            });

            await Run.findByIdAndUpdate(id, {
              $set: {
                status: 'queued',
                workflow_state: 'repair_retry_queued',
                scriptVersionId: String(newScript._id),
                auto_fix_attempts: attemptCount,
                last_error_signature: errorSig,
                attempts,
              },
              $unset: { metrics: '' },
            });

            const connected = await getQueueConnection();
            if (connected) {
              try {
                const dv = await DatasetVersion.findById(r.datasetVersionId).lean();
                const dataset = dv ? await Dataset.findById((dv as { datasetId?: unknown }).datasetId).lean() : null;
                await enqueueRun(
                  {
                    run_id: id,
                    project_id: String(r.projectId),
                    script_version_id: String(newScript._id),
                    script_code: fix.code,
                    base_model: (project as { base_model?: string })?.base_model || 'mistralai/Mistral-7B-v0.2',
                    objective: (project as { objective?: string })?.objective || 'sft',
                    dataset: {
                      version_id: String(r.datasetVersionId),
                      source: (dataset as { source?: object })?.source || { type: 'upload' },
                      schema_ref: (dataset as { schema_ref?: string })?.schema_ref || 'chat',
                      row_count: (dv as { row_count?: number })?.row_count,
                    },
                    config: fix.config,
                    compute: (run as { compute?: object }).compute || { mode: 'auto' },
                    callback_url: `${API_BASE}/internal/runs/${id}/callback`,
                    is_safeguard: r.type === 'safeguard',
                  },
                  { isRetry: true }
                );
              } catch (err) {
                fastify.log.warn(err, 'Auto-fix re-enqueue failed');
                updates.status = 'failed';
                updates.workflow_state = r.type === 'safeguard' ? 'test_failed' : 'training_failed';
                updates.metrics = { ...(r.metrics as object), error: errorStr };
                attempts[attempts.length - 1]!.outcome = 'enqueue_failed';
                await Run.findByIdAndUpdate(id, { $set: { status: 'failed', workflow_state: updates.workflow_state, attempts } });
              }
            } else {
              updates.status = 'failed';
              updates.workflow_state = r.type === 'safeguard' ? 'test_failed' : 'training_failed';
              attempts[attempts.length - 1]!.outcome = 'queue_unavailable';
              await Run.findByIdAndUpdate(id, { $set: { status: 'failed', workflow_state: updates.workflow_state, attempts } });
            }
          } else {
            updates.status = 'failed';
            updates.workflow_state = r.type === 'safeguard' ? 'test_failed' : 'training_failed';
            updates.metrics = { ...(r.metrics as object), error: errorStr };
          }
        } else {
          updates.status = 'failed';
          updates.workflow_state = r.type === 'safeguard' ? 'test_failed' : 'training_failed';
          updates.metrics = { ...(r.metrics as object), error: errorStr, escalation: recovery.escalationMessage };
        }
      } else {
        updates.status = 'failed';
        updates.workflow_state = r.type === 'safeguard' ? 'test_failed' : 'training_failed';
        updates.metrics = { ...(r.metrics as object), error: errorStr };
        if (shouldRetry === false && autoFixEnabled) {
          const recovery = getRecoveryResult(recoveryCtx, autoFixEnabled);
          (updates.metrics as Record<string, unknown>).escalation = recovery.escalationMessage;
        }
      }

      const isSafeguard = r.type === 'safeguard';
      if (isSafeguard && updates.status === 'failed') {
        updates.test_passed = false;
      }
    }

    if (event && body.passed !== undefined && !updates.test_passed) {
      updates.test_passed = body.passed;
    }

    if (Object.keys(updates).length && updates.status !== 'queued') {
      await Run.findByIdAndUpdate(id, { $set: updates });
    }

    return reply.send({ ok: true });
  });
}
