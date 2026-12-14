# Cre8ive District — Review Log

Append-only record of independent reviews by the reviewer agent. Newest first.
Rules and report format: `docs/MVP_REVIEWER_PROMPT.md`.

---

## 14 December 2026 — Baseline drift report (no PR) — Milestone 0 — Verdict: FOUNDER DECISION NEEDED

Commit reviewed: `df329db` (local `main`; branch `docs/mvp-milestone-0-baseline` is identical, 0 commits ahead/behind)

### Summary

No milestone work has landed yet. `main` contains pre-MVP feature work, and none of the Milestone 0 acceptance evidence exists. The most serious scope problem is that website deployment runs today with no feature flag, which the MVP definition forbids.

### Checks I ran

- `git log --oneline -15`, `git branch -a`, `git rev-list --left-right --count main...HEAD` → `df329db feat: integrate workspace redesign and business discovery (#4)`; current branch equals `main`; 0 commits of milestone work.
- `git ls-remote --heads origin` → `main` is `df329db`; no `feat/workspace-foundable-redesign` branch. PR #2's branch is absent from the remote.
- Static search only. **I did not run any test suite, linter, type check, build, migration, or the local stack.**

### Acceptance criteria (Milestone 0)

- "Verified baseline" section in `docs/PROJECT_EXECUTION.md` — FAIL — section does not exist; no command, date, SHA, or result is recorded anywhere.
- Ranked defect list with file paths and severity — FAIL — not present; `PROJECT_EXECUTION.md` still lists problems by theme, not ranked.
- Written confirmation of the milestone plan below — NOT VERIFIED — build prompt is untracked (`?? docs/MVP_BUILD_PROMPT.md`) and was never answered.
- PR #2 reviewed and decided with the founder — NOT VERIFIED — the branch is gone from the remote; the state was never recorded.

### Findings

- [Blocker] `platform-web/api/app/services/website_gen.py:445` and `platform-web/api/app/services/site_builds.py:291` — both post to `WEBSITE_AGENT_URL/v1/websites/deploy`. `platform-web/api/app/routers/websites.py:128` also exposes `POST /generate-and-deploy`. A search for `FEATURE_`/deploy flags found none. The MVP requires deployment to be behind a flag that is off by default. Pre-existing code, but it means a site can publish before customer review. Fix: add the flag, default off, and make the API refuse.
- [Major] `docs/MVP_REQUIREMENTS.md:FR-5.4`, `FR-5.5` — mark deployment as P0 "Implemented". This conflicts with the founder scope (deployment out; preview only). Higher-priority source wins, so the requirement doc is wrong.
- [Major] `platform-web/apps/{marketing,admin,platform}/package.json:10` — all three use `vitest run --passWithNoTests`. CI can pass with no frontend tests. 13 TypeScript test files exist, so this hides missing suites.
- [Major] `.env.example:45`, `platform-web/docker-compose.yml:72,107,130`, `platform-web/services/website-agent/src/website_agent/config.py:21`, `platform-web/services/run-engine/src/run_engine/config.py:27` — `AI_STUB` defaults to true. `platform-web/services/branding-agent/src/branding_agent/config.py:43` defaults to false, so defaults disagree between services.
- [Major] `docs/MVP_REQUIREMENTS.md` (whole file) — statuses say "Implemented" with no command, date, SHA, or result. This breaks the status rules in `docs/PROJECT_EXECUTION.md`.
- [Minor] `platform-web/apps/admin/app/page.tsx:16` — "View review queue" button is not wired to anything. It implies a capability that does not exist.
- [Minor] `docs/PROJECT_EXECUTION.md:31` — says `main` is at `4ad2bbe` and PR #2 is open. `main` is `df329db` and the PR #2 branch is gone.
- [Note] `platform-web/api/alembic/versions/` has 18 migrations; the docs say 17.
- [Note] `platform-web/apps/admin` is now 317 lines of TS/TSX, not "about 58 lines". It is still one scaffold page with no review queue.

### Scope check

In scope: none of the current `main` content is Milestone 0 evidence.
Out of scope or unnecessary for this milestone: deployment paths above; any further admin/app redesign work in PR #4.

### Docs honesty

- `MVP_REQUIREMENTS.md` "Implemented" labels have no evidence and contradict the founder's out-of-scope list for deployment.
- `PROJECT_EXECUTION.md` mentions `passWithNoTests` and the stub default correctly, but reports an outdated `main` SHA and an open PR #2.
- `MVP_BUILD_PROMPT.md` and `MVP_REVIEWER_PROMPT.md` are untracked, so the rules governing the developer agent are not in the repo's history.

### Founder decisions needed

1. PR #2 no longer exists on the remote. Should Milestone 0 review merged PR #4 (`df329db`) instead, or was #2 discarded?
2. Do you approve rewriting `MVP_REQUIREMENTS.md` deploy requirements (FR-5.4, FR-5.5) to "out of scope, flag off"? Only the developer may edit that file.
3. Do I have GitHub access to review pull requests directly, or do I review local branches only?
4. Should `MVP_BUILD_PROMPT.md` and `MVP_REVIEWER_PROMPT.md` be committed as the first act of Milestone 0?

### Risks to a testable MVP (ranked)

1. **No verified baseline.** Every capability status is a claim. Cost: unknown, because the first real run may fail at sign-in.
2. **Deployment is live by default.** A customer-triggered generation can publish a site with no review and no flag.
3. **False CI confidence.** Stub defaults plus empty frontend suites let CI pass while sign-in and real providers are unproven.

---

## 14 December 2026 — Re-check: does the code match the 14 December MVP scope? — Verdict: NOT CONFORMANT

Commit `df329db`. Static review only. No tests, linters, builds or migrations were run.

The founder changed the MVP scope in `docs/MVP_REQUIREMENTS.md` and `docs/PROJECT_BLUEPRINT.md` (both edited in the working tree, not committed). The code was not changed to match. Deployment is still live and reachable from the customer flow.

### Drift, newest spec first

- [Blocker] No deploy flag exists. A repo-wide search for `deploy_enabled`, `allow_deploy`, `website_publish_enabled`, `FEATURE_` returned nothing. Blueprint (14 Dec) says: "Any deployment path must be disabled by default and unreachable from the customer MVP flow."
- [Blocker] `platform-web/api/app/routers/websites.py:164` exposes `POST /api/websites/{business_id}/publish`. `platform-web/api/app/services/website_gen.py:510` `request_publication` then calls `website_gen.py:445` `/v1/websites/deploy`. The route grants access on one click.
- [Blocker] `platform-web/api/app/services/entitlements.py:56` grants `WEBSITE_PUBLISH` to every non-free plan. `platform-web/api/app/services/paystack.py:36-41` lists `website_publish` in `brand_web` and `brand_complete`. A paid customer is entitled to publish by default.
- [Blocker] `platform-web/api/app/services/website_gen.py:545-550` creates the publish approval item and then decides it in the same request. The "approval" is the customer's own click, so approval is not an independent gate.
- [Major] Customer UI shows live states: `apps/platform/components/chat/build-view.tsx:163` renders "Live"; `:465` button "Publish website"; `:476` "Your website is live". `apps/platform/components/workspace/abija-workspace.tsx:171,245` sets status "Website Deployed & Live" and a green live dot at `:870,1079,1199`. Spec: "The UI must never show 'live'."
- [Major] `apps/platform/components/chat/build-view.tsx:479` and `abija-workspace.tsx:326` wire publish straight to the owner. The MVP flow must not reach a publish action at all.

### What does match

- Draft-versus-publish is split in the model and the worker: `models/website.py:23-40` keeps `deployment_url` null until publish succeeds.
- Quality gate exists: `website_gen.py:429-431` refuses publish when `lighthouse.passed` is not true.
- Preview-only route exists: `routers/websites.py:115` `POST /generate-preview`; `:128` `generate-and-deploy` is now a deprecated alias that only queues a preview.
- `Business.id` stays canonical in the customer flow. The only `/api/projects` consumer is `packages/api-client/src/approvals.ts`, which is marked transitional.
- Run Engine still creates draft artifacts only. No autonomous external action found.

### Cause

The scope change went into the docs only. Docs are modified but uncommitted, so the change is invisible to review and to CI. The code at `df329db` still describes the old scope.

### Needed before Milestone 6 can pass

1. A single setting, for example `WEBSITE_PUBLISH_ENABLED: bool = False` in `platform-web/api/app/config.py`.
2. `request_publication` and `publish_website` must raise when the flag is off. Add a test for that.
3. `WEBSITE_PUBLISH` must not be granted by plan while the flag is off.
4. The customer UI must hide the publish button and every live label when the flag is off.
5. Delete or gate the auto-decide of the publish approval at `website_gen.py:549-550`.

Founder decision needed: confirm the flag name and that `brand_web`/`brand_complete` keep `website_publish` in the plan data (unused until the flag is on), or drop it from the plans now.
