# NOESIS

Super Intelligence for Business — multi-tenant ERP with conversational AI and Loyverse POS as the first integration.

**Hosting:** Coolify (Docker) — not Vercel.  
**Phase 1 scaffold:** foundation only (auth, schema, Loyverse/AI stubs, ES UI shell). Not the full MVP.

## Stack (locked)

| Layer | Choice |
| --- | --- |
| App | Next.js App Router + TypeScript |
| Auth | Better Auth (email/password MVP) |
| DB | Postgres + Drizzle (tenant_id + RLS-ready) |
| Jobs | Redis + BullMQ |
| AI | Vercel AI SDK + Google Gemini |
| POS | Loyverse OAuth (READ + WRITE, official endpoints only) |
| UI | Spanish default · Tailwind + shadcn-style components |

Architecture notes (project store): `docs/noesis-architecture.md`, `plans/noesis-architecture.plan.md`.

## Repo layout

```text
src/
  app/                  # App Router (UI ES + API routes)
  components/           # Shell + UI primitives
  lib/                  # db, auth, env, crypto, queue
  modules/              # Clean modular boundaries
    tenancy/ rbac/ audit/
    integrations/pos-core/  # PosConnector contract
    integrations/loyverse/  # OAuth, encrypt, official paths
    sync/jobs/              # BullMQ job stubs
    ai/                     # Gemini tool placeholders
  worker/               # BullMQ consumer process
drizzle/                # Migrations / RLS stubs
Dockerfile              # web
Dockerfile.worker       # worker
docker-compose.yml      # app + worker + postgres + redis
```

## Quick start (local)

```bash
cp .env.example .env
# Fill BETTER_AUTH_SECRET and TOKEN_ENCRYPTION_KEY (openssl rand -base64 32)
docker compose up -d postgres redis
npm install
npm run db:push          # applies Drizzle schema (needs DATABASE_URL → localhost)
npm run dev              # web :3000
npm run worker           # sync worker (separate terminal)
```

Or full stack:

```bash
cp .env.example .env
# set secrets in .env
docker compose up --build
```

Open http://localhost:3000 → redirects to `/inicio` (cuadrícula de módulos ERP).
Chat: `/chat` o `/chat?agent=ventas` (y similares) desde el hub de cada módulo.

## Coolify

1. Create a project with four services (or import `docker-compose.yml`): **app**, **worker**, **postgres**, **redis**.
2. Set env vars from `.env.example` on app + worker (same secrets; public `APP_URL` / `BETTER_AUTH_URL` / `LOYVERSE_REDIRECT_URI` must be HTTPS).
3. Point Loyverse OAuth redirect + webhook URL at your Coolify domain:
   - `https://<domain>/api/integrations/loyverse/oauth/callback`
   - `https://<domain>/api/webhooks/loyverse`
4. Run migrations (`npm run db:push` or `db:migrate`) against the Coolify Postgres URL once.

### Secrets (Coolify env / `.env` — never commit)

Gemini and Loyverse credentials are **only** configured via Coolify environment variables or a local `.env` (see `.env.example`). They must never be committed to git.

| Variable | Purpose |
| --- | --- |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Gemini via AI SDK (live chat) |
| `LOYVERSE_CLIENT_ID` | Loyverse OAuth app |
| `LOYVERSE_CLIENT_SECRET` | Loyverse OAuth app |
| `LOYVERSE_REDIRECT_URI` | Public HTTPS callback on Coolify |
| `BETTER_AUTH_SECRET` | Better Auth session secret |
| `TOKEN_ENCRYPTION_KEY` | AES-256-GCM for Loyverse tokens at rest |
| `DATABASE_URL` / `REDIS_URL` | Postgres + Redis on Coolify |

## Required env vars

See `.env.example`. Summary:

| Variable | Required to build? | Required at runtime |
| --- | --- | --- |
| `DATABASE_URL` | No | Yes (auth/DB) |
| `REDIS_URL` | No | Yes (worker/queues) |
| `BETTER_AUTH_SECRET` | No | Yes |
| `BETTER_AUTH_URL` / `APP_URL` | No | Yes |
| `TOKEN_ENCRYPTION_KEY` | No | Yes (Loyverse connect) |
| `GOOGLE_GENERATIVE_AI_API_KEY` | No | Chat live answers |
| `LOYVERSE_CLIENT_ID` / `SECRET` | No | OAuth connect |

**No secrets in git.** Build succeeds without Loyverse/Gemini credentials; chat/OAuth return clear “not connected” / 503 stubs.

## Auth

- Better Auth with **email/password** (pragmatic MVP).
- Handlers: `/api/auth/[...all]`
- UI: `/login`, `/register`

## Loyverse module

- Official base: `https://api.loyverse.com/v1.0`
- OAuth start/callback stubs under `/api/integrations/loyverse/oauth/*`
- Tokens encrypted AES-256-GCM (`TOKEN_ENCRYPTION_KEY`) — never sent to the browser
- Webhook stub verifies `X-Loyverse-Signature` (HMAC-SHA1 hex) per official docs
- Sync jobs: queue `loyverse-sync` (`backfill` / `incremental` / `reconcile` / `webhook-event`)

## UI (Spanish)

- **Home:** `/inicio` — responsive grid of ERP modules/agents (Inventario, Contabilidad, Empleados, Clientes, Ventas, Productos, Compras, Gastos, Reportes, Integraciones, Chat).
- **Module hub:** `/modulos/[slug]` — short description + CTA «Abrir chat» → `/chat?agent=…`.
- **Shell:** desktop sidebar + mobile top bar / drawer. Brand NOESIS is the primary signal on home.

## AI chat + quota economy

- Default model: `gemini-3.1-pro-preview` (override `GEMINI_MODEL`)
- `POST /api/chat` — Gemini via AI SDK; optional `agent`; local PAT demo uses tenant `tenant_local_pat`
- Tools `query_sales` / `query_inventory` / `sync_status` read **Postgres mirrors only** (never Loyverse in the hot path)
- Loyverse HTTP only during sync / webhook / manual `POST /api/integrations/loyverse/sync`
- Local PAT: set `LOYVERSE_ACCESS_TOKEN`, then sync into mirrors (BullMQ worker or `?mode=inline`)

## Roles (MVP)

Owner · Admin · Accountant · Manager · Cashier · Custom

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Next.js web |
| `npm run build` / `start` | Production web |
| `npm run worker` | BullMQ worker |
| `npm run db:push` | Push Drizzle schema |
| `npm run db:generate` | Generate migrations |
| `npm run lint` | ESLint |

## Tenancy

MVP: **1 tenant = 1 business**. Every business table carries `tenant_id`. RLS policy stub lives in `drizzle/rls_ready.stub.sql`; app must set `app.tenant_id` before enabling policies. Schema SQL: `drizzle/0000_pale_lizard.sql`.
