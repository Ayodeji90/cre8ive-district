"""Project-scoped site builds: real preview generation and publication.

These routes were previously only inserting status rows. Every transition here
either enqueues actual Website Agent work or records a real provider result, and
a build is only ``published`` after the provider confirms a live URL.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any
from urllib.parse import urlparse

import httpx
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.logging import get_logger
from app.models import ApprovalItem, Business, Project, Website
from app.models.project import BrandKit, SiteBuild
from app.services import entitlements as entitlements_service

log = get_logger(__name__)


class SiteBuildError(RuntimeError):
    pass


class SiteBuildSuperseded(SiteBuildError):
    pass


def _headers() -> dict[str, str]:
    settings = get_settings()
    return {"X-Agent-Key": settings.WEBSITE_AGENT_API_KEY} if settings.WEBSITE_AGENT_API_KEY else {}


async def _project_business(db: AsyncSession, project: Project) -> Business:
    if project.business_id is None:
        raise SiteBuildError("Project is not linked to a workspace")
    business = await db.get(Business, project.business_id)
    if business is None:
        raise SiteBuildError("Workspace not found")
    return business


async def create_site_build(
    db: AsyncSession,
    project: Project,
    *,
    brand_kit_id: uuid.UUID | None = None,
) -> SiteBuild:
    """Create a queued build and enqueue real preview generation."""
    business = await _project_business(db, project)
    try:
        await entitlements_service.require_entitlement(
            db, business, entitlements_service.WEBSITE_PREVIEW
        )
    except entitlements_service.EntitlementError as exc:
        raise SiteBuildError(str(exc)) from exc

    if brand_kit_id is not None:
        kit = await db.get(BrandKit, brand_kit_id)
        if kit is None or kit.project_id != project.id:
            raise SiteBuildError("Brand kit does not belong to this project")

    max_version = await db.scalar(
        select(func.coalesce(func.max(SiteBuild.version), 0)).where(
            SiteBuild.project_id == project.id
        )
    )
    build = SiteBuild(
        project_id=project.id,
        brand_kit_id=brand_kit_id,
        version=(max_version or 0) + 1,
        build_status="queued",
        job_token=str(uuid.uuid4()),
        attempt_count=0,
    )
    db.add(build)
    await db.commit()
    await db.refresh(build)

    from app.services.jobs import enqueue_site_build

    if not await enqueue_site_build(build.id, build.job_token or ""):
        build.build_error = "Queue unavailable; the saved build will be retried."
        await db.commit()
    return build


def _kit_payload(kit: BrandKit | None, business: Business) -> tuple[dict[str, Any], dict[str, Any]]:
    palette = kit.palette_json if kit else {}
    if isinstance(palette.get("palette"), dict):
        palette = palette["palette"]
    typography = kit.typography_json if kit else {}
    heading = typography.get("heading") if isinstance(typography, dict) else None
    body = typography.get("body") if isinstance(typography, dict) else None
    brand = {
        "name": (kit.brand_name if kit else None) or business.name,
        "tagline": (kit.tagline if kit else None) or "",
        "palette": {
            "primary": (palette or {}).get("primary", "#F36B35"),
            "secondary": (palette or {}).get("secondary", "#2D2D2D"),
            "accent": (palette or {}).get("accent", "#F4B942"),
        },
        "typography": {
            "heading_font": (heading or {}).get("family", "Plus Jakarta Sans")
            if isinstance(heading, dict)
            else "Plus Jakarta Sans",
            "body_font": (body or {}).get("family", "Inter") if isinstance(body, dict) else "Inter",
        },
    }
    return brand, typography


async def build_site_build(
    db: AsyncSession, site_build_id: uuid.UUID, expected_job_token: str | None = None
) -> dict[str, Any]:
    settings = get_settings()
    build = await db.get(SiteBuild, site_build_id)
    if build is None:
        raise SiteBuildError("Site build not found")
    if expected_job_token is not None and build.job_token != expected_job_token:
        raise SiteBuildSuperseded("This site build was replaced by a newer retry")
    if build.build_status not in {"queued", "building", "failed"}:
        return {"status": build.build_status, "site_build_id": str(build.id)}

    project = await db.get(Project, build.project_id)
    if project is None:
        raise SiteBuildError("Project not found")
    business = await _project_business(db, project)

    kit = await db.get(BrandKit, build.brand_kit_id) if build.brand_kit_id else None
    if kit is None:
        kit = await db.scalar(
            select(BrandKit)
            .where(
                BrandKit.project_id == project.id,
                BrandKit.status.in_(("approved", "ready_for_review")),
            )
            .order_by(BrandKit.version.desc())
        )
        if kit is not None:
            build.brand_kit_id = kit.id

    build.build_status = "building"
    build.attempt_count = (build.attempt_count or 0) + 1
    build.last_attempt_at = datetime.now(UTC)
    build.build_error = None
    await db.commit()

    brand_payload, _typography = _kit_payload(kit, business)
    payload = {
        "brand": brand_payload,
        "business": {
            "business_id": str(business.id),
            "name": business.name,
            "description": business.description or business.name,
            "industry": business.industry or "",
            "location": business.location or "",
            "whatsapp_number": business.contact_phone or "",
            "email": business.contact_email or "",
            "services": (business.preferences or {}).get("services", []),
        },
        "subdomain": project.slug,
        "custom_domain": project.custom_domain,
    }

    try:
        async with httpx.AsyncClient(timeout=240.0) as client:
            resp = await client.post(
                f"{settings.WEBSITE_AGENT_URL}/v1/websites/generate",
                json=payload,
                headers=_headers(),
            )
            resp.raise_for_status()
            data = resp.json()
    except Exception as exc:
        build.build_status = "failed"
        build.build_error = f"Preview generation failed: {exc}"[:700]
        await db.commit()
        raise SiteBuildError(str(exc)) from exc

    build.sandbox_id = str(data.get("site_id")) if data.get("site_id") else None
    build.preview_url = (
        f"/api/websites/preview/{build.sandbox_id}/index" if build.sandbox_id else None
    )
    build.pages = [{"slug": page} for page in data.get("pages", [])]
    build.lighthouse = data.get("quality")
    build.build_status = "preview_ready"
    build.build_error = None
    await db.flush()

    approval = await _ensure_publish_approval(db, project, build, business)
    if approval is not None:
        build.approval_id = approval.id
    await db.commit()
    await db.refresh(build)
    return {
        "status": "preview_ready",
        "site_build_id": str(build.id),
        "preview_url": build.preview_url,
        "approval_id": str(build.approval_id) if build.approval_id else None,
    }


async def queue_publish(
    db: AsyncSession,
    build: SiteBuild,
    *,
    approval_id: uuid.UUID | None = None,
) -> SiteBuild:
    if not get_settings().WEBSITE_PUBLISH_ENABLED:
        raise SiteBuildError("Website publishing is disabled")
    project = await db.get(Project, build.project_id)
    if project is None:
        raise SiteBuildError("Project not found")
    business = await _project_business(db, project)
    try:
        await entitlements_service.require_entitlement(
            db, business, entitlements_service.WEBSITE_PUBLISH
        )
    except entitlements_service.EntitlementError as exc:
        raise SiteBuildError(str(exc)) from exc
    if build.build_status not in {"preview_ready", "publishing"} or not build.sandbox_id:
        raise SiteBuildError("A reviewed preview is required before publishing")
    build.build_status = "publishing"
    build.build_error = None
    if approval_id is not None:
        build.approval_id = approval_id
    await db.commit()

    from app.services.jobs import enqueue_site_build_publish

    if not await enqueue_site_build_publish(build.id, approval_id or build.approval_id):
        build.build_status = "preview_ready"
        build.build_error = "Queue unavailable; publication will be retried."
        await db.commit()
    return build


async def publish_site_build(
    db: AsyncSession,
    site_build_id: uuid.UUID,
    approval_id: uuid.UUID | None = None,
) -> dict[str, Any]:
    settings = get_settings()
    if not settings.WEBSITE_PUBLISH_ENABLED:
        raise SiteBuildError("Website publishing is disabled")
    build = await db.get(SiteBuild, site_build_id)
    if build is None:
        raise SiteBuildError("Site build not found")
    if build.build_status == "published" and build.published_url:
        return {
            "status": "published",
            "site_build_id": str(build.id),
            "live_url": build.published_url,
        }
    if build.build_status not in {"preview_ready", "publishing"} or not build.sandbox_id:
        raise SiteBuildError("A reviewed preview is required before publishing")

    project = await db.get(Project, build.project_id)
    if project is None:
        raise SiteBuildError("Project not found")
    business = await _project_business(db, project)
    try:
        await entitlements_service.require_entitlement(
            db, business, entitlements_service.WEBSITE_PUBLISH
        )
    except entitlements_service.EntitlementError as exc:
        raise SiteBuildError(str(exc)) from exc

    quality = build.lighthouse or {}
    if quality.get("passed") is not True:
        raise SiteBuildError("Website quality checks must pass before publication")

    approved_id = approval_id or build.approval_id
    if approved_id is None:
        raise SiteBuildError("Website publication requires an approved review")
    approval = await db.get(ApprovalItem, approved_id)
    if (
        approval is None
        or approval.status != "approved"
        or (approval.decision not in (None, "approved"))
    ):
        raise SiteBuildError("Website publication requires an approved review")
    if build.approval_id is not None and approved_id != build.approval_id:
        raise SiteBuildError("Approval does not match this site preview")

    try:
        async with httpx.AsyncClient(timeout=240.0) as client:
            resp = await client.post(
                f"{settings.WEBSITE_AGENT_URL}/v1/websites/deploy",
                json={
                    "site_id": build.sandbox_id,
                    "idempotency_key": f"publish:site-build:{build.id}:{build.sandbox_id}",
                },
                headers=_headers(),
            )
            resp.raise_for_status()
            deployment = resp.json()
    except Exception as exc:
        build.build_status = "preview_ready"
        build.build_error = f"Publication failed: {exc}"[:700]
        await db.commit()
        raise SiteBuildError(str(exc)) from exc

    live_url = deployment.get("live_url")
    if not live_url or not urlparse(live_url).hostname:
        build.build_status = "preview_ready"
        build.build_error = "Website agent returned an invalid deployment URL."
        await db.commit()
        raise SiteBuildError("Website agent returned an invalid deployment URL.")

    build.build_status = "published"
    build.published_url = live_url
    build.published_r2_path = live_url
    build.build_error = None
    website = await db.scalar(
        select(Website)
        .where(Website.business_id == business.id)
        .order_by(Website.created_at.desc())
    )
    if website is None:
        website = Website(business_id=business.id, pages=[])
        db.add(website)
    website_brand_kit = await db.get(BrandKit, build.brand_kit_id) if build.brand_kit_id else None
    website.brand_id = website_brand_kit.brand_id if website_brand_kit else None
    website.site_id = build.sandbox_id
    website.preview_url = build.preview_url
    website.pages = build.pages or []
    website.lighthouse = build.lighthouse
    website.status = "deployed"
    website.deployment_url = live_url
    website.custom_domain = urlparse(live_url).hostname
    website.vercel_id = deployment.get("deployment_id")
    website.published_at = datetime.now(UTC)
    website.approved_at = datetime.now(UTC)
    website.approval_id = approval_id or build.approval_id
    approval_id = approval_id or build.approval_id
    if approval_id is not None:
        approval = await db.get(ApprovalItem, approval_id)
        if approval is not None:
            approval.execution_status = "succeeded"
            approval.executed_at = datetime.now(UTC)
            approval.execution_outcome = {
                "live_url": live_url,
                "deployment_id": deployment.get("deployment_id"),
            }
            approval.idempotency_key = approval.idempotency_key or (
                f"publish:site-build:{build.id}"
            )
    await db.commit()
    await db.refresh(build)
    return {
        "status": "published",
        "site_build_id": str(build.id),
        "live_url": live_url,
    }


async def reconcile_site_builds(
    *, stale_after_seconds: int = 900, queued_after_seconds: int = 45, limit: int = 50
) -> dict[str, int]:
    """Re-enqueue queued or abandoned Project site builds."""
    from datetime import timedelta

    from app.db import async_session_factory
    from app.services.jobs import enqueue_site_build

    now = datetime.now(UTC)
    stale = now - timedelta(seconds=stale_after_seconds)
    queued_before = now - timedelta(seconds=queued_after_seconds)
    async with async_session_factory() as db:
        builds = list(
            (
                await db.execute(
                    select(SiteBuild)
                    .where(
                        SiteBuild.build_status.in_(("queued", "building")),
                        SiteBuild.attempt_count < 3,
                        (
                            (SiteBuild.build_status == "queued")
                            & (SiteBuild.updated_at <= queued_before)
                        )
                        | (
                            (SiteBuild.build_status == "building") & (SiteBuild.updated_at <= stale)
                        ),
                    )
                    .order_by(SiteBuild.updated_at.asc())
                    .limit(limit)
                    .with_for_update(skip_locked=True)
                )
            )
            .scalars()
            .all()
        )
        jobs: list[tuple[uuid.UUID, str]] = []
        for build in builds:
            if build.build_status == "building":
                build.build_status = "queued"
                build.job_token = str(uuid.uuid4())
                build.build_error = "Worker stopped before reporting a result; job was recovered."
            elif not build.job_token:
                build.job_token = str(uuid.uuid4())
            jobs.append((build.id, build.job_token or ""))
        if builds:
            await db.commit()
        else:
            await db.rollback()

    enqueued = 0
    for build_id, token in jobs:
        if await enqueue_site_build(build_id, token):
            enqueued += 1
    return {"found": len(jobs), "enqueued": enqueued}


async def _ensure_publish_approval(
    db: AsyncSession,
    project: Project,
    build: SiteBuild,
    business: Business,
) -> ApprovalItem | None:
    key = f"publish:site-build:{build.id}:{build.sandbox_id}"
    existing = await db.scalar(select(ApprovalItem).where(ApprovalItem.idempotency_key == key))
    if existing is not None:
        return existing
    item = ApprovalItem(
        project_id=project.id,
        action_type="deploy_site",
        payload_json={
            "summary": f"Publish the website preview for {business.name}",
            "site_build_id": str(build.id),
            "preview_url": build.preview_url,
            "site_id": build.sandbox_id,
        },
        status="pending",
        idempotency_key=key,
    )
    db.add(item)
    await db.flush()
    return item
