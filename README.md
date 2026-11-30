# PulseOS

An AI marketing operating system for solo founders, indie hackers, SaaS
startups, agencies, and small B2B companies who need the output of a
content team without hiring one. Instead of a writing assistant that waits
for a prompt, PulseOS is built around an autonomous loop — research what
to say, decide what to build, create it, publish it, measure the result,
and feed what was learned back into the next cycle — with a per-brand
knowledge store, the **Brand Brain**, as the durable asset that makes each
cycle better than the last.

> **Status: early foundation, honestly labelled.** Phase 1 (foundation)
> and Module 1 (Brand Brain) are implemented. Modules 2–8 — audience
> intelligence, opportunity finding, strategy, content generation,
> publishing, analytics and learning — are designed in the database schema
> but **not yet built**. There is no frontend yet and no publishing
> integration yet, so nothing in this repo can publish to a social
> platform today. See [Build status](#build-status).

## How it works

```
Research → Strategy → Create → Publish → Measure → Learn → (better) Research …
```

The loop runs on one idea: the AI models are interchangeable, but the
brand's accumulated data is not. Every module reads from and writes to the
**Brand Brain** — structured brand facts (products, audience segments,
competitors, tone, objections, FAQs) plus a vector store of embedded
content (website pages, uploaded files, onboarding answers). A competitor
can call the same model APIs; it cannot copy a Brand Brain that has been
learning from a brand's own content and performance for months.

### What exists today (Module 1 — Brand Brain)

- **Brand onboarding data** — `POST /api/v1/brands` creates a brand;
  `PUT /api/v1/brands/:id` fills in the structured fields (products,
  audience segments, competitors, tone adjectives, CTAs, FAQs,
  objections) with Zod validation, and every update bumps
  `brain_version` so freshness is tracked.
- **Website intake** — a BullMQ worker scrapes the brand's website with
  Firecrawl, chunks the markdown, embeds it with OpenAI
  `text-embedding-3-large` (1536 dimensions), and stores the vectors in
  Postgres with pgvector.
- **File intake** — brand assets (PDF via `pdf-parse`, DOCX via
  `mammoth`, plain text, audio/video via Whisper transcription) are
  uploaded to S3-compatible storage (MinIO locally, Cloudflare R2 in
  production), extracted to text, and embedded the same way.
- **Brand summary** — the worker generates a ~500-word authoritative
  brand briefing from the structured data plus source excerpts, with a
  built-in self-critique step, and stores it as the brand's
  `company_description`. Every later AI call in the system is meant to
  start from this briefing.
- **Retrieval** — `BrandBrainService.getContextForTask()` assembles the
  structured brand data plus the top-10 most similar embedding chunks
  (cosine similarity over pgvector) for any task, and degrades gracefully
  to structured data alone if embedding fails.
- **Brain health** — `GET /api/v1/brands/:id/brain-health` scores
  onboarding completeness 0–100 with a weighted checklist and lists
  which fields are still missing.

### What does not exist yet

- No frontend (`apps/web` is referenced in the old README but is not in
  this repo).
- No publishing code — the schema has `platform_connections` and
  `publish_attempts`, and `.env.example` lists LinkedIn / X / Meta
  credentials, but no publisher, OAuth flow, or platform API client
  exists in `apps/api/src`.
- No audience research, opportunity scoring, strategy generation,
  content generation, analytics polling or learning-engine code — only
  the tables, queue names, and `TaskType` entries that anticipate them.
- No authentication or billing — no Clerk guard, no Stripe code — so the
  brand endpoints are currently unauthenticated (see
  [Known limitations](#known-limitations)).

## Tech stack

| Layer | Choice |
| --- | --- |
| Language | TypeScript (strict, `noUncheckedIndexedAccess`) |
| Monorepo | pnpm workspaces + Turborepo |
| Backend | NestJS 10, one codebase, two roles (`PROCESS_ROLE=api` \| `worker`) |
| Database | PostgreSQL 16 + pgvector, Prisma 6 |
| Queue | Redis + BullMQ (3 attempts, exponential backoff) |
| Storage | S3-compatible (MinIO locally, Cloudflare R2 in production) |
| AI | Claude Sonnet (primary) + GPT-4o (secondary) via a `ModelRouter`; OpenAI embeddings + Whisper |
| Research | Firecrawl website scraping |
| Tests | Jest (unit tests for pure helpers only) |
| Infra (local) | Docker Compose: Postgres/pgvector, Redis, MinIO, Temporal + Temporal UI |

## Architecture

```
apps/api/src/
  main.ts            boots api (HTTP, /api/v1) or worker (BullMQ) by PROCESS_ROLE
  config/            zod-validated, fail-fast env config (boots refuse bad env)
  ai/                ModelRouter — the ONLY entry point for model calls;
                     Anthropic + OpenAI provider adapters behind one interface
  brands/            BrandsService, BrandBrainService (vector RAG),
                     BrandSummaryService, brain-health scoring, text chunker
  files/             upload / extract (PDF, DOCX, text, audio) / delete
  research/          Firecrawl client with bounded retries
  queue/ + jobs/     BullMQ producer + BrandBrainBuildProcessor (the worker)
  storage/           S3 client (put / get / delete)
  crypto/            AES-256-GCM encryption for OAuth tokens at rest
  prisma/            Prisma client lifecycle
  health/            liveness + DB reachability probe
packages/database/
  prisma/schema.prisma   14 tables: users, brands, files, embeddings,
                         audience signals, opportunities, strategies,
                         campaigns, content, platform connections,
                         publish attempts, performance snapshots,
                         learning events, system jobs
  prisma/migrations/00000000000000_pgvector_setup/
                         enables pgvector, adds vector(1536) + HNSW index
```

### Data flow: building a Brand Brain

1. A brand is created and its structured fields are filled in
   (`brands` table).
2. `POST /api/v1/brands/:id/sync` enqueues a `brand_brain` job and
   returns 202 with the job id.
3. The worker scrapes the website (best-effort), extracts text from
   every uploaded file, and serialises the structured onboarding data
   into prose.
4. Each source is chunked (~3,200 chars, 400 overlap), embedded, and
   stored in `brand_embeddings` with a source tag, via raw SQL because
   Prisma cannot express `vector(n)` columns.
5. The worker generates the brand summary and writes it to
   `brands.company_description`, bumps `brain_version`, and records
   progress in `system_jobs` (10 → 40 → 65 → 85 → 100) so a UI can show
   honest status.
6. Later, `getContextForTask()` retrieves the summary + top-10 similar
   chunks for whatever the next module needs to do.

### Key design decisions

- **One ModelRouter for all AI calls.** Business logic never imports a
  vendor SDK. Tasks map to model tiers (long-context/strategy work goes
  to the primary model, fast extraction/generation to the secondary),
  and models are swappable by changing `MODEL_PRIMARY` /
  `MODEL_SECONDARY` in env — never by editing business logic.
- **pgvector inside Postgres, not a separate vector DB.** At MVP scale
  one database is simpler to operate. The embedding-dimension trap was
  caught early and documented in `packages/database/NOTES.md`:
  `text-embedding-3-large` natively emits 3072 dimensions, but pgvector
  ANN indexes cap at 2000, so embeddings are requested at 1536
  dimensions and indexed with HNSW (chosen over the spec's ivfflat
  because it needs no training pass and tolerates continuous inserts).
- **Fail-fast config.** The app refuses to boot with a missing database
  URL, no LLM provider key, or (in production) no encryption key,
  rather than failing mid-request.
- **Tokens encrypted at rest.** Platform OAuth tokens are stored
  AES-256-GCM encrypted (`iv.authTag.ciphertext`, base64), with a fresh
  96-bit nonce per encryption. A missing key in development falls back
  to an ephemeral in-memory key — tokens encrypted that way deliberately
  do not survive a restart.
- **Jobs are tracked, not fire-and-forget.** Every background job writes
  its lifecycle to `system_jobs` first, so progress and failures are
  visible instead of silent.
- **Pure helpers are unit-tested.** Chunking, brain-health scoring,
  vector-literal validation, file-type classification, retry logic and
  prompt building are pure functions with Jest tests; the database and
  LLM calls behind them are not yet covered by integration tests.

## How to run it

Prerequisites: Node.js ≥ 22, pnpm 9, Docker (for Postgres, Redis,
MinIO, Temporal). You also need at least one LLM provider key
(Anthropic and/or OpenAI) — without one the app refuses to boot.

```bash
pnpm install
cp .env.example .env          # fill in keys; NEVER commit .env
pnpm infra:up                 # postgres+pgvector, redis, minio, temporal
pnpm db:generate              # generate the Prisma client
pnpm db:migrate               # apply schema + pgvector index migration
pnpm --filter @pulseos/api start:dev   # API on http://localhost:4000
```

Run the worker in a second terminal (same codebase, worker role):

```bash
PROCESS_ROLE=worker pnpm --filter @pulseos/api start:dev
```

Useful commands:

```bash
pnpm build                    # turbo build (all packages)
pnpm -r typecheck             # strict typecheck
pnpm -r test                  # Jest unit tests
pnpm --filter @pulseos/api test
pnpm infra:down               # stop local infrastructure
```

Environment variables are documented in `.env.example`. The ones the
code actually reads today are `DATABASE_URL`, `REDIS_URL`,
`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `MODEL_PRIMARY`,
`MODEL_SECONDARY`, `MODEL_EMBEDDING`, `EMBEDDING_DIMENSIONS`,
`ENCRYPTION_KEY`, `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`,
`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `FIRECRAWL_API_KEY`,
`API_PORT` and `PROCESS_ROLE`. The remaining keys in `.env.example`
(Exa, Reddit, YouTube, News API, LinkedIn/X/Meta OAuth, Clerk, Stripe,
Temporal, Google AI) belong to modules that are not built yet — they are
placeholders for future work, not live configuration (verify: confirm
against `.env.example` before wiring any of them up).

> **Migration ordering caveat (verify: test on a fresh database before
> relying on `pnpm db:migrate`).** The pgvector migration folder is named
> `00000000000000_pgvector_setup`, so it sorts *before* any generated
> baseline migration — but its SQL does `ALTER TABLE brand_embeddings`,
> which assumes that table already exists. Its own comment says to
> rename the folder so it sorts after the baseline. Until that is done
> and tested on a greenfield database, a fresh `db:migrate` may fail.

> **Local-only credentials.** `docker-compose.yml` and `.env.example`
> use `pulseos` / `minioadmin` passwords. Those are local-development
> placeholders — never reuse them outside a local machine.

## API (what exists today)

Base prefix: `/api/v1`. Responses are wrapped as
`{ "success": true, "data": ... }`.

| Method | Endpoint | Notes |
| --- | --- | --- |
| `GET` | `/api/v1/health` | Liveness + DB probe; 503 when the DB is unreachable |
| `POST` | `/api/v1/brands` | Create a brand (`name`, optional `websiteUrl`, `industry`) |
| `GET` | `/api/v1/brands/:id` | Brand + brain summary |
| `PUT` | `/api/v1/brands/:id` | Update structured brand fields |
| `GET` | `/api/v1/brands/:id/brain-health` | Completeness score 0–100 + missing fields |
| `POST` | `/api/v1/brands/:id/sync` | Enqueue a Brand Brain rebuild (202, `{ queued, jobId }`) |
| `POST` | `/api/v1/brands/:id/files` | Upload a brand asset (multipart, max 25 MB) |
| `DELETE` | `/api/v1/brands/:id/files/:fileId` | Delete an asset, its embeddings and its stored bytes |

## Project structure

```
PulseOs/
  apps/
    api/                 NestJS API + worker (PROCESS_ROLE selects the role)
      src/
        ai/              ModelRouter, Anthropic/OpenAI providers, Whisper
        brands/          brand CRUD, Brand Brain, summary, brain health
        config/          zod env validation
        crypto/          AES-256-GCM token encryption
        files/           upload, extraction (PDF/DOCX/text/audio)
        health/          health probe
        jobs/            Brand Brain build processor, job tracking
        queue/           BullMQ wiring + queue/job names
        research/        Firecrawl scraping client
        storage/         S3 client
        common/          retry helper, response envelope, Zod pipe
  packages/
    database/            Prisma schema (14 tables), pgvector migration, NOTES.md
  docker-compose.yml     postgres/pgvector, redis, minio, temporal, temporal-ui
  .env.example           full env template (incl. keys for unbuilt modules)
```

## Build status

- [x] **Phase 1 — Foundation**: monorepo, full Prisma schema (14 tables),
      `ModelRouter` + provider adapters, AES-256-GCM token encryption,
      fail-fast config validation, health check, first unit tests.
- [x] **Module 1 — Brand Brain**: brand CRUD, website scrape + file
      intake, chunking + embeddings, brand summary generation,
      brain-health scoring, BullMQ build worker.
- [ ] Module 2 — Audience Intelligence (schema + queue name only)
- [ ] Module 3 — Opportunity Finder (schema + queue name only)
- [ ] Module 4 — Strategy Engine (schema + `TaskType` only)
- [ ] Module 5 — AI Content Factory (schema + `TaskType` only)
- [ ] Module 6 — Publishing Hub (schema only — no platform code)
- [ ] Module 7 — Analytics Brain (schema + queue name only)
- [ ] Module 8 — Learning Engine (schema only)

## Known limitations

- **No authentication.** The brand and file endpoints are unauthenticated
  in the current code — `userId` is read from the request body and any
  brand can be read or updated by id. Do not expose this API publicly
  until the Clerk guard the code comments describe is wired in.
- **No frontend, no publishing, no analytics yet** (see above).
- **No integration or end-to-end tests.** Unit tests cover pure helpers
  only; nothing tests the API against a real database or the worker
  end-to-end, and CI runs typecheck + unit tests without a database.
- **No request timeouts on LLM/provider calls** and no rate limiting or
  CORS configuration in `main.ts`.
- **Re-sync duplicates embeddings.** Rebuilding a Brand Brain re-embeds
  everything without removing the previous embeddings first.

## Approach — how it was built

This repo was built foundation-first, one module fully complete before
the next, and the code shows it: the schema for all eight modules was
designed up front (14 tables), but only the foundation and Module 1 have
implementation behind them — the rest is tables, queue names and task
types waiting for their module. That ordering is deliberate: the Brand
Brain is the moat, so it was built before any content or publishing
feature that would depend on it.

The stack choices follow from the product shape. NestJS was chosen over
a lighter framework because the system is a set of long-lived modules
(brands, jobs, research, files) sharing one DI container, and because
the same codebase needs to boot in two roles — HTTP API and BullMQ
worker — without duplicating services. BullMQ on Redis (rather than
in-process jobs) is what lets a website scrape + embedding run take
minutes without blocking API requests, and `system_jobs` is what makes
that async work observable. Prisma + Postgres was chosen over a separate
vector database so the product's relational data (brands, campaigns,
content) and its vectors live in one store with one migration story;
pgvector's 2000-dimension ANN ceiling forced the 1536-dimension
embedding decision, which is documented rather than hidden. The
`ModelRouter` exists because the product's claim — "the moat is the
data, not the models" — only holds if swapping a model is a config
change, so no business logic is allowed to import a vendor SDK. The
Zod-everywhere pattern (env config, request DTOs) comes from the same
instinct: fail at the boundary, with a clear message, instead of deep
inside a job. What is *not* in the repo is as telling as what is: no
frontend, no auth, no publishing code — the build stopped at the point
where the foundation was provably working and left the user-facing
surface for the next module, rather than scaffolding everything thinly
at once.

## Author

Built by Philip Magok — Trent University, B.Sc. Computer Science and
Business Administration, GPA 3.3, graduating May 2027.
