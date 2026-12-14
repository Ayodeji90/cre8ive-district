import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.db import get_db
from app.models import Brand, Business, BusinessConcept, User
from app.ownership import assert_business_owner
from app.schemas.brand import BrandGenerateRequest, BrandResponse
from app.services import entitlements as entitlements_service
from app.services.brand_gen import BrandGenerationError, create_brand_job
from app.services.jobs import enqueue_brand_generation

router = APIRouter(prefix="/brands", tags=["brands"])


@router.post("/generate", response_model=BrandResponse, status_code=status.HTTP_201_CREATED)
async def generate(
    payload: BrandGenerateRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Brand:
    """Create or resume the durable brand-generation job and enqueue it.

    The full AI sequence no longer runs inside the request, so a retry returns
    the same job/version instead of creating a duplicate brand.
    """
    await assert_business_owner(db, payload.business_id, user)
    business = await db.get(Business, payload.business_id)
    if business is not None:
        try:
            await entitlements_service.require_entitlement(db, business, entitlements_service.BRAND)
        except entitlements_service.EntitlementError as exc:
            raise HTTPException(status_code=402, detail=str(exc)) from exc

    approved_concept = await db.scalar(
        select(BusinessConcept.id).where(
            BusinessConcept.business_id == payload.business_id,
            BusinessConcept.status == "approved",
        )
    )
    if approved_concept is None:
        raise HTTPException(
            status_code=409,
            detail="Review and approve a business concept before generating a brand.",
        )
    try:
        brand = await create_brand_job(db, payload.business_id)
    except BrandGenerationError as exc:
        detail = str(exc)
        code = 402 if "not entitled" in detail.lower() else 400
        raise HTTPException(status_code=code, detail=detail) from exc

    if brand.status not in {"generating", "ready_for_review", "approved"}:
        brand.status = "generating"
        await db.commit()
        await db.refresh(brand)

    enqueued = await enqueue_brand_generation(brand.business_id)
    if not enqueued and brand.status == "generating":
        brand.last_error = "Queue unavailable; this saved job will be retried automatically."
        await db.commit()
        await db.refresh(brand)
    return brand


@router.get("/{brand_id}", response_model=BrandResponse)
async def get_brand(
    brand_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Brand:
    brand = await db.get(Brand, brand_id)
    if brand is None:
        raise HTTPException(status_code=404, detail="Brand not found")
    business = await db.get(Business, brand.business_id)
    if business is None or business.owner_id != user.id:
        raise HTTPException(status_code=403, detail="You do not own this brand")
    return brand


@router.get("/business/{business_id}", response_model=BrandResponse)
async def get_latest_brand(
    business_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Brand:
    await assert_business_owner(db, business_id, user)

    brand = (
        (
            await db.execute(
                select(Brand).where(Brand.business_id == business_id).order_by(Brand.version.desc())
            )
        )
        .scalars()
        .first()
    )
    if brand is None:
        raise HTTPException(status_code=404, detail="No brand generated yet")
    return brand
