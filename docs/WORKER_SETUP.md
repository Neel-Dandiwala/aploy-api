# Aploy Worker Setup (Local Development)

This guide explains how to run the training infrastructure locally with Docker.

## Prerequisites

- Docker installed and running
- Node.js 18+
- MongoDB
- Redis (for job queue)

## Quick Start

### 1. Start Redis

```bash
docker run -d -p 6379:6379 redis
```

### 2. Build the training image

```bash
cd aploy-api
npm run build:training
```

### 3. Start the API

```bash
npm run dev
```

### 4. Start the worker (separate terminal)

```bash
npm run worker
```

The worker polls the Bull queue, picks up run jobs, and executes them in Docker containers.

## Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `REDIS_URL` | Redis connection URL | `redis://localhost:6379` |
| `API_URL` | API base URL (for callbacks) | `http://localhost:4000` |
| `WORKER_SECRET` | Secret for callback auth | Same as `SESSION_SECRET` |
| `TRAINING_IMAGE` | Docker image for training | `aploy/training:latest` |

## Flow

1. User creates a run via `POST /api/runs` or `POST /api/runs/test` (safeguard)
2. API validates script + config + dataset compatibility before execution
3. API creates Run record and enqueues job to Bull (if Redis connected)
4. Worker receives job, runs `docker run` with config + script artifact (`USER_SCRIPT_B64`)
5. Container executes user script (if present) in isolated runtime, POSTs progress to `POST /internal/runs/:id/callback`
6. API updates Run status/`workflow_state`, handles auto-fix retries, and on success creates ModelVersion

## Callback URL and Docker Networking

When the training container runs, it needs to reach the API for callbacks. On Docker Desktop (Mac/Windows), use `host.docker.internal` instead of `localhost` in the callback URL. The worker automatically rewrites `localhost` to `host.docker.internal` in the callback URL.

On Linux, ensure `--add-host=host.docker.internal:host-gateway` is passed to `docker run` (the worker does this).

## Running Without Redis

If Redis is not running, the API still creates run records but does not enqueue jobs. The test (safeguard) endpoint will simulate a pass after 2 seconds. No actual training runs.

## GPU Support

The default `aploy/training` image uses `python:3.11-slim` (CPU only). For GPU training, use an NVIDIA CUDA base image and ensure `nvidia-container-toolkit` is installed. Add `--gpus all` to the `docker run` command in the worker.
