# Website Generation: Current State, Gaps, and Required Fixes

**Reviewed:** 6 December 2026  
**Scope:** Website Agent, Platform API website workflow, and frontend API client  
**Review type:** Static code and contract review. No tests were run. Existing uncommitted work was inspected and left untouched.

## Executive assessment

The project has a useful static website pipeline: business and brand input becomes a typed `SiteSpec`, Jinja templates render a small multi-page site, a structural checker reviews the files, and a Vercel adapter can publish them. The Platform API also has a saved website record, queued jobs, retries, and recovery logic.

The present workflow is not yet a safe, reviewable website-launch journey. The Platform API queues a path that calls `generate-and-deploy` directly; it does not persist a customer-approved preview before publication. Website quality results are reported but do not gate deployment. Generated content is only lightly validated, default contact values can fabricate business details, and raw logo SVG is inserted into HTML as trusted markup. State and idempotency are also split between the Platform API and Website Agent.

The most important fixes are:

1. Separate draft generation/preview from publish and enforce approval plus entitlement checks in the Platform API.
2. Make a failed quality report block publish, then replace the current heuristic score with real, auditable checks.
3. Remove invented contact data and improve source-grounding for all generated page copy.
4. Treat SVG and all customer-supplied content as untrusted; validate/encode before rendering.
5. Consolidate website job, preview, version, deployment, approval, and retry state in the Platform API.
6. Make deployment idempotent and validate subdomain/domain ownership before provisioning.

Foundable’s public product describes websites as part of a broader business workflow that also includes branding, online stores/payments, email, marketing, and owner approval before public actions. [Foundable product](https://foundable.com/) Its stated build approach emphasizes seeing work in progress and getting a first real customer before polishing indefinitely. [Foundable overview](https://foundable.com/about?hl=en) Cre8ive District’s Website Agent should own rendering and deployment mechanics; the Platform API/Run Engine should own customer-visible state, entitlements, previews, approvals, and release decisions.

## What is implemented

- `domain/spec.py` defines business, brand, page, section, quality, deployment, and request/response models.
- `application/generator.py` selects a theme, generates copy through an NVIDIA NIM-compatible client, assembles four fixed pages, and falls back to provided business details for missing generated fields.
- `rendering/assembler.py` renders HTML pages and CSS, includes a supplied logo, and emits `robots.txt` and `sitemap.xml`.
- `quality/checker.py` checks HTML presence, a few tags, WhatsApp links, internal links, and a brand CSS token.
- `providers/vercel.py` has mock and live deployment adapters. The live adapter waits for Vercel READY before returning a production URL.
- `persistence/repository.py` can persist site specs, rendered files, quality data, and deployment state in a Website Agent-owned `site_jobs` table.
- The Platform API has a `Website` record, an authenticated user router, a Redis/ARQ job enqueue path, retries, and stale-job recovery. The current worktree also includes a fulfillment/preview outbox migration and frontend workspace changes; these are active changes and were not altered.
- The Website Agent now has an active uncommitted provider change from OpenRouter to NVIDIA NIM with ordered model fallback. See “In-progress work.”

## Findings and required fixes

### P0 — Website generation publishes before the customer reviews a preview

**Evidence:** `api/app/services/website_gen.py::generate_and_deploy_for_business()` calls Website Agent `/v1/websites/generate-and-deploy`. `api/app/worker.py::generate_website_job()` uses that function for the queued customer request. In `services/website-agent/src/website_agent/api/app.py`, that endpoint calls `generate_website()` and then immediately calls `deployer.deploy()`. The standalone `/v1/websites/generate` and preview endpoints exist, but the Platform API workflow does not use them as a review gate. `Website.approved_at` and `approval_id` exist but are not checked by this path.

**Fix:** Make generation create a draft version only. Persist its `site_id`, preview URL, pages, quality report, and version in the Platform API. Return the preview to the owner and create an approval record bound to that exact version/hash. Add a separate publish command that checks ownership, current approval, entitlement/payment, quality pass, and idempotency before calling Website Agent `/v1/websites/deploy`. Record approval, publish attempt, deployment ID, and final URL. Do not publish from the generation endpoint.

**Files:** `api/app/services/website_gen.py`, `api/app/worker.py`, `api/app/routers/websites.py`, `api/app/models/website.py`, Website Agent `api/app.py`, frontend workspace/API client and approval flow.

### P0 — Website generation and publish do not enforce the defined entitlements

**Evidence:** The API website routes call `assert_business_owner()` and then `queue_website_generation()`; the current route path does not call `require_entitlement()` for `WEBSITE_PREVIEW` or `WEBSITE_PUBLISH`, nor does it consume preview credits. Entitlement helpers already exist in `api/app/services/entitlements.py` and plan/order entitlements include the website capabilities.

**Fix:** Define separate preview and publish operations. Require the correct entitlement before each operation, reserve/deduct credits transactionally for preview where applicable, and make the debit idempotent by job/version. Publishing must require a paid entitlement or plan, successful preview, explicit approval, and any needed domain entitlement. Return a stable `402`/`403` product error rather than enqueueing unentitled work.

**Files:** `api/app/routers/websites.py`, `api/app/services/website_gen.py`, `api/app/services/entitlements.py`, credit ledger/service, order/plan definitions.

### P0 — Quality failures do not stop deployment

**Evidence:** `/v1/websites/generate` builds a `QualityReport` and returns it but does not reject a failing report. `/v1/websites/generate-and-deploy` deploys regardless of `quality_report.passed`. The checker’s “score” is a fixed heuristic starting at 100, not Lighthouse or browser performance data; `QualityReport.score` is described as an estimated Lighthouse score.

**Fix:** Gate deployment on a passing, versioned quality policy. Treat blocking accessibility, broken-link, missing-content, and invalid-contact errors as hard failures, with warnings shown for review. Replace the estimated score label with the actual checker results; if a Lighthouse score is a product requirement, run Lighthouse against a preview URL and persist the real report, timestamp, tool/version, and tested URL. Keep quality report separate from a numeric score until a real measurement exists.

**Files:** `services/website-agent/src/website_agent/api/app.py`, `quality/checker.py`, `domain/spec.py`, Platform API publish gate and response schemas.

### P0 — Default contact values can publish fabricated business details

**Evidence:** `domain/spec.py::BusinessInput` defaults `location` to “Lagos, Nigeria” and `whatsapp_number` to `2348000000000`. `base.html` unconditionally renders WhatsApp links and contact information. `generator.py` builds WhatsApp CTAs and copy like “We answer fast” even if no verified channel or response-time fact was supplied. `contact_whatsapp.html` invites customers to discuss prices and timelines without evidence that the business provided either.

**Fix:** Default location/contact fields to absent. Render WhatsApp only after validating a customer-provided number; otherwise render a provided email or a contact form only if a functioning form endpoint exists. Never claim response speed, pricing, bookings, or service commitments without a source. Ensure required contact details are part of the brief or mark them clearly as missing for the owner to supply before publish.

**Files:** `domain/spec.py::BusinessInput`, `application/generator.py`, `rendering/templates/base.html`, `rendering/templates/sections/contact_whatsapp.html`, Platform API website input mapping.

### P1 — Raw SVG is inserted into the generated site as trusted HTML

**Evidence:** `BrandInput.logo_svg` is an unrestricted optional string. `assembler.py` writes it to `assets/logo.svg`, while `rendering/templates/base.html` inserts `site.brand.logo_svg | safe` directly into the HTML. A user-provided SVG can contain scriptable markup, event handlers, external references, or oversized content. Jinja autoescape does not protect a value explicitly marked `safe`.

**Fix:** Prefer a validated raster image or stored asset URL. If SVG support is required, sanitize with a strict SVG allowlist, remove scripts, event attributes, `foreignObject`, external references, and unsafe URL schemes, enforce a byte/dimension limit, and insert it as an `<img src>` rather than inline markup. Validate brand color values and font names before placing them into CSS too.

**Files:** `domain/spec.py::BrandInput`, `rendering/assembler.py`, `rendering/templates/base.html`, Platform API asset mapping.

### P1 — Generated copy is only syntactically validated and templates add unsupported claims

**Evidence:** `_generate_ai_copy()` validates JSON shape and non-empty headline/subheadline, but does not validate claims against user facts. It does not require source evidence for the generated `about_story` and service descriptions. The default templates add claims such as “our story,” “our approach,” “book services,” “custom package,” “prices and timeline,” and “all rights reserved” regardless of the submitted brief. `prompts/website_content.j2` asks for mission, values, FAQs, and other content but is not referenced by any application code; the live generator uses a different inline prompt and fixed page builder.

**Fix:** Decide whether the prompt template or inline prompt is canonical; remove the unused path or wire it into generation with a typed schema. Pass confirmed and inferred facts separately. Validate claims in headline, story, service copy, FAQs, and SEO metadata against confirmed facts; mark suggested copy that needs owner confirmation. Make default sections conditional on supplied evidence and remove implied origin stories, guarantees, prices, reviews, response times, legal claims, and service scope. Add customer review/edit to the generated copy before publish.

**Files:** `application/generator.py`, `prompts/website_content.j2`, `domain/spec.py`, section templates in `rendering/templates/sections/`, `quality/checker.py`.

### P1 — Platform API and Website Agent duplicate persistent site state

**Evidence:** Platform API persists the customer-facing `Website` row and job token; Website Agent separately persists `SiteJobModel` with full `files_json`, `spec_json`, quality, and deployment JSON, and also keeps process-local `_generated_sites`/`_generated_files` dictionaries. The platform’s business status and the Website Agent’s job status can diverge. The Platform API currently stores only page slugs and deployment URL in its Website row, so it cannot reliably restore/edit a preview or report its quality/version after a process restart without calling the separate Website Agent store.

**Fix:** Make Platform API/Run Engine authoritative for job, version, approval, and deployment state. Website Agent should own generation/rendering and return/store build artifacts in shared object storage; it should not establish an independent customer-visible lifecycle. Persist preview artifact key, checksum, generation version, quality report, and deploy attempt in Platform API. Avoid keeping full site payloads in process memory or database JSON at scale; use object storage and metadata references. Define retention and deletion behavior for both artifact and source brief.

**Files:** `services/website-agent/src/website_agent/api/app.py`, `persistence/models.py`, `persistence/repository.py`; `api/app/models/website.py`, `api/app/services/website_gen.py`, `api/app/worker.py`.

### P1 — Deployment retry is not idempotent across timeouts or partial success

**Evidence:** Website Agent’s `generate-and-deploy` creates a new `site_id` on each generation request and calls Vercel deployment synchronously. Platform API retries/recovery are idempotent for its queue token, but a worker retry can call Website Agent again after a timeout where Vercel already accepted or completed a deployment. The Website Agent API call has no caller-supplied idempotency key, and its `site_jobs` persistence does not enforce a unique external generation key.

**Fix:** Pass the Platform API job/version ID as an idempotency key. Persist request, generated site ID, Vercel deployment ID, and every transition before returning. On retry, resume or return the prior operation instead of generating and deploying again. Make deploy a separate command using the approved draft’s immutable artifact set. Verify the caller’s job token before committing a result, and reconcile Vercel state after network uncertainty.

**Files:** Website Agent `api/app.py`, `providers/vercel.py`, `persistence/models.py`, `persistence/repository.py`; Platform API `worker.py` and `website_gen.py`.

### P1 — Subdomain, slug, sitemap, and domain ownership rules are incomplete

**Evidence:** `generate_site_spec()` accepts a caller-provided `subdomain` without normalization/validation; only automatically generated slugs pass through `slugify()`. `SiteSpec.custom_domain` is not used by the deployer. `assembler.py` hard-codes `cre8ivedistrict.app` in the sitemap instead of using configured `PRIMARY_DOMAIN_SUFFIX` or a verified custom domain. Vercel project naming uses `cd-{subdomain}`, with no collision/reservation flow or explicit proof that the business owns a custom domain.

**Fix:** Normalize and validate subdomains against DNS/hostname rules; reserve them transactionally in Platform API and reject collisions/reserved names. Enforce domain ownership verification before binding custom domains. Generate sitemap/canonical URLs from a trusted, persisted deployment origin, not an unvalidated request value. Add redirect/canonical behavior when domains change.

**Files:** `application/generator.py::slugify`, `domain/spec.py::GenerateWebsiteRequest`/`SiteSpec`, `rendering/assembler.py`, `providers/vercel.py`, Platform API domain/subdomain records.

### P1 — Preview and file endpoints lack customer authorization at the Website Agent boundary

**Evidence:** `preview_page()` is public and serves generated HTML by UUID. `/v1/websites/{site_id}/files` requires the internal service key but previews do not. UUIDs are difficult to guess but are not an access-control mechanism; site files can contain unpublished business copy and contact data. The Platform API currently does not provide an authenticated preview proxy or signed expiring preview URL.

**Fix:** Serve previews through the authenticated Platform API or issue an unguessable, expiring, revocable preview token scoped to one site version. Keep internal file and deploy operations service-authenticated with constant-time key comparison. Avoid leaking provider/database exception text from `/ready` or generation responses.

**Files:** `services/website-agent/src/website_agent/api/app.py::preview_page`, `require_service_key`, Platform API preview route, frontend preview access.

### P2 — Website Agent status/readiness and model configuration can report false readiness

**Evidence:** `/health` reports `status=ok` and `/ready` only checks database connectivity; neither indicates whether AI copy generation or live deployment is configured. `copy_client` becomes `None` if the key/model is absent, and `ContentGenerator` fails only when a non-stub generation request arrives. Service auth is optional outside production when `SERVICE_API_KEY` is unset. `create_vercel_deployer()` silently selects the mock deployer when the token is missing, even when configuration could otherwise be considered production-like.

**Fix:** Validate required provider configuration at startup for each enabled capability. Expose separate liveness and readiness checks with safe capability states for AI, database, and deployment provider. Require service auth in all non-local environments. Do not silently substitute the mock deployer in production; fail startup when live deployment is required but unavailable.

**Files:** `config.py`, `api/app.py`, `providers/vercel.py::create_vercel_deployer`, deployment configuration and health checks.

### P2 — The generated site is a static brochure, not a full business website workflow

**Evidence:** `ContentGenerator._build_default_pages()` always produces four fixed pages (home, about, services, contact). The FAQ is empty; no contact form handler, product catalog checkout, payment setup, domain onboarding, owner editing, or analytics are implemented in this service. This is consistent with a narrow first iteration, but it is materially short of Foundable’s broader public description of online stores/payments, ongoing website updates, and connected business operations. [Foundable product](https://foundable.com/)

**Fix:** Keep scope explicit: first deliver a trustworthy small-business website preview, owner editing/revisions, accessible contact path, publish, and dependable domain. Add commerce only with an owned payment integration and persisted catalog/orders; do not present a static page as a functioning store. Treat ongoing updates as immutable site versions with rollback. Add broader integrations only when their owner and operational workflow are defined.

**Files:** `application/generator.py`, `domain/spec.py`, section templates, Platform API/Run Engine planning and capability contracts.

### P2 — The static quality checks miss real accessibility, safety, and SEO failures

**Evidence:** `quality/checker.py` uses simple string/regex tests. It does not parse HTML, validate links with URL parsing, check headings/labels/contrast/keyboard behavior, run a browser, confirm asset loading, or verify sitemap URLs. It searches for `wa.me/` and can penalize a business with no WhatsApp contact. It checks only a CSS token in one sample page.

**Fix:** Use parsed HTML and a defined policy per site configuration. Check heading hierarchy, alt text, form labels, focus states, target behavior, color contrast from actual computed tokens, link targets, page title/description limits, canonical/sitemap URL correctness, and contact-link validity. Run automated accessibility/browser checks against preview output; keep any Lighthouse result clearly separated from deterministic checks. Make optional contact methods optional in the policy.

**Files:** `quality/checker.py`, `domain/spec.py`, `rendering/templates/base.html`, Platform API preview/quality response.

## In-progress work observed in the current worktree

- Website Agent `config.py`, `application/generator.py`, and `api/app.py` have uncommitted changes replacing the OpenRouter copy client with NVIDIA NIM and supporting ordered model fallback. These edits were not modified.
- Platform API has uncommitted Website model/worker and outbox/frontend work. Existing code includes saved queue jobs, stale-job recovery, queue tokens, and typed frontend status methods. Coordinate the approval/publish split and any schema changes with the active API work.
- This review did not run the modified Website Agent tests or validate provider credentials.

## Recommended implementation order

1. Enforce preview/publish separation, customer approval, ownership, and entitlements.
2. Remove fake contact defaults and unsafe inline SVG; block deployment when critical quality checks fail.
3. Persist one canonical versioned website job/build state in Platform API and use idempotency keys through Vercel.
4. Ground generated content and remove template-generated unsupported claims; make the copy prompt path unambiguous.
5. Validate/reserve subdomains and custom domains; secure preview access.
6. Replace heuristic quality scoring with a measurable accessibility, SEO, and browser-quality pipeline.
7. Define the initial product scope versus later commerce, editing, and ongoing-run capabilities.

The Platform API and Website Agent changes are already active in this worktree. Coordinate on their final request/response contracts before changing shared models or routes.
