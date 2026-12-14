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

**Milestone 1a implementation in progress, 14 December 2026.** Current branch: `feat/m1a-baseline-green`, based directly on `origin/main` (`df329db`). M1a baseline and preview-safety work is committed in small pieces in [PR #6](https://github.com/Ayodeji90/cre8ive-district/pull/6); its current GitHub checks pass, including required `API · Pyright`. Authentication and real-provider work is deferred to M1b. The MVP scope ends at a private website preview and review; customer website deployment/publishing is deferred.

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
| `pnpm --filter @cre8ive/platform test` from `platform-web` | Local rerun: 47 passed / 6 exceeded the configured 5-second timeout. GitHub CI on PR #5 head `3133e411` ran the workspace command and passed 53/53 tests in 4.59s across 13 files. Marketing and Admin each report no test files and exit 0 because scripts use `--passWithNoTests`. |
| `pnpm build` from `platform-web` | Local run exited during page-data collection; exact termination message was not retained. GitHub CI on PR #5 head `3133e411` passed `pnpm build`; Turbo reported 3/3 app builds successful in 39.259s. |
| `alembic downgrade base` on disposable DB | Intentionally blocked — migration `8e1c4d6a2b90` is forward-only; an earlier guarded credit downgrade also requires explicit opt-in. Do not treat this as ordinary reversible-migration support. |
| Full browser journey: signup → intake/research → brand review/assets → website preview | Not verified — service readiness and unit tests do not establish provider-backed customer-flow behavior. |

### Ranked defects and open gaps

Severity reflects the approved MVP, not just production readiness.

| Rank | Severity | Defect / evidence | History |
|---:|---|---|---|
| 1 | Blocker | Website publish remains reachable despite preview-only scope: `platform-web/api/app/routers/websites.py`, `platform-web/api/app/services/website_gen.py`, `platform-web/apps/platform/components/chat/build-view.tsx`, `platform-web/apps/platform/components/workspace/abija-workspace.tsx`. No off-by-default publish flag exists. | Explicit customer publish flow was wired in PR #4; the newer founder scope requires it disabled. |
| 2 | Major | Human review cannot be completed in the Admin UI: `platform-web/apps/admin/app/page.tsx` is a scaffold; role-gated review endpoints exist in `platform-web/api/app/routers/reviews.py`. | Missing in the pre-PR #4 branch and remains missing after PR #4. |
| 3 | Major | Business and transitional Project state still overlap: `platform-web/api/app/services/workspace.py`, `platform-web/api/app/services/project_bridge.py`, `platform-web/packages/api-client/src/approvals.ts`. The UI keys the workspace by Business but approval/review data still depends on Project records. | Project bridge and customer-facing Project approval calls are present after PR #4; this conflicts with the Blueprint's Business-canonical decision. |
| 4 | Major | API Pyright baseline reported 18 errors, including async iterator/protocol mismatches, incomplete fallback AI implementation, missing optional-value narrowing, and ORM-to-response schema mismatches. Files: `platform-web/api/app/llm/base.py`, `llm/factory.py`, `routers/chat.py`, `services/agent_runs.py`, `brand_gen.py`, `chat.py`, `concepts.py`, `website_gen.py`, `workspace.py`. | Baseline was at PR #4 squash `df329db`, before PR #5. Fixed locally first: Pyright reports 0 errors, 0 warnings, 0 informations. Only then was CI job `API · Pyright` added and repository protection updated to require it. |
| 5 | Major | Run Engine stub context can inject sample business/revenue/site/social facts when `AI_STUB=true`: `platform-web/services/run-engine/src/run_engine/orchestrator/loop.py`. The no-auth condition in the old prompt is inaccurate; selection is based on stub mode. | Present in the current PR #4 baseline. |
| 6 | Major | Preview job idempotency/state remains split between Platform API and Website Agent: `platform-web/api/app/services/website_gen.py`, `platform-web/services/website-agent/src/website_agent/api/app.py`, `persistence/models.py`. Platform owns customer-visible state, while the agent separately persists generated site state; preview requests lack durable cross-service idempotency. | Partially improved in PR #4; the preview retry boundary remains. |
| 7 | Major | Full browser journey and real-provider signup, research, brand generation, review, asset delivery, and preview are not verified. `make doctor` proves readiness only. | Not a PR regression; no end-to-end evidence is recorded for this baseline. |
| 8 | Major | Marketing and Admin have no test files. Previous scripts let Vitest report empty suites as passing. | The worktree now prints `NO TESTS` and adds that status to the CI summary; Marketing tests remain deferred and Admin tests are scheduled for M3. |
| 9 | Major | Active Admin review UI, final legal/privacy pages, NDPR consent/deletion workflow, and alerting are absent or incomplete: `apps/admin/app/page.tsx`, `apps/marketing/app/`, API consent/data lifecycle routes, and deployment/observability configuration. | Existing gaps on the PR #4 baseline; draft policy HTML at root is not the active product flow. |
| 10 | Major | Quality validation is a limited heuristic rather than the full required placeholder, accessibility, link, and mobile gate: `platform-web/services/website-agent/src/website_agent/quality/checker.py`. Current publish paths do reject failed quality reports, but the checks do not establish semantic quality. | Publish gate improved in PR #4; depth remains unverified/incomplete. |
| 11 | Major | Local full Branding Agent suite had a configuration-isolation issue when local NIM model settings were loaded; full-suite run failed three provider-factory expectations while focused tests and GitHub CI passed. | The tests originated in PR #1; PR #4 added the multi-model NIM configuration that exposed the isolation issue. M1 adds explicit test-environment overrides. Full Branding suite now passes locally: 46 passed. |
| 12 | Major | `AI_STUB=true` is the local Compose/example default and no real-provider journey has been demonstrated: `.env.example`, `platform-web/docker-compose.yml`. The Run Engine stub fallback makes this more than a test-only setting. | Local default is present in current baseline; PR #4 did not demonstrate a real provider run. |
| 13 | Major | Active Next.js product has no final terms/privacy/AI-disclosure/refund/data-deletion experience; old static reference pages are drafts. | Present on the PR #4 baseline; required before a real customer pilot. |
| 14 | Major | Package/credit plan values are code constants, not database/admin-managed product configuration: `platform-web/api/app/services/paystack.py`; UI exposes top-up amounts. | Current implementation; final package and price contents remain a founder decision. |
| 15 | P1 | Logo downloads now reject private/reserved IPs, redirects, oversized and unsupported responses, but any public HTTPS host is allowed: `platform-web/services/branding-agent/src/branding_agent/providers/_download.py`. | Mitigation added before/with PR #4; a trusted-host allowlist is still absent. |
| 16 | P1 | Rate limiting exists but is partial; per-chat/per-user policy and coverage are not fully verified: `platform-web/api/app/rate_limit.py`, `main.py`. | Middleware present in PR #4; do not describe the system as having no rate limiting. |
| 17 | P1 | GitHub staging/production environments and deployment gates exist, but AWS runtime readiness and a staging customer journey are unverified. | Workflow/configuration improved in PR #4; infrastructure verification remains. |

The durable command/result summary is in the table above; `docs/REVIEW_LOG.md` records the independent static drift review. The current migration head is a single head, `l2b4d6f8a013`. Fresh-database `alembic check` passed; an earlier transient message suggesting schema drift is superseded by this clean-database result.

### CI versus local baseline (PR #5)

PR #5 head `3133e4112fdb90a70c49cd5551fba9f4e12b5d2f` has successful [backend run 49296545767](https://github.com/Ayodeji90/cre8ive-district/actions/runs/49296545767) and [frontend run 49296545710](https://github.com/Ayodeji90/cre8ive-district/actions/runs/49296545710). CI ran the Branding Agent suite (46 passed), Platform frontend suite (53 passed), and production build (3/3 applications, 39.259s). The Branding job uses a clean Ubuntu runner, installs `.[dev]`, sets `AI_STUB=true` and `ENV=test`, then executes `PYTHONPATH=src python -m pytest --tb=short -q`. Local `make test` inherits the developer environment and local NVIDIA model-list configuration; the full local Branding suite then fails three provider-factory assertions (43 passed/3 failed), while its focused seven-test file passes. This is a local config/test-isolation mismatch, not evidence that CI skipped those tests. The local frontend timeout and build failures were not reproduced on GitHub's runner; the exact local resource trigger was not captured.

PR #5's latest head `afab3db` reports all frontend and backend checks successful, including the gates, migrations, Docker builds, and production Build (1m 6s). Its Vercel checks are successful Preview deployments. PR #5 was closed without merging because it predates the newly required `API · Pyright` check; bypassing branch protection to merge it would be wrong. The M0 documentation is carried into M1a.

### Vercel production-path check

Both linked projects (`cre8ive_dist` and `app.cre8ivedistrict`) are connected to `Ayodeji90/cre8ive-district` with `main` as their production branch. Vercel normally creates a production deployment when commits reach that branch, so the preview check labels alone were not sufficient assurance. The project-level `commandForIgnoringBuildStep` is now set on both projects to skip Git-triggered builds when `VERCEL_GIT_COMMIT_REF=main` and allow non-main branches to build previews. Intentional manual production deployment/promotion remains available as the explicit step; no current PR preview is a production deployment. Checked via authenticated Vercel CLI/API on 14 December 2026. The API and UI publish flag remains an independent product-code barrier.

Before M1, CI did **not** run Pyright: the only invocation was `platform-web/Makefile`'s `typecheck` target (`cd api && pyright app`). Therefore the 18 API type errors were invisible to the green baseline. M1 order was: fix those errors with API development dependencies installed; rerun Pyright to green; then add the Pyright workflow job and only then require its status in repository protection. Marketing/Admin have no tests by design at this stage; their empty-suite runner now reports `NO TESTS` in logs and the GitHub step summary instead of describing an empty run as a test pass. Admin receives tests in M3.

The M1a ordering is reflected in the repository and repository settings. The full suite was rerun with dummy provider/auth/storage credentials, `AI_STUB=true`, and a Bubblewrap `--unshare-net` namespace, so no provider or external network calls were possible. Results: API 90 passed; Branding Agent 46; Website Agent 22; Run Engine 14; Platform frontend 54. The first combined Run Engine attempt had one test failure because I injected a dummy `NVIDIA_NIM_MODELS` value into a test that explicitly expects the model list to be empty; the isolated rerun kept fake API keys but omitted that model-list variable and passed 14/14. Frontend lint and typecheck, Python Ruff checks, and the full three-app production build passed. The first overloaded frontend run exceeded Vitest's 5-second default on six tests; affected tests subsequently passed, and the per-test timeout is now 15 seconds without changing assertions. `pnpm test` reports Marketing and Admin as `NO TESTS` in logs and GitHub summaries. Admin receives real tests in M3. The required status contexts on `main` include `API · Pyright`, alongside frontend and backend CI gates.

Local and CI results differed for environment and host reasons, not because CI skipped the relevant suites. The original Branding local failures came from the developer root `.env` supplying NVIDIA model configuration that GitHub's clean runner did not have; the test fixture now overrides provider credential/model environment. The earlier frontend timeouts happened while multiple dependency installs, Pyright, lint/typecheck, and Vitest workers were running together; after those jobs stopped, the full frontend suite passed. The local production build ran all three Next.js apps simultaneously under Turbo; each build reported `cpus: 2`, and local compile/static-generation plus trace work took 17 minutes. The equivalent GitHub production build passed in 1m 6s on its separate runner. No production build error occurred locally; the elapsed-time difference reflects the runner/workload environment.

M1a's code-level publish safeguards and CI baseline are implemented. PR #6 is open from `feat/m1a-baseline-green` to `main`; its current revision has passing GitHub checks, including the required `API · Pyright` check. M1b acceptance is a recorded sign-up, sign-in, sign-out, and session recovery, plus a real NVIDIA NIM reply. Neither real authentication nor real-provider E2E was run in M1a.

### Known-problem audit from `docs/MVP_BUILD_PROMPT.md` section 2

Status is assessed against code at `df329db` (the PR #4 squash). PR #2 was closed without merging; “PR #4” below refers to the actual merged integration.

| Prompt claim | Status | Evidence / path | PR history |
|---|---|---|---|
| Auth adapter error blocks signup/signin | Not reproducible; runtime flow unverified | Adapter and API routes exist: `apps/platform/lib/auth-adapter.ts`, `api/app/routers/auth_adapter.py`. | Adapter is in the PR #4 baseline; no login failure reproduced here. |
| Google and Resend credentials are missing/invalid | Confirmed as an environment requirement; values not inspected | `.env.example` has placeholders/empty provider settings; provider-backed login/email not tested. | Configuration gap remains; no merge regression established. |
| `AI_STUB=true` is default | Confirmed for local Compose/example, not all service defaults | `.env.example`, `docker-compose.yml`; Branding Agent standalone default is false. | Present on current baseline. |
| No recorded end-to-end run with real providers | Confirmed gap | No recorded real-provider chat/brand/website run. | Not a PR-specific regression. |
| Business and Project are competing state models | Confirmed architecture gap | `services/workspace.py`, `services/project_bridge.py`, `packages/api-client/src/approvals.ts`; Business identity coexists with Project-backed approvals/brand/site/run records. | Project bridge/customer approval path is present after PR #4. |
| Frontend still uses only `/api/chat/start` | Fixed | `apps/platform/hooks/use-abija-chat.ts` uses Business state and `/api/businesses/{id}/chat/resume`; old route remains compatibility. | Fixed in PR #4. |
| `--passWithNoTests` allows empty suites to pass | Fixed in M1a | Marketing and Admin use `scripts/test-or-report-no-tests.mjs`; both explicitly log and summarize `NO TESTS`. The Platform app runs its Vitest suite. | Was present after PR #4; replaced in M1a. Admin tests are scheduled for M3. |
| Credit grants may be lost after payment; refunds do not reverse credits | Fixed in code; sandbox not verified | `api/app/services/billing.py` idempotently grants/reverses credits; tests in `api/tests/test_reliability_fixes.py`. | Fixed in the work consolidated by PR #4; PR #2 itself was not merged. |
| Agent context counts platform purchases as business revenue | Fixed | `api/app/main.py` separates platform spend from owner revenue; regression test in `test_reliability_fixes.py`. | Fixed in PR #4. |
| Package tiers/prices are not configured in DB or UI | Confirmed, with partial UI exposure | Plan/credit constants in `api/app/services/paystack.py`; top-up choices in `apps/platform/components/billing/topup-modal.tsx`; no DB/admin plan config. | Remains on current baseline. |
| Long chat history omits newest messages | Fixed in code; flow not E2E verified | `api/app/services/chat.py` selects newest `MAX_HISTORY` entries and forces current turn last. | Fixed in PR #4. |
| Intake blocks on optional clarifications | Fixed in the intake contract; conversation quality not E2E verified | `services/branding-agent/src/branding_agent/application/intake.py` separates required questions and optional suggestions; `domain/brief.py` tracks facts/naming permission. | Present after PR #4. |
| Strategy/copy can invent facts; naming lacks explicit permission | Partially fixed; broad semantic quality unverified | `application/strategy.py`, `workflows/ai_service.py`, `api/app/services/brand_gen.py` validate schemas and selected unsupported claims; no evaluation results for 15–20 varied ideas. | Safeguards present after PR #4; evaluation remains. |
| Model output is not schema-validated before quality checks | Fixed for current brand-package path | `services/branding-agent/src/branding_agent/workflows/ai_service.py` validates structured strategy/copy/palette; Platform persists validation. | Integrated in PR #4. |
| Accessibility thresholds do not match real usage | Confirmed residual quality gap | `services/website-agent/src/website_agent/quality/checker.py` remains a shallow heuristic; no auditable accessibility evaluation evidence. | Current baseline. |
| Asset/logo validation fetches arbitrary remote URLs | Partially fixed | `services/branding-agent/src/branding_agent/providers/_download.py` enforces HTTPS, public IP, no redirects, size/type checks, but no host allowlist. | Mitigation present after PR #4; host allowlist gap remains. |
| NVIDIA NIM is the selected LLM provider | Confirmed founder decision, not a defect | `services/branding-agent/src/branding_agent/config.py` selects model-specific NVIDIA NIM routes through `LLM_ROUTING_ORDER=nvidia_nim`; other providers require explicit configuration. | Deliberate provider decision (#6 in the build prompt), recorded as such for M1; not an accidental default. |
| Website generation deploys before review | Fixed for generation; publishing remains explicitly reachable | Generation now produces preview via `website_gen.py`; separate publish route remains in `api/app/routers/websites.py` and must be feature-gated for this MVP. | Auto-deploy was in the pre-PR #4 flow; PR #4 split preview and publish. New MVP scope requires publish disabled. |
| Website quality does not gate deployment; score is heuristic | Partially fixed | API/deployer reject `quality.passed != true`; the checker still has limited heuristic coverage and no fake Lighthouse score. | Gate added in PR #4; quality-depth gap remains. |
| Default contacts fabricate business details | Fixed | Website input fields default empty; `api/app/services/website_gen.py` passes only customer-provided contact facts; templates render conditionally. | Fixed in PR #4. |
| Raw logo SVG is trusted inline markup | Fixed in current rendering path | `services/website-agent/src/website_agent/rendering/assembler.py` parses/sanitizes SVG with an allowlist; tests cover active content. | Fixed in PR #4. |
| Website state/idempotency is split across Platform and Agent | Confirmed partial architecture gap | Platform owns user-visible job state; Website Agent persists its own job/files. Preview call lacks durable cross-service idempotency: `api/app/services/website_gen.py`, `services/website-agent/src/website_agent/api/app.py`. | Improved but not closed by PR #4. |
| Run Engine creates drafts; external actions are not implemented | Confirmed and acceptable for MVP | `services/run-engine/src/run_engine/orchestrator/loop.py`; no external publish/outreach capability was found. Stub mode does include sample-context fallback. | Draft-only boundary is in PR #4; generic pipeline coordinator remains M7. |
| Admin review UI is missing | Confirmed | `apps/admin/app/page.tsx` is a placeholder; backend review APIs exist. | Remains after PR #4. |
| No rate limiting | Partially fixed | Redis/in-process limits exist in `api/app/rate_limit.py`; required per-user/chat policy coverage is incomplete/unverified. | Middleware present in PR #4. |
| No staging | Not reproducible as a configuration claim; runtime remains unverified | GitHub `staging` and `production` environments/workflows exist; AWS service readiness and customer journey are not proven. | Workflow setup is present after PR #4. |
| No alerting | Confirmed | No alert receiver/configuration was found in app or infra; structured logs/readiness do not replace alerts. | Current baseline. |
| No terms, privacy, AI disclosure, IP terms, NDPR consent/deletion | Confirmed for the active product; draft reference pages exist | Active `apps/marketing` has no final policy/consent/deletion flow; root static pages are reference/draft only. | Current baseline. |
| Listed release-workflow defects remain | Fixed in current workflow; branch protections unverified | `.github/workflows/_deploy-ecs.yml` now wires preflight, promotes immutable image digests through staging, pins Actions, and scopes production; verify repository branch-protection settings separately. | Fixed in subsequent workflow work before PR #4; no PR #5 change. |
| Draft PR #2 is open | Not reproducible; historical status is resolved | [PR #2](https://github.com/Ayodeji90/cre8ive-district/pull/2) closed 14 Dec 2026 without merge. [PR #4](https://github.com/Ayodeji90/cre8ive-district/pull/4) merged `df329db` to `main` shortly before it closed. | PR #2 was superseded by PR #4, not merged. |

### Baseline failure root causes and merge history

The first local results are reconciled with PR #5's GitHub CI run: all configured CI jobs passed on the M0 branch (including Branding Agent, frontend Test/Build, API, Website Agent, Run Engine, migration, and Docker jobs). CI does not run Pyright.

| Local result | Root cause classification | Evidence and PR history |
|---|---|---|
| Branding Agent: 43 passed / 3 provider-factory failures in full suite | Local test configuration/isolation. Local full-suite settings pick up the local NVIDIA model-list configuration, so tests expecting only explicitly passed settings see an extra NIM model/provider. Focused provider-factory tests pass 7/7 in both virtualenvs; CI runs all 46 tests and passes. Keep the failure recorded; fix local/test environment isolation rather than weaken assertions. | Provider-factory tests originated in PR #1 (`2a9da20`); PR #4 added multi-model configuration. The local failure is not from PR #5 or PR #2, which never merged. |
| API Pyright: 18 errors | Real static typing defects: generator/async-iterator annotations, incomplete `FallbackAIService`, optional values, awaitable typing, and ORM/schema construction. Unit tests passing does not establish these contracts. | Reported lines are introduced/integrated at `df329db` (PR #4); Pyright was not part of CI. Not a PR #5 or PR #2 merge regression. |
| Frontend local tests: 6 of 53 timed out at 5 seconds on standalone rerun | Local-runner timing/flakiness. Several UI tests took multiple seconds each; PR #5's isolated GitHub frontend Test job passes. The local timeout was reproducible on this host but not CI; no product-code failure was established. | Test files/flows are on the PR #4 baseline; PR #2 was not merged. Exact host resource trigger was not captured. |
| Local `pnpm build` exited during page-data collection | Environment-specific build failure, likely local resource contention; exact termination cause was not captured. PR #5's GitHub Build job passed. | Not established as a product defect and not attributable to PR #5. Build implementation is on the PR #4 baseline. |
| First `make doctor` saw API `starting`; rerun passed | Startup/readiness race: doctor ran before the API finished its health transition. | Local Compose startup only; not a PR regression. |
| `alembic downgrade base` stopped at a forward-only migration / credit downgrade guard | Intentional data-safety behavior, not an accidental test failure. Fresh upgrade and `alembic check` both pass. | Migration includes explicit forward-only/data-loss protection; no PR #5 change. |
| Full browser/provider-backed journey not run | Coverage/tooling gap, not a failing test. Playwright is unavailable in this checkout and no real-provider flow was attempted. | Not attributable to a PR. |

**PR state:** PR #1 is merged. PR #2 (`feat/platform-waitlist-vercel`) is closed, `mergedAt` is null, and was closed after PR #4 merged; it did not land. PR #4 is the merged baseline at `df329db837fa432e5865c9bbf5e370caa8089b13`. Thus “predates PR #1/#2” is not a useful binary for every finding: PR #2 never merged, while PR #4 is the integration that produced the current baseline. Where line history permits, the table above identifies the PR #4 origin; remaining older code is described as pre-PR #4/current baseline.

**PR #2 provider safeguards/tests were not dropped:** PR #2 head `12e23aefe69d0f8be8731bee578eae0eb377846a` and PR #4 baseline both contain `test_provider_factory.py`, `test_litellm_router.py`, `providers/factory.py`, and `providers/litellm_router.py`; `git diff --diff-filter=D` between those trees reports no deleted Branding Agent files. The router still tests retrying the next provider with the same context/schema, not retrying non-retryable errors, fallback after timeout, and not restarting a stream after content was emitted; PR #4 adds model-not-found retry coverage. Factory tests remain and expand coverage for multi-model NVIDIA routes, duplicate rejection, explicit routing order, legacy-provider precedence, and no unconfigured fallback. PR #4 changed the default route from OpenRouter to NVIDIA NIM and made route names model-specific; this changes provider selection but does not drop the safeguards/tests. PR #2 itself remains closed without merge; PR #4 merged `df329db`.

### Milestone plan confirmation

Keep the milestone order in `docs/MVP_BUILD_PROMPT.md`: M1a baseline and safe preview scope; M1b real authentication and provider journey; M2 intake and brand generation; M3 human review; M4 asset delivery; M5 billing; M6 website preview; M7 Run Engine coordination. The founder confirmed preview-only website creation; do not deploy customer sites. Pyright errors were fixed before adding and requiring the CI job. Website publishing is off by default in API, worker, Website Agent, and UI; Vercel's Git-triggered `main` builds are also skipped while branch previews remain enabled. Before M2, treat Business-keyed chat and recent-history work already present as verification/gap closure, not blind rebuilds. PR #2 is resolved as closed/unmerged; PR #4 is the current merged baseline. The complete customer journey remains unverified.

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
