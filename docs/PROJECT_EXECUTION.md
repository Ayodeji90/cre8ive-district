# Cre8ive District — Project Execution Tracker

**Canonical record of implementation, gaps, verification, and next actions**

**Reviewed:** 14 December 2026

## Status rules

- **Implemented:** code exists in the current workspace.
- **Partial:** some of the workflow exists, but a required user or operational outcome is missing.
- **Verified:** acceptance behavior has current test or deployed-runtime evidence recorded here.
- **Planned:** documented intention only.

Code presence is not production completion. Do not use “completed” without evidence for the full acceptance path.

## Current snapshot

**Milestone 0 baseline, 14 December 2026.** Current branch: `docs/mvp-milestone-0-baseline`, based on `df329db837fa432e5865c9bbf5e370caa8089b13` (`feat: integrate workspace redesign and business discovery (#4)`). The user-approved MVP scope ends at a private website preview and review; deployment/publishing is deferred. This is a docs-and-evidence milestone only: no product code has been changed.

### Verified baseline

Commands below were run against the local checkout on 14 December 2026. “Pass” means only the named check passed; it does not prove the full customer journey works.

| Check | Result |
|---|---|
| `cd platform-web && make up` | Pass — Compose built and started Postgres, Redis, API, worker, Branding Agent, Website Agent, and Run Engine. |
| `cd platform-web && make doctor` | Pass on rerun — all declared service dependencies and readiness checks passed. The first invocation hit a transient API `starting` race. |
| `cd platform-web/api && alembic upgrade head` | Pass — current database upgraded to `l2b4d6f8a013`. |
| Fresh PostgreSQL database: `alembic upgrade head && alembic check` | Pass — `No new upgrade operations detected.` |
| `PATH="$PWD/api/.venv/bin:$PATH" make lint` from `platform-web` | Pass — Ruff check and format checks for API and all three Python services. |
| `PATH="$PWD/api/.venv/bin:$PATH" make test` from `platform-web` | Fail — API 85 passed; Branding Agent 43 passed / 3 failed (provider-factory expectation mismatches). |
| `pytest -q` in Website Agent | Pass — 21 passed. |
| `pytest -q` in Run Engine | Pass — 14 passed. |
| `pyright app` in API | Fail — 18 reported type errors. |
| `pnpm lint` from `platform-web` | Pass. |
| `pnpm typecheck` from `platform-web` | Pass across all apps/packages. |
| `pnpm --filter @cre8ive/platform test` from `platform-web` | Fail when rerun without the build: 47 passed / 6 exceeded the configured 5-second timeout; 4 test files failed, 9 passed. Marketing and Admin contain no test files and pass only because scripts use `--passWithNoTests`. |
| `pnpm build` from `platform-web` | Fail — platform and Admin compiled, but the workspace build exited during page-data collection; Marketing had not completed. |
| `alembic downgrade base` on disposable DB | Intentionally blocked — migration `8e1c4d6a2b90` is forward-only; an earlier guarded credit downgrade also requires explicit opt-in. Do not treat this as ordinary reversible-migration support. |
| Full browser journey: signup → intake/research → brand review/assets → website preview | Not verified — service readiness and unit tests do not establish provider-backed customer-flow behavior. |

### Ranked baseline gaps

1. **Blocker for approved MVP scope:** deployment remains reachable. `platform-web/api/app/routers/websites.py` exposes publish routes, `platform-web/api/app/services/website_gen.py` calls the Website Agent deploy endpoint, and Build UI has publish/live states. No deploy-off feature gate was found. The MVP must end at private preview.
2. **Major:** full browser customer journey and real provider-backed sign-in, research, branding, and preview generation remain unverified. `make doctor` reports readiness, not successful generations.
3. **Major:** Branding Agent provider-factory tests fail (3); API Pyright reports 18 errors; frontend production build fails during page-data collection.
4. **Major:** Marketing and Admin test scripts allow empty suites to exit successfully; Admin remains a scaffold without a working human-review queue.
5. **Major:** Run Engine is not yet verified as the end-to-end workflow coordinator; its context gatherer has a sample-context fallback when `PLATFORM_API_KEY` is absent.
6. **Note:** remote image download protections reject private IPs and constrain HTTPS/size/redirects, but the Branding Agent downloader has no configured trusted-host allowlist.

The detailed output remains in the command sessions from this baseline run and the independent drift notes in `docs/REVIEW_LOG.md`. The current migration head is a single head, `l2b4d6f8a013`. The fresh-database `alembic check` passed; an earlier transient message suggesting schema drift was incorrect and is superseded by this clean-database result.

### Milestone plan confirmation

Keep the milestone order in `docs/MVP_BUILD_PROMPT.md`: foundation, intake/brand generation, human review, asset delivery, billing, website preview, then Run Engine coordination. The founder has confirmed preview-only website creation for this MVP; do not deploy or publish customer sites. Before M2, re-scope its Business-keyed chat and recent-history tasks as verification or gap closure because those implementations are already present; do not rebuild them blindly. PR #2 was superseded by consolidated PR #4, which is already merged to `main`; no further merge decision is pending for that branch. The complete MVP customer journey remains unverified, so this baseline is not evidence that the product is ready for a customer pilot.

The repository contains three Next.js apps, a FastAPI platform API, a background worker, and separate Branding Agent, Website Agent, and Run Engine services. Local PostgreSQL and Redis are defined in Docker Compose. The marketing app presents the AI brand-launch product and has a waitlist.

The main product path is partly connected: authenticated chat captures business facts; chat completion queues website generation; the worker can create missing brand data and call the Website Agent; website job state, diagnostics, and retry are persisted and exposed. Billing, review, asset delivery, and autonomous-run foundations also exist.

**Overall: active MVP implementation; not yet demonstrated production-ready.** No capability below is marked Verified without current evidence.

## What is in the code now

| Area | Implementation present | Remaining gap / limit |
|---|---|---|
| Marketing | Next.js marketing site and waitlist submission route. An older static website remains at repo root as reference. | Verify deployed waitlist receipt, domain, claims, metadata, responsive/accessibility behavior. Current “AI employee does all the work” style claims must match actual capability. |
| Customer workspace | Authenticated app, sign-in/sign-up/welcome pages, streamed Abija chat, split preview UI, billing top-up UI, typed API client. | Browser-level end-to-end verification; recheck typecheck/build after recent changes. |
| Authentication | Auth.js providers/backend adapter, backend JWT validation, conversation ownership checks, role/owner protections on key routes. | Verify account lifecycle, expiry/revocation, every customer-owned route, rate limits, production secrets and rotation. |
| Intake/chat | WebSocket chat, stored history, context extraction and business-record updates, website generation trigger. | Verify reconnects, Redis loss, concurrent sessions, model failures, rate limiting, and data consistency. |
| Platform API/data | FastAPI, SQLAlchemy models, Alembic migrations, routes for users, businesses, brands, chat, billing, reviews, assets, delivery, agent runs, waitlist, websites. | Audit authorization and migrations route by route; ensure all current migrations work on a clean and upgraded database. |
| Brand generation | Platform workflow saves strategy, logo references, palette, fonts, copy and validation, creates review records; worker renders assets. Branding Agent has structured intake/strategy/provider/validation code. | Verify complete package contract and user download/revision lifecycle end to end. Uploaded-file parsing and broader collateral are not present. |
| Human review | Backend review list/detail/claim/approve/revise/reject endpoints; approval can enqueue rendering. | Admin app remains a scaffold; build a usable review queue and auditable operator flow. |
| Billing/credits | Paystack initialize/verify/webhook path, order and credit ledger, balances/deductions, UI methods. | Verify sandbox payments, webhook duplicates/replay, refunds/reconciliation, business ownership, and idempotent credit charging. |
| Assets/delivery | Storage abstraction, asset rendering, signed links/email delivery path, delivery job. | Verify provider permissions, link expiry, job retry, delivery success/failure, and recovery. |
| Website Agent | Site specification, AI-copy provider path, template-based rendering, quality checker, persistent repository, Vercel deployer, health/readiness routes. | MVP gap: deployment must be unreachable; validate private preview and quality path. Templates provide structure; this is not arbitrary code generation. |
| Website jobs | PostgreSQL job state, tokenized deterministic enqueue, attempt/error metadata, periodic recovery, owner status/retry API, workspace diagnostics. Migration: a09c68f54b21. | Apply migration and test Redis outage, worker crash, stale recovery, duplicate enqueue, retries, owner UI, and no false “live” status. Not tested in this change. |
| Run Engine | Persistent run/task/event state, PostgreSQL advisory locks, active-run recovery, pause/resume/cancel/approval, SSE, budget/permissions. | Non-stub execution currently creates reviewable draft artifacts; real website/social/outreach actions are not implemented. Add external action safety/idempotency if autonomous execution stays in scope. |
| CI/contracts | Root GitHub Actions workflows define frontend lint/typecheck/test/build and backend API/agent/Run Engine/migration/Compose/Docker checks. Versioned branding intake/strategy schemas exist. | PR #4 is merged to `main` at `df329db`; repository protections/environments are unverified; frontend test scripts allow empty suites; this baseline found API type errors and a frontend build failure. |

Implementation map: **platform-web/apps/** (web), **platform-web/api/app/** (API), **platform-web/api/app/worker.py** (worker), **platform-web/services/** (agents and Run Engine), **platform-web/contracts/** (shared schemas), **platform-web/docker-compose.yml** (local stack). Local startup and diagnosis: **docs/LOCAL_DEVELOPMENT.md**. Deployment: **docs/DEPLOYMENT.md**.

## Next actions, in priority order

### Historical — Integrate the pushed feature branch (resolved)

Live GitHub review on 20 November 2026 (superseded by PR #4):
- `main` is at `4ad2bbe` after merging Branding Agent [PR #1](https://github.com/Ayodeji90/cre8ive-district/pull/1).
- The remote feature branch was at `301efc2`, 10 commits ahead and 4 behind `main`. It is now integrated locally at `4fbd3d2` (11 commits ahead, 0 behind); the merge preserved the Branding Agent intake files and the feature branch's provider safeguards and tests.
- Draft [PR #2](https://github.com/Ayodeji90/cre8ive-district/pull/2) is open against `main` at `ba057be`. At review, Compose config passed, frontend checks were running, backend checks were queued/running, and both Vercel preview statuses were pending.
- Merged PR #1 reports a failed Vercel check for `app.cre8ivedistrict` and a successful check for `cre8ive_dist`; confirm the intended app deploy separately.
- The merge conflicts in `.gitignore` and six Branding Agent files (`Dockerfile`, `pyproject.toml`, API app, config, stub provider, and provider factory test) have been resolved and reviewed. The Docker build now includes the merged service README.

PR #4 subsequently consolidated and merged the workspace redesign. PR #2/#3 were superseded/closed; do not resume this action list.

### P0 — Make CI and release workflows safe to merge

The PR workflows now cover frontend and backend checks, all backend services, migration checks, Compose validation, and Docker build checks. This is implementation evidence only: GitHub has not run these workflows against the feature branch.

Close these code-level gaps before production deployment:
1. In `_deploy-ecs.yml`, add `preflight` as a direct dependency of the smoke job; it reads `needs.preflight.outputs.public_base_url`.
2. Remove the manual production path that can build an arbitrary ref and skip staging. Production must promote the same artifact that passed CI and staging.
3. Deploy by image digest or enforce immutable registry tags. The current workflow publishes `sha-<12>` tags and deploys by tag; the tag alone is mutable.
4. Pin third-party Actions to verified full commit SHAs and keep permissions scoped to the jobs that need them.
5. The frontend apps declare `vitest run --passWithNoTests`; add real tests and make missing expected suites fail CI. Verify all PR checks on GitHub after opening the PR.
6. Configure and verify the required CI gate checks and protected main settings. These repository settings are not proven by workflow YAML.

AWS ECS/Fargate remains a proposed host, not an approved immediate launch target. Keep provider-specific deployment disabled until the founder confirms AWS for this release and the required GitHub Environments, OIDC role, ECS services, networking, and GHCR pull access are configured.

### P0 — Close workspace continuity and data correctness

Backend work reported and code-reviewed:
- The Business credit migration and `alembic check` passed on disposable PostgreSQL according to the engineer report.
- Workspace state and chat resume routes, typed response models, ownership tests, and conversation-priority tests exist.
- Resume concurrency is now serialized with an atomic single-winner slot claim, a post-claim re-read, and a stale-slot guard.

Implementation (21 November 2026, working tree):
- `_claim_new_conv_slot` in `platform-web/api/app/routers/businesses.py` uses PostgreSQL `INSERT ... ON CONFLICT DO UPDATE SET business_id = business_id` so exactly one concurrent claimant sees an empty row; every other claimant re-reads a preseeded `conversation_id` and gets `"resumed"`. DB errors propagate instead of being swallowed.
- `resume_or_start_chat` does step 1 (existing active/idle conversation with `FOR UPDATE SKIP LOCKED`), step 2 (atomic slot claim), step 3 (re-read for a conversation that appeared after the claim), step 3b (stale-slot guard: if the slot points at a conversation that is closed/deleted/missing, clear the slot and fall through), step 4 (create + preseed + commit). It forwards optional `initial_idea` into `chat_service.start_conversation`, which persists it only on a brand-new conversation.
- The stale-slot guard in step 3b protects the case where the slot points to a conversation that was later closed or deleted: the router verifies the claimed conversation is still active/idle before returning it as "resumed"; if not, it clears the slot and creates a fresh conversation.
- `/api/chat/start/compatibility` was added as a thin alias for `/api/chat/start` during the frontend migration to the Business-keyed flow.
- `ChatResumeRequest(initial_idea: str | None = None)` is the request body for `POST /api/businesses/{business_id}/chat/resume`; the body is optional so existing callers that send no body still work.
- The Branding Agent dependency is now degrading: `FallbackAIService` in `platform-web/api/app/llm/factory.py` satisfies the `AIService` protocol locally so chat paths do not 503 when the agent is unconfigured. Creative methods raise `NotImplementedError`.

Verification (21 November 2026, real PostgreSQL + SQLite suite):
- Concurrent PostgreSQL: `cd platform-web/api && source .venv/bin/activate && python scripts/test_concurrent_chat_resume.py` — PASS. Two concurrent HTTP requests to `POST /api/businesses/{business_id}/chat/resume` both returned the same `conversation_id`, exactly one active/idle conversation exists, the slot `conversation_id` matches, and `initial_idea` was persisted exactly once as the first inbound customer message.
- SQLite suite: `platform-web/api/tests/test_workspace_chat.py` + `test_chat_streaming.py` — 23 passed / 0 failed in 67.67s. New test `test_chat_resume_replaces_stale_slot_when_conversation_closed` covers the stale-slot guard on SQLite.

Frontend contract (finalized):
- Load the selected business via `GET /api/businesses/{id}/state`.
- Call `POST /api/businesses/{id}/chat/resume` with an optional JSON body `{"initial_idea": "..."}`. On a new conversation the idea is persisted as the first inbound customer message; on a resumed conversation it is ignored. The body is optional.
- The current frontend uses the Business-keyed state/resume flow. The legacy `/api/chat/start` endpoint remains for compatibility; do not treat it as the active customer path.
- Idea preservation path: marketing waitlist/idea → sign-in or account creation → workspace load → chat resume with `initial_idea`. The idea is saved exactly once, on the first new conversation.

Remaining gap:
- The Business-keyed flow exists in code, but the complete idea preservation path has not been exercised end to end in a browser on this baseline.

### P0 — Verify the complete MVP customer journey

Run this on the integrated branch with stubbed external providers, then repeat against staging providers:
1. Marketing waitlist/idea → sign-in or account creation → same idea in Abija.
2. Create/select a Business → refresh/relogin → same Business and conversation resume.
3. Intake → persisted facts → brand generation → customer review/revision → asset delivery.
4. Website generation → quality/status reporting → private preview and customer review. Deployment is deferred beyond the MVP.
5. Exercise provider failure, retry, duplicate request, owner isolation, and mobile/keyboard paths.

Record the command, environment, commit SHA, result, and any failures. A green unit suite alone does not verify this cross-service journey.

### P1 — Prepare a controlled pilot and production release

1. Decide whether AWS ECS is the launch host or a later migration; update the deployment plan to match.
2. If AWS is selected now, complete staging infrastructure and GitHub Environment configuration, deploy the tested artifact, run health and customer-flow smoke checks, and verify rollback.
3. Configure production email, Google OAuth, AI, payment, and object storage only when production is approved; local provider-backed flows still need explicit end-to-end verification. Website deployment remains deferred under the current MVP decision.
4. Complete rate limits, account recovery, data deletion/retention, privacy and AI disclosures, terms, payment reconciliation, backup/restore, monitoring, and support ownership.
5. Run a small customer pilot; measure completion, revision rate, deployment success, time-to-value, support load, and per-customer cost before expanding scope.

### P2 — Keep the north-star expansion staged

Admin review tooling, deeper brand-package delivery, autonomous external actions, social publishing, WhatsApp, analytics integrations, and self-serve domains remain subsequent work. Add external actions only with explicit approval, idempotent execution, persisted outcomes, and recovery.

## Open founder decisions

Keep unresolved decisions visible rather than silently choosing:

- First customer group and geography?
- One-off package, subscription, credits, human-review add-on, or a mix?
- Human review scope, price, turnaround, and accountable reviewer?
- Which outputs require payment or approval before download/publication?
- AWS ECS for the first MVP pilot or after it?
- Launch domain and approved public claims?
- Data retention/deletion, AI disclosure, privacy, and asset/IP policy?

## Local development notes

- Frontend workspace lives in **platform-web**. It uses Corepack/pnpm; local apps are marketing, customer platform, and admin. Root environment configuration should be copied from the example file and filled locally; never commit the real environment file.
- From **platform-web**, Docker Compose defines PostgreSQL, Redis, API, worker, the agents, and Run Engine. A one-shot `migrate` service applies Alembic migrations and must succeed before the API and worker start.
- API Python dependencies and developer tools are in **platform-web/api/pyproject.toml**. Run API commands from that directory.
- Each agent and Run Engine has its own **pyproject.toml**. Use its service directory and the required DB/Redis services for persistent-workflow checks.
- Local stub settings are for development only; they do not establish production readiness.

### Common commands

- Frontend setup: from **platform-web**, enable Corepack, activate pnpm 9.15.9, then run **pnpm install**. Start all apps with **pnpm dev**; check with **pnpm lint**, **pnpm typecheck**, **pnpm test**, and **pnpm build**. Node.js 20.9 or newer is required.
- Local services: from **platform-web**, run **make up** to build and start the full stack (PostgreSQL, Redis, migrations, API, worker, Branding Agent, Website Agent, Run Engine); **make status** and **make doctor** show readiness and dependency failures. **make down** stops the Compose services. See [LOCAL_DEVELOPMENT.md](./LOCAL_DEVELOPMENT.md) for host-side alternatives.
- Python setup: from **platform-web/api**, create a Python 3.12 virtual environment and install the project with development extras. API checks are **python -m pytest**, **ruff check .**, and **pyright**.
- Agent checks: run each service's pytest from its directory with its source path configured. The root Makefile's **make test** and **make lint** cover the API, Branding Agent, Website Agent, and Run Engine.
- Local API docs are served at **http://localhost:8000/docs**. Local health endpoints and ports are declared in **platform-web/docker-compose.yml** and each service app.

No code, tests, builds, or runtime checks were performed during this documentation consolidation.

## How these two documents stay current

- This tracker owns implementation state, bugs, verification evidence, and next actions.
- The Blueprint owns durable product definition, requirements, architecture, roles, and research conclusions.
- Update this tracker alongside code when status or next action changes. “Implemented” means code exists; “Verified” requires evidence.
- Record the command, date, result, and revision for checks. Keep failures and skipped checks visible.
- Move durable decisions to the Blueprint and record rationale here.
- Do not create a duplicate project plan, sprint plan, engineer brief, or service README. Add durable information to one of these two files.

This tracker and the Blueprint replace the scattered project strategy, research, requirements, engineer briefs, implementation plans, roadmaps, sprint notes, duplicated platform plans, and service setup notes. Older example pricing, speculative schedules, unverified case studies, and dated provider claims were not retained as facts.
