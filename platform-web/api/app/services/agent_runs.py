"""Run Engine client helpers shared by the facade and Project projections.

The Run Engine remains the single authority for runs, tasks, and events. The
Platform API only stores a projection keyed by the Run Engine's stable run id.
"""

from __future__ import annotations

import logging
import uuid
from datetime import UTC, datetime
from typing import Any

import httpx
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.models import Business

log = logging.getLogger(__name__)

# The Run Engine owns a richer lifecycle than the local projection. Collapse it
# into the statuses the Project contract exposes.
_PROJECT_STATUS = {
    "starting": "running",
    "planning": "running",
    "executing": "running",
    "waiting_approval": "paused_needs_approval",
    "paused": "paused_needs_approval",
    "completed": "completed",
    "failed": "failed",
    "cancelled": "cancelled",
}
_TERMINAL_STATUSES = {"completed", "failed", "cancelled"}

PERMISSIONS = {
    name: "ask_first"
    for name in (
        "website",
        "social_instagram",
        "social_facebook",
        "social_linkedin",
        "social_x",
        "social_tiktok",
        "outreach_email",
        "content",
    )
}


def service_headers() -> dict[str, str]:
    settings = get_settings()
    if not settings.RUN_ENGINE_API_KEY:
        raise HTTPException(
            status_code=503, detail="Run engine service authentication is not configured"
        )
    return {"X-Agent-Key": settings.RUN_ENGINE_API_KEY}


async def start_run_for_business(
    business: Business,
    *,
    user_id: uuid.UUID,
    goal: str,
    credits_budget: int | None,
    max_iterations: int,
) -> dict[str, Any]:
    budget = min(credits_budget or business.credit_balance, business.credit_balance)
    if budget < 1:
        raise HTTPException(
            status_code=402, detail="No credits are available for an autonomous run"
        )
    settings = get_settings()
    body: dict[str, Any] = {
        "business_id": str(business.id),
        "goal": goal,
        "credits_budget": budget,
        "max_iterations": max_iterations,
        "user_id": str(user_id),
        "permissions": PERMISSIONS,
    }
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            response = await client.post(
                f"{settings.RUN_ENGINE_URL}/v1/runs", json=body, headers=service_headers()
            )
        response.raise_for_status()
        return response.json()
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="Could not start autonomous run") from exc


async def fetch_run(run_id: uuid.UUID | str) -> dict[str, Any] | None:
    """Return the authoritative Run Engine run, or None when it no longer exists."""
    settings = get_settings()
    if not settings.RUN_ENGINE_API_KEY or not settings.RUN_ENGINE_URL:
        return None
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            response = await client.get(
                f"{settings.RUN_ENGINE_URL}/v1/runs/{run_id}", headers=service_headers()
            )
        if response.status_code == 404:
            return None
        response.raise_for_status()
        return response.json()
    except httpx.HTTPError:
        log.warning("run_engine_fetch_failed", extra={"run_id": str(run_id)}, exc_info=True)
        return None


async def fetch_events(run_id: uuid.UUID | str) -> list[dict[str, Any]]:
    """Return the authoritative event stream for a run, or [] when unavailable."""
    settings = get_settings()
    if not settings.RUN_ENGINE_API_KEY or not settings.RUN_ENGINE_URL:
        return []
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            response = await client.get(
                f"{settings.RUN_ENGINE_URL}/v1/runs/{run_id}/events", headers=service_headers()
            )
        if response.status_code == 404:
            return []
        response.raise_for_status()
        payload = response.json()
        return payload if isinstance(payload, list) else []
    except httpx.HTTPError:
        log.warning("run_engine_events_fetch_failed", extra={"run_id": str(run_id)}, exc_info=True)
        return []


def _as_datetime(value: Any) -> datetime | None:
    if not isinstance(value, str) or not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


async def sync_run_projection(db: AsyncSession, run: Any) -> Any:
    """Refresh a local AgentRun projection from the Run Engine.

    The engine is authoritative; this keeps the Project run and event endpoints
    from serving a snapshot frozen at creation time. The sync is best-effort: an
    engine outage leaves the last known projection in place rather than failing
    the read.
    """
    external_id = getattr(run, "external_run_id", None)
    if not external_id:
        return run
    engine_run = await fetch_run(external_id)
    if engine_run is None:
        return run

    from app.models.project import RunEvent

    changed = False
    engine_status = str(engine_run.get("status") or "")
    projected_status = _PROJECT_STATUS.get(engine_status)
    if projected_status and projected_status != run.status:
        run.status = projected_status
        changed = True

    budget = engine_run.get("budget") or {}
    if isinstance(budget, dict):
        used = budget.get("used")
        if isinstance(used, int) and used != run.credits_used:
            run.credits_used = used
            changed = True
        total = budget.get("total")
        if isinstance(total, int) and total > 0 and total != run.credits_budget:
            run.credits_budget = total
            changed = True

    iteration = engine_run.get("iteration")
    if isinstance(iteration, int) and iteration != run.iteration_count:
        run.iteration_count = iteration
        changed = True

    reason = engine_run.get("completion_reason") or engine_run.get("goal")
    if isinstance(reason, str) and reason and reason != run.result_summary:
        run.result_summary = reason
        changed = True

    if run.status in _TERMINAL_STATUSES:
        raw_finished = engine_run.get("completed_at") or datetime.now(UTC).isoformat()
        finished_at = _as_datetime(raw_finished)
        if finished_at is not None and run.finished_at != finished_at:
            run.finished_at = finished_at
            changed = True

    # Mirror the engine event stream so /runs/{id}/events is not empty. Engine
    # event ids are stable, so re-syncing is idempotent.
    engine_events = await fetch_events(external_id)
    if engine_events:
        existing = await db.execute(select(RunEvent).where(RunEvent.agent_run_id == run.id))
        rows = list(existing.scalars().all())
        by_id = {event.id: event for event in rows}
        taken = {event.seq for event in rows}
        next_seq = max(taken, default=0)
        for index, item in enumerate(engine_events, start=1):
            raw_id = item.get("id")
            try:
                event_id = uuid.UUID(str(raw_id))
            except (TypeError, ValueError):
                event_id = uuid.uuid4()
            event = by_id.get(event_id)
            metadata_value = item.get("metadata")
            metadata = metadata_value if isinstance(metadata_value, dict) else {}
            event_name = metadata.get("task_type")
            credits_used = metadata.get("credits_used")
            payload = {
                "message": item.get("message"),
                "task_id": item.get("task_id"),
                "metadata": metadata,
            }
            if event is None:
                # Prefer the engine's position, but never collide with a
                # sequence already claimed by a local row.
                seq = index if index not in taken else next_seq + 1
                taken.add(seq)
                next_seq = max(next_seq, seq)
                db.add(
                    RunEvent(
                        id=event_id,
                        agent_run_id=run.id,
                        seq=seq,
                        event_type=str(item.get("event_type") or "event")[:32],
                        event_name=event_name if isinstance(event_name, str) else None,
                        payload=payload,
                        credits_delta=credits_used if isinstance(credits_used, int) else 0,
                    )
                )
                changed = True
            else:
                if event.seq != index and index not in (taken - {event.seq}):
                    taken.discard(event.seq)
                    taken.add(index)
                    event.seq = index
                    changed = True
                if event.payload != payload:
                    event.payload = payload
                    changed = True

    if changed:
        db.add(run)
        await db.commit()
        await db.refresh(run)
    return run
