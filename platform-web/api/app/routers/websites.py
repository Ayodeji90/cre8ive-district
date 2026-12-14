import uuid
from datetime import datetime
from typing import Any
from urllib.parse import quote

import httpx
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.config import get_settings
from app.db import get_db
from app.models import User, Website
from app.models.project import Project, SiteBuild
from app.ownership import assert_business_owner
from app.services import website_gen

router = APIRouter(prefix="/websites", tags=["websites"])


@router.get("/preview/{site_id}/{page_path:path}")
async def proxy_website_preview(
    site_id: uuid.UUID,
    page_path: str,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Response:
    website = await db.scalar(select(Website).where(Website.site_id == str(site_id)))
    build = await db.scalar(select(SiteBuild).where(SiteBuild.sandbox_id == str(site_id)))
    if website is None and build is None:
        raise HTTPException(status_code=404, detail="Website preview not found")
    if website is not None:
        await assert_business_owner(db, website.business_id, user)
        if website.status not in {"preview_ready", "publishing", "deployed"}:
            raise HTTPException(status_code=404, detail="Website preview is not available")
    if build is not None:
        project = await db.get(Project, build.project_id)
        if project is None or project.user_id != user.id:
            raise HTTPException(status_code=404, detail="Website preview not found")
        if build.build_status not in {"preview_ready", "publishing", "published"}:
            raise HTTPException(status_code=404, detail="Website preview is not available")

    relative = page_path.replace("\\", "/").lstrip("/")
    if not relative or any(part in {"", ".", ".."} for part in relative.split("/")):
        raise HTTPException(status_code=404, detail="Preview page not found")
    settings = get_settings()
    if relative.startswith("assets/"):
        upstream_path = f"/v1/websites/{site_id}/preview/assets/{quote(relative[7:], safe='/')}"
    else:
        page_slug = relative[:-5] if relative.endswith(".html") else relative
        if "/" in page_slug:
            raise HTTPException(status_code=404, detail="Preview page not found")
        upstream_path = f"/v1/websites/{site_id}/preview/{quote(page_slug, safe='')}"

    try:
        async with httpx.AsyncClient(
            base_url=settings.WEBSITE_AGENT_URL.rstrip("/"),
            headers={"X-Agent-Key": settings.WEBSITE_AGENT_API_KEY},
            timeout=httpx.Timeout(30.0, connect=5.0),
        ) as client:
            upstream = await client.get(upstream_path)
            upstream.raise_for_status()
    except httpx.HTTPStatusError as exc:
        if exc.response.status_code == 404:
            raise HTTPException(status_code=404, detail="Preview content not found") from exc
        raise HTTPException(status_code=502, detail="Preview service unavailable") from exc
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="Preview service unavailable") from exc

    content_type = upstream.headers.get("content-type", "application/octet-stream")
    content = upstream.content
    if content_type.startswith("text/html"):
        preview_base = f"/api/websites/preview/{site_id}/"
        content = content.replace(
            b"</head>",
            f'<base href="{preview_base}"></head>'.encode(),
            1,
        )
    return Response(
        content=content,
        media_type=content_type.split(";", 1)[0],
        headers={"X-Content-Type-Options": "nosniff"},
    )


class GenerateWebsiteRequest(BaseModel):
    business_id: uuid.UUID


class WebsiteStatusResponse(BaseModel):
    business_id: uuid.UUID
    status: str
    preview_url: str | None = None
    deployment_url: str | None = None
    custom_domain: str | None = None
    pages: list[dict[str, Any]] = []
    lighthouse: dict[str, Any] | None = None
    approval_id: uuid.UUID | None = None
    published_at: datetime | None = None
    attempt_count: int = 0
    last_attempt_at: datetime | None = None
    last_error: str | None = None
    updated_at: datetime
    publish_enabled: bool = False


async def _queue_preview(db: AsyncSession, business_id: uuid.UUID, user: User) -> dict[str, Any]:
    await assert_business_owner(db, business_id, user)
    try:
        return await website_gen.queue_website_generation(db, business_id)
    except website_gen.WebsiteGenerationError as exc:
        detail = str(exc)
        code = 402 if "not entitled" in detail.lower() else 500
        raise HTTPException(status_code=code, detail=detail) from exc


@router.post("/generate-preview", status_code=status.HTTP_202_ACCEPTED)
async def generate_preview(
    payload: GenerateWebsiteRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    return await _queue_preview(db, payload.business_id, user)


@router.post("/generate-and-deploy", status_code=status.HTTP_202_ACCEPTED)
async def generate_and_deploy_compat(
    payload: GenerateWebsiteRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Deprecated alias: readiness and this route now produce a draft preview.

    Publication is only available through an owner approval and the publish
    route. The name is retained for clients during the migration window.
    """
    result = await _queue_preview(db, payload.business_id, user)
    result["deprecated_route"] = True
    result["publication_requires_approval"] = True
    return result


@router.post("/{business_id}/retry", status_code=status.HTTP_202_ACCEPTED)
async def retry_website_generation(
    business_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    await assert_business_owner(db, business_id, user)
    website = await db.scalar(
        select(Website)
        .where(Website.business_id == business_id)
        .order_by(Website.created_at.desc())
    )
    if website is None:
        raise HTTPException(status_code=404, detail="No website job exists for this business")
    if website.status not in {"failed", "queued"}:
        raise HTTPException(status_code=409, detail="Only a failed or queued draft can be retried")
    return await _queue_preview(db, business_id, user)


@router.post("/{business_id}/publish", status_code=status.HTTP_202_ACCEPTED)
async def publish_website(
    business_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Explicitly approve and publish the reviewed preview."""
    await assert_business_owner(db, business_id, user)
    if not get_settings().WEBSITE_PUBLISH_ENABLED:
        raise HTTPException(status_code=503, detail="Website publishing is disabled.")
    try:
        return await website_gen.request_publication(db, business_id, user_id=user.id)
    except website_gen.WebsiteGenerationError as exc:
        detail = str(exc)
        code = 402 if "not entitled" in detail.lower() else 409
        raise HTTPException(status_code=code, detail=detail) from exc


@router.get("/{business_id}/status", response_model=WebsiteStatusResponse)
async def get_website_status(
    business_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> WebsiteStatusResponse:
    await assert_business_owner(db, business_id, user)
    stmt = (
        select(Website)
        .where(Website.business_id == business_id)
        .order_by(Website.created_at.desc())
    )
    result = await db.execute(stmt)
    website = result.scalars().first()
    if not website:
        raise HTTPException(status_code=404, detail="No website found for this business")

    publish_enabled = get_settings().WEBSITE_PUBLISH_ENABLED
    return WebsiteStatusResponse(
        business_id=website.business_id,
        status=(
            website.status
            if publish_enabled or website.status not in {"deployed", "publishing"}
            else "preview_ready"
        ),
        preview_url=website.preview_url,
        deployment_url=website.deployment_url if publish_enabled else None,
        custom_domain=website.custom_domain if publish_enabled else None,
        pages=website.pages or [],
        lighthouse=website.lighthouse,
        approval_id=website.approval_id,
        published_at=website.published_at if publish_enabled else None,
        attempt_count=website.attempt_count,
        last_attempt_at=website.last_attempt_at,
        last_error=website.last_error,
        updated_at=website.updated_at,
        publish_enabled=publish_enabled,
    )
