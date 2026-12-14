"""Durable outbox dispatch and recovery.

Payment fulfilment and other state transitions persist an outbox row in the
same transaction as the state change. Dispatch is a separate, retryable step:
if Redis or the worker is unavailable, the row stays ``pending`` and the
recovery loop re-enqueues it later. A webhook replay therefore cannot lose a
paid customer's work.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import async_session_factory
from app.logging import get_logger
from app.models.outbox import DONE, FAILED, PENDING, RUNNING, OutboxJob

log = get_logger(__name__)

MAX_ATTEMPTS = 10


async def add_outbox(
    db: AsyncSession,
    *,
    kind: str,
    payload: dict[str, Any],
    idempotency_key: str,
) -> OutboxJob:
    """Add one durable side-effect row, deduplicated by idempotency key."""
    existing = await db.scalar(
        select(OutboxJob).where(OutboxJob.idempotency_key == idempotency_key)
    )
    if existing is not None:
        return existing
    job = OutboxJob(
        kind=kind,
        payload=payload,
        idempotency_key=idempotency_key,
        status=PENDING,
        attempts=0,
        available_at=datetime.now(UTC),
    )
    db.add(job)
    await db.flush()
    return job


async def _dispatch(job: OutboxJob) -> bool:
    payload = job.payload or {}
    if job.kind == "brand_generation":
        from app.services.jobs import enqueue_brand_generation

        return await enqueue_brand_generation(uuid.UUID(str(payload["business_id"])))
    if job.kind == "asset_render":
        from app.services.jobs import enqueue_asset_render

        return await enqueue_asset_render(uuid.UUID(str(payload["brand_id"])))
    if job.kind == "website_preview":
        from app.services.jobs import enqueue_website_job

        return await enqueue_website_job(
            uuid.UUID(str(payload["website_id"])), str(payload["job_token"])
        )
    if job.kind == "website_publish":
        from app.services.jobs import enqueue_website_publish

        approval_id = payload.get("approval_id")
        return await enqueue_website_publish(
            uuid.UUID(str(payload["website_id"])),
            uuid.UUID(str(approval_id)) if approval_id else None,
        )
    if job.kind == "site_build_generate":
        from app.services.jobs import enqueue_site_build

        return await enqueue_site_build(
            uuid.UUID(str(payload["site_build_id"])), str(payload["job_token"])
        )
    if job.kind == "site_build_publish":
        from app.services.jobs import enqueue_site_build_publish

        approval_id = payload.get("approval_id")
        return await enqueue_site_build_publish(
            uuid.UUID(str(payload["site_build_id"])),
            uuid.UUID(str(approval_id)) if approval_id else None,
        )
    log.error("outbox_unknown_kind", kind=job.kind)
    return False


async def dispatch_pending(db: AsyncSession, *, limit: int = 50) -> dict[str, int]:
    """Dispatch due pending rows using the caller's session."""
    now = datetime.now(UTC)
    rows = list(
        (
            await db.execute(
                select(OutboxJob)
                .where(
                    OutboxJob.status.in_((PENDING, RUNNING)),
                    OutboxJob.available_at <= now,
                    OutboxJob.attempts < MAX_ATTEMPTS,
                )
                .order_by(OutboxJob.available_at.asc())
                .limit(limit)
                .with_for_update(skip_locked=True)
            )
        )
        .scalars()
        .all()
    )
    dispatched = 0
    for job in rows:
        job.attempts += 1
        try:
            ok = await _dispatch(job)
        except Exception as exc:  # queue/provider outage: retry later
            ok = False
            job.last_error = f"{type(exc).__name__}: {exc}"[:700]
            log.warning("outbox_dispatch_failed", kind=job.kind, exc_info=True)
        if ok:
            job.status = DONE
            job.processed_at = datetime.now(UTC)
            job.last_error = None
            dispatched += 1
        else:
            job.status = PENDING
            job.available_at = datetime.now(UTC) + timedelta(
                seconds=min(300, 15 * (2 ** min(job.attempts, 5)))
            )
            if job.attempts >= MAX_ATTEMPTS:
                job.status = FAILED
    if rows:
        await db.commit()
    return {"found": len(rows), "dispatched": dispatched}


async def dispatch_for_order(db: AsyncSession, order_id: uuid.UUID) -> int:
    """Dispatch only the rows created for one order (used after fulfilment)."""
    prefix = f"order:{order_id}:"
    rows = list(
        (
            await db.execute(
                select(OutboxJob).where(
                    OutboxJob.status.in_((PENDING, RUNNING)),
                    OutboxJob.idempotency_key.like(f"{prefix}%"),
                )
            )
        )
        .scalars()
        .all()
    )
    dispatched = 0
    for job in rows:
        job.attempts += 1
        try:
            ok = await _dispatch(job)
        except Exception:
            ok = False
            log.warning("outbox_dispatch_failed", kind=job.kind, exc_info=True)
        if ok:
            job.status = DONE
            job.processed_at = datetime.now(UTC)
            dispatched += 1
        else:
            job.status = PENDING
            job.available_at = datetime.now(UTC) + timedelta(
                seconds=min(300, 15 * (2 ** min(job.attempts, 5)))
            )
    await db.commit()
    return dispatched


async def reconcile_outbox(*, limit: int = 100) -> dict[str, int]:
    """Recovery loop entry point: dispatch due rows and revive stuck ones."""
    async with async_session_factory() as db:
        stale = datetime.now(UTC) - timedelta(minutes=10)
        revived = (
            (
                await db.execute(
                    select(OutboxJob).where(
                        OutboxJob.status == RUNNING,
                        or_(
                            OutboxJob.updated_at <= stale,
                            OutboxJob.updated_at.is_(None),
                        ),
                    )
                )
            )
            .scalars()
            .all()
        )
        for job in revived:
            job.status = PENDING
            job.available_at = datetime.now(UTC)
        if revived:
            await db.commit()
        return await dispatch_pending(db, limit=limit)
