# Platform API gap analysis

**Scope:** `platform-web/api/` and the API-facing integration points in `platform-web/services/` and `platform-web/packages/api-client/`.

**Comparison:** Public Foundable product descriptions as available on 6 December 2026. This compares visible product capability, not Foundable's internal architecture.

**Review method:** Static source review. Tests and live provider integrations were not run. The repository had existing uncommitted changes when this review began; those changes were left untouched. The current working-tree guard in `api/app/routers/projects.py` that rejects a second approval decision is included in this assessment.

## Executive assessment

The Platform API has working foundations for accounts, business workspaces, guided chat, brand generation, Paystack payments, internal review, asset delivery, website deployment, and a facade to the Run Engine. The primary product path is partly connected, but it does not yet consistently deliver the intended customer promise: a business owner describes their business, reviews the generated brand and website, approves publication, and receives a reliable live result.

The largest problem is not a missing framework or service. It is the split between:

1. The operational `Business` flow used by chat, billing, brands, websites, and background jobs.
2. The newer `Project`/`BrandKit`/`SiteBuild`/`AgentRun` flow, which is transitional and has records and routes that do not yet invoke the generators or the Run Engine.

The product blueprint already chooses `Business.id` as the canonical workspace identity during the foundation phase. The API should follow that decision: build one customer-facing state view over `Business` and related records, and do not make the copied `Project` fields a second source of truth.

There are also concrete behavior defects to resolve before treating the backend as reliable: credit grants can be lost after a successful payment, refunds do not reverse credits, the agent context reports platform purchases as the customer's business revenue, long chats stop including recent messages in AI context, and the “ready to generate” path can deploy a site before the customer has reviewed or approved it.

## What is already implemented

| Capability | Evidence in code | Assessment |
|---|---|---|
| User identity and business ownership | `app/auth.py`, `app/ownership.py`, business/chat/billing/asset routes | Useful foundation. Most customer endpoints authenticate and scope requests to the business owner. |
| Workspace and chat | `routers/businesses.py`, `routers/chat.py`, `services/chat.py`, `services/workspace.py` | Persistent messages, WebSocket replies, context extraction, workspace state, and resumable chat exist. Some history and readiness behaviors need fixes below. |
| Brand generation | `services/brand_gen.py`, `llm/remote.py`, `routers/brands.py` | Calls the Branding Agent, stores strategy/logos/colors/fonts/copy, and opens internal review. Generation can also be queued by the worker. |
| Payments and credit ledger | `routers/billing.py`, `services/billing.py`, `services/credits.py`, `services/paystack.py` | Paystack initialize/verify/webhook, orders, credit balance, ledger, and deduction endpoints exist. Entitlement/recovery consistency is incomplete. |
| Human review and asset delivery | `routers/reviews.py`, `services/reviews.py`, `services/assets.py`, `services/delivery.py`, `worker.py` | Internal review, rendering, signed downloads, and email delivery are present for the legacy brand flow. |
| Website generation | `routers/websites.py`, `services/website_gen.py`, `services/jobs.py`, `worker.py` | Queueing, status, retries, recovery, Website Agent call, and deployment persistence exist. The current customer path combines generation with live deployment. |
| Run Engine facade | `routers/agent_runs.py` | Authenticated start/status/event/approval calls to the separate Run Engine exist. The parallel Project run API does not use this facade. |
| Operational endpoints | `routers/health.py`, `main.py` | Dependency health checks and request IDs exist. They do not replace production alerting, queue monitoring, or workflow verification. |

## Confirmed defects and behavior risks

### P0 — A ready chat can publish a site without a customer approval step

**Files:** `api/app/services/chat.py` around lines 356–370; `api/app/worker.py` around lines 87–107; `api/app/services/website_gen.py` around lines 142–223; `api/app/routers/websites.py` around lines 35–47.

When the extracted chat context sets `ready_to_generate`, `process_message` queues website generation. The worker creates a brand if none exists and then calls `generate_and_deploy_for_business`. That method invokes the Website Agent's `generate-and-deploy` endpoint and persists the live URL. This path does not wait for the customer's review of the brand or a customer approval of the website. The public website-generation endpoint also has no explicit billing/entitlement check.

This conflicts with the product blueprint's sequence: generate, review/request changes, then deploy, and with its rule that public actions need explicit authorization.

**Necessary fix:** Split website work into `generate preview` and `publish` operations. Persist a durable preview-ready state, show the preview and quality results to the owner, create a scoped approval record, and only enqueue deployment after approval. Put entitlement checks in the service/job boundary as well as the route so chat or worker paths cannot bypass them. Treat “brief is ready” and “customer approved publication” as separate states.

**Acceptance:** A ready chat may create a draft/preview, but no public URL or deployment is created until a recorded owner approval; an unpaid or unauthorized request follows the chosen entitlement policy consistently.

### P0 — A credit grant can be permanently lost after payment succeeds

**Files:** `api/app/services/billing.py` around lines 94–129; `api/app/services/credits.py` around lines 25–68.

`apply_charge_success` marks and commits an order as paid before granting its credits. Credit granting is in a later transaction and exceptions are caught and logged. A repeated Paystack success event returns early because the order is already paid, so it does not retry the failed grant. The customer can therefore pay successfully and never receive the purchased credits.

**Necessary fix:** Make payment fulfillment idempotent and recoverable. In one database transaction, record the verified payment, create a unique credit-ledger grant keyed by the order, and record an outbox/job event for follow-up generation. If the chosen storage/queue architecture cannot commit a queue message atomically, persist an outbox row and have a worker retry it. Do not acknowledge a fulfillment failure as complete; add reconciliation for paid orders whose entitlements or jobs are missing.

### P0 — Agent “revenue” is derived from Cre8ive District purchases

**Files:** `api/app/main.py` around lines 194–219; `api/app/models/order.py`; `api/app/services/billing.py`.

The internal `agent-context` endpoint calculates `total_orders` and `total_revenue` from `Order`. In this codebase, `Order` is the Paystack purchase of Cre8ive District packages or credit packs. It is not the workspace owner's sales ledger. The Run Engine can receive this response as business context and treat platform purchases as the customer's business revenue.

**Necessary fix:** Rename these values to an explicitly platform-scoped concept or remove them from the agent context. Add a separate, consented source for owner sales and customer activity (for example, an owner-entered record or a connected commerce integration). Until that exists, return `null`/“not connected” rather than misleading zeroes or platform order totals. Keep “known competitors” empty only if the agent is told it is unavailable; do not present it as researched context.

### P1 — Refunds change order status but do not reverse credits

**Files:** `api/app/routers/billing.py` around lines 250–261; `api/app/services/credits.py`.

The refund webhook marks the order `refunded`, but does not create a reversing ledger entry or adjust credits already granted. A customer can retain credits from a refunded top-up. The policy for refunds after credits have been spent is also undefined.

**Necessary fix:** Define the credit/refund policy, then apply it through an idempotent ledger transaction keyed to the refund/order. Handle insufficient remaining balance explicitly (for example, debt/negative balance, refund hold, or operator review). Persist Paystack refund identifiers so repeated events cannot reverse credits more than once.

### P1 — Payment type, plan state, and generation trigger are conflated

**Files:** `api/app/services/billing.py` around lines 104–129; `api/app/services/paystack.py`; `api/app/routers/brands.py` around lines 31–49; `api/app/models/business.py`.

Every successful order currently attempts to enqueue brand generation, including credit-pack and designer-review plans. Every paid order also promotes a free business to `starter`, regardless of which product was bought. Separately, `/api/brands/generate` requires an order whose status is exactly `paid`; after successful delivery the order becomes `fulfilled`, so a later brand regeneration can be rejected even though payment was made. Credit-pack purchases can satisfy the “paid order” check even though they may not grant a brand package.

**Necessary fix:** Represent order product, payment state, and entitlements separately. Define a server-side entitlement map per SKU. Only enqueue the work included in the purchased product. Authorize regeneration from remaining entitlement/credit rules, not from a transient `status == paid` check. Do not change the workspace plan for one-off package or credit purchases unless that is explicitly the product rule. Verify Paystack's returned amount and currency against the stored order before fulfillment.

### P1 — Long conversations send the oldest messages instead of the latest context

**File:** `api/app/services/chat.py` around lines 19–20 and 244–250.

`process_message` requests page 1 from `list_messages`, which orders ascending and returns the oldest 50 messages. Once a conversation exceeds 50 messages, the model receives old context and misses recent user answers. The just-added user message may not even be in that first page, while it is also separately passed as `new_message`.

**Necessary fix:** Fetch the newest `MAX_HISTORY` messages by descending timestamp and reverse that result before building the chronological prompt. Add a test with more than 50 messages verifying the latest turns, not the first turns, reach the AI provider.

### P1 — Brand quality failures are logged but still presented for review

**File:** `api/app/services/brand_gen.py` around lines 47–82; `api/app/models/brand.py`; `api/app/schemas/brand.py`.

The AI returns a `ValidationResult`, but when it fails the service only logs a warning. It still stores the brand as `draft`, creates a normal pending review, and does not persist the validation report on the brand. Downstream website generation selects the latest brand regardless of approval or validation state.

**Necessary fix:** Persist validation results and distinguish `generating`, `failed`, and `ready_for_review`. Do not allow an invalid package to be treated as ready or fed into publication without an explicit reviewer override. Add bounded regeneration or a clear recoverable failure state. The customer/reviewer response should show the validation outcome.

### P1 — Paid brand generation is not a durable, idempotent job lifecycle

**Files:** `api/app/services/jobs.py` around lines 11–46; `api/app/services/billing.py` around lines 124–129; `api/app/worker.py` around lines 58–68 and 154–194; `api/app/services/brand_gen.py`.

Website jobs have a database status, token, deterministic queue ID, retry metadata, and recovery loop. Brand-generation and asset-render jobs only attempt a Redis enqueue and return a boolean. The paid-order handler ignores that boolean. There is no brand-job recovery loop or customer-visible generation-job state. A lost queue can strand paid work. Repeated direct brand generation creates a new version rather than returning/recovering the existing job.

There are also two entry paths for brand generation: payment queues it in the worker, while `POST /api/brands/generate` calls the full AI sequence inside the request. These paths can race, produce duplicate versions, or make a customer request wait on several model/image calls.

**Necessary fix:** Give brand generation and asset rendering durable job records or a shared workflow/outbox model with idempotency keys, attempt state, errors, and recovery. Tie a paid package to one generation job/version. Expose status/retry to the customer and operator. Reconcile paid orders against expected work. Make the API endpoint enqueue or return the existing job rather than performing long generation inline.

### P1 — User review, admin review, and Project approval are separate systems

**Files:** `api/app/models/review.py`, `api/app/services/reviews.py`, `api/app/models/project_review.py`, `api/app/models/project.py`, `api/app/routers/projects.py`.

The legacy `Review` flow is an internal admin/designer workflow for brand production and delivery. `ProjectReview` is a separate customer-facing deliverable review. `ApprovalItem` is a third queue intended for consequential agent actions. They do not form one lifecycle or share execution outcomes. This makes it possible for API states to disagree about whether an item is pending, approved, delivered, or published.

**Necessary fix:** Define separate, explicit meanings for (a) creative human review, (b) owner approval, and (c) approval of an external action. Link each to a stable deliverable/run ID and use one transition service per lifecycle. Record actor, decision, timestamp, scope, idempotency key, execution status, and outcome. Do not use one “approved” status to imply all three.

## Transitional Project API: incomplete and disconnected routes

The `projects` router states that it is transitional and requires `X-Project-API: 1` (`api/app/routers/projects.py`, lines 1–75). This matches the repository's architecture decision: `Business.id` remains canonical and the Project schema is scaffolding until a safe migration is chosen.

| File/route | Current behavior | Necessary fix |
|---|---|---|
| `routers/projects.py` — `POST /{project_id}/site-builds` | Creates a `SiteBuild` row in `queued`; it does not call the Website Agent or enqueue a job. | Either remove/disable this route until connected, or enqueue the real preview-generation workflow and persist job outcome. Validate that any `brand_kit_id` belongs to this same project. |
| `routers/projects.py` — brand kits | Lists and patches kits, but no Platform API path creates a `BrandKit` or calls the Branding Agent. Search of `api/app` found no `BrandKit(...)` creator. The owner patch schema also permits direct status changes. | Route generation through the real brand workflow and persist a versioned kit. Keep lifecycle status server-controlled; allow customer edits only to editable fields and create a new version for revisions. |
| `routers/projects.py` — approvals | Lists and records decisions. No `ApprovalItem(...)` producer was found in `api/app`; the separate Run Engine uses its own run/task/event records. Decision writes `decision` but leaves legacy `status` as `pending`, and does not enqueue/record execution. The current working-tree check prevents a second decision but does not resolve the state mismatch. | Connect the producer to the same approval record, synchronize or remove the legacy `status` field, and dispatch approved actions idempotently. Keep execution status distinct from decision status. |
| `routers/projects.py` — runs | `POST /{project_id}/runs` only inserts a Project `AgentRun`. It does not call `/api/agent/runs` or the Run Engine. | Use the Run Engine as the run/task/event authority, as the blueprint requires. Make Project/workspace responses projections over that run ID, or remove this DB-only start route. |
| `routers/projects.py` — project review | Approving a site review sets `build_status = publishing`; it does not deploy. Revision marks a build `queued` but does not enqueue rebuild work. | Have transitions call the corresponding build/publish job, and only report `published` after the provider confirms success. |
| `services/project_bridge.py` | Copies mutable Business profile, plan, credits, status, and preferences into Project. `get_or_create` returns an existing Project without refreshing it; `sync_project_from_business` exists but has no call site in `api/app`. | Follow the canonical Business decision. Avoid duplicate mutable profile/plan/credit fields; expose a ProjectState projection. If compatibility requires the Project row temporarily, make synchronization explicit and transactional and do not treat snapshots as authoritative. |
| `services/chat.py` around lines 333–344 | Project creation is attempted when Business becomes ready; errors are caught and swallowed so chat continues. | Since Business is canonical, chat should not fail because a projection cannot be built. Make the projection repairable/reconcilable and surface its health if a UI action depends on it. |
| `services/workspace.py` | Builds one response from legacy Brand/Website/Conversation records plus Project BrandKit/SiteBuild/Run/Approval records. | Keep a single documented source for each field; stop returning competing “latest brand” and “latest brand kit” states as if interchangeable. |

**Migration rule:** Do not simply flip the Project routes open or make Project authoritative. The existing decision in `docs/PROJECT_BLUEPRINT.md` says to preserve `Business.id` and its ownership, orders, credits, brands, websites, conversations, and deployment history. Use `Business` as identity and a composed API view until a compatibility-safe schema migration is explicitly planned.

## Other incomplete API/product capabilities

### Structured intake and strategy package are not on the Platform API path

The Branding Agent has `/v1/intake/analyze` and `/v1/brand/strategy-package`, but the Platform API's `AIService` contract/client exposes chat context extraction and the older separate strategy/logo/palette/font/copy methods. `brand_gen.py` uses that older sequence. The newer normalized brief, fact provenance, clarification status, and package validation are therefore not driving the customer workflow.

**Files:** `api/app/llm/base.py`, `api/app/llm/remote.py`, `api/app/schemas/ai.py`, `api/app/services/chat.py`, `api/app/services/brand_gen.py`; Branding Agent counterpart: `services/branding-agent/src/branding_agent/api/app.py`.

**Fix:** Add typed Platform API contracts and make intake analysis the boundary between chat and generation. Persist confirmed facts, inferred assumptions, required questions, and readiness; feed the same normalized brief into brand and website jobs. Do not duplicate brief logic in chat prompts and generation services.

### No customer-side revision loop for core deliverables

The customer can read the legacy brand and website status. Internal reviewers can request brand revisions, but there is no complete owner API flow to edit a generated package, request targeted logo/color/copy revisions, compare versions, approve a website preview, and republish. The Project patch routes mutate fields but do not run generation or preserve an edit history.

**Files:** `routers/brands.py`, `routers/websites.py`, `routers/projects.py`, `models/brand.py`, `models/website.py`, `models/project.py`.

**Fix:** Add versioned customer revision requests, editable preview state, explicit approval, and a publish transition. Preserve the last approved/live version while a new version is generated. Provide download and status history per version.

### Business deletion, retention, and rate controls are missing from the customer API

There is no owner-facing business/data deletion route, no visible retention/deletion workflow for conversations and generated content, and no API/chat rate limiting in the Platform API middleware. These are required before broad public use, especially with customer briefs and third-party AI providers.

**Files:** `api/app/main.py`, `api/app/routers/businesses.py`, `api/app/routers/chat.py`, `api/app/models/` and migrations.

**Fix:** Define deletion and retention semantics first, then implement an authenticated deletion request that handles dependent data, provider/storage assets, and audit requirements. Add per-user/IP limits for API and chat, with stricter limits on expensive generation routes and clear 429 responses.

### Customer-owned sales and business integrations are not implemented

The API has Paystack payment for Cre8ive District's packages and credit packs. It does not have an owner's product catalog, storefront checkout, order/payment webhook, or connected customer-sales data. `Order` is not the business owner's commerce record. There are also no API integrations for the owner's email, social publishing, customer outreach, Google Business, or general CRM/work apps. WhatsApp credentials in `Settings` are marked future and there is no WhatsApp workflow.

**Files:** `api/app/models/order.py`, `services/paystack.py`, `routers/billing.py`, `api/app/config.py`, `routers/agent_runs.py`, `main.py`.

**Fix:** Treat these as later product capabilities, not as implied by the existing billing or Run Engine. For each integration, define owner authorization, connected-account tokens, scopes, consent/revocation, rate limits, audit records, and approval behavior before adding execution endpoints. Keep the first release centered on brand-to-website unless user research promotes commerce/growth into launch scope.

### Model fallback can look like successful AI operation in development

`get_ai_service` returns `FallbackAIService` when the Branding Agent URL/key is missing. That service can produce friendly chat text, but creative operations raise `NotImplementedError`. This is appropriate as a local stub only if the API clearly reports stub/degraded mode; otherwise chat appears connected until the user requests generation.

**Files:** `api/app/llm/factory.py`, `api/app/main.py`, `api/app/routers/health.py`.

**Fix:** Expose configured/stub/degraded state in readiness and make generation errors actionable. Never present the fallback response as an AI-generated answer or a successful brief analysis.

## Gap against Foundable's public product

Foundable currently presents Ted as a product that connects idea intake and brand creation to websites/apps/stores, payment setup, outreach, social content/publishing, research, integrations, and ongoing work with owner approval. Its About page specifically describes website publishing, logo and business email creation, writing to stores/customers, social drafts, and Stripe payment setup. [Foundable homepage](https://foundable.com/) · [Foundable About](https://foundable.com/about?hl=en)

| Foundable public capability | Platform API today | Gap / recommendation |
|---|---|---|
| Chat-led business setup | Abija chat persists conversations and extracts business fields. | Connect the structured intake/clarification package to generation; fix recent-history handling. |
| Brand identity | Brand strategy, logo URLs, palette, fonts, copy, and PDF/ZIP asset pipeline exist. | Persist validation; connect owner revisions/approval and version history. |
| Website build and publishing | Template-based site generation and Vercel deployment exist. | Separate preview from publication; require approval; add editable/versioned builds. |
| Owner payments | Paystack is used for payments to Cre8ive District. | No customer-owned checkout, catalog, or order flow. This is a distinct product capability. |
| Customer acquisition and outreach | Run Engine facade exists; standard capabilities are not connected to real external systems. | No sourced research workflow or actual outreach channel integration in the Platform API. Start with draft + approval only after the build flow is reliable. |
| Social creation and publishing | Some chat/Run Engine concepts exist; no connected social account/publishing API. | Deferred by `PROJECT_BLUEPRINT.md`; do not promise autonomous publishing until provider auth, approval, audit, and rollback exist. |
| Email, phone, and app integrations | Resend sends product emails; NextAuth OAuth accounts are for sign-in, not workspace integrations. | No owner mailbox, business phone, CRM, Sheets, or calendar connection. Build only against validated customer needs. |
| Ongoing performance feedback | Workspace state has a website URL and internal paid-order stats. | No trustworthy owner-side visits, leads, sales, or outcomes; replace the current order-derived revenue context before giving growth recommendations. |
| Autonomous actions and approvals | Legacy run facade exists; Project approval/run records are disconnected; current Run Engine capability implementations are not production integrations. | Do not expose “runs on its own” behavior until execution is real, scoped, idempotent, and recoverable. |

This is a meaningful capability gap, but it does **not** mean every Foundable feature belongs in the next release. `docs/PROJECT_BLUEPRINT.md` explicitly defers WhatsApp, social publishing, self-serve domains, broad integrations, and autonomous spending/outreach until the core journey and customer value are validated. The immediate competitive target should be a reliable, reviewable brand-to-website launch for the chosen Nigerian/African customer segment.

## Recommended fix sequence

### Phase 1 — protect correctness and customer control

1. Change chat readiness so it queues brand/website drafts only; remove implicit deployment from the chat path.
2. Implement preview-ready and owner approval before deployment; preserve existing live version during regeneration.
3. Make payment fulfillment atomic/idempotent and recoverable; implement refund ledger reversals and map each SKU to its actual entitlement.
4. Correct the Run Engine business context so platform orders are never presented as the owner's sales.
5. Fix newest-message selection in chat and persist brand validation outcomes.

### Phase 2 — make one canonical API lifecycle

1. Keep `Business.id` canonical per `PROJECT_BLUEPRINT.md`.
2. Make workspace state a projection over Business, versioned brands, website jobs, owner reviews/approvals, credits, and Run Engine IDs.
3. Disable or remove Project endpoints that only create records; connect remaining endpoints to the real services before any broader frontend adoption.
4. Keep Run Engine as the only run/task/event authority; ensure every approval ID maps to a real action and execution result.
5. Add durable job/outbox state and customer-visible status for brand generation and rendering as well as websites.

### Phase 3 — close launch operations and then expand

1. Add API/chat rate limits, customer deletion/retention flows, and queue/provider alerts.
2. Verify the full payment-to-delivery path with sandbox Paystack and provider stubs, including duplicate webhooks, queue outage, worker restart, refund, AI failure, and failed deployment.
3. Only then add owner commerce, domain management, connected email/social accounts, lead/outreach workflows, and business telemetry—each with consent, scope, approval, idempotency, and recovery.

## Definition of “Platform API MVP complete”

- `Business.id` remains stable across sign-in, chat, billing, generation, review, website, and downloads.
- A normalized brief clearly separates user-confirmed facts from assumptions and asks for missing critical information.
- A paid or otherwise entitled request creates one durable generation job and one versioned brand package.
- Invalid generation is not marked ready; the customer can see progress, failure, and retry state.
- The owner can inspect/edit/request revisions to a draft and explicitly approve publication.
- Website preview and deployment are separate states; live status is recorded only after provider success.
- Payment fulfillment and refund effects are idempotent and reconcile to the credit ledger.
- Agent context contains only real owner/business metrics or clearly marks them unavailable.
- No Project route that appears operational is only mutating status or inserting an unprocessed row.
- API tests cover these transitions and failure modes, and a staging end-to-end run records evidence before release.

## Source and decision references

- Product scope, canonical Business identity, deferred features, and service ownership: `docs/PROJECT_BLUEPRINT.md`.
- Current implementation snapshot and known verification gaps: `docs/PROJECT_EXECUTION.md`.
- Functional/security requirements, including rate limits and refund handling: `docs/MVP_REQUIREMENTS.md`.
- Platform API entry point: `platform-web/api/app/main.py`.
- API business, payment, generation, and review routes: `platform-web/api/app/routers/`.
- Customer-facing API state and models: `platform-web/api/app/models/`, `schemas/`, and `services/workspace.py`.
- Official Foundable product descriptions: [homepage](https://foundable.com/) and [About page](https://foundable.com/about?hl=en).
