"""Brand generation orchestrator.

Generation is a durable job: a Brand row is created in ``generating`` state and
the worker fills it. Validation is persisted and drives status, so an invalid
package can never be presented as ready for review or fed to a website draft.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.events import EventBus
from app.llm.base import AIService
from app.logging import get_logger
from app.models import Brand, Business, Project, Review
from app.models.project import BrandKit
from app.schemas.ai import BrandStrategy, ValidationResult
from app.services import entitlements as entitlements_service

log = get_logger(__name__)

GENERATING = "generating"
READY_FOR_REVIEW = "ready_for_review"
FAILED = "failed"
DRAFT = "draft"


class BrandGenerationError(RuntimeError):
    pass


async def latest_brand(db: AsyncSession, business_id: uuid.UUID) -> Brand | None:
    result = await db.execute(
        select(Brand).where(Brand.business_id == business_id).order_by(Brand.version.desc())
    )
    return result.scalars().first()


async def create_brand_job(
    db: AsyncSession,
    business_id: uuid.UUID,
    *,
    order_id: uuid.UUID | None = None,
    force: bool = False,
    require_entitlement: bool = True,
) -> Brand:
    """Create (or return) the single durable generation job for this request."""
    business = await db.get(Business, business_id)
    if business is None:
        raise BrandGenerationError("Business not found")

    if require_entitlement:
        try:
            await entitlements_service.require_entitlement(
                db, business, entitlements_service.BRAND
            )
        except entitlements_service.EntitlementError as exc:
            raise BrandGenerationError(str(exc)) from exc

    if order_id is not None:
        existing = await db.scalar(select(Brand).where(Brand.order_id == order_id))
        if existing is not None:
            return existing

    if not force:
        existing = await db.scalar(
            select(Brand)
            .where(
                Brand.business_id == business_id,
                Brand.status.in_((GENERATING, READY_FOR_REVIEW, "approved")),
            )
            .order_by(Brand.version.desc())
        )
        if existing is not None:
            return existing

    max_version = await db.scalar(
        select(func.coalesce(func.max(Brand.version), 0)).where(Brand.business_id == business_id)
    )
    brand = Brand(
        business_id=business_id,
        order_id=order_id,
        version=(max_version or 0) + 1,
        status=GENERATING,
        job_token=str(uuid.uuid4()),
        attempt_count=0,
        strategy={},
        logo_urls=[],
        colors={},
        fonts={},
        copy={},
        validation={},
    )
    db.add(brand)
    await db.commit()
    await db.refresh(brand)
    return brand


async def generate_brand(
    db: AsyncSession,
    ai: AIService,
    business_id: uuid.UUID,
    *,
    event_bus: EventBus | None = None,
    order_id: uuid.UUID | None = None,
    brand: Brand | None = None,
) -> Brand:
    business = await db.get(Business, business_id)
    if business is None:
        raise BrandGenerationError("Business not found")

    if brand is None and order_id is not None:
        brand = await db.scalar(select(Brand).where(Brand.order_id == order_id))
    if brand is None:
        brand = await create_brand_job(db, business_id, order_id=order_id)

    if brand.status == "approved":
        return brand

    description = business.description or business.name
    industry = business.industry or "general"
    preferences = business.preferences or {}

    log.info("brand_generation_started", business_id=str(business_id), brand_id=str(brand.id))
    brand.last_attempt_at = datetime.now(UTC)
    brand.attempt_count = (brand.attempt_count or 0) + 1
    brand.last_error = None
    await db.commit()

    try:
        strategy = await _generate_strategy(ai, business, description, industry, preferences)
        logo_urls = await ai.generate_logos(
            strategy, industry, preferences.get("style_keywords")
        )
        palette = await ai.derive_palette(strategy, industry)
        fonts = await ai.select_fonts(strategy)
        copy = await ai.generate_copy(strategy)
        validation = await ai.validate_output(strategy, palette, fonts, logo_urls, copy)
    except Exception as exc:
        brand.status = FAILED
        brand.last_error = f"{type(exc).__name__}: {exc}"[:700]
        await db.commit()
        await db.refresh(brand)
        log.warning("brand_generation_failed", brand_id=str(brand.id), exc_info=True)
        raise BrandGenerationError(str(exc)) from exc

    brand.strategy = strategy.model_dump()
    brand.logo_urls = [
        {
            "asset_id": f"{brand.id}:logo:{index}",
            "url": url,
            "size": "1024x1024",
            "format": url.rsplit(".", 1)[-1].lower() if "." in url else "png",
        }
        for index, url in enumerate(logo_urls, start=1)
    ]
    brand.selected_logo_asset_id = (
        brand.logo_urls[0]["asset_id"] if brand.logo_urls else None
    )
    brand.colors = palette.model_dump()
    brand.fonts = fonts.model_dump()
    brand.copy = copy.model_dump()
    brand.validation = validation.model_dump()
    intake = (preferences or {}).get("intake")
    normalized_brief = (
        intake.get("normalized_brief")
        if isinstance(intake, dict)
        else None
    )
    brand.normalized_brief = normalized_brief or {}
    brand.brand_package = {
        "schema_version": "1.0.0",
        "status": "ready_for_review" if validation.passed else "blocked",
        "brief": normalized_brief or {},
        "strategy": strategy.model_dump(),
        "identity": {
            "logo_assets": brand.logo_urls,
            "palette": palette.model_dump(),
            "fonts": fonts.model_dump(),
        },
        "copy": copy.model_dump(),
        "validation": validation.model_dump(),
        "approval": {"status": "pending" if validation.passed else "not_requested"},
        "rendered_assets": {
            "guidelines_pdf": brand.guidelines_pdf,
            "kit_zip_url": brand.kit_zip_url,
        },
    }
    brand.status = READY_FOR_REVIEW if validation.passed else FAILED
    brand.last_error = None if validation.passed else "; ".join(validation.failures)[:700]
    await db.flush()

    await _sync_brand_kit(db, brand, validation)

    review: Review | None = None
    if validation.passed:
        review = await db.scalar(select(Review).where(Review.brand_id == brand.id))
        if review is None:
            review = Review(brand_id=brand.id, order_id=order_id or brand.order_id, status="pending")
            db.add(review)
        else:
            review.status = "pending"

    await db.commit()
    await db.refresh(brand)
    if review is not None:
        await db.refresh(review)

    if event_bus is not None and review is not None:
        await event_bus.publish(
            "new_review",
            {
                "review_id": str(review.id),
                "brand_id": str(brand.id),
                "business_name": business.name,
                "action": "created",
            },
        )

    if not validation.passed:
        log.warning(
            "brand_validation_failed",
            business_id=str(business_id),
            brand_id=str(brand.id),
            failures=validation.failures,
        )
    log.info(
        "brand_generation_completed",
        business_id=str(business_id),
        brand_id=str(brand.id),
        version=brand.version,
        validation_passed=validation.passed,
    )
    return brand


async def reconcile_brand_jobs(
    *, stale_after_seconds: int = 900, limit: int = 50
) -> dict[str, int]:
    """Re-enqueue brand jobs abandoned by a dead worker."""
    from datetime import timedelta

    from app.db import async_session_factory
    from app.services.jobs import enqueue_brand_generation

    now = datetime.now(UTC)
    stale = now - timedelta(seconds=stale_after_seconds)
    async with async_session_factory() as db:
        brands = list(
            (
                await db.execute(
                    select(Brand)
                    .where(
                        Brand.status == GENERATING,
                        Brand.attempt_count < 3,
                        Brand.updated_at <= stale,
                    )
                    .order_by(Brand.updated_at.asc())
                    .limit(limit)
                    .with_for_update(skip_locked=True)
                )
            )
            .scalars()
            .all()
        )
        business_ids = []
        for brand in brands:
            brand.job_token = str(uuid.uuid4())
            brand.last_error = "Worker stopped before reporting a result; job was recovered."
            business_ids.append(brand.business_id)
        if brands:
            await db.commit()
        else:
            await db.rollback()

    enqueued = 0
    for business_id in business_ids:
        if await enqueue_brand_generation(business_id):
            enqueued += 1
    return {"found": len(brands), "enqueued": enqueued}


async def _generate_strategy(
    ai: AIService,
    business: Business,
    description: str,
    industry: str,
    preferences: dict[str, Any],
) -> BrandStrategy:
    """Prefer the structured intake package when the agent supports it."""
    intake = preferences.get("intake") if isinstance(preferences, dict) else None
    generate_package = getattr(ai, "generate_strategy_package", None)
    normalized = (intake or {}).get("normalized_brief") if isinstance(intake, dict) else None
    if normalized and callable(generate_package):
        approved = preferences.get("approved_business_concept")
        if isinstance(approved, dict):
            normalized = {**normalized, "business_concept": approved.get("concept", approved)}
        package = await generate_package(normalized)
        if isinstance(package, dict):
            if package.get("status") == "blocked" or package.get("strategy") is None:
                raise BrandGenerationError(
                    "The structured brief is not ready for strategy generation"
                )
            return BrandStrategy.model_validate(package["strategy"])
    return await ai.generate_strategy(description, industry, preferences)


async def _sync_brand_kit(
    db: AsyncSession, brand: Brand, validation: ValidationResult
) -> None:
    """Keep the Project BrandKit projection consistent with the Brand row."""
    project = await db.scalar(select(Project).where(Project.business_id == brand.business_id))
    if project is None:
        return
    kit = await db.scalar(select(BrandKit).where(BrandKit.brand_id == brand.id))
    if kit is None:
        kit = BrandKit(
            project_id=project.id,
            brand_id=brand.id,
            version=brand.version,
        )
        db.add(kit)
    palette = (brand.colors or {}).get("palette", brand.colors or {})
    kit.brand_name = brand.strategy.get("primary_name") if brand.strategy else None
    kit.tagline = brand.strategy.get("tagline") if brand.strategy else None
    kit.palette_json = palette if isinstance(palette, dict) else {}
    kit.typography_json = brand.fonts or {}
    kit.logo_urls = brand.logo_urls or []
    kit.strategy = brand.strategy or {}
    kit.copy = brand.copy or {}
    kit.status = READY_FOR_REVIEW if validation.passed else FAILED
    await db.flush()


async def brand_payload(db: AsyncSession, brand: Brand) -> dict[str, Any]:
    return {
        "id": str(brand.id),
        "business_id": str(brand.business_id),
        "version": brand.version,
        "strategy": brand.strategy,
        "logo_urls": brand.logo_urls,
        "colors": brand.colors,
        "fonts": brand.fonts,
        "copy": brand.copy,
        "validation": brand.validation,
        "guidelines_pdf": brand.guidelines_pdf,
        "kit_zip_url": brand.kit_zip_url,
        "status": brand.status,
        "last_error": brand.last_error,
        "normalized_brief": brand.normalized_brief,
        "brand_package": brand.brand_package,
        "selected_logo_asset_id": brand.selected_logo_asset_id,
    }
