"""Website preview and publication, kept deliberately separate.

A generated site is a private draft: generation stores a preview URL and quality
result and creates an owner approval. Publication is a distinct operation that
calls the Website Agent's deploy endpoint and records a live URL only after the
provider confirms success. Chat readiness can therefore never publish anything.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any
from urllib.parse import urlparse

import httpx
from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.logging import get_logger
from app.models import ApprovalItem, Brand, Business, BusinessConcept, Project, Website
from app.services import entitlements as entitlements_service

log = get_logger(__name__)


class WebsiteGenerationError(Exception):
    pass


class WebsiteJobSuperseded(WebsiteGenerationError):
    pass


def _usable_brand(brand: Brand) -> bool:
    if brand.status == "failed":
        return False
    validation = brand.validation or {}
    return validation.get("passed") is not False


async def latest_usable_brand(db: AsyncSession, business_id: uuid.UUID) -> Brand | None:
    result = await db.execute(
        select(Brand)
        .where(Brand.business_id == business_id)
        .order_by(Brand.version.desc(), Brand.created_at.desc())
    )
    fallback: Brand | None = None
    for brand in result.scalars().all():
        if brand.status == "approved":
            return brand
        if fallback is None and _usable_brand(brand):
            fallback = brand
    return fallback


async def queue_website_generation(
    db: AsyncSession, business_id: uuid.UUID, *, require_entitlement: bool = True
) -> dict[str, Any]:
    """Queue a private preview. Never deploys and never creates a public URL."""
    business = await db.scalar(select(Business).where(Business.id == business_id).with_for_update())
    if business is None:
        raise WebsiteGenerationError(f"Business not found: {business_id}")

    approved_concept = await db.scalar(
        select(BusinessConcept.id).where(
            BusinessConcept.business_id == business_id,
            BusinessConcept.status == "approved",
        )
    )
    usable_brand = await db.scalar(
        select(Brand)
        .where(
            Brand.business_id == business_id,
            Brand.status.in_(("ready_for_review", "approved")),
        )
        .order_by(Brand.version.desc())
    )
    if approved_concept is None:
        raise WebsiteGenerationError("Approve a business concept before generating a website.")
    if usable_brand is None or not (usable_brand.validation or {}).get("passed"):
        raise WebsiteGenerationError(
            "A validated brand kit is required before generating a website."
        )

    if require_entitlement:
        try:
            await entitlements_service.require_entitlement(
                db, business, entitlements_service.WEBSITE_PREVIEW
            )
        except entitlements_service.EntitlementError as exc:
            raise WebsiteGenerationError(str(exc)) from exc

    result = await db.execute(
        select(Website)
        .where(Website.business_id == business_id)
        .order_by(Website.created_at.desc())
    )
    website = result.scalars().first()
    if website and website.status in {"queued", "generating"}:
        return {"business_id": str(business_id), "status": website.status}
    if website and website.status == "preview_ready":
        return {
            "business_id": str(business_id),
            "status": "preview_ready",
            "preview_url": website.preview_url,
        }

    if website is None:
        website = Website(
            business_id=business_id,
            status="queued",
            pages=[],
            job_token=str(uuid.uuid4()),
            attempt_count=0,
        )
        db.add(website)
    else:
        # Keep the previous live deployment_url intact while a new draft is
        # generated; publication replaces it only after approval.
        website.status = "queued"
        website.site_id = None
        website.preview_url = None
        website.pages = []
        website.lighthouse = None
        website.job_token = str(uuid.uuid4())
        website.attempt_count = 0
        website.last_error = None
        website.approved_at = None
        website.approval_id = None
    if require_entitlement:
        paid_entitlements = await entitlements_service.effective_entitlements(db, business)
        if entitlements_service.WEBSITE_PREVIEW not in paid_entitlements:
            from app.services.credits import deduct_credits

            await deduct_credits(
                db,
                business_id,
                entitlements_service.PREVIEW_CREDIT_COST,
                description="Website preview generation",
                reference_id=f"website-preview:{website.id}",
                transaction_type="website_preview",
            )
    await db.commit()

    from app.services.jobs import enqueue_website_job

    enqueued = await enqueue_website_job(website.id, website.job_token or str(uuid.uuid4()))
    if not enqueued:
        website.last_error = "Queue unavailable; this saved preview job will be retried."
        await db.commit()
    return {
        "business_id": str(business_id),
        "status": "queued",
        "website_id": str(website.id),
        "queue_pending": not enqueued,
        "publication_requires_approval": True,
    }


async def reconcile_website_jobs(
    *, stale_after_seconds: int = 900, queued_after_seconds: int = 45, limit: int = 100
) -> dict[str, int]:
    """Re-enqueue saved preview/publish jobs abandoned by a dead worker."""
    from app.db import async_session_factory
    from app.services.jobs import enqueue_website_job, enqueue_website_publish

    now = datetime.now(UTC)
    stale_before = now.timestamp() - stale_after_seconds
    queued_before = now.timestamp() - queued_after_seconds
    async with async_session_factory() as db:
        stmt = (
            select(Website)
            .where(
                or_(
                    and_(
                        Website.status == "queued",
                        Website.updated_at <= datetime.fromtimestamp(queued_before, UTC),
                    ),
                    and_(
                        Website.status == "generating",
                        Website.updated_at <= datetime.fromtimestamp(stale_before, UTC),
                        or_(
                            Website.last_attempt_at.is_(None),
                            Website.last_attempt_at <= datetime.fromtimestamp(stale_before, UTC),
                        ),
                    ),
                    and_(
                        Website.status == "publishing",
                        Website.updated_at <= datetime.fromtimestamp(stale_before, UTC),
                    ),
                )
            )
            .order_by(Website.updated_at.asc())
            .limit(limit)
            .with_for_update(skip_locked=True)
        )
        websites = list((await db.execute(stmt)).scalars().all())
        jobs: list[tuple[str, uuid.UUID, str, uuid.UUID | None]] = []
        publish_enabled = get_settings().WEBSITE_PUBLISH_ENABLED
        for website in websites:
            if website.status in {"generating", "publishing"}:
                if website.status == "generating":
                    website.status = "queued"
                    website.job_token = str(uuid.uuid4())
                    website.attempt_count = 0
                    website.last_error = "Worker stopped before reporting a result; job recovered."
                else:
                    website.status = "preview_ready"
                    website.last_error = (
                        "Publishing is disabled; recovered as a private preview."
                        if not publish_enabled
                        else "Worker stopped before reporting a result; job recovered."
                    )
            elif not website.job_token:
                website.job_token = str(uuid.uuid4())
            website.updated_at = now
            if website.status == "queued":
                jobs.append(("preview", website.id, website.job_token or "", None))
            elif publish_enabled and website.status == "preview_ready" and website.site_id:
                jobs.append(("publish", website.id, "", website.approval_id))
        if jobs:
            await db.commit()
        else:
            await db.rollback()

    enqueued_count = 0
    for kind, website_id, job_token, approval_id in jobs:
        if kind == "preview":
            ok = await enqueue_website_job(website_id, job_token)
        else:
            ok = await enqueue_website_publish(website_id, approval_id)
        if ok:
            enqueued_count += 1
        else:
            async with async_session_factory() as db:
                website = await db.get(Website, website_id)
                if website is not None:
                    website.last_error = "Queue unavailable; automatic recovery will retry."
                    await db.commit()
    return {"found": len(jobs), "enqueued": enqueued_count}


def _agent_headers() -> dict[str, str]:
    settings = get_settings()
    return {"X-Agent-Key": settings.WEBSITE_AGENT_API_KEY} if settings.WEBSITE_AGENT_API_KEY else {}


def _payload_for_business(
    business: Business, brand: Brand | None, project: Project | None = None
) -> dict[str, Any]:
    colors = brand.colors if brand and isinstance(brand.colors, dict) else {}
    fonts = brand.fonts if brand and isinstance(brand.fonts, dict) else {}
    strategy = brand.strategy if brand and isinstance(brand.strategy, dict) else {}
    copy = brand.copy if brand and isinstance(brand.copy, dict) else {}
    # Colors may be stored either flat or wrapped in a palette object.
    palette_candidate = colors.get("palette")
    palette = palette_candidate if isinstance(palette_candidate, dict) else colors
    return {
        "brand": {
            "name": business.name,
            "tagline": strategy.get("tagline") or copy.get("tagline") or "",
            "palette": {
                "primary": palette.get("primary", "#F36B35"),
                "secondary": palette.get("secondary", "#2D2D2D"),
                "accent": palette.get("accent", "#F4B942"),
            },
            "typography": {
                "heading_font": (fonts.get("heading") or {}).get("family", "Plus Jakarta Sans")
                if isinstance(fonts.get("heading"), dict)
                else fonts.get("heading", "Plus Jakarta Sans"),
                "body_font": (fonts.get("body") or {}).get("family", "Inter")
                if isinstance(fonts.get("body"), dict)
                else fonts.get("body", "Inter"),
            },
        },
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
        "subdomain": business.slug,
        "custom_domain": project.custom_domain if project else None,
    }


async def generate_preview_for_business(
    db: AsyncSession,
    business_id: uuid.UUID,
    *,
    website_id: uuid.UUID | None = None,
    expected_job_token: str | None = None,
) -> dict[str, Any]:
    """Generate a draft site via the Website Agent; do not deploy it."""
    settings = get_settings()
    business = await db.get(Business, business_id)
    if not business:
        raise WebsiteGenerationError(f"Business not found: {business_id}")

    website = None
    if website_id is not None:
        website = await db.get(Website, website_id)
        if website is None or website.business_id != business_id:
            raise WebsiteGenerationError("Website job no longer exists")
    else:
        website = (
            (
                await db.execute(
                    select(Website)
                    .where(Website.business_id == business_id)
                    .order_by(Website.created_at.desc())
                )
            )
            .scalars()
            .first()
        )
    if expected_job_token is not None and (
        website is None or website.job_token != expected_job_token
    ):
        raise WebsiteJobSuperseded("This website job was replaced by a newer retry.")

    brand = await latest_usable_brand(db, business_id)
    project = await db.scalar(select(Project).where(Project.business_id == business_id))
    payload = _payload_for_business(business, brand, project)

    try:
        async with httpx.AsyncClient(timeout=240.0) as client:
            resp = await client.post(
                f"{settings.WEBSITE_AGENT_URL}/v1/websites/generate",
                json=payload,
                headers=_agent_headers(),
            )
            resp.raise_for_status()
            data = resp.json()
    except WebsiteGenerationError:
        raise
    except Exception as exc:
        log.warning("website_agent_preview_failed", exc_info=True)
        raise WebsiteGenerationError(f"Website preview service failed: {exc}") from exc

    site_id = data.get("site_id")
    if not site_id:
        raise WebsiteGenerationError("Website agent returned no site id.")
    pages = data.get("pages", [])
    quality = data.get("quality") or {}
    preview_url = f"/api/websites/preview/{site_id}/index"

    if website is None:
        website = Website(business_id=business_id, status="preview_ready", pages=[])
        db.add(website)
    website.brand_id = brand.id if brand else None
    website.site_id = str(site_id)
    website.preview_url = preview_url
    website.pages = [{"slug": page} for page in pages]
    website.lighthouse = quality
    website.status = "preview_ready"
    website.last_error = None
    website.approved_at = None
    website.vercel_id = None
    website.custom_domain = None
    await db.flush()

    approval_id = await _ensure_publish_approval(db, business, website)
    if approval_id is not None:
        website.approval_id = approval_id

    await db.commit()
    await db.refresh(website)
    return {
        "site_id": str(site_id),
        "website_id": str(website.id),
        "business_id": str(business.id),
        "status": "preview_ready",
        "preview_url": preview_url,
        "pages": pages,
        "quality": quality,
        "approval_id": str(website.approval_id) if website.approval_id else None,
    }


async def publish_website_for_business(
    db: AsyncSession,
    business_id: uuid.UUID,
    *,
    website_id: uuid.UUID | None = None,
    approval_id: uuid.UUID | None = None,
) -> dict[str, Any]:
    """Publish a reviewed preview and persist the live URL only on success."""
    settings = get_settings()
    if not settings.WEBSITE_PUBLISH_ENABLED:
        raise WebsiteGenerationError("Website publishing is disabled.")
    website = await db.get(Website, website_id) if website_id else None
    if website is None:
        website = (
            (
                await db.execute(
                    select(Website)
                    .where(Website.business_id == business_id)
                    .order_by(Website.created_at.desc())
                )
            )
            .scalars()
            .first()
        )
    if website is None or website.business_id != business_id:
        raise WebsiteGenerationError("No website draft exists for this business.")
    if website.status == "deployed" and website.deployment_url:
        return {
            "site_id": website.site_id,
            "website_id": str(website.id),
            "business_id": str(business_id),
            "status": "deployed",
            "live_url": website.deployment_url,
            "pages": [page.get("slug") for page in website.pages or []],
            "published_at": website.published_at.isoformat() if website.published_at else None,
        }
    if website.status not in {"preview_ready", "publishing"} or not website.site_id:
        raise WebsiteGenerationError(
            "A website must have a reviewed preview before it can be published."
        )

    business = await db.get(Business, business_id)
    if business is None:
        raise WebsiteGenerationError("Business not found")
    try:
        await entitlements_service.require_entitlement(
            db, business, entitlements_service.WEBSITE_PUBLISH
        )
    except entitlements_service.EntitlementError as exc:
        raise WebsiteGenerationError(str(exc)) from exc

    quality = website.lighthouse or {}
    if quality.get("passed") is not True:
        raise WebsiteGenerationError("Website quality checks must pass before publication.")

    approved_id = approval_id or website.approval_id
    if approved_id is None:
        raise WebsiteGenerationError("Website publication requires an approved review.")
    approval = await db.get(ApprovalItem, approved_id)
    if (
        approval is None
        or approval.status != "approved"
        or (approval.decision not in (None, "approved"))
    ):
        raise WebsiteGenerationError("Website publication requires an approved review.")
    if website.approval_id is not None and approved_id != website.approval_id:
        raise WebsiteGenerationError("Approval does not match this website preview.")

    try:
        async with httpx.AsyncClient(timeout=240.0) as client:
            resp = await client.post(
                f"{settings.WEBSITE_AGENT_URL}/v1/websites/deploy",
                json={
                    "site_id": website.site_id,
                    "idempotency_key": f"publish:website:{website.id}:{website.site_id}",
                },
                headers=_agent_headers(),
            )
            resp.raise_for_status()
            deployment = resp.json()
    except Exception as exc:
        log.warning("website_publish_failed", website_id=str(website.id), exc_info=True)
        website.status = "preview_ready"
        website.last_error = f"Deployment failed: {exc}"
        await db.commit()
        raise WebsiteGenerationError(f"Website publication failed: {exc}") from exc

    live_url = deployment.get("live_url")
    if not live_url:
        website.status = "preview_ready"
        website.last_error = "Website agent returned no live URL."
        await db.commit()
        raise WebsiteGenerationError("Website agent returned no deployed URL.")
    actual_domain = urlparse(live_url).hostname
    if not actual_domain:
        website.status = "preview_ready"
        website.last_error = "Website agent returned an invalid deployment URL."
        await db.commit()
        raise WebsiteGenerationError("Website agent returned an invalid deployment URL.")

    website.status = "deployed"
    website.deployment_url = live_url
    website.custom_domain = actual_domain
    website.vercel_id = deployment.get("deployment_id")
    published_at = datetime.now(UTC)
    website.published_at = published_at
    website.last_error = None
    if approval_id is not None:
        website.approval_id = approval_id

    if website.approval_id is not None:
        approval = await db.get(ApprovalItem, website.approval_id)
        if approval is not None:
            approval.execution_status = "succeeded"
            approval.executed_at = datetime.now(UTC)
            approval.execution_outcome = {
                "live_url": live_url,
                "deployment_id": deployment.get("deployment_id"),
                "published_at": published_at.isoformat(),
            }
            approval.idempotency_key = approval.idempotency_key or (f"publish:website:{website.id}")

    await db.commit()
    await db.refresh(website)
    return {
        "site_id": website.site_id,
        "website_id": str(website.id),
        "business_id": str(business_id),
        "status": "deployed",
        "live_url": live_url,
        "pages": [page.get("slug") for page in website.pages or []],
        "published_at": website.published_at.isoformat() if website.published_at else None,
    }


async def request_publication(
    db: AsyncSession, business_id: uuid.UUID, *, user_id: uuid.UUID
) -> dict[str, Any]:
    """Owner explicitly approves and queues publication of a reviewed preview."""
    if not get_settings().WEBSITE_PUBLISH_ENABLED:
        raise WebsiteGenerationError("Website publishing is disabled.")
    business = await db.get(Business, business_id)
    if business is None:
        raise WebsiteGenerationError("Business not found")
    try:
        await entitlements_service.require_entitlement(
            db, business, entitlements_service.WEBSITE_PUBLISH
        )
    except entitlements_service.EntitlementError as exc:
        raise WebsiteGenerationError(str(exc)) from exc

    website = (
        (
            await db.execute(
                select(Website)
                .where(Website.business_id == business_id)
                .order_by(Website.created_at.desc())
            )
        )
        .scalars()
        .first()
    )
    if website is None:
        raise WebsiteGenerationError("No website draft exists for this business.")
    if website.status == "deployed":
        return {"status": "deployed", "live_url": website.deployment_url}
    if website.status != "preview_ready" or not website.site_id:
        raise WebsiteGenerationError("A reviewed preview is required before publishing.")

    from app.models import Project

    project = await db.scalar(select(Project).where(Project.business_id == business_id))
    approval_id = await _ensure_publish_approval(db, business, website)
    website.status = "publishing"
    await db.commit()

    if approval_id is not None and project is not None:
        from app.services.approvals import decide_approval

        item = await db.get(ApprovalItem, approval_id)
        if item is not None and item.decision is None:
            item = await decide_approval(
                db,
                item,
                reviewer_id=user_id,
                decision="approved",
                reviewer_note="Owner publish request",
            )
            if item.execution_status == "failed":
                website.status = "preview_ready"
                await db.commit()
                raise WebsiteGenerationError(
                    (item.execution_outcome or {}).get("error", "Publication could not be queued")
                )
            website.approval_id = item.id
            await db.commit()
            return {
                "business_id": str(business_id),
                "website_id": str(website.id),
                "status": "publishing",
                "approval_id": str(item.id),
            }

    from app.services.jobs import enqueue_website_publish

    queued = await enqueue_website_publish(website.id, approval_id)
    if not queued:
        website.status = "preview_ready"
        website.last_error = "Queue unavailable; publication will be retried."
        await db.commit()
        return {
            "business_id": str(business_id),
            "website_id": str(website.id),
            "status": "preview_ready",
            "queue_pending": True,
        }
    return {
        "business_id": str(business_id),
        "website_id": str(website.id),
        "status": "publishing",
        "approval_id": str(approval_id) if approval_id else None,
    }


async def _ensure_publish_approval(
    db: AsyncSession, business: Business, website: Website
) -> uuid.UUID | None:
    from app.models import ApprovalItem, Project

    project = await db.scalar(select(Project).where(Project.business_id == business.id))
    if project is None:
        return None
    key = f"publish:website:{website.id}:{website.site_id}"
    existing = await db.scalar(select(ApprovalItem).where(ApprovalItem.idempotency_key == key))
    if existing is not None:
        return existing.id
    item = ApprovalItem(
        project_id=project.id,
        action_type="deploy_site",
        payload_json={
            "summary": f"Publish the preview for {business.name}",
            "website_id": str(website.id),
            "preview_url": website.preview_url,
            "site_id": website.site_id,
        },
        status="pending",
        idempotency_key=key,
    )
    db.add(item)
    await db.flush()
    return item.id
