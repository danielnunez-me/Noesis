# NOESIS

Super Intelligence for Business — multi-tenant ERP with conversational AI and Loyverse POS as the first integration.

**Hosting:** Coolify (Docker) — not Vercel.  
**Phase 2:** Auth gate (no public register), extended Loyverse mirrors + incremental sync, Spanish nav, per-module persisted chat.

## Stack (locked)

| Layer | Choice |
| --- | --- |
| App | Next.js App Router + TypeScript |
| Auth | Better Auth (email/password; **sign-up público desactivado**) |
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
  components/           # Shell + chat + UI primitives
  lib/                  # db, auth, env, crypto, queue, nav
  modules/              # Clean modular boundaries
    tenancy/ rbac/ audit/
    integrations/pos-core/  # PosConnector contract
    integrations/loyverse/  # OAuth, encrypt, official paths
    sync/                   # pull into Postgres mirrors
    ai/                     # Gemini tools (mirrors only)
  worker/               # BullMQ consumer process
scripts/
  bootstrap-owner.ts    # First Owner when DB has zero users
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
npm run bootstrap:owner -- --email owner@example.com --password '********' --name "Dueño"
npm run dev              # web :3000
npm run worker           # sync worker (separate terminal)
```

Or full stack:

```bash
cp .env.example .env
# set secrets in .env
docker compose up --build
# then exec bootstrap:owner once against the app container / DB
```

Open http://localhost:3000 → redirects to `/login` until you authenticate, then `/inicio`.

## Auth (invite-only)

- Better Auth email/password with **`disableSignUp: true`** (no public `/register`).
- Middleware requires a session cookie for app pages (`/inicio`, `/chat`, `/settings`, …).
- Prefer `BETTER_AUTH_URL=http://localhost:3000` (not only `127.0.0.1`) so browser Origin matches; extra hosts via `BETTER_AUTH_TRUSTED_ORIGINS` / request Origin in dev.
- **First Owner:** `npm run bootstrap:owner` (or `POST /api/admin/bootstrap` with `X-Bootstrap-Token` = `BOOTSTRAP_TOKEN` when the user table is empty).
- Later users: **Usuarios** UI / `POST /api/admin/users` — requires permission `members.manage` (Owner/Admin).
- Document roles: Owner · Admin · Accountant · Manager · Cashier · Custom.

## Coolify

1. Create a project with four services (or import `docker-compose.yml`): **app**, **worker**, **postgres**, **redis**.
2. Set env vars from `.env.example` on app + worker (same secrets; public `APP_URL` / `BETTER_AUTH_URL` / `LOYVERSE_REDIRECT_URI` must be HTTPS).
3. Point Loyverse OAuth redirect + webhook URL at your Coolify domain:
   - `https://<domain>/api/integrations/loyverse/oauth/callback`
   - `https://<domain>/api/webhooks/loyverse`
4. Run migrations (`npm run db:push` or `db:migrate`) against the Coolify Postgres URL once.
5. Bootstrap the first Owner once (Coolify one-shot command / exec):

```bash
npm run bootstrap:owner -- --email you@biz.com --password '********' --name "Dueño"
```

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
| `BOOTSTRAP_TOKEN` | Optional HTTP one-shot Owner bootstrap |

## Loyverse sync (official API only)

- Base: `https://api.loyverse.com/v1.0` — paths from OpenAPI (`LOYVERSE_PATHS`).
- Mirrors pulled: stores, categories, items (+ nested variants), `/variants`, inventory, receipts (+ lines), employees, customers, suppliers, payment_types, taxes, shifts.
- Per-resource **incremental watermarks** in `sync_cursors` (`updated_at_min` / `created_at_min` where the official docs allow).
- Chat tools (`query_sales`, `query_inventory`, `query_products`, `query_customers`, `query_employees`, `query_suppliers`, `query_manual_entries`, `sync_status`) read **Postgres only**.
- Loyverse HTTP only during sync / webhook / manual `POST /api/integrations/loyverse/sync`.
- Every HTTP sync endpoint, including the legacy `/api/integrations/loyverse/sync` and `/api/integrations/loyverse/backoffice/sync`, requires a signed-in session with `pos.sync` (or owner/admin) and uses the session tenant. For unattended runs use `npm run sync:history`, `npm run sync:backoffice` or the worker.
- `/settings/integraciones` groups sync into three cards (API Oficial, Turnos y recibos, Back Office) served by `GET/POST /api/integrations/loyverse/sync-center`. Runs execute in the background; progress and created/updated/skipped counts live in `sync_runs.stats`.
- Shifts and receipts are written only by `src/modules/sync/loyverse-history.ts`, which never deletes. Incremental resume requires recorded coverage (`sync_cursors.cursor = covered_from:<iso>`); without it the next sync downloads everything since 2026-01-01. Shifts are re-read over the whole covered range because Loyverse lists them only once closed. Truncated downloads fail and do not advance the cursor.
- Back Office sync compares every listed document, re-reads open documents and recent purchase orders, and reads timecards from 2026-01-01 (35-day lookback afterwards).
- **Extraer gastos** (Datos > Egresos > Movimientos) previews possible expenses from shift cash payouts and purchase order "Varios" lines and additional costs, classified by keyword rules in `src/modules/datos/expense-extraction.ts`. `GET/POST /api/settings/datos/gastos/extraer` reads Postgres only and requires `data.manage` or `settings.manage`. Apply `drizzle/0017_gastos_origen.sql` before deploying; its unique index on `(tenant_id, source_kind, source_id)` prevents duplicate imports. Suggestions the user leaves unchecked on screen are remembered per tenant in `expense_extraction_skips` (apply `drizzle/0018_gastos_omitidos.sql`); similar notes start unchecked until one of them is imported (`src/modules/datos/expense-skips.ts`).
- Tests: `npm test`. Set `SYNC_TEST_DATABASE_URL` to a migrated scratch database to include the sync integration tests.

## UI (Spanish)

- **Nav:** Inicio, Chat, Usuarios, Datos manuales, Integraciones, Ajustes.
- **Home:** `/inicio` — grid de módulos ERP.
- **Per-module chat:** `/chat?agent=ventas` (etc.) — historial persistido, borrar, exportar JSON, prompts sugeridos, scroll al final.
- **Usuarios / Datos manuales:** páginas dedicadas en el menú.

## AI chat

- Default model: `gemini-3.1-pro-preview` (override `GEMINI_MODEL`)
- `POST /api/chat` — requiere sesión; Gemini + tools sobre mirrors
- Conversaciones: `conversations.module_agent` + `messages` en Postgres

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Next.js web |
| `npm run build` / `start` | Production web |
| `npm run worker` | BullMQ worker |
| `npm run db:push` | Push Drizzle schema |
| `npm run bootstrap:owner` | First Owner when DB empty |
| `npm run lint` | ESLint |

## Tenancy

MVP: **1 tenant = 1 business**. Every business table carries `tenant_id`. RLS policy stub lives in `drizzle/rls_ready.stub.sql`; app must set `app.tenant_id` before enabling policies.
