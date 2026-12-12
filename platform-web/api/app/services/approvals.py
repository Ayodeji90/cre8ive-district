"""Decision and execution lifecycle for approval-queue items.

A decision is not an executed action. The legacy ``status`` field mirrors the
canonical ``decision`` so the two views cannot disagree, while
``execution_status`` records whether a capability actually ran.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy.ext.asyncio import AsyncSession

from app.logging import get_logger
from app.models import ApprovalItem, Website
from app.models.project import SiteBuild

log = get_logger(__name__)


class ApprovalError(RuntimeError):
    pass


class ApprovalConflict(ApprovalError):
    pass


async def decide_approval(
    db: AsyncSession,
    item: ApprovalItem,
    *,
    reviewer_id: uuid.UUID,
    decision: str,
    reviewer_note: str | None = None,
    edited_summary: str | None = None,
) -> ApprovalItem:
    if item.decision is not None or item.status != "pending":
        raise ApprovalConflict("This approval is no longer pending")
    if decision not in {"approved", "rejected"}:
        raise ApprovalError(f"Unknown approval decision: {decision}")

    if edited_summary is not None:
        summary = edited_summary.strip()
        if not summary:
            raise ApprovalError("Edited approval summary cannot be empty")
        item.payload_json = {**(item.payload_json or {}), "summary": summary}

    item.decision = decision
    # Keep the legacy mirror in sync; do not leave a decided item 'pending'.
    item.status = decision
    item.reviewer_id = reviewer_id
    item.decided_at = datetime.now(UTC)
    if reviewer_note is not None:
        item.reviewer_note = reviewer_note

    if decision == "approved":
        await _dispatch(db, item)

    await db.commit()
    await db.refresh(item)
    return item


async def _dispatch(db: AsyncSession, item: ApprovalItem) -> None:
    payload = item.payload_json or {}
    if item.action_type == "deploy_site" and payload.get("site_build_id"):
        from app.services.site_builds import SiteBuildError, queue_publish

        build = await db.get(SiteBuild, uuid.UUID(str(payload["site_build_id"])))
        if build is None:
            item.execution_status = "failed"
            item.execution_outcome = {"error": "Site build no longer exists"}
            return
        try:
            await queue_publish(db, build, approval_id=item.id)
        except SiteBuildError as exc:
            item.execution_status = "failed"
            item.execution_outcome = {"error": str(exc)}
            return
        if build.build_status == "publishing":
            item.execution_status = "queued"
            item.execution_outcome = {
                "site_build_id": str(build.id),
                "queued_at": datetime.now(UTC).isoformat(),
            }
        else:
            item.execution_status = "failed"
            item.execution_outcome = {"error": build.build_error or "Publication was not queued"}
        return

    if item.action_type == "deploy_site" and payload.get("website_id"):
        from app.services.jobs import enqueue_website_publish

        website = await db.get(Website, uuid.UUID(str(payload["website_id"])))
        if website is None:
            item.execution_status = "failed"
            item.execution_outcome = {"error": "Website no longer exists"}
            return
        website.approval_id = item.id
        queued = await enqueue_website_publish(website.id, item.id)
        item.execution_status = "queued" if queued else "failed"
        item.execution_outcome = {
            "website_id": str(website.id),
            "queued": queued,
        }
        return

    # No capability is wired for this action type yet. The decision is recorded
    # but the row must not imply the action ran.
    item.execution_status = "not_started"
    item.execution_outcome = None
    log.info("approval_without_executor", action_type=item.action_type, approval_id=str(item.id))
