import hmac
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field

from branding_agent.application.intake import analyze_brand_brief
from branding_agent.application.strategy import generate_strategy_package
from branding_agent.config import get_settings
from branding_agent.domain.brief import IntakeAnalysisResponse, IntakeRequest
from branding_agent.domain.concept import BusinessConceptDraft
from branding_agent.domain.strategy_package import (
    StrategyPackageRequest,
    StrategyPackageResponse,
)
from branding_agent.logging import configure_logging
from branding_agent.providers.factory import build_ai_service
from branding_agent.rendering.assets import AssetRenderError, render_brand_assets
from branding_agent.storage import LocalStorage, StorageNotConfigured, build_storage
from branding_agent.workflows.protocol import BrandingAI


class ChatRespondRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    conversation_context: dict[str, Any] = Field(default_factory=dict)
    message_history: list[dict[str, Any]] = Field(default_factory=list, max_length=40)
    new_message: str = Field(default="", max_length=10_000)


class ChatExtractRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    message_history: list[dict[str, Any]] = Field(max_length=40)


class StrategyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    description: str = Field(min_length=1, max_length=20_000)
    industry: str = Field(min_length=1, max_length=160)
    preferences: dict[str, Any] = Field(default_factory=dict)


class BusinessConceptRequest(BaseModel):
    idea: str = Field(min_length=12, max_length=20_000)
    location: str = Field(min_length=2, max_length=300)
    sources: list[dict[str, Any]] = Field(default_factory=list, max_length=24)
    feedback: str | None = Field(default=None, max_length=2_000)
    business_context: dict[str, Any] = Field(default_factory=dict)


class LogoRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    strategy: dict[str, Any]
    industry: str = Field(min_length=1, max_length=160)
    style_keywords: list[str] | None = Field(default=None, max_length=12)


class StrategyOnlyRequest(BaseModel):
    strategy: dict[str, Any]


class PaletteRequest(StrategyOnlyRequest):
    industry: str


class ValidateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    strategy: dict[str, Any]
    palette: dict[str, Any]
    fonts: dict[str, Any]
    logo_urls: list[str] = Field(max_length=20)
    copy_data: dict[str, Any] = Field(default_factory=dict, alias="copy")


class RenderAssetsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    brand_id: str = Field(min_length=1, max_length=128)
    business_id: str = Field(min_length=1, max_length=128)
    business_name: str = Field(min_length=1, max_length=160)
    version: int = Field(ge=1, le=1_000_000)
    strategy: dict[str, Any] = Field(default_factory=dict)
    logo_urls: list[dict[str, Any] | str]
    colors: dict[str, Any] = Field(default_factory=dict)
    fonts: dict[str, Any] = Field(default_factory=dict)
    copy_data: dict[str, Any] = Field(default_factory=dict, alias="copy")
    selected_logo_asset_id: str | None = Field(default=None, max_length=128)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    configure_logging(settings.ENV)
    app.state.ai = build_ai_service(settings)
    app.state.ai_ready = True
    app.state.ai_error = None
    try:
        app.state.storage = build_storage(settings)
    except StorageNotConfigured:
        if settings.ENV not in ("development", "local", "test"):
            raise
        app.state.storage = LocalStorage()
    yield


app = FastAPI(
    title="Cre8ive District Branding Agent",
    version="0.1.0",
    lifespan=lifespan,
)


def get_ai() -> BrandingAI:
    return app.state.ai


def require_service_key(x_agent_key: str | None = Header(default=None)) -> None:
    expected = get_settings().SERVICE_API_KEY
    if not expected:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Branding Agent service authentication is not configured",
        )
    if x_agent_key is None or not hmac.compare_digest(x_agent_key, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid service credentials",
        )


@app.get("/health", tags=["health"])
async def health() -> dict[str, str]:
    return {"status": "ok", "service": "branding-agent"}


@app.get("/v1/ping", tags=["health"], dependencies=[Depends(require_service_key)])
async def ping() -> dict[str, str]:
    """Authenticated liveness probe: proves reachability and key agreement."""
    return {"status": "ok", "service": "branding-agent"}


@app.get("/ready", tags=["health"])
async def ready() -> dict[str, Any]:
    settings = get_settings()
    storage_ready = hasattr(app.state, "storage")
    llm_ready = bool(
        settings.AI_STUB
        or settings.ANTHROPIC_API_KEY
        or settings.OPENAI_API_KEY
        or settings.GROQ_API_KEY
        or settings.NVIDIA_NIM_API_KEY
        or settings.OPENROUTER_API_KEY
    )
    image_name = settings.IMAGE_PROVIDER.strip().lower()
    image_ready = (
        settings.AI_STUB
        or (image_name == "ideogram" and bool(settings.IDEOGRAM_API_KEY))
        or (image_name == "dalle" and bool(settings.OPENAI_API_KEY))
    )
    status_value = "ready" if llm_ready and image_ready and storage_ready else "degraded"
    return {
        "status": status_value,
        "service": "branding-agent",
        "capabilities": {
            "llm": "ready" if llm_ready else "not_configured",
            "image": "ready" if image_ready else "not_configured",
            "storage": "ready" if storage_ready else "not_configured",
        },
        "providers": {
            "llm_routing_order": settings.LLM_ROUTING_ORDER,
            "image": "stub" if settings.AI_STUB else image_name,
        },
    }


@app.post("/v1/chat/respond", dependencies=[Depends(require_service_key)])
async def respond(
    payload: ChatRespondRequest, ai: BrandingAI = Depends(get_ai)
) -> StreamingResponse:
    async def stream() -> AsyncIterator[str]:
        async for chunk in ai.respond(
            payload.conversation_context,
            payload.message_history,
            payload.new_message,
        ):
            yield chunk

    return StreamingResponse(stream(), media_type="text/plain; charset=utf-8")


@app.post("/v1/chat/extract", dependencies=[Depends(require_service_key)])
async def extract_context(
    payload: ChatExtractRequest, ai: BrandingAI = Depends(get_ai)
) -> dict[str, Any]:
    return await ai.extract_context(payload.message_history)


@app.post(
    "/v1/business/concept",
    response_model=BusinessConceptDraft,
    dependencies=[Depends(require_service_key)],
)
async def synthesize_business_concept(
    payload: BusinessConceptRequest, ai: BrandingAI = Depends(get_ai)
) -> BusinessConceptDraft:
    return await ai.synthesize_business_concept(
        payload.idea,
        payload.location,
        payload.sources,
        payload.feedback,
        payload.business_context,
    )


@app.post(
    "/v1/intake/analyze",
    response_model=IntakeAnalysisResponse,
    dependencies=[Depends(require_service_key)],
)
async def analyze_intake(
    payload: IntakeRequest, ai: BrandingAI = Depends(get_ai)
) -> IntakeAnalysisResponse:
    return await analyze_brand_brief(payload, ai)


@app.post("/v1/brand/strategy", dependencies=[Depends(require_service_key)])
async def generate_strategy(
    payload: StrategyRequest, ai: BrandingAI = Depends(get_ai)
) -> dict[str, Any]:
    result = await ai.generate_strategy(payload.description, payload.industry, payload.preferences)
    return result.model_dump()


@app.post(
    "/v1/brand/strategy-package",
    response_model=StrategyPackageResponse,
    dependencies=[Depends(require_service_key)],
)
async def create_strategy_package(
    payload: StrategyPackageRequest, ai: BrandingAI = Depends(get_ai)
) -> StrategyPackageResponse:
    return await generate_strategy_package(ai, payload.brief)


@app.post("/v1/brand/logos", dependencies=[Depends(require_service_key)])
async def generate_logos(
    payload: LogoRequest, ai: BrandingAI = Depends(get_ai)
) -> dict[str, list[str]]:
    from branding_agent.domain.ai_models import BrandStrategy

    strategy = BrandStrategy.model_validate(payload.strategy)
    return {
        "logo_urls": await ai.generate_logos(strategy, payload.industry, payload.style_keywords)
    }


@app.post("/v1/brand/palette", dependencies=[Depends(require_service_key)])
async def derive_palette(
    payload: PaletteRequest, ai: BrandingAI = Depends(get_ai)
) -> dict[str, Any]:
    from branding_agent.domain.ai_models import BrandStrategy

    strategy = BrandStrategy.model_validate(payload.strategy)
    result = await ai.derive_palette(strategy, payload.industry)
    return result.model_dump()


@app.post("/v1/brand/fonts", dependencies=[Depends(require_service_key)])
async def select_fonts(
    payload: StrategyOnlyRequest, ai: BrandingAI = Depends(get_ai)
) -> dict[str, Any]:
    from branding_agent.domain.ai_models import BrandStrategy

    result = await ai.select_fonts(BrandStrategy.model_validate(payload.strategy))
    return result.model_dump()


@app.post("/v1/brand/copy", dependencies=[Depends(require_service_key)])
async def generate_copy(
    payload: StrategyOnlyRequest, ai: BrandingAI = Depends(get_ai)
) -> dict[str, Any]:
    from branding_agent.domain.ai_models import BrandStrategy

    result = await ai.generate_copy(BrandStrategy.model_validate(payload.strategy))
    return result.model_dump()


@app.post("/v1/brand/validate", dependencies=[Depends(require_service_key)])
async def validate_output(
    payload: ValidateRequest, ai: BrandingAI = Depends(get_ai)
) -> dict[str, Any]:
    from branding_agent.domain.ai_models import (
        BrandCopy,
        BrandStrategy,
        FontPair,
        PaletteResult,
    )
    from branding_agent.quality.validation import validate_brand_copy

    result = await ai.validate_output(
        BrandStrategy.model_validate(payload.strategy),
        PaletteResult.model_validate(payload.palette),
        FontPair.model_validate(payload.fonts),
        payload.logo_urls,
    )
    if payload.copy_data:
        copy_failures = validate_brand_copy(
            BrandStrategy.model_validate(payload.strategy),
            BrandCopy.model_validate(payload.copy_data),
        )
        if copy_failures:
            result.failures.extend(copy_failures)
            result.passed = False
    return result.model_dump()


@app.post("/v1/brand/render-assets", dependencies=[Depends(require_service_key)])
async def render_assets(
    payload: RenderAssetsRequest,
) -> dict[str, Any]:
    try:
        return await render_brand_assets(payload.model_dump(by_alias=True), app.state.storage)
    except AssetRenderError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
