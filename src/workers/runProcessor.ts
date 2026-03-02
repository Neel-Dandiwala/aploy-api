/**
 * Training run processor. Polls the queue, runs Docker containers for each job.
 * Run with: npx tsx src/workers/runProcessor.ts
 */
import 'dotenv/config';
import { spawn } from 'child_process';
import { connectDb } from '../core/db';
import { runsQueue, type RunJobPayload } from '../queue';
import { Run } from '../models/Run';

const API_BASE = (process.env.API_URL || 'http://localhost:4000').replace(/\/$/, '');
const WORKER_SECRET = process.env.WORKER_SECRET || process.env.SESSION_SECRET || 'dev-worker-secret';
const DOCKER_IMAGE = process.env.TRAINING_IMAGE || 'aploy/training:latest';

async function runDockerJob(payload: RunJobPayload): Promise<void> {
  const { run_id, config, dataset, callback_url, is_safeguard } = payload;
  const callbackWithHost = callback_url.replace('localhost', 'host.docker.internal').replace('127.0.0.1', 'host.docker.internal');

  const proc = spawn('docker', [
    'run', '--rm',
    '-e', `RUN_ID=${run_id}`,
    '-e', `SAFEGUARD=${is_safeguard ? '1' : '0'}`,
    '-e', `CONFIG_JSON=${JSON.stringify(config || {})}`,
    '-e', `DATASET_SOURCE_JSON=${JSON.stringify(dataset?.source || {})}`,
    '-e', `CALLBACK_URL=${callbackWithHost}`,
    '-e', `APLOY_API_KEY=${WORKER_SECRET}`,
    '--add-host=host.docker.internal:host-gateway',
    DOCKER_IMAGE,
  ], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderr = '';
  proc.stderr?.on('data', (chunk) => {
    stderr += chunk.toString();
  });

  proc.on('close', async (code) => {
    if (code !== 0) {
      try {
        const res = await fetch(`${API_BASE}/internal/runs/${run_id}/callback`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${WORKER_SECRET}`,
          },
          body: JSON.stringify({
            event: 'failed',
            error: stderr || `Container exited with code ${code}`,
            passed: is_safeguard ? false : undefined,
          }),
        });
        if (!res.ok) console.error('Callback failed:', await res.text());
      } catch (e) {
        console.error('Callback error:', e);
      }
    }
  });
}

runsQueue.process(async (job) => {
  const payload = job.data as RunJobPayload;
  await Run.findByIdAndUpdate(payload.run_id, { status: 'running' });
  await runDockerJob(payload);
});

async function main(): Promise<void> {
  await connectDb();
  console.log('Run processor started. Waiting for jobs...');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
