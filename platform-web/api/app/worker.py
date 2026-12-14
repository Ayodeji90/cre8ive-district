"""arq background worker.

Run with: `arq app.worker.WorkerSettings`
"""

import asyncio
import re
import uuid
from datetime import UTC, datetime

import redis.asyncio as aioredis
from arq.connections import RedisSettings
from sqlalchemy import select

from app.config import get_settings
from app.db import async_session_factory
from app.events import EventBus
from app.llm.factory import get_ai_service
from app.logging import configure_logging, get_logger
from app.models import Brand, Review, Website
from app.models.project import SiteBuild
from app.services.assets import render_brand_assets
from app.services.brand_gen import (
    READY_FOR_REVIEW,
    create_brand_job,
    generate_brand,
    reconcile_brand_jobs,
)
from app.services.concepts import execute_research_run, reconcile_research_runs
from app.services.delivery import DeliveryError, send_delivery
from app.services.jobs import enqueue_asset_render
from app.services.outbox import reconcile_outbox
from app.services.site_builds import (
    SiteBuildSuperseded,
    build_site_build,
    publish_site_build,
    reconcile_site_builds,
)
from app.services.storage import build_storage
from app.services.website_gen import (
    WebsiteJobSuperseded,
    generate_preview_for_business,
    publish_website_for_business,
    reconcile_website_jobs,
)

log = get_logger(__name__)
WEBSITE_MAX_JOB_ATTEMPTS = 3
BRAND_MAX_JOB_ATTEMPTS = 3
SITE_BUILD_MAX_ATTEMPTS = 3


async def startup(ctx: dict) -> None:
    settings = get_settings()
    configure_logging(settings.ENV)
    ctx["settings"] = settings
    ctx["storage"] = build_storage(settings)
    ctx["ai"] = get_ai_service(settings)
    redis = aioredis.from_url(settings.REDIS_URL, encoding="utf-8", decode_responses=True)
    ctx["redis"] = redis
    ctx["event_bus"] = EventBus(redis)
    ctx["website_recovery_task"] = asyncio.create_task(_recovery_loop())


async def shutdown(ctx: dict) -> None:
    recovery_task = ctx.get("website_recovery_task")
    if recovery_task is not None:
        recovery_task.cancel()
        await asyncio.gather(recovery_task, return_exceptions=True)
    redis = ctx.get("redis")
    if redis is not None:
        await redis.aclose()


async def generate_brand_job(ctx: dict, business_id: str) -> str:
    business_uuid = uuid.UUID(business_id)
    async with async_session_factory() as db:
        brand = await create_brand_job(db, business_uuid)
        if brand.status == READY_FOR_REVIEW and brand.validation.get("passed"):
            return str(brand.id)
        try:
            brand = await generate_brand(
                db, ctx["ai"], business_uuid, event_bus=ctx["event_bus"], brand=brand
            )
        except Exception:
            async with async_session_factory() as recovery_db:
                current = await recovery_db.get(Brand, brand.id)
                if current is not None and current.status == "failed":
                    if current.attempt_count < BRAND_MAX_JOB_ATTEMPTS:
                        from app.services.outbox import add_outbox

                        await add_outbox(
                            recovery_db,
                            kind="brand_generation",
                            payload={"business_id": business_id},
                            idempotency_key=(f"brand-retry:{brand.id}:{current.attempt_count}"),
                        )
                        await recovery_db.commit()
            raise
    if brand.status == READY_FOR_REVIEW:
        await enqueue_asset_render(brand.id)
        from app.services.website_gen import WebsiteGenerationError, queue_website_generation

        async with async_session_factory() as website_db:
            try:
                await queue_website_generation(website_db, brand.business_id)
            except WebsiteGenerationError:
                log.warning(
                    "website_handoff_waiting_for_entitlement_or_state",
                    business_id=str(brand.business_id),
                    exc_info=True,
                )
    return str(brand.id)


async def market_research_job(ctx: dict, research_run_id: str) -> str:
    async with async_session_factory() as db:
        concept = await execute_research_run(db, ctx["ai"], uuid.UUID(research_run_id))
        if concept.research_run_id is not None:
            from app.models import Conversation, MarketResearchRun

            research_run = await db.get(MarketResearchRun, concept.research_run_id)
            if research_run is not None and research_run.conversation_id is not None:
                conversation = await db.get(Conversation, research_run.conversation_id)
                if conversation is not None:
                    import json

                    await ctx["redis"].set(
                        f"chat:{conversation.id}",
                        json.dumps(conversation.context or {}),
                        ex=86_400,
                    )
        await ctx["event_bus"].publish(
            "business_concept_ready",
            {
                "business_id": str(concept.business_id),
                "concept_id": str(concept.id),
                "research_run_id": research_run_id,
            },
        )
        return str(concept.id)


async def generate_website_job(ctx: dict, website_id: str, job_token: str) -> str:
    website_uuid = uuid.UUID(website_id)
    async with async_session_factory() as db:
        website = await db.scalar(
            select(Website).where(Website.id == website_uuid).with_for_update()
        )
        if website is None:
            log.error("website_job_row_missing", website_id=website_id)
            return "missing"
        if website.job_token != job_token or website.status in {"deployed", "preview_ready"}:
            log.info("website_job_superseded", website_id=website_id)
            return "superseded"
        if website.status != "queued":
            return website.status
        website.status = "generating"
        website.attempt_count += 1
        website.last_attempt_at = datetime.now(UTC)
        website.last_error = None
        await db.commit()
        business_uuid = website.business_id
        try:
            result = await generate_preview_for_business(
                db,
                business_uuid,
                website_id=website_uuid,
                expected_job_token=job_token,
            )
            return result["status"]
        except WebsiteJobSuperseded:
            return "superseded"
        except Exception:
            error = _error_summary(ctx.get("settings"))
            await db.rollback()
            current = await db.scalar(
                select(Website).where(Website.id == website_uuid).with_for_update()
            )
            if current is not None and current.job_token == job_token:
                if current.status in {"deployed", "preview_ready"}:
                    return current.status
                current.last_error = error
                current.status = (
                    "failed" if current.attempt_count >= WEBSITE_MAX_JOB_ATTEMPTS else "queued"
                )
                await db.commit()
            log.exception(
                "website_preview_failed",
                website_id=website_id,
                attempt_count=current.attempt_count if current else None,
            )
            raise


async def publish_website_job(ctx: dict, website_id: str, approval_id: str | None = None) -> str:
    from app.config import get_settings

    if not get_settings().WEBSITE_PUBLISH_ENABLED:
        log.warning("website_publish_job_blocked", website_id=website_id)
        async with async_session_factory() as db:
            website = await db.get(Website, uuid.UUID(website_id))
            if website is not None and website.status == "publishing":
                website.status = "preview_ready"
                website.last_error = "Publishing is disabled; preview remains private."
                await db.commit()
        return "disabled"
    async with async_session_factory() as db:
        website = await db.get(Website, uuid.UUID(website_id))
        if website is None:
            return "missing"
        result = await publish_website_for_business(
            db,
            website.business_id,
            website_id=website.id,
            approval_id=uuid.UUID(approval_id) if approval_id else website.approval_id,
        )
    return result["status"]


def _error_summary(settings=None) -> str:
    import sys

    exc = sys.exc_info()[1]
    if exc is None:
        return "Website generation failed."
    detail = " ".join(str(exc).split())
    detail = re.sub(r"(?i)(bearer\s+)[^\s,;]+", r"\1[redacted]", detail)
    detail = re.sub(r"(?i)(token=)[^&\s]+", r"\1[redacted]", detail)
    detail = re.sub(r"(?i)(api[_-]?key=)[^&\s]+", r"\1[redacted]", detail)
    for secret in (
        getattr(settings, "OPENROUTER_API_KEY", ""),
        getattr(settings, "VERCEL_TOKEN", ""),
        getattr(settings, "SERVICE_API_KEY", ""),
        getattr(settings, "DATABASE_URL", ""),
    ):
        if secret:
            detail = detail.replace(secret, "[redacted]")
    return f"{type(exc).__name__}: {detail[:700]}" if detail else type(exc).__name__


async def _recovery_loop() -> None:
    while True:
        try:
            result = await reconcile_website_jobs()
            if result["found"]:
                log.info("website_jobs_reconciled", **result)
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("website_job_reconciliation_failed")
        try:
            outbox_result = await reconcile_outbox()
            if outbox_result["found"]:
                log.info("outbox_reconciled", **outbox_result)
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("outbox_reconciliation_failed")
        try:
            brand_result = await reconcile_brand_jobs()
            if brand_result["found"]:
                log.info("brand_jobs_reconciled", **brand_result)
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("brand_job_reconciliation_failed")
        try:
            build_result = await reconcile_site_builds()
            if build_result["found"]:
                log.info("site_build_jobs_reconciled", **build_result)
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("site_build_job_reconciliation_failed")
        try:
            research_result = await reconcile_research_runs()
            if research_result["found"]:
                log.info("market_research_reconciled", **research_result)
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("market_research_reconciliation_failed")
        await asyncio.sleep(30)


async def build_site_build_job(ctx: dict, site_build_id: str, job_token: str) -> str:
    async with async_session_factory() as db:
        build = await db.get(SiteBuild, uuid.UUID(site_build_id))
        if build is None:
            return "missing"
        if build.job_token != job_token:
            return "superseded"
        try:
            result = await build_site_build(db, build.id, job_token)
            return result["status"]
        except SiteBuildSuperseded:
            return "superseded"
        except Exception:
            await db.rollback()
            current = await db.get(SiteBuild, uuid.UUID(site_build_id))
            if current is not None:
                current.build_error = _error_summary(ctx.get("settings"))
                current.build_status = (
                    "failed"
                    if (current.attempt_count or 0) >= SITE_BUILD_MAX_ATTEMPTS
                    else "queued"
                )
                await db.commit()
            raise


async def publish_site_build_job(
    ctx: dict, site_build_id: str, approval_id: str | None = None
) -> str:
    from app.config import get_settings

    if not get_settings().WEBSITE_PUBLISH_ENABLED:
        log.warning("site_build_publish_job_blocked", site_build_id=site_build_id)
        async with async_session_factory() as db:
            build = await db.get(SiteBuild, uuid.UUID(site_build_id))
            if build is not None and build.build_status == "publishing":
                build.build_status = "preview_ready"
                build.build_error = "Publishing is disabled; preview remains private."
                await db.commit()
        return "disabled"
    async with async_session_factory() as db:
        result = await publish_site_build(
            db,
            uuid.UUID(site_build_id),
            uuid.UUID(approval_id) if approval_id else None,
        )
    return result["status"]


async def render_assets_job(ctx: dict, brand_id: str) -> str:
    async with async_session_factory() as db:
        brand = await db.get(Brand, uuid.UUID(brand_id))
        if brand is None:
            raise ValueError(f"Brand {brand_id} not found")
        if brand.status == "failed" or brand.validation.get("passed") is False:
            log.warning("asset_render_skipped_invalid_brand", brand_id=brand_id)
            return brand_id
        await render_brand_assets(db, brand, ctx["storage"])

        review = (
            (
                await db.execute(
                    select(Review)
                    .where(Review.brand_id == brand.id, Review.status == "approved")
                    .order_by(Review.created_at.desc())
                )
            )
            .scalars()
            .first()
        )
        order_id = review.order_id if review else None

    if order_id is not None:
        async with async_session_factory() as db:
            try:
                await send_delivery(db, order_id, storage=ctx["storage"], settings=ctx["settings"])
            except DeliveryError:
                log.warning("auto_delivery_failed", order_id=str(order_id), exc_info=True)
    return brand_id


async def send_delivery_job(ctx: dict, order_id: str) -> str:
    async with async_session_factory() as db:
        result = await send_delivery(
            db, uuid.UUID(order_id), storage=ctx["storage"], settings=ctx["settings"]
        )
    return result["status"]


class WorkerSettings:
    functions = [
        generate_brand_job,
        market_research_job,
        generate_website_job,
        publish_website_job,
        build_site_build_job,
        publish_site_build_job,
        render_assets_job,
        send_delivery_job,
    ]
    on_startup = startup
    on_shutdown = shutdown
    redis_settings = RedisSettings.from_dsn(get_settings().REDIS_URL)
    max_tries = max(WEBSITE_MAX_JOB_ATTEMPTS, BRAND_MAX_JOB_ATTEMPTS, SITE_BUILD_MAX_ATTEMPTS)
    job_timeout = 600
    # Deterministic job ids make retries idempotent; do not retain completed
    # results, or a recovered job could be blocked by a stale id.
    keep_result = 0
