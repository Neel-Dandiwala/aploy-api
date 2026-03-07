import Bull from 'bull';

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

export interface RunJobPayload {
  run_id: string;
  project_id: string;
  script_version_id?: string;
  script_code?: string;
  base_model: string;
  objective: string;
  dataset: {
    version_id: string;
    source: object;
    schema_ref: string;
    row_count?: number;
  };
  config: object;
  compute: object;
  callback_url: string;
  is_safeguard?: boolean;
}

export const runsQueue = new Bull<RunJobPayload>('aploy-runs', REDIS_URL, {
  defaultJobOptions: {
    attempts: 1,
    backoff: { type: 'fixed', delay: 5000 },
    removeOnComplete: 100,
  },
});

export async function enqueueRun(payload: RunJobPayload, options?: { isRetry?: boolean }): Promise<string> {
  const jobId = options?.isRetry ? `retry-${payload.run_id}-${Date.now()}` : payload.run_id;
  const job = await runsQueue.add(payload, {
    jobId,
    priority: payload.is_safeguard ? 1 : 0,
  });
  return String(job.id);
}

export async function getQueueConnection(): Promise<boolean> {
  try {
    await runsQueue.getWaitingCount();
    return true;
  } catch {
    return false;
  }
}
