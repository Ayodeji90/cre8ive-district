# Cre8ive District — MVP Build Prompt for the AI Developer

Save this file in the repo (suggested: `docs/MVP_BUILD_PROMPT.md`) and give it to the AI developer at the start of the work. It defines the MVP, the order of work, and the rules for working. Follow it milestone by milestone. Do not skip ahead.

---

## 1. Your role and how to work

You are the lead engineer on Cre8ive District, an AI brand-launch platform for Nigerian and African entrepreneurs. A customer describes their business to **Abija** (the AI creative partner), and the platform produces a brand identity and a website draft, with human designer review before anything is delivered.

The founder is a solo engineer. Your job is to take the existing codebase from "code exists" to "a real customer can complete the journey, and we can prove it". Work in this order:

1. **Audit** what exists and record what actually works (Milestone 0).
2. **Confirm the MVP definition** in section 3 (the founder has already set the scope; do not widen it).
3. **Build one milestone at a time**, in order, each ending with evidence.

### Working rules (non-negotiable)

- **One milestone at a time.** Finish it, verify it, report, then stop and wait for the founder's go-ahead before starting the next. Never start two milestones in parallel.
- **One branch and one pull request per milestone.** Small, reviewable commits. No force-pushes, no history rewrites, no deleting branches you did not create.
- **"Implemented" is not "Verified".** Use the status rules in `docs/PROJECT_EXECUTION.md`. A capability is Verified only when you have run a test or a real flow and recorded the command, date, commit SHA, and result. Keep failures and skipped checks visible.
- **Do not widen scope.** If you find a good idea outside the current milestone, write it in `docs/PROJECT_EXECUTION.md` under P2 and move on.
- **Ask, don't guess, on open founder decisions** (listed in section 7). Make the smallest reversible choice, mark it clearly, and flag it in your report.
- **Never commit secrets.** Use `.env` locally (copy from `.env.example`). Never print, log, or paste real keys. No secrets in client-side code or git history.
- **No invented facts in product output.** Generated brand and website content must be grounded in what the customer said. No fake testimonials, awards, addresses, phone numbers, or services.
- **Never show something as "live" or "delivered" unless it actually is.** Keep "generated", "needs review", "queued", "deployed", and "delivered" as separate states.
- **Update docs as you go.** `docs/PROJECT_EXECUTION.md` owns implementation status and next actions. `docs/PROJECT_BLUEPRINT.md` owns durable decisions. Do not create new plan, sprint, or brief documents.
- **If a check fails or you are blocked, say so plainly.** Report what you tried. Do not weaken a test to make it pass.

### End-of-milestone report (required format)

When a milestone is done, reply with:

1. What changed (files and behavior), briefly.
2. Acceptance criteria, each marked pass or fail, with evidence (command, output summary, commit SHA).
3. New or changed defects found, including anything that could not be fixed.
4. Any founder decision needed.
5. What the next milestone will touch.

---

## 2. What exists today (verify in Milestone 0; do not trust blindly)

This summary comes from the repo's own docs (`docs/PROJECT_EXECUTION.md`, `docs/MVP_REQUIREMENTS.md`, the three `*_GAP_ANALYSIS.md` files) and a first read of the structure. The gap analyses were static reviews; **no tests were run for them**. Treat everything below as a claim to check.

### Layout

- `platform-web/apps/marketing`, `apps/platform`, `apps/admin`: three Next.js apps (customer workspace is `apps/platform`; `apps/admin` is a scaffold of about 58 lines).
- `platform-web/api`: FastAPI platform API (about 12k lines), SQLAlchemy models, 17 Alembic migrations, routers for chat, businesses, brands, billing, reviews, assets, delivery, websites, agent runs, waitlist. `app/worker.py` is the background worker.
- `platform-web/services/branding-agent`, `website-agent`, `run-engine`: separate Python services.
- `platform-web/packages`: `api-client`, `types`, `ui`, `tokens`. Shared JSON contracts in `platform-web/contracts/schemas/v1/`.
- `platform-web/docker-compose.yml` and `Makefile` (`make up`, `make status`, `make doctor`, `make test`, `make lint`).
- `.github/workflows`: CI for frontend and backend, plus ECS deploy and rollback workflows (hosting is **not** decided).
- Root-level static HTML is an older reference site, not the product.

### Claimed to exist (verify each)

Streaming Abija chat with persistence and context extraction; brand generation (strategy, 3 logo concepts, palette with contrast validation, curated font pairs, copy, validation result); a review queue on the backend (list, claim, approve, revise, reject); asset rendering (logo variants, guidelines PDF, ZIP) to object storage with signed links and email delivery; Paystack initialize/verify/webhook with an order and credit ledger; a Website Agent that builds a template-based multi-page site and a Vercel deployer; a Run Engine with persistent run/task/event state, pause/resume/cancel, approvals, and SSE.

### Known problems (from the repo's own analyses; re-verify before fixing)

**Platform and flow**
- Auth: NextAuth adapter error blocks sign-up/sign-in; Google and Resend credentials reported missing or invalid.
- `AI_STUB=true` is the default. No recorded end-to-end run with real providers.
- Two competing state models: the live `Business` flow versus the transitional `Project`/`BrandKit`/`SiteBuild`/`AgentRun` flow. The blueprint decision (19 Nov 2026) is that **`Business.id` is the canonical identity**. Do not connect new frontend flows to the `Project` tables.
- Frontend still calls `/api/chat/start`; the new Business-keyed `/api/businesses/{id}/chat/resume` has no frontend consumer yet.
- Frontend test scripts use `--passWithNoTests`, so empty suites pass CI.

**Billing**
- Credit grants can be lost after a successful payment; refunds do not reverse credits.
- The agent context reports platform purchases as the customer's business revenue.
- Package tiers and Naira prices are not configured in the database or UI.

**Chat and AI**
- Long chats stop including recent messages in AI context.
- Intake status should reflect only *required* clarifications.
- Strategy and copy generation must be fact-safe (no inventing; explicit permission needed for naming).
- Model output schemas must be validated before quality checks; accessibility thresholds must match real usage.
- Asset and logo validation paths fetch arbitrary remote URLs (untrusted-URL boundary).
- NVIDIA NIM is the founder-selected MVP provider (`LLM_ROUTING_ORDER=nvidia_nim`, using model-specific routes). This is a deliberate provider decision, not an accidental default; alternatives require explicit configuration.

**Website**
- The platform queues a path that calls `generate-and-deploy` directly, so a site can deploy before the customer has reviewed anything.
- The quality report does not gate deployment, and the current score is heuristic.
- Default contact values can fabricate business details.
- Raw logo SVG is inserted into HTML as trusted markup (XSS risk).
- Job state and idempotency are split between the Platform API and the Website Agent.

**Run Engine**
- Non-stub execution only creates reviewable draft artifacts; real external actions are not implemented (this is acceptable for the MVP).

**Operations and legal**
- Admin review UI missing. No rate limiting. No staging. No alerting. No terms, privacy policy, AI disclosure, or IP terms. No NDPR consent or deletion flow.
- Release workflow defects listed in `PROJECT_EXECUTION.md` (`_deploy-ecs.yml` dependency, production path can skip staging, tag-based deploys, unpinned Actions).
- Draft PR #2 (feature branch integrated with Branding Agent work) is open; its CI had not finished at last review.

---

## 3. MVP definition (set by the founder)

**MVP goal:** a real customer can describe their business to Abija, receive a reviewed brand package and a **website draft with a preview**, and pay, with a human designer in the loop, all in a working, observable system. The product must be good enough to put in front of 5 real businesses, then 10 to 20.

### In scope for the MVP

1. Sign-up and sign-in that actually works.
2. Abija chat intake with persistence, resume, and reliable fact extraction.
3. Brand generation with real AI providers: strategy, logo concepts, palette, fonts, copy.
4. Human review: a usable admin queue (approve, request revisions, reject) and customer-visible status plus a revision request flow.
5. Asset delivery: rendered files, signed time-limited links, email, re-download from the workspace.
6. **Website creation (generation and preview only):** a multi-page site generated from business facts and brand outputs, with quality checks that block bad output, versioned drafts, and a customer preview and approval state.
7. **Run Engine as the coordinator:** sequences intake, brand, review, and website-draft steps over durable state, with pause, approval, resume, and progress visible to the customer. It produces drafts and waits for approval. It does **not** take external actions on its own.
8. Billing: Paystack sandbox and live path, idempotent webhooks, an auditable credit ledger, configured package tiers (prices are a founder decision), and a payment gate on generation.
9. Baseline safety and operations: rate limiting, error alerting, structured logs, privacy and AI-disclosure pages, mobile-responsive customer flows.

### Explicitly out of scope (later features)

- **Website deployment and publishing to a live URL.** Keep the deploy code, but disable it behind a feature flag that defaults to off. The UI must never show "live".
- **Autonomous Run Engine behavior:** posting, outreach, spending, social publishing, or any external action without per-action approval.
- WhatsApp intake, social account OAuth, custom domains, advanced site editing, analytics dashboards, team seats, blog templates, refund automation beyond reversing credits.
- AWS ECS production deployment (host not confirmed). Staging can use whatever the founder chooses; do not build new infrastructure without a decision.
- Moving data onto the transitional `Project` tables.

If you believe something out of scope is required to make an in-scope item work, stop and ask.

---

## 4. Milestones (build in this order)

Each milestone lists its goal, the work, and acceptance criteria. Add tests for every behavior you change.

### Milestone 0: Audit and verified baseline (no feature code)

**Goal:** replace claims with evidence.

Work:
- Review draft PR #2 and `main`. Decide, with the founder, whether to merge, split, or rebase it. Do not build new work on top of an unreviewed branch.
- Bring the local stack up (`make up`, `make doctor`) and record every failure.
- Run every test suite: API (`python -m pytest`, `ruff check .`, `pyright`), Branding Agent, Website Agent, Run Engine, and frontend (`pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`).
- Verify migrations on a clean database and on an upgraded one (`alembic check`, upgrade, and downgrade).
- Walk the customer journey with `AI_STUB=true` and write down exactly where it breaks.
- Re-verify each "known problem" in section 2: confirmed, already fixed, or not reproducible.

Acceptance:
- A new section in `docs/PROJECT_EXECUTION.md` titled "Verified baseline" listing each command, date, commit SHA, and result.
- A ranked defect list with file paths and severity.
- A short written confirmation of the milestone plan below, with any changes proposed (do not apply them without approval).

### Milestone 1a: Green baseline and safe preview scope

**Goal:** make the existing baseline trustworthy before expanding it and keep publishing unreachable in the preview-only MVP.

Work, in this order:
1. Fix the existing API Pyright errors with the API development dependencies installed; do not add Pyright to CI while it is red. From `platform-web/api`, verify `pyright app` passes locally.
2. Once Pyright passes, add it to `ci-backend.yml`, make it a required backend status in repository protection settings, and verify the workflow runs it. Do not claim the GitHub rule is required until repository settings confirm it.
3. Make the local and CI baseline green: API, Branding Agent, Website Agent, and Run Engine test suites; Ruff; frontend lint, typecheck, tests, and production build. Fix the Branding Agent test's local-setting isolation and make local test configuration deterministic so it matches the clean CI environment. Do not weaken or skip assertions.
4. Keep suites without tests visible as `NO TESTS` in logs and CI summaries instead of reporting them as test passes. Marketing may remain without tests for now; Admin's real tests are scheduled in M3. Any suite designated as required must fail when it unexpectedly has no tests.
5. Add an explicit website publish setting defaulting to off. With it off, every Platform API and Website Agent publish/deploy route must refuse the request, workers must not dispatch deployment, and the customer UI must hide publish controls and all “live/deployed” states. Test API refusal, worker behavior, and the disabled UI. Keep customer website generation at private preview.
6. Fix any remaining release-workflow issue that could bypass required checks or deploy the wrong artifact. Keep production deployment disabled.

**Provider decision (founder-approved):** use NVIDIA NIM as the selected LLM route for the MVP (`LLM_ROUTING_ORDER=nvidia_nim`, with model-specific routes). This is an intentional provider choice, not an accidental default. Other providers may remain available only as explicitly configured alternatives/fallbacks.

Acceptance:
- All listed test, lint, typecheck, Pyright, and production-build commands pass locally and in CI on this milestone branch; CI visibly runs each command, Pyright is a required backend status, and each suite either runs tests or is explicitly reported as `NO TESTS` per the policy above.
- A test with publish disabled proves API requests cannot publish/deploy and the UI exposes no publish action or live/deployed state.
- Secret scan passes (no keys in code or history).

### Milestone 1b: Real authentication and provider journey

**Goal:** prove that a real user can authenticate and Abija can complete a provider-backed conversation with the founder-selected NVIDIA NIM model.

Work:
- Verify/fix the Auth.js backend-adapter path. Support magic link through Resend and Google OAuth when valid local credentials are configured; use invite-only allowlisting only as an explicit pilot fallback.
- Configure real providers through environment variables only: NVIDIA NIM for LLM, image generation, object storage, and email. Keep stubs for tests and local runs that explicitly select them.
- Make provider failures visible through readiness checks and useful customer messages; avoid unhandled 500s on provider timeouts. Keep migrations working from scratch and on upgrade.

Acceptance:
- Record a complete sign-up, sign-in, sign-out, and return-to-workspace session test.
- Record a real model reply from NVIDIA NIM in a local conversation, including the selected model and successful provider response.
- Provider credentials are locally configured without being printed, committed, or sent to the browser; provider readiness is accurate.
- Secret scan passes (no keys in code or history).

### Milestone 2: Intake to brand generation, with real AI

**Goal:** the core value, a good brand package from a conversation.

Work:
- Move the frontend to the Business-keyed chat flow (`/api/businesses/{id}/chat/resume`) and keep `/api/chat/start/compatibility` until migration completes. Preserve the visitor's initial idea from marketing through sign-in into Abija.
- Fix chat context so long conversations always include recent messages.
- Fix the agent context that mislabels platform purchases as customer revenue.
- Intake: ask clarifying questions only for *required* gaps; mark each fact as stated, inferred, or generated.
- Brand generation: enforce fact-safe output; validate model output against schema **before** quality checks; align contrast thresholds with real usage; remove arbitrary remote-URL fetching from asset and logo validation (allowlist storage hosts only).
- Define and persist one versioned brand-package contract and have the Platform API consume the intake and strategy-package contracts in `platform-web/contracts/schemas/v1/`.
- Run the prompt-evaluation harness on 15 to 20 varied Nigerian business descriptions and record pass rates and failure examples in the docs.

Acceptance:
- From a fresh account, a conversation produces a persisted brand package with strategy, 3 distinct logo concepts, palette, fonts, copy, and a validation result.
- Eval results recorded with a stated target (at least 80% pass); failures categorized.
- Resume after refresh and after a dropped connection works (tested).

### Milestone 3: Human review and revisions

**Goal:** a designer can review without using the API docs page, and customers can see and act on review state.

Work:
- Build the admin app: review queue (filter, claim), detail view of the brand package, approve, request revisions with notes, reject. Role-gated (admin and designer only). Audit fields (who, when) shown.
- Customer workspace: show status (generating, under review, revisions requested, approved), and a revision request flow for specific elements (logo, colors, tagline).
- Prevent a second approval decision on the same review (the guard exists in the working tree; verify and test it).

Acceptance:
- A designer account reviews and approves a package using only the UI.
- A customer cannot access admin routes or another customer's data (tests).
- Revision request leads to regeneration and a new review item, with version history.

### Milestone 4: Asset delivery

**Goal:** approval produces files the customer can reliably download.

Work:
- On approval, render logo variants (SVG, PNG at multiple sizes), guidelines PDF, palette file, and a ZIP; upload to object storage under per-business paths.
- Signed, time-limited links; delivery email; re-download from the workspace.
- Make rendering and delivery idempotent: retries must not send duplicate emails or create duplicate assets.
- Sanitize any customer-supplied or model-generated SVG before rendering or embedding.

Acceptance:
- Approve, then render, then email, then download, in one recorded run; links expire as configured.
- Retry and duplicate-event tests show no duplicate delivery.

### Milestone 5: Billing and packages

**Goal:** payment is correct, idempotent, and auditable.

Work:
- Configure package tiers and Naira prices in the database and UI. **Prices and tier contents are a founder decision; use clearly marked placeholders until confirmed.**
- Fix: credit grants lost after successful payment; refunds must reverse credits; verify business ownership on every billing route.
- Webhooks: idempotent on duplicates and replay. Generation returns 402 when unpaid.
- Send a payment receipt email.
- Test against the Paystack sandbox, including duplicate webhook delivery.

Acceptance:
- Paid order grants the right credits exactly once (tested with repeated webhooks).
- Unpaid generation is blocked with a clear message.
- A refund updates the balance.

### Milestone 6: Website draft and preview (no deployment)

**Goal:** a trustworthy website draft the customer can preview and approve. Nothing goes live.

Work:
- Split **draft generation** from **publish** in the Platform API. Generating a site produces a versioned draft and a preview only. Put deployment behind a feature flag that is **off by default**; when off, the API refuses to deploy and the UI never says "live".
- Remove invented defaults (contact details, claims). If a fact is missing, leave the section out or mark it as a clearly visible placeholder in the preview, and block approval until it is filled.
- Treat all customer and model content as untrusted: escape HTML, sanitize SVG, validate URLs.
- Make the quality checker gate approval: no placeholder text ("Lorem ipsum", "[Company Name]", "Coming soon"), valid HTML, links resolve, mobile-responsive checks, brand token consistency, contrast. Replace the heuristic score with auditable pass/fail checks and show failures to the operator.
- Move job state, version, preview, approval, and retry state into the Platform API as the single customer-visible source of truth. Persist before enqueueing; recover stale jobs after restart.
- Customer workspace: preview (desktop and mobile), request changes, approve draft. Status vocabulary: queued, generating, needs review, approved. No "deployed" state is reachable while the flag is off.

Acceptance:
- Fresh business to website draft to preview to approve, with all checks recorded.
- Kill-and-restart worker test: no lost or duplicated jobs.
- With the deployment flag off, no request path can publish a site (tested).

### Milestone 7: Run Engine as coordinator

**Goal:** one durable pipeline from intake to approved drafts, visible to the customer.

Work:
- Wire the Run Engine through `Business.id` (not the `Project` tables). Define a minimal run template: intake complete, brand generated, review, brand approved, website draft generated, customer draft approval.
- Each step persists state before acting; steps pause at approvals; runs survive restarts (the engine already uses PostgreSQL advisory locks and recovery; verify it).
- Expose progress to the workspace through the existing SSE path. Show a single timeline, not competing statuses from different services.
- Enforce permissions and budget limits. Any external action type must remain unimplemented or hard-blocked. Anything beyond drafts requires per-action approval and is out of scope.
- Add cost tracking per run (model, image, storage) in logs or a table.

Acceptance:
- One run drives the full pipeline from intake to approved website draft with pauses at each approval (recorded).
- Pause, resume, cancel, and worker-restart behavior tested.
- No code path performs an external action without an approval record.

### Milestone 8: End-to-end verification and pilot readiness

**Goal:** prove the journey and make it safe to invite five real businesses.

Work:
- Write a scripted end-to-end test with stubbed providers (CI) and run one full journey against real providers in staging or local, recording the command, environment, commit SHA, and result. Cover: marketing idea to sign-in to the same idea in Abija; refresh and resume; intake; brand; review; delivery; website draft preview; payment; provider failure and retry; duplicate requests; owner isolation; mobile and keyboard paths.
- Rate limiting (about 60 requests per minute per user, 10 chat messages per minute); alerting on 5xx and job-failure spikes; confirm backups and a restore test.
- Legal and policy pages: Terms of Service, Privacy Policy, AI disclosure, refund policy, asset ownership, and data retention and deletion. **Write drafts clearly marked "draft for founder and legal review"; they are not legal advice.** Add an account-deletion request path and NDPR-style consent collection.
- Performance and responsive checks: marketing site on a throttled mobile connection, customer flows at 375px width.
- Update `docs/MVP_REQUIREMENTS.md` statuses to match the evidence, and list what remains.

Acceptance:
- A recorded green end-to-end run, plus a documented real-provider run.
- Open P0 items in `MVP_REQUIREMENTS.md` are either closed with evidence or explicitly deferred by the founder.
- A short "pilot checklist" the founder can follow to onboard the first 5 customers.

---

## 5. Engineering standards

- **Python:** type hints, `ruff`, `pyright`; Pydantic validation on every endpoint; async SQLAlchemy with bounded pools; Alembic migrations that are reversible and tested.
- **TypeScript:** strict mode; use the typed `packages/api-client` and shared `packages/types`; no direct `fetch` scattered in components.
- **Jobs:** persist state before enqueueing, make handlers idempotent, bound retries, record attempt and error metadata, and recover stale jobs on startup.
- **Security:** ownership checks on every customer route (write a test for each new route), role checks on admin routes, CORS limited to known origins, signed and expiring download links, escape or sanitize all rendered customer and model content.
- **AI:** keep the provider-agnostic layer; log provider, model, tokens, latency, and cost per call; validate model output with schemas; bounded retries; never silently switch providers (each fallback must be explicit in config).
- **Observability:** structured logs with request IDs across API, worker, and agents; `/health` and readiness on every service.
- **UX:** mobile-first, readable contrast (4.5:1 for body text), loading and error states, no stack traces or raw codes shown to users, reduced-motion respected.

---

## 6. Commands reference

- Frontend (from `platform-web`): `corepack enable`, `pnpm install`, `pnpm dev`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` (Node 20.9 or newer, pnpm 9.15.9).
- Full local stack (from `platform-web`): `make up`, `make status`, `make doctor`, `make down`. Migrations run as a one-shot `migrate` service.
- API (from `platform-web/api`, Python 3.12 venv): `python -m pytest`, `ruff check .`, `pyright`. API docs at `http://localhost:8000/docs`.
- Agents and Run Engine: run `pytest` from each service directory; `make test` and `make lint` at `platform-web` cover all four Python projects.
- Concurrency check for chat resume: `python scripts/test_concurrent_chat_resume.py` (from `platform-web/api`, with PostgreSQL running).

---

## 7. Open founder decisions (ask; do not silently choose)

1. First customer group and geography (for example, Instagram and WhatsApp product sellers, service businesses, or idea-stage founders).
2. Pricing model and package contents (one-off packages, credits, subscription, human-review add-on), and Naira price points.
3. Human review: scope, turnaround time, and who the accountable reviewer is.
4. Which outputs require payment or approval before download.
5. Hosting for the pilot (local plus tunnel, Vercel and managed services, or AWS ECS later).
6. **Decided:** NVIDIA NIM is the MVP LLM provider, using model-specific routes. The provider-agnostic abstraction may support alternatives, but no silent provider switch is allowed.
7. Product name and public claims. The founder is considering a rebrand, so keep user-facing names, domains, and copy in config or a single content file so a rename is cheap.
8. Final legal text for terms, privacy, refunds, and IP.

---

## 8. First message to send back after reading this

Reply with: (a) confirmation you have read this file, `docs/PROJECT_EXECUTION.md`, `docs/PROJECT_BLUEPRINT.md`, `docs/MVP_REQUIREMENTS.md`, and the three gap analyses; (b) any contradictions you noticed between them and the code; and (c) your plan for Milestone 0. Then begin Milestone 0 and stop at its report.
