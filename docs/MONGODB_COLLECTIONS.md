# MongoDB collections (tables) for Aploy API

When the app uses **Production** environment, the API reads and writes these collections. When **SANDBOX** is selected, the API returns mock data and does not require these collections (except `users`, `orgs`, and `sessions` for auth).

All tenant-scoped collections are scoped by **workspace** = `orgId` (user’s default org). Queries use `orgId` so data is isolated per organization.

---

## Auth and org (always used)

| Collection   | Purpose | Key fields |
|-------------|---------|------------|
| **users**   | Google OAuth + MFA. One document per user. | `googleId`, `email`, `name`, `picture`, `mfaEnabled`, `mfaSecret`, `defaultOrgId` (ref: Org) |
| **orgs**    | Workspaces. One org per user at signup; can have more later. | `name`, `slug`, `ownerId` (ref: User) |
| **sessions**| Server-side session store (used by `@fastify/session`). TTL index on `expires`. | `sessionId`, `data`, `expires` |

---

## Training and deployment (used when environment = Production)

| Collection     | Purpose | Key fields |
|----------------|---------|------------|
| **projects**   | Training projects (base model, objective). | `orgId`, `userId`, `name`, `description`, `base_model`, `objective`, `visibility` |
| **datasets**   | Dataset metadata (name, source, schema, status). | `orgId`, `userId`, `name`, `source`, `schema_ref`, `status`, `row_count`, `quality` |
| **runs**       | Training runs (one per job). | `orgId`, `projectId`, `datasetVersionId`, `config`, `compute`, `status`, `metrics`, `checkpoints`, `duration_sec`, `cost_usd`, `estimated_*` |
| **modelversions** | Registry: model versions produced by runs. | `orgId`, `projectId`, `runId`, `datasetVersionId`, `lineage`, `metrics_summary` |
| **deployments**  | Deployed model endpoints (API or export). | `orgId`, `modelVersionId`, `type`, `config`, `status`, `endpoint_url` |
| **evaluations**  | Eval runs (per run, suite, metrics). | `orgId`, `runId`, `eval_suite`, `status`, `metrics` |
| **org_credentials** | Stored credentials (S3, GCS, HF). Encrypted payload. | `orgId`, `name`, `type` (s3\|gcs\|hf), `encryptedPayload`, `status`, `lastTestedAt` |
| **dataset_versions** | Versioned snapshots of a dataset. | `datasetId`, `tag`, `status` (ingesting\|ready\|failed), `row_count`, `sourceSnapshot`, `errorMessage` |

Indexes:

- **projects**: `{ orgId: 1 }`
- **datasets**: `{ orgId: 1 }`
- **runs**: `{ orgId: 1 }`, `{ projectId: 1 }`
- **modelversions**: `{ orgId: 1 }`
- **deployments**: `{ orgId: 1 }`
- **evaluations**: `{ orgId: 1 }`, `{ runId: 1 }`
- **org_credentials**: `{ orgId: 1 }`
- **dataset_versions**: `{ datasetId: 1 }`, `{ datasetId: 1, tag: 1 }` (unique)
- **sessions**: `{ expires: 1 }` with `expireAfterSeconds: 0` (TTL)

---

## Optional (for full product)

Not yet implemented as Mongoose models; add when you need them.

| Collection       | Purpose | Suggested key fields |
|------------------|---------|----------------------|
| **evaluations**  | Eval runs (per run_id, suite, metrics). | `orgId`, `runId`, `eval_suite`, `status`, `metrics` |
| **billing_usage**| Aggregated usage per org/period. | `orgId`, `period_start`, `period_end`, `compute_gpu_hours`, `storage_gb_months`, `total_usd`, `forecast_usd` |
| **invoices**    | Billing invoices. | `orgId`, `amount_usd`, `status`, `period`, `stripe_invoice_id` (or similar) |

---

## Summary

**Required for Production environment:**

1. **users** – auth
2. **orgs** – workspace
3. **sessions** – session store
4. **projects** – project list/detail and create
5. **datasets** – dataset list/detail and create
6. **runs** – run list/detail and create
7. **modelversions** – registry list, create, get by id, delete
8. **deployments** – deployment list, create, get by id, update, delete
9. **evaluations** – evaluation list, create, get by id

Mongoose creates collections on first write. Ensure MongoDB is running and `MONGODB_URI` is set; the API will create indexes as defined in the models.
