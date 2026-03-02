/**
 * Deployment processor. Provisions inference and sets endpoint_url.
 * In production: would spawn vLLM/TGI container, load model, set endpoint.
 * For local dev: sets a placeholder or mock endpoint.
 *
 * Run with: npx tsx src/workers/deployProcessor.ts
 * Or trigger via deploy queue when implemented.
 */
import 'dotenv/config';
import { connectDb } from '../core/db';
import { Deployment } from '../models/Deployment';

const API_BASE = (process.env.API_URL || 'http://localhost:4000').replace(/\/$/, '');
const INFERENCE_BASE = process.env.INFERENCE_BASE_URL || `${API_BASE}/v1/deployments`;

async function processDeployment(deploymentId: string): Promise<void> {
  const deployment = await Deployment.findById(deploymentId).lean();
  if (!deployment) return;

  const d = deployment as { status?: string; endpoint_url?: string | null };
  if (d.status !== 'deploying' || d.endpoint_url) return;

  const endpointUrl = `${INFERENCE_BASE}/${deploymentId}/invoke`;

  await Deployment.findByIdAndUpdate(deploymentId, {
    $set: { status: 'live', endpoint_url: endpointUrl },
  });
}
