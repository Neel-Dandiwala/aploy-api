# API CRUDL reference (Production environment)

With `X-Environment: production`, all operations are scoped by the authenticated user's workspace (`orgId`). Invalid or non-existent IDs return `404`. All `:id` params must be valid 24-char hex MongoDB ObjectIds unless in sandbox.

| Resource | List | Create | Read one | Update | Delete |
|----------|------|--------|----------|--------|--------|
| **Projects** | `GET /api/projects` | `POST /api/projects` | `GET /api/projects/:id` | `PATCH /api/projects/:id` | `DELETE /api/projects/:id` |
| **Datasets** | `GET /api/datasets` | `POST /api/datasets` | `GET /api/datasets/:id` | `PATCH /api/datasets/:id` | `DELETE /api/datasets/:id` |
| **Dataset ingest** | — | `POST /api/datasets/:id/ingest` | — | — | — |
| **Runs** | `GET /api/runs` | `POST /api/runs` | `GET /api/runs/:id` | `PATCH /api/runs/:id` | `DELETE /api/runs/:id` |
| **Runs logs** | — | — | `GET /api/runs/:id/logs` | — | — |
| **Project scripts** | `GET /api/projects/:id/scripts` | `POST /api/projects/:id/scripts` | `GET /api/projects/:id/scripts/:scriptId` | — | — |
| **Script validation** | — | `POST /api/projects/:id/scripts/validate` | — | — | — |
| **Evaluations** | `GET /api/evaluate` | `POST /api/evaluate` | `GET /api/evaluate/:id` | — | — |
| **Registry (model versions)** | `GET /api/registry` | `POST /api/registry` | `GET /api/registry/:id` | — | `DELETE /api/registry/:id` |
| **Deployments** | `GET /api/deploy` | `POST /api/deploy` | `GET /api/deploy/:id` | `PATCH /api/deploy/:id` | `DELETE /api/deploy/:id` |
| **Org** | — | — | `GET /api/org` | — | — |
| **Org credentials** | `GET /api/org/credentials` | `POST /api/org/credentials` | — | — | `DELETE /api/org/credentials/:id` |
| **Org credential test** | — | — | — | — | — |
| (test connection) | — | `POST /api/org/credentials/:id/test` | — | — | — |

- **Sandbox** (`X-Environment: sandbox` or omitted): mock data; no DB write. Create/update/delete return mock success.
- **Production**: MongoDB; `orgId` from `request.user.defaultOrgId`; all mutations require valid org and user.
