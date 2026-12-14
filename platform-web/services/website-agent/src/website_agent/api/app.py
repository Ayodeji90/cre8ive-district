from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from typing import Any
from uuid import UUID

from fastapi import Depends, FastAPI, Header, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, Response
from pydantic import BaseModel, ConfigDict

from website_agent.application.generator import ContentGenerator, NvidiaNimWebsiteCopyClient
from website_agent.config import get_settings
from website_agent.domain.spec import (
    DeploymentResult,
    GenerateWebsiteRequest,
    GenerateWebsiteResponse,
    SiteSpec,
)
from website_agent.persistence.repository import SiteJobRepository
from website_agent.providers.vercel import create_vercel_deployer
from website_agent.quality.checker import WebsiteQualityChecker
from website_agent.rendering.assembler import LayoutAssembler

logger = logging.getLogger("website_agent.api")
settings = get_settings()

site_repo: SiteJobRepository | None = (
    SiteJobRepository(settings.DATABASE_URL) if not settings.USE_IN_MEMORY_REPO else None
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    if site_repo:
        await site_repo.initialize()
    yield
    if site_repo:
        await site_repo.close()


app = FastAPI(
    title="Cre8ive District Website Agent",
    description="Autonomous brand-matched website generation and deployment service",
    version="0.1.0",
    lifespan=lifespan,
)

cors_origins = [o.strip() for o in settings.CORS_ORIGINS.split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins or ["http://localhost:3000", "http://localhost:3001"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Services
copy_client = (
    None
    if settings.AI_STUB or not settings.NVIDIA_NIM_API_KEY or not settings.nvidia_nim_models
    else NvidiaNimWebsiteCopyClient(
        settings.NVIDIA_NIM_API_KEY,
        settings.NVIDIA_NIM_API_BASE,
        settings.nvidia_nim_models,
    )
)
generator = ContentGenerator(stub_mode=settings.AI_STUB, llm_client=copy_client)
assembler = LayoutAssembler()
quality_checker = WebsiteQualityChecker()
deployer = create_vercel_deployer(settings)

# In-memory storage for preview and deployment
_generated_sites: dict[UUID, SiteSpec] = {}
_generated_files: dict[UUID, dict[str, str]] = {}
_generated_quality: dict[UUID, dict[str, Any]] = {}
_generated_deployments: dict[UUID, DeploymentResult] = {}


async def require_service_key(
    x_agent_key: str | None = Header(default=None, alias="X-Agent-Key"),
) -> None:
    if settings.ENV == "production" or settings.SERVICE_API_KEY:
        if not x_agent_key or x_agent_key != settings.SERVICE_API_KEY:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or missing service key",
            )


class DeployRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    site_id: UUID
    idempotency_key: str | None = None


@app.get("/health", tags=["health"])
async def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": settings.SERVICE_NAME,
        "ai_stub": settings.AI_STUB,
        "deploy_stub": settings.DEPLOY_STUB,
        "domain_suffix": settings.PRIMARY_DOMAIN_SUFFIX,
    }


@app.get("/v1/ping", tags=["health"], dependencies=[Depends(require_service_key)])
async def ping() -> dict[str, Any]:
    """Authenticated liveness probe: proves reachability and key agreement."""
    return {"status": "ok", "service": settings.SERVICE_NAME}


@app.get("/ready", tags=["health"])
async def ready() -> dict[str, Any]:
    db_ready = True
    if site_repo:
        try:
            from sqlalchemy import text

            async with site_repo._session_factory() as session:
                await session.execute(text("SELECT 1"))
        except Exception as exc:
            db_ready = False
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Database is unavailable",
            ) from exc
    ai_ready = bool(settings.AI_STUB or (copy_client is not None))
    deploy_ready = bool(settings.DEPLOY_STUB or settings.VERCEL_TOKEN)
    deploy_configured = not settings.WEBSITE_PUBLISH_ENABLED or deploy_ready
    return {
        "status": "ready" if db_ready and ai_ready and deploy_configured else "degraded",
        "service": settings.SERVICE_NAME,
        "capabilities": {
            "database": "ready" if db_ready else "unavailable",
            "ai": "ready" if ai_ready else "not_configured",
            "deployment": (
                "disabled"
                if not settings.WEBSITE_PUBLISH_ENABLED
                else "ready"
                if deploy_ready
                else "not_configured"
            ),
            "website_publish_enabled": settings.WEBSITE_PUBLISH_ENABLED,
        },
    }


@app.post(
    "/v1/websites/generate",
    response_model=GenerateWebsiteResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["websites"],
    dependencies=[Depends(require_service_key)],
)
async def generate_website(payload: GenerateWebsiteRequest) -> GenerateWebsiteResponse:
    # 1. Generate SiteSpec
    spec = await generator.generate_site_spec(
        brand=payload.brand,
        business=payload.business,
        theme=payload.theme,
        subdomain=payload.subdomain,
        custom_domain=payload.custom_domain,
    )

    # 2. Assemble file tree
    files = assembler.assemble(spec)

    # 3. Quality check
    quality_report = quality_checker.check(files)

    # Store for preview/deploy
    _generated_sites[spec.site_id] = spec
    _generated_files[spec.site_id] = files
    _generated_quality[spec.site_id] = quality_report.model_dump(mode="json")

    if site_repo:
        try:
            await site_repo.save_site(
                site_id=spec.site_id,
                business_id=payload.business.business_id,
                spec_dict=spec.model_dump(mode="json"),
                files_dict=files,
                quality_dict=quality_report.model_dump(mode="json"),
            )
        except Exception as exc:
            if settings.ENV == "production":
                raise HTTPException(
                    status_code=500,
                    detail=f"Failed to persist site to repository: {exc}",
                ) from exc
            logger.warning("Could not persist site to repository: %s", exc)

    page_slugs = [p.slug for p in spec.pages]

    return GenerateWebsiteResponse(
        site_id=spec.site_id,
        spec=spec,
        pages=page_slugs,
        quality=quality_report,
        preview_url=f"/v1/websites/{spec.site_id}/preview/index",
        deployment=None,
    )


@app.post(
    "/v1/websites/deploy",
    response_model=DeploymentResult,
    tags=["websites"],
    dependencies=[Depends(require_service_key)],
)
async def deploy_website(payload: DeployRequest) -> DeploymentResult:
    if not settings.WEBSITE_PUBLISH_ENABLED:
        raise HTTPException(status_code=503, detail="Website publishing is disabled.")
    previous = _generated_deployments.get(payload.site_id)
    if previous is not None:
        return previous
    idempotency_key = payload.idempotency_key or str(payload.site_id)
    if site_repo:
        persisted = await site_repo.get_deployment_by_key(idempotency_key)
        if persisted:
            result = DeploymentResult.model_validate(persisted)
            _generated_deployments[payload.site_id] = result
            return result
    site = _generated_sites.get(payload.site_id)
    files = _generated_files.get(payload.site_id)

    if (not site or not files) and site_repo:
        job = await site_repo.get_site(payload.site_id)
        if job and job.spec_json and job.files_json:
            site = SiteSpec.model_validate(job.spec_json)
            files = job.files_json
            _generated_sites[payload.site_id] = site
            _generated_files[payload.site_id] = files

    if not site or not files:
        raise HTTPException(
            status_code=404,
            detail=f"Site with id {payload.site_id} not found. Generate the site first.",
        )

    quality = _generated_quality.get(payload.site_id)
    if quality is None and site_repo:
        job = await site_repo.get_site(payload.site_id)
        if job and job.quality_json:
            quality = job.quality_json
    if not quality or quality.get("passed") is not True:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Website quality checks must pass before publication",
        )

    result = await deployer.deploy(
        site,
        files,
        idempotency_key=idempotency_key,
    )
    _generated_deployments[payload.site_id] = result

    if site_repo:
        try:
            await site_repo.save_deployment_by_key(
                idempotency_key,
                payload.site_id,
                result.model_dump(mode="json"),
            )
            await site_repo.update_deployment(
                site_id=payload.site_id,
                deployment_dict=result.model_dump(mode="json"),
            )
        except Exception as exc:
            if settings.ENV == "production":
                raise HTTPException(
                    status_code=500,
                    detail=f"Failed to persist deployment to repository: {exc}",
                ) from exc
            logger.warning("Could not persist deployment to repository: %s", exc)

    return result


@app.post(
    "/v1/websites/generate-and-deploy",
    response_model=GenerateWebsiteResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["websites"],
    dependencies=[Depends(require_service_key)],
)
async def generate_and_deploy(payload: GenerateWebsiteRequest) -> GenerateWebsiteResponse:
    gen_response = await generate_website(payload)
    gen_response.deployment = None
    return gen_response


@app.get(
    "/v1/websites/{site_id}/preview/{page_slug}",
    response_class=HTMLResponse,
    tags=["preview"],
    dependencies=[Depends(require_service_key)],
)
async def preview_page(site_id: UUID, page_slug: str) -> HTMLResponse:
    files = _generated_files.get(site_id)
    if not files and site_repo:
        job = await site_repo.get_site(site_id)
        if job and job.files_json:
            files = job.files_json
            _generated_files[site_id] = files

    if not files:
        raise HTTPException(status_code=404, detail="Site not found")

    filename = f"{page_slug}.html" if not page_slug.endswith(".html") else page_slug
    content = files.get(filename)
    if not content:
        raise HTTPException(status_code=404, detail=f"Page {filename} not found")

    return HTMLResponse(content=content)


@app.get(
    "/v1/websites/{site_id}/preview/assets/{asset_path:path}",
    tags=["preview"],
    dependencies=[Depends(require_service_key)],
)
async def preview_asset(site_id: UUID, asset_path: str) -> Response:
    files = _generated_files.get(site_id)
    if not files and site_repo:
        job = await site_repo.get_site(site_id)
        if job and job.files_json:
            files = job.files_json
            _generated_files[site_id] = files
    if not files:
        raise HTTPException(status_code=404, detail="Site not found")
    normalized = asset_path.replace("\\", "/")
    if normalized.startswith("/") or any(part in {"", ".", ".."} for part in normalized.split("/")):
        raise HTTPException(status_code=404, detail="Asset not found")
    content = files.get(f"assets/{normalized}")
    if content is None:
        raise HTTPException(status_code=404, detail="Asset not found")
    media_type = {
        ".svg": "image/svg+xml",
        ".css": "text/css",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
    }.get("." + normalized.rsplit(".", 1)[-1].lower(), "application/octet-stream")
    return Response(
        content=content, media_type=media_type, headers={"X-Content-Type-Options": "nosniff"}
    )


@app.get(
    "/v1/websites/{site_id}/files", tags=["websites"], dependencies=[Depends(require_service_key)]
)
async def list_files(site_id: UUID) -> dict[str, list[str]]:
    files = _generated_files.get(site_id)
    if not files and site_repo:
        job = await site_repo.get_site(site_id)
        if job and job.files_json:
            files = job.files_json
            _generated_files[site_id] = files

    if not files:
        raise HTTPException(status_code=404, detail="Site not found")
    return {"files": list(files.keys())}
