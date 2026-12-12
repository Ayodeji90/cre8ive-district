"""Business concept research, review, and approval handoff."""

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.db import get_db
from app.models import Business, BusinessConcept, MarketResearchRun, User
from app.ownership import assert_business_owner
from app.schemas.concept import (
    ConceptDecisionRequest,
    ConceptResearchRequest,
    ConceptResponse,
    ResearchRunResponse,
)
from app.services import concepts as concept_service
from app.services.jobs import enqueue_brand_generation, enqueue_market_research

router = APIRouter(prefix="/businesses/{business_id}/concepts", tags=["business-concepts"])


async def _queue_research(
    db: AsyncSession,
    business: Business,
    payload: ConceptResearchRequest,
    *,
    feedback: str | None = None,
) -> MarketResearchRun:
    stored_values = (business.preferences or {}).get("business_discovery_values")
    if not isinstance(stored_values, dict):
        stored_values = {}
    run = await concept_service.create_research_run(
        db,
        business,
        idea=payload.idea,
        location=payload.location,
        conversation_id=payload.conversation_id,
        feedback=feedback,
        business_profile={
            **stored_values,
            "core_offering": payload.idea,
            "market_or_geography": payload.location,
            "industry": business.industry,
        },
    )
    queued = await enqueue_market_research(run.id)
    if not queued:
        run.status = "queue_failed"
        run.error = "Research could not be queued; try again."
        await db.commit()
        await db.refresh(run)
    return run


@router.post("/research", response_model=ResearchRunResponse, status_code=status.HTTP_202_ACCEPTED)
async def start_research(
    business_id: uuid.UUID,
    payload: ConceptResearchRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> MarketResearchRun:
    await assert_business_owner(db, business_id, user)
    business = await db.get(Business, business_id)
    if business is None:
        raise HTTPException(status_code=404, detail="Business not found")
    preferences = business.preferences or {}
    discovery = preferences.get("business_discovery") or {}
    missing = discovery.get("missing_required_fields") if isinstance(discovery, dict) else None
    if not isinstance(discovery, dict) or not discovery.get("research_ready") or missing:
        raise HTTPException(
            status_code=409,
            detail={
                "message": "Complete the required business discovery fields before research.",
                "missing_fields": missing or [
                    "core_offering",
                    "target_customer",
                    "customer_problem",
                    "market_or_geography",
                    "delivery_model",
                    "revenue_model",
                ],
            },
        )
    discovery_values = preferences.get("business_discovery_values")
    if not isinstance(discovery_values, dict):
        discovery_values = {}
    expected_idea = str(discovery_values.get("core_offering") or "").strip()
    expected_location = str(discovery_values.get("market_or_geography") or "").strip()
    if (
        " ".join(payload.idea.split()).casefold() != " ".join(expected_idea.split()).casefold()
        or " ".join(payload.location.split()).casefold()
        != " ".join(expected_location.split()).casefold()
    ):
        raise HTTPException(
            status_code=409,
            detail="Research must use the offer and market confirmed in Abija's business discovery.",
        )
    return await _queue_research(db, business, payload)


@router.get("/latest", response_model=ConceptResponse)
async def get_latest_concept(
    business_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> BusinessConcept:
    await assert_business_owner(db, business_id, user)
    concept = await concept_service.latest_concept(db, business_id)
    if concept is None:
        raise HTTPException(status_code=404, detail="No business concept exists yet")
    return concept


@router.get("/status")
async def get_concept_status(
    business_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    await assert_business_owner(db, business_id, user)
    concept = await concept_service.latest_concept(db, business_id)
    run = await db.scalar(
        select(MarketResearchRun)
        .where(MarketResearchRun.business_id == business_id)
        .order_by(MarketResearchRun.created_at.desc())
    )
    return {
        "concept": ConceptResponse.model_validate(concept).model_dump(mode="json") if concept else None,
        "research_run": ResearchRunResponse.model_validate(run).model_dump(mode="json") if run else None,
    }


@router.get("/research/{research_run_id}", response_model=ResearchRunResponse)
async def get_research_run(
    business_id: uuid.UUID,
    research_run_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> MarketResearchRun:
    await assert_business_owner(db, business_id, user)
    run = await db.get(MarketResearchRun, research_run_id)
    if run is None or run.business_id != business_id:
        raise HTTPException(status_code=404, detail="Research run not found")
    return run


@router.post("/{concept_id}/decision", status_code=status.HTTP_202_ACCEPTED)
async def decide_concept(
    business_id: uuid.UUID,
    concept_id: uuid.UUID,
    payload: ConceptDecisionRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    await assert_business_owner(db, business_id, user)
    concept = await db.get(BusinessConcept, concept_id, with_for_update=True)
    if concept is None or concept.business_id != business_id:
        raise HTTPException(status_code=404, detail="Business concept not found")
    if concept.status != "draft":
        raise HTTPException(status_code=409, detail="Only a draft concept can be reviewed")

    if payload.decision == "revise":
        if not payload.feedback or not payload.feedback.strip():
            raise HTTPException(status_code=422, detail="Revision feedback is required")
        run = await db.get(MarketResearchRun, concept.research_run_id)
        if run is None:
            raise HTTPException(status_code=409, detail="Concept research run is missing")
        business = await db.get(Business, business_id)
        if business is None:
            raise HTTPException(status_code=404, detail="Business not found")
        concept.status = "revision_requested"
        await db.commit()
        revised = await _queue_research(
            db,
            business,
            ConceptResearchRequest(
                conversation_id=run.conversation_id,
                idea=run.raw_idea,
                location=run.location,
            ),
            feedback=payload.feedback.strip(),
        )
        return {"status": revised.status, "research_run_id": str(revised.id)}

    concept.status = "approved"
    concept.approved_by = user.id
    concept.approved_at = datetime.now(UTC)
    business = await db.get(Business, business_id)
    if business is None:
        raise HTTPException(status_code=404, detail="Business not found")
    preferences = dict(business.preferences or {})
    preferences["approved_business_concept"] = {
        "concept_id": str(concept.id),
        "version": concept.version,
        "approved_at": concept.approved_at.isoformat(),
        "concept": concept.concept,
    }
    business.preferences = preferences
    business.description = concept.concept.get("one_line_summary") or business.description
    business.location = concept.concept.get("location") or business.location
    business.status = "ready"
    from app.services.project_bridge import get_or_create_project_for_business

    project = await get_or_create_project_for_business(db, business)
    project.description = business.description
    project.location = business.location
    project.preferences = dict(preferences)
    await db.commit()

    from app.services.brand_gen import BrandGenerationError, create_brand_job

    try:
        brand = await create_brand_job(db, business_id)
    except BrandGenerationError as exc:
        code = 402 if "not entitled" in str(exc).lower() else 409
        raise HTTPException(status_code=code, detail=str(exc)) from exc
    enqueued = await enqueue_brand_generation(business_id)
    return {
        "status": "approved",
        "concept_id": str(concept.id),
        "brand_id": str(brand.id),
        "brand_generation_queued": enqueued,
        "website_waits_for_brand": True,
    }
