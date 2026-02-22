# aploy-api

Backend for Aploy: auth (Google + MFA), MongoDB (users, orgs), and mock REST API for datasets, projects, runs, evaluate, deploy, registry, billing, org. Written in **TypeScript** with **Fastify**.

## Stack

- **Fastify** — HTTP server, plugins for CORS, cookie, session
- **Google OAuth 2.0** — Native flow (redirect → token exchange → userinfo), no Passport
- **@fastify/session** — Session storage (MongoDB store so sessions survive restarts)
- **MongoDB (Mongoose)** — Users, orgs, sessions
- **OpenAI** — In-app chat assistant (`/api/chat`)

## Setup

- Node 18+
- MongoDB (local or Atlas)

```bash
cp .env.example .env
# Edit .env: MONGODB_URI, optional GOOGLE_*, SESSION_SECRET, APP_URL, API_URL, OPENAI_API_KEY
npm install
npm run dev
```

**CORS and session cookies:** The API uses `APP_URL` (default `http://localhost:3000`) as the allowed origin for credentials. The frontend must use the same origin (e.g. run the app on 3000) and set `NUXT_PUBLIC_API_URL` to the API base (e.g. `http://localhost:4000`). If the browser origin does not match `APP_URL`, cookies will not be sent and authenticated requests will get 401.

- **Dev:** `nodemon` watches `src/` for `.ts` and `.json` and runs `tsx src/index.ts`.
- **Start:** `npm start` runs `tsx src/index.ts`.

## Endpoints (mock)

- `GET /health` — no auth
- `GET /auth/google` — start Google OAuth
- `GET /auth/google/callback` — OAuth callback
- `GET /auth/me` — current user (auth)
- `POST /auth/mfa/setup` — get TOTP secret + QR
- `POST /auth/mfa/verify` — enable MFA
- `POST /auth/mfa/check` — verify TOTP (after login)
- `POST /auth/mock-login` — dev-only mock login (requires `ALLOW_MOCK_AUTH=1`)
- `POST /auth/logout`

All below require auth (+ MFA if enabled):

- `POST/GET /api/datasets`
- `GET /api/datasets/:id`, `GET /api/datasets/:id/versions/:versionId/preview`
- `POST/GET /api/projects`, `GET /api/projects/:id`
- `POST/GET /api/runs`, `GET /api/runs/:id`, `GET /api/runs/:id/logs`
- `POST /api/evaluate`, `GET /api/evaluate/:id`
- `POST/GET /api/deploy`
- `GET /api/registry`, `GET /api/registry/:id`
- `POST /api/recommend` — LLM configurator mock (goal: `training` | `deployment`, context)
- `POST /api/recommend/configure` — returns flattened Aploy config
- `POST /api/chat` — in-app LLM assistant (OpenAI). Body: `{ messages, openai_api_key? }`. Uses OPENAI_API_KEY from .env if key not sent. Creates projects, datasets, runs, deploys via tools.
- `GET /api/org`, `GET /api/org/credentials`
- `GET /api/billing/usage`, `GET /api/billing/invoices`

See `docs/PRODUCT_SPEC.md` in repo root for request/response examples and webhooks.
