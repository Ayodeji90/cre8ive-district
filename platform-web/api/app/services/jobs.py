"""Background job enqueueing (arq / Redis).

Every enqueue is keyed where the work is durable so retries cannot create
duplicate work. A queue outage returns ``False``; callers persist that state and
the outbox/recovery loops retry later.
"""

import uuid

from app.config import get_settings
from app.logging import get_logger

log = get_logger(__name__)


async def _enqueue(name: str, *args, job_id: str | None = None) -> bool:
    try:
        from arq import create_pool
        from arq.connections import RedisSettings

        redis = await create_pool(RedisSettings.from_dsn(get_settings().REDIS_URL))
        try:
            job = await redis.enqueue_job(name, *args, _job_id=job_id)
        finally:
            await redis.aclose()
        # ``None`` means arq already holds a job with this id. Report it as not
        # enqueued so callers keep the durable row pending instead of marking
        # lost work as done.
        return job is not None
    except Exception:
        log.warning("job_enqueue_failed", job=name, exc_info=True)
        return False


async def enqueue_brand_generation(business_id: uuid.UUID) -> bool:
    """Queue the brand pipeline; never fails the caller if the queue is down."""
    ok = await _enqueue(
        "generate_brand_job",
        str(business_id),
        job_id=f"brand-generation:{business_id}",
    )
    if not ok:
        log.warning("brand_generation_enqueue_failed", business_id=str(business_id))
    return ok


async def enqueue_market_research(research_run_id: uuid.UUID) -> bool:
    ok = await _enqueue(
        "market_research_job",
        str(research_run_id),
        job_id=f"market-research:{research_run_id}",
    )
    if not ok:
        log.warning("market_research_enqueue_failed", research_run_id=str(research_run_id))
    return ok


async def enqueue_asset_render(brand_id: uuid.UUID) -> bool:
    ok = await _enqueue("render_assets_job", str(brand_id), job_id=f"asset-render:{brand_id}")
    if not ok:
        log.warning("asset_render_enqueue_failed", brand_id=str(brand_id))
    return ok


async def enqueue_website_job(website_id: uuid.UUID, job_token: str) -> bool:
    """Queue one durable website preview job. The token makes retries idempotent."""
    ok = await _enqueue(
        "generate_website_job",
        str(website_id),
        job_token,
        job_id=f"website-preview:{website_id}:{job_token}",
    )
    if not ok:
        log.warning("website_generation_enqueue_failed", website_id=str(website_id))
    return ok


async def enqueue_website_publish(
    website_id: uuid.UUID, approval_id: uuid.UUID | None = None
) -> bool:
    if not get_settings().WEBSITE_PUBLISH_ENABLED:
        log.warning("website_publish_disabled", website_id=str(website_id))
        return False
    job_id = f"website-publish:{website_id}:{approval_id or 'owner'}"
    ok = await _enqueue(
        "publish_website_job",
        str(website_id),
        str(approval_id) if approval_id else None,
        job_id=job_id,
    )
    if not ok:
        log.warning("website_publish_enqueue_failed", website_id=str(website_id))
    return ok


async def enqueue_site_build(site_build_id: uuid.UUID, job_token: str) -> bool:
    ok = await _enqueue(
        "build_site_build_job",
        str(site_build_id),
        job_token,
        job_id=f"site-build:{site_build_id}:{job_token}",
    )
    if not ok:
        log.warning("site_build_enqueue_failed", site_build_id=str(site_build_id))
    return ok


async def enqueue_site_build_publish(
    site_build_id: uuid.UUID, approval_id: uuid.UUID | None = None
) -> bool:
    if not get_settings().WEBSITE_PUBLISH_ENABLED:
        log.warning("site_build_publish_disabled", site_build_id=str(site_build_id))
        return False
    ok = await _enqueue(
        "publish_site_build_job",
        str(site_build_id),
        str(approval_id) if approval_id else None,
        job_id=f"site-build-publish:{site_build_id}:{approval_id or 'owner'}",
    )
    if not ok:
        log.warning("site_build_publish_enqueue_failed", site_build_id=str(site_build_id))
    return ok
