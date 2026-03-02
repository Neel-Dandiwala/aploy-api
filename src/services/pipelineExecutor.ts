import axios from 'axios';
import mongoose, { type Types } from 'mongoose';
import { Pipeline } from '../models/Pipeline';
import { Deployment } from '../models/Deployment';
import type { PipelineStep, PipelineStepRetrieve } from '../models/Pipeline';
import { retrieveChunks } from './ragRetrieval';
import type { ExecutionContext } from './_types';

function getByPath(obj: unknown, path: string): unknown {
  const parts = path.replace(/^\./, '').split('.');
  let current: unknown = obj;
  for (const part of parts) {
    if (current == null) return undefined;
    const match = part.match(/^(\w+)(\[(\d+)\])?$/);
    if (!match) continue;
    const key = match[1];
    const index = match[3];
    current = (current as Record<string, unknown>)[key];
    if (index !== undefined && Array.isArray(current)) {
      current = current[Number(index)];
    }
  }
  return current;
}

function resolveValue(ctx: ExecutionContext, value: unknown): unknown {
  if (typeof value === 'string' && value.startsWith('$.')) {
    const path = value.slice(2);
    if (path === 'input') return ctx.input;
    return getByPath({ input: ctx.input, steps: ctx.steps }, path);
  }
  return value;
}

function resolveMapping(ctx: ExecutionContext, mapping: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!mapping) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(mapping)) {
    out[k] = resolveValue(ctx, v);
  }
  return out;
}

function topologicalOrder(steps: PipelineStep[]): PipelineStep[] {
  const byId = new Map(steps.map((s) => [s.id, s]));
  const visited = new Set<string>();
  const result: PipelineStep[] = [];
  function visit(id: string) {
    if (visited.has(id)) return;
    visited.add(id);
    const step = byId.get(id);
    if (step?.dependsOn) {
      for (const dep of step.dependsOn) visit(dep);
    }
    if (step) result.push(step);
  }
  for (const s of steps) visit(s.id);
  return result;
}

export async function runPipeline(
  pipelineId: string | Types.ObjectId,
  orgId: Types.ObjectId,
  input: unknown
): Promise<{ output: unknown; steps: Record<string, unknown>; error?: string }> {
  const pipeline = await Pipeline.findOne({ _id: pipelineId, orgId }).lean();
  if (!pipeline) throw new Error('Pipeline not found');
  const p = pipeline as { steps: PipelineStep[] };
  const steps = p.steps || [];
  if (steps.length === 0) {
    return { output: input, steps: {} };
  }

  const ordered = topologicalOrder(steps);
  const ctx: ExecutionContext = { input, steps: {} };

  for (const step of ordered) {
    if (step.type === 'model') {
      const deployment = await Deployment.findOne({ _id: step.deploymentId, orgId }).lean();
      if (!deployment) {
        return {
          output: null,
          steps: ctx.steps,
          error: `Deployment not found: ${step.deploymentId}`,
        };
      }
      const d = deployment as { endpoint_url?: string | null };
      if (!d.endpoint_url) {
        return {
          output: null,
          steps: ctx.steps,
          error: `Deployment ${step.deploymentId} has no endpoint`,
        };
      }
      const body = resolveMapping(ctx, step.inputMapping as Record<string, unknown> | undefined);
      if (Object.keys(body).length === 0 && ctx.input && typeof ctx.input === 'object') {
        Object.assign(body, ctx.input);
      }
      try {
        const res = await axios.post(d.endpoint_url, body, {
          headers: { 'Content-Type': 'application/json' },
          validateStatus: () => true,
          transformResponse: [(r) => r],
        });
        let output: unknown;
        try {
          output = JSON.parse(res.data as string);
        } catch {
          output = { raw: res.data };
        }
        ctx.steps[step.id] = output;
      } catch (err) {
        ctx.steps[step.id] = { error: (err as Error).message };
        return {
          output: null,
          steps: ctx.steps,
          error: `Step ${step.name}: ${(err as Error).message}`,
        };
      }
    } else if (step.type === 'retrieve') {
      const retrieveStep = step as PipelineStepRetrieve;
      const queryRef = retrieveStep.queryMapping || '$.input.query';
      const query = resolveValue(ctx, queryRef);
      const queryStr = typeof query === 'string' ? query : query != null ? String(query) : '';
      const topK = retrieveStep.topK || 5;
      try {
        const result = await retrieveChunks(
          new mongoose.Types.ObjectId(retrieveStep.knowledgeBaseId),
          queryStr,
          topK,
          orgId
        );
        ctx.steps[step.id] = result;
      } catch (err) {
        ctx.steps[step.id] = { chunks: [], error: (err as Error).message };
        return {
          output: null,
          steps: ctx.steps,
          error: `Step ${step.name}: ${(err as Error).message}`,
        };
      }
    } else if (step.type === 'http') {
      const url = resolveValue(ctx, (step as { url: string }).url) as string;
      const method = ((step as { method?: string }).method || 'GET') as string;
      const headers = resolveMapping(ctx, (step as { headers?: Record<string, string> }).headers) as Record<string, string>;
      const bodyMapping = (step as { bodyMapping?: Record<string, string> }).bodyMapping;
      const body = bodyMapping ? resolveMapping(ctx, bodyMapping) : undefined;
      try {
        const res = await axios.request({
          url,
          method: method as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
          headers: { 'Content-Type': 'application/json', ...headers },
          data: body,
          validateStatus: () => true,
          transformResponse: [(r) => r],
        });
        let output: unknown;
        try {
          output = JSON.parse(res.data as string);
        } catch {
          output = { raw: res.data };
        }
        ctx.steps[step.id] = output;
      } catch (err) {
        ctx.steps[step.id] = { error: (err as Error).message };
        return {
          output: null,
          steps: ctx.steps,
          error: `Step ${step.name}: ${(err as Error).message}`,
        };
      }
    } else {
      const depIds = (step as { dependsOn?: string[] }).dependsOn || [];
      const lastDep = depIds[depIds.length - 1];
      const inputVal = lastDep ? ctx.steps[lastDep] : ctx.input;
      const pickKeys = (step as { pickKeys?: string[] }).pickKeys;
      const output = pickKeys && Array.isArray(pickKeys) && inputVal && typeof inputVal === 'object'
        ? Object.fromEntries(pickKeys.map((k) => [k, (inputVal as Record<string, unknown>)[k]]))
        : inputVal;
      ctx.steps[step.id] = output;
    }
  }

  const lastStep = ordered[ordered.length - 1];
  const output = ctx.steps[lastStep.id];
  return { output, steps: ctx.steps };
}
