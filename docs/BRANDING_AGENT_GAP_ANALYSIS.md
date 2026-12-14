# Branding Agent: Current State, Gaps, and Required Fixes

**Reviewed:** 6 December 2026  
**Scope:** `platform-web/services/branding-agent` and its current Platform API integration  
**Review type:** Static code and contract review. No tests were run. Existing uncommitted provider-routing edits were inspected and left untouched.

## Executive assessment

The Branding Agent has useful foundations: authenticated service endpoints, versioned brief-intake and strategy-package contracts, provenance tracking, bounded strategy retries, provider abstractions, and a logo/PDF/ZIP rendering path. It is not yet an end-to-end brand-package service. Generation remains split across legacy endpoints, validation is incomplete and sometimes rejects valid outputs, asset delivery has an untrusted-URL boundary, and the Platform API does not yet consume the newer intake and strategy-package contracts.

The most important immediate fixes are:

1. Make intake status reflect *required* clarifications only.
2. Enforce fact-safe strategy and copy generation, including explicit permission for naming.
3. Validate model output schemas before quality checks and align accessibility thresholds with actual usage.
4. Remove arbitrary remote-URL fetching from asset and logo validation paths.
5. Make provider configuration, readiness, and generation failures explicit and observable.
6. Define and integrate one versioned, persisted brand-package workflow across Branding Agent and Platform API.

The current product direction calls for a customer to describe their business once, review brand outputs, and receive approved launch assets. Foundable publicly describes an integrated experience spanning brand identity, websites, email, payments, marketing and owner approval. The Branding Agent is only one capability within that larger journey; it should produce dependable, versioned brand outputs while the Platform API/Run Engine owns customer state, approvals, jobs, billing, and delivery. [Foundable product](https://foundable.com/) [Foundable overview](https://foundable.com/about?hl=en)

## What is implemented

- **Service boundary and auth:** `api/app.py` provides authenticated generation endpoints using `X-Agent-Key`; `/health` is public and `/v1/ping` checks service-key agreement.
- **Brief intake:** `application/intake.py` and `domain/brief.py` accept structured input, unstructured text, or conversation history; track evidence/source; mark inferences; require a confirmed core offering; and represent naming permission.
- **Strategy contract:** `application/strategy.py` makes up to three generation attempts and checks required fields, provided-name preservation, tagline length, voice attributes, positioning, story, pitch, target description, keywords, and alternate names. `domain/strategy_package.py` returns a versioned ready-for-review or blocked result.
- **Separate identity capabilities:** `workflows/ai_service.py` exposes strategy, logo, palette, font, copy, and validation operations.
- **Provider abstractions:** LLM and image generation use provider interfaces, with local stub, Ideogram, and DALL-E implementations. Current worktree edits add provider/model routing and LLM failover behavior; see “In-progress work” below.
- **Asset rendering:** `rendering/assets.py` can render one selected source logo into PNG/icon sizes, a palette JSON, a guidelines PDF, and a ZIP, then upload the outputs through the storage abstraction.
- **Limits are documented:** the README states that full package orchestration and uploaded-file parsing are not implemented.

## Findings and required fixes

### P0 — Intake blocks on optional questions

**Evidence:** `application/intake.py` returns `NEEDS_CLARIFICATION` whenever `questions` is non-empty, even if every question has `required_to_proceed=False`. `domain/brief.py` then requires READY responses to contain no questions at all. This contradicts the question schema’s explicit optional/required distinction and can stop strategy generation when only optional enrichment remains.

**Fix:** Separate blocking questions from optional suggestions in the response contract. Set status from missing critical facts and `required_to_proceed` questions only. Permit optional questions on a READY response (or return them in a separate non-blocking suggestions field). Keep `follow_up_questions` as a compatibility projection and update the shared JSON Schema and Platform API consumer together. When more than three questions compete for the limit, preserve every required blocker or return a deterministic overflow indicator; do not truncate blockers silently.

**Files:** `src/branding_agent/application/intake.py`, `src/branding_agent/domain/brief.py`, `contracts/schemas/v1/*` and the Platform API client/consumer.

### P0 — The new contracts are not connected to the Platform API workflow

**Evidence:** The Branding Agent exposes `/v1/intake/analyze` and `/v1/brand/strategy-package`, but the Platform API client currently uses the older `/v1/chat/extract`, `/v1/brand/strategy`, `/logos`, `/palette`, `/fonts`, `/copy`, and `/validate` calls. The new normalized brief with provenance and the bounded strategy-package result therefore do not yet govern the API’s existing brand flow. This leaves two competing paths with different validation guarantees.

**Fix:** Make the Platform API/Run Engine the sole workflow owner. Update its typed client to call intake analysis, persist the normalized brief and provenance, route blocking clarifications back into the customer conversation, and call strategy-package only after the brief is ready. Define the subsequent identity-generation/approval steps against the same brand version. Deprecate legacy endpoints only after all consumers move; publish the shared contract version and compatibility policy.

**Files:** Branding `src/branding_agent/api/app.py`, `domain/brief.py`, `domain/strategy_package.py`; Platform API Branding Agent client and brand workflow (see `docs/PLATFORM_API_GAP_ANALYSIS.md`).

### P0 — Unsupported claims can enter the brand story and generated copy

**Evidence:** `prompts/brand_strategy.j2` asks for a human narrative with “a human beginning” but does not prohibit invented founding history, awards, customer counts, guarantees, locations, or credentials. `prompts/copy_gen.j2` feeds strategy text into marketing output without a rule to distinguish confirmed facts from creative positioning. `validate_strategy()` checks shape and generic phrases, not whether factual claims are supported by the normalized brief. The project blueprint explicitly disallows implying unverified facts.

**Fix:** Pass confirmed facts and inferred assumptions as separate, structured prompt sections to every generation call. Instruct the model not to invent business history, outcomes, credentials, numbers, guarantees, customers, or operating details; permit clearly marked suggested positioning only. Add a source-aware claim check for story, elevator pitch, and all copy outputs. Return unsupported statements as validation issues requiring revision or customer confirmation. Avoid using the existing prompt’s “human beginning” requirement when no origin story was provided.

**Files:** `prompts/brand_strategy.j2`, `prompts/copy_gen.j2`, `application/strategy.py`, `workflows/ai_service.py`, `domain/ai_models.py`, and quality validation.

### P1 — Naming permission is permissive by default

**Evidence:** `IntakeRequest.allow_name_generation` defaults to `True`, so missing names are treated as permission to generate names unless each caller overrides the value. A defaulting API can create name suggestions the customer did not request.

**Fix:** Make permission explicit in the product flow. Prefer default `False` for API requests and require the Platform API to pass the customer’s recorded choice. If backward compatibility requires the current default temporarily, make the caller set it explicitly and record the consent decision in the persisted brief.

**Files:** `domain/brief.py`, Platform API request construction, and the customer intake UX.

### P1 — Intake precedence can ignore newer structured values

**Evidence:** In `application/intake.py`, `_tracked_list()` returns extracted conversation facts before structured values whenever any conversation fact exists for that field. Scalar fields likewise prefer an evidenced conversation extraction over the structured value. There is no timestamp or correction rule, so an older conversational answer can override a later edit in the structured brief.

**Fix:** Define precedence using an explicit source/version policy (for example: latest customer-confirmed correction wins; current structured form wins when it is the saved canonical value). Carry source timestamps or revision IDs, preserve both values when conflict needs resolution, and ask the customer instead of silently choosing when chronology is unavailable.

**Files:** `application/intake.py`, `domain/brief.py`, and the Platform API’s canonical brief persistence.

### P1 — Palette validation can crash on malformed model colors and retries use inconsistent thresholds

**Evidence:** `domain/ai_models.py` accepts arbitrary strings for palette colors. `quality/validation.py::_hex_to_linear()` assumes six valid hex digits and can raise on malformed output instead of producing a validation issue. `validate_palette()` permits accent contrast at 3.0 but `workflows/ai_service.py::derive_palette()` reports every score below 4.5 as a failure to fix, including accent and the unused `bg_on_neutral` score. The check does not encode which palette token is used for normal-size text, large text, or decoration.

**Fix:** Validate and normalize `#RRGGBB` (or an explicitly supported format) at the Pydantic boundary. Make malformed output a structured retry issue. Define contrast checks by semantic usage and WCAG criterion, include the secondary color, and only apply 3.0 where the intended large-text/non-text criterion permits it. Build retry feedback from the exact failing constraints rather than all scores below 4.5. Do not label the result “WCAG AA” without stating which roles were checked.

**Files:** `domain/ai_models.py`, `quality/validation.py`, `workflows/ai_service.py`, `prompts/palette.j2`.

### P1 — Font availability checks depend on live Google Fonts requests

**Evidence:** `quality/validation.py::verify_google_font()` performs an uncached external HEAD request per font and treats network failure as an invalid font. Two network checks run for every validation, so provider/network outages can block otherwise valid output and add latency.

**Fix:** Validate selected fonts against the curated local `FONT_PAIRS` registry, or use a cached registry with an explicit `unverified` result when the external check is unavailable. Reuse a shared HTTP client if external verification remains necessary. Do not turn transient network errors into a failed brand-quality result.

**Files:** `quality/validation.py`, `domain/fonts.py`, `workflows/ai_service.py`.

### P1 — Remote URL fetching creates an SSRF and unbounded-download boundary

**Evidence:** `rendering/assets.py::_download()` follows redirects and downloads arbitrary request-provided `logo_urls` into memory with no host allowlist, byte limit, or content-type check. `quality/validation.py` similarly downloads every submitted logo URL. Image providers also fetch temporary URLs returned by providers without a response size cap. Service-key authentication reduces exposure but does not make arbitrary outbound fetches safe.

**Fix:** Prefer storage object keys or provider-owned asset IDs instead of caller-supplied URLs. If URLs must remain, allow only approved HTTPS hosts, validate every redirect target, cap response bytes and image dimensions, check MIME and decoded format, and apply connect/read/total timeouts. Never fetch private, loopback, link-local, or metadata-service addresses. Keep logo download and image decoding in a bounded worker.

**Files:** `rendering/assets.py`, `quality/validation.py`, `providers/image_gen/ideogram.py`, `providers/image_gen/dalle.py`, and the render-assets request schema in `api/app.py`.

### P1 — Rendered package always selects the first logo and can be partially published

**Evidence:** `render_brand_assets()` selects the first non-empty item from `logo_urls`; the request has no selected-logo identifier. The customer/reviewer therefore cannot choose among the three generated concepts through this endpoint. Assets are uploaded one by one to their final version paths before the ZIP is complete. A later upload failure leaves a partial version without a manifest or completion state.

**Fix:** Add an explicit approved `selected_logo_asset_id` (or make selection a separate approval record) and render only that customer-approved concept. Render to a temporary/version staging prefix, upload all files, write a manifest with checksums and package schema version, then mark the version complete atomically in Platform-owned state. On failure, record a failed job and clean up or make incomplete objects inaccessible. Include all approved variants and their provenance in the manifest.

**Files:** `api/app.py::RenderAssetsRequest`, `rendering/assets.py::render_brand_assets`, Platform API asset/approval records and job workflow.

### P1 — Image-provider selection can silently choose an unavailable provider

**Evidence:** `providers/factory.py` selects DALL-E whenever `IMAGE_PROVIDER=dalle` **or** `IDEOGRAM_API_KEY` is absent. The production settings guard checks for at least one LLM key but does not ensure the selected image provider’s credential exists. A production instance with an Anthropic/NVIDIA LLM key and no Ideogram key can select DALL-E with no OpenAI image key; `RealAIService.generate_logos()` catches failures and returns an incomplete list.

**Fix:** Validate the exact `IMAGE_PROVIDER` value and its required credential at startup. Never silently switch provider. Either fail startup/readiness with a safe configuration error or expose a deliberate degraded capability state. Validate the active LLM routing order against configured provider keys/models, not merely the presence of any unrelated LLM key.

**Files:** `config.py`, `providers/factory.py`, `.env.example`, deployment configuration.

### P1 — Liveness is reported as health; no readiness or capability status

**Evidence:** `/health` always returns `status=ok`; `/v1/ping` proves only reachability and key agreement. Neither reports whether the selected LLM, image provider, or storage is configured. The README describes `/v1/ping` as an authenticated liveness probe, but callers have no readiness endpoint for safe routing or deployment checks.

**Fix:** Keep liveness lightweight. Add `/ready` with non-secret checks for active provider/model configuration and required storage. Report capabilities as ready/degraded without exposing keys. Do not require a paid model invocation for every probe; provide a separate optional dependency probe with caching if operationally needed.

**Files:** `api/app.py`, `config.py`, provider factory, deployment health-check configuration.

### P1 — Logo generation swallows provider failures and loses useful result metadata

**Evidence:** `RealAIService.generate_logos()` catches every exception, logs a warning, and returns only successful URLs. It drops the `ImageResult` provider, prompt, and cost fields. A partial result is indistinguishable from a successful package until later validation notices fewer than three URLs. Validation later downloads URLs again.

**Fix:** Return typed per-concept results with status, asset ID, provider, cost, and safe error category. Persist partial results as a generation job and make retry target only failed concepts. Separate transient provider failure from image-quality failure. Aggregate token/image cost against the Platform API’s job ID and brand version.

**Files:** `workflows/ai_service.py`, `providers/image_gen/base.py`, `domain/ai_models.py`, `api/app.py`, Platform API job/usage records.

### P1 — Copy generation is not included in the validation gate

**Evidence:** `api/app.py` exposes `/v1/brand/copy`, but `/v1/brand/validate` accepts only strategy, palette, fonts, and logo URLs. Copy lengths, factual claims, channel constraints, and brand-voice consistency are never validated before assets are rendered.

**Fix:** Add `BrandCopy` to a versioned package validation contract. Validate character/word limits, factual support, required CTA/brand name behavior, and consistency with approved strategy. Treat platform/channel limits as named, configurable policies rather than prompt-only instructions. Reject or flag unsupported claims before delivery.

**Files:** `domain/ai_models.py`, `api/app.py::ValidateRequest`, `quality/validation.py`, `prompts/copy_gen.j2`, and package orchestration.

### P2 — Generation endpoints have weak input bounds and generic failure semantics

**Evidence:** Several API request models accept unrestricted strings, dictionaries, and lists (`ChatRespondRequest`, `StrategyRequest`, `LogoRequest`, `ValidateRequest`, `RenderAssetsRequest`). Provider errors have no consistent service-level error schema; streaming can terminate after response headers with no structured completion/error event. The Platform API cannot reliably distinguish invalid input, provider outage, partial output, and validation failure.

**Fix:** Add field limits and strict typed request models for all endpoints; cap conversation and asset counts; validate `business_id`, `brand_id`, and version constraints. Define stable error codes and correlation/job IDs. For streaming, use an event protocol with explicit done/error events or keep it as conversational text and expose a separate operation status. Map provider timeouts/rate limits to documented 503/429 responses without leaking secrets.

**Files:** `api/app.py`, `domain/ai_models.py`, `logging.py`, provider adapters, Platform API client.

### P2 — There is no cohesive brand-package orchestration or persisted package state

**Evidence:** Strategy package is bounded, but logos, palette, fonts, copy, validation, and rendering remain independent calls. The Branding Agent has no durable generation job, version record, review state, revision loop, or package manifest. Local/S3 storage stores generated files but not canonical customer-visible state. The README explicitly calls full orchestration and the complete package contract incomplete.

**Fix:** Keep durable customer state in the Platform API/Run Engine. Define a versioned `BrandPackage` response that references the normalized brief, strategy, identity assets, copy, validation report, cost/usage metadata, approval state, and rendered deliverables. Orchestrate long-running operations as durable jobs owned by the Platform API/Run Engine; make each Branding Agent operation idempotent and resumable. Ensure each revision creates a new package version and approval applies to that exact version.

**Files:** `domain/strategy_package.py` and new package schema; `api/app.py`; `workflows/`; Platform API/Run Engine orchestration and persistence.

### P2 — Generation observability does not provide end-to-end cost or traceability

**Evidence:** LLM responses expose model/token/cost metrics, and image providers return a cost, but most calls do not persist or return those metrics. Logs lack a shared Platform job/request ID; image generation logs aggregate intended count/cost rather than verified actual results. The platform cannot reconcile spend with a business, package version, or retry.

**Fix:** Accept a correlation/job ID on internal requests and propagate it through logs and provider calls. Record actual provider/model, attempts, token counts, image count, known cost, and whether the estimate is approximate. Return usage metadata in an internal response and let the Platform API own customer balances/billing and the auditable usage ledger.

**Files:** `logging.py`, `workflows/ai_service.py`, `providers/litellm_router.py`, image providers, API schemas, Platform API usage ledger.

## In-progress work observed in the current worktree

The following edits are present and should be treated as active work, not re-done by this report:

- `config.py`, `.env.example`, and `README.md` change provider routing defaults and document NVIDIA NIM model lists.
- `providers/factory.py` and `deployments.py` support multiple ordered model deployments and distinct route names.
- `providers/litellm_router.py` adds fallback handling for model-not-found errors.
- Provider factory/router unit tests were modified to cover the routing changes.

Those edits do not yet close the image-provider credential gap, validation of the selected provider/model configuration, readiness reporting, or end-to-end cost/job correlation identified above. Confirm the final provider behavior against its tests as part of the active implementation work; this review did not run tests.

## Foundable comparison and product boundary

Foundable’s public product currently presents brand identity as one part of a broader owner-facing workflow: it says it creates logos, colors, and fonts used across its work; it also describes websites, email, payments, research, social content, and owner approval before external messages/posts go out. [Foundable homepage](https://foundable.com/) Its company page describes “proof before polish” and getting a first real customer as a product principle. [Foundable about page](https://foundable.com/about?hl=en)

For Cre8ive District, Branding Agent should make the brand layer dependable and reusable. The parity gap is not that this one microservice must implement websites, payments, or social publishing. The gap is that the broader platform needs a coherent shared brand package and versioned handoff so its website and future Run capabilities can use the same approved identity. Keep billing, customer ownership, approvals, job state, and external actions in the Platform API/Run Engine as the project blueprint specifies.

## Recommended implementation order

1. Fix optional-versus-required intake status, add malformed-palette handling, and align palette constraints.
2. Add explicit naming consent and source-grounded story/copy validation.
3. Replace arbitrary URL inputs with stored asset identifiers and harden any remaining remote fetches.
4. Make provider selection/readiness truthful; expose per-concept failures and usage metadata.
5. Integrate the new intake/strategy contracts in Platform API and remove duplicate legacy workflow usage.
6. Define the complete versioned package and durable orchestration/approval handoff; make asset rendering selected-logo-aware and completion-atomic.

The API integration and persistence steps depend on the Platform API agent’s active changes. Coordinate against its final contract before changing shared schemas or endpoint behavior.
