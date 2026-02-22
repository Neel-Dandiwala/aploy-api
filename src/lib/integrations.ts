/**
 * Platform-level integrations for base models and cloud.
 * Used when implementing real training runs and inference hosting.
 */

/**
 * Hugging Face token for pulling base models (e.g. mistralai/Mistral-7B-v0.2, meta-llama/Llama-3.2-3B).
 * Set HF_TOKEN in env for private/gated models. Public models can be pulled without a token.
 */
export function getPlatformHfToken(): string | undefined {
  if (process.env.HF_TOKEN) {
    return process.env.HF_TOKEN;
  }
  return undefined;
}

/**
 * AWS credentials for provisioning training/inference compute (EC2, ECS) and S3 artifact storage.
 * Set when Aploy hosts training/inference on AWS.
 */
export function getAwsCredentials(): { accessKeyId?: string; secretAccessKey?: string; region?: string } | null {
  const id = process.env.AWS_ACCESS_KEY_ID;
  const secret = process.env.AWS_SECRET_ACCESS_KEY;
  if (!id || !secret) {
    return null;
  }
  return {
    accessKeyId: id,
    secretAccessKey: secret,
    region: process.env.AWS_REGION ?? 'us-east-1',
  };
}

/**
 * GCP credentials for provisioning compute (GCE, GKE) and GCS storage.
 * Set GOOGLE_APPLICATION_CREDENTIALS to path to service account JSON, or set GCP_SERVICE_ACCOUNT_JSON (base64 or raw JSON).
 */
export function getGcpCredentials(): object | null {
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    return { path: process.env.GOOGLE_APPLICATION_CREDENTIALS };
  }
  const json = process.env.GCP_SERVICE_ACCOUNT_JSON;
  if (!json) {
    return null;
  }
  try {
    return JSON.parse(Buffer.from(json, 'base64').toString('utf8')) as object;
  } catch {
    try {
      return JSON.parse(json) as object;
    } catch {
      return null;
    }
  }
}

/**
 * RunPod or Lambda Labs API key for GPU provisioning (optional alternative to AWS/GCP).
 */
export function getRunPodApiKey(): string | undefined {
  if (process.env.RUNPOD_API_KEY) {
    return process.env.RUNPOD_API_KEY;
  }
  return undefined;
}

export const RECOMMENDED_BASE_MODELS = [
  'mistralai/Mistral-7B-v0.2',
  'meta-llama/Llama-3.2-3B',
  'meta-llama/Llama-3.2-1B',
  'HuggingFaceH4/zephyr-7b-beta',
] as const;
