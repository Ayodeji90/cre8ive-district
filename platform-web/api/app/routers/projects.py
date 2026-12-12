"""Unified project router — CRUD for projects, brand kits, site builds,
approval queue, agent runs, and reviews.

All routes are scoped to the authenticated user's projects.

**Transitional**: This router is mounted under ``/api/projects`` but is
NOT yet part of the customer-facing frontend contract.  It is available
for internal testing and backend-to-backend use.  The ``X-Project-API: 1``
header is required while the contract and migration are being verified.
Remove the header gate once the frontend is ready to adopt Project state.
"""

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, Header, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.db import get_db
from app.models import Brand, Business, User
from app.models.project import (
    AgentRun,
    ApprovalItem,
    BrandKit,
    Project,
    RunEvent,
    SiteBuild,
)
from app.models.project_review import ProjectReview
from app.schemas.project import (
    AgentRunCreate,
    AgentRunResponse,
    ApprovalDecision,
    ApprovalItemResponse,
    BrandKitResponse,
    BrandKitUpdate,
    ProjectCreate,
    ProjectResponse,
    ProjectUpdate,
    RunEventResponse,
    SiteBuildCreate,
    SiteBuildResponse,
)
from app.schemas.project_review import (
    ProjectReviewCreate,
    ProjectReviewDecision,
    ProjectReviewResponse,
)
from app.services import agent_runs as agent_run_service
from app.services import approvals as approval_service
from app.services import brand_gen as brand_generation
from app.services import site_builds as site_build_service

# ---------------------------------------------------------------------------
# Transitional gate — require X-Project-API header until verified
# ---------------------------------------------------------------------------


async def _require_project_api_header(
    x_project_api: str | None = Header(default=None, alias="X-Project-API"),
) -> None:
    """Block frontend usage until the Project contract is verified.

    Internal callers and tests pass ``X-Project-API: 1``.
    Remove this dependency once the frontend adopts Project state.
    """
    if x_project_api != "1":
        raise HTTPException(
            status_code=400,
            detail="Project API is transitional. Pass X-Project-API: 1 header.",
        )


router = APIRouter(
    prefix="/projects",
    tags=["projects"],
    dependencies=[Depends(_require_project_api_header)],
)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


async def _get_project(db: AsyncSession, project_id: uuid.UUID, user: User) -> Project:
    project = await db.get(Project, project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")
    if project.user_id != user.id:
        raise HTTPException(status_code=403, detail="You do not own this project")
    return project


# ---------------------------------------------------------------------------
# Project CRUD
# ---------------------------------------------------------------------------


@router.get("", response_model=list[ProjectResponse])
async def list_projects(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[Project]:
    result = await db.execute(
        select(Project).where(Project.user_id == user.id).order_by(Project.created_at.desc())
    )
    return list(result.scalars().all())


@router.post("", response_model=ProjectResponse, status_code=status.HTTP_201_CREATED)
async def create_project(
    payload: ProjectCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Project:
    slug = payload.slug or f"proj-{uuid.uuid4().hex[:8]}"
    existing = await db.scalar(select(Project.id).where(Project.slug == slug))
    if existing is not None:
        raise HTTPException(status_code=409, detail="This slug is already taken")

    project = Project(
        user_id=user.id,
        slug=slug,
        name=payload.name,
        description=payload.description,
        industry=payload.industry,
        location=payload.location,
        contact_phone=payload.contact_phone,
        contact_email=payload.contact_email,
        preferences=payload.preferences,
    )
    db.add(project)
    await db.commit()
    await db.refresh(project)
    return project


@router.get("/{project_id}", response_model=ProjectResponse)
async def get_project(
    project_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Project:
    return await _get_project(db, project_id, user)


@router.get("/by-business/{business_id}", response_model=ProjectResponse)
async def get_project_by_business(
    business_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Project:
    """Look up the Project linked to a legacy Business record."""
    project = await db.scalar(select(Project).where(Project.business_id == business_id))
    if project is None:
        raise HTTPException(status_code=404, detail="No project linked to this business")
    if project.user_id != user.id:
        raise HTTPException(status_code=403, detail="You do not own this project")
    return project


@router.patch("/{project_id}", response_model=ProjectResponse)
async def update_project(
    project_id: uuid.UUID,
    payload: ProjectUpdate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Project:
    project = await _get_project(db, project_id, user)
    updates = payload.model_dump(exclude_unset=True)
    for key, value in updates.items():
        setattr(project, key, value)
    await db.commit()
    await db.refresh(project)
    return project


# ---------------------------------------------------------------------------
# Brand Kits
# ---------------------------------------------------------------------------


@router.get("/{project_id}/brand-kits", response_model=list[BrandKitResponse])
async def list_brand_kits(
    project_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[BrandKit]:
    await _get_project(db, project_id, user)
    result = await db.execute(
        select(BrandKit).where(BrandKit.project_id == project_id).order_by(BrandKit.version.desc())
    )
    return list(result.scalars().all())


@router.get("/{project_id}/brand-kits/latest", response_model=BrandKitResponse)
async def get_latest_brand_kit(
    project_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> BrandKit:
    await _get_project(db, project_id, user)
    kit = await db.scalar(
        select(BrandKit).where(BrandKit.project_id == project_id).order_by(BrandKit.version.desc())
    )
    if kit is None:
        raise HTTPException(status_code=404, detail="No brand kit generated yet")
    return kit


@router.post(
    "/{project_id}/brand-kits",
    response_model=BrandKitResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def create_brand_kit(
    project_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> BrandKit:
    """Run the real brand workflow and persist a versioned BrandKit projection."""
    project = await _get_project(db, project_id, user)
    if project.business_id is None:
        raise HTTPException(status_code=409, detail="Project is not linked to a workspace")
    try:
        brand = await brand_generation.create_brand_job(db, project.business_id)
    except brand_generation.BrandGenerationError as exc:
        detail = str(exc)
        raise HTTPException(
            status_code=402 if "not entitled" in detail.lower() else 400, detail=detail
        ) from exc

    kit = await db.scalar(select(BrandKit).where(BrandKit.brand_id == brand.id))
    if kit is None:
        kit = BrandKit(
            project_id=project.id,
            brand_id=brand.id,
            version=brand.version,
            status="generating",
        )
        db.add(kit)
        await db.commit()
        await db.refresh(kit)

    from app.services.jobs import enqueue_brand_generation

    await enqueue_brand_generation(project.business_id)
    return kit


@router.patch("/{project_id}/brand-kits/{kit_id}", response_model=BrandKitResponse)
async def update_brand_kit(
    project_id: uuid.UUID,
    kit_id: uuid.UUID,
    payload: BrandKitUpdate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> BrandKit:
    await _get_project(db, project_id, user)
    kit = await db.get(BrandKit, kit_id)
    if kit is None or kit.project_id != project_id:
        raise HTTPException(status_code=404, detail="Brand kit not found")
    updates = payload.model_dump(exclude_unset=True)
    for key, value in updates.items():
        setattr(kit, key, value)
    await db.commit()
    await db.refresh(kit)
    return kit


# ---------------------------------------------------------------------------
# Site Builds
# ---------------------------------------------------------------------------


@router.get("/{project_id}/site-builds", response_model=list[SiteBuildResponse])
async def list_site_builds(
    project_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[SiteBuild]:
    await _get_project(db, project_id, user)
    result = await db.execute(
        select(SiteBuild)
        .where(SiteBuild.project_id == project_id)
        .order_by(SiteBuild.version.desc())
    )
    return list(result.scalars().all())


@router.get("/{project_id}/site-builds/latest", response_model=SiteBuildResponse)
async def get_latest_site_build(
    project_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> SiteBuild:
    await _get_project(db, project_id, user)
    build = await db.scalar(
        select(SiteBuild)
        .where(SiteBuild.project_id == project_id)
        .order_by(SiteBuild.version.desc())
    )
    if build is None:
        raise HTTPException(status_code=404, detail="No site build exists yet")
    return build


@router.post(
    "/{project_id}/site-builds",
    response_model=SiteBuildResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_site_build(
    project_id: uuid.UUID,
    payload: SiteBuildCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> SiteBuild:
    project = await _get_project(db, project_id, user)
    try:
        return await site_build_service.create_site_build(
            db, project, brand_kit_id=payload.brand_kit_id
        )
    except site_build_service.SiteBuildError as exc:
        detail = str(exc)
        raise HTTPException(
            status_code=402 if "not entitled" in detail.lower() else 400, detail=detail
        ) from exc


# ---------------------------------------------------------------------------
# Approval Queue
# ---------------------------------------------------------------------------


@router.get("/{project_id}/approvals", response_model=list[ApprovalItemResponse])
async def list_approvals(
    project_id: uuid.UUID,
    status_filter: str | None = None,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[ApprovalItem]:
    await _get_project(db, project_id, user)
    stmt = select(ApprovalItem).where(ApprovalItem.project_id == project_id)
    if status_filter == "pending":
        stmt = stmt.where(ApprovalItem.decision.is_(None))
    elif status_filter:
        stmt = stmt.where(ApprovalItem.decision == status_filter)
    stmt = stmt.order_by(ApprovalItem.created_at.desc())
    result = await db.execute(stmt)
    return list(result.scalars().all())


@router.get("/{project_id}/approvals/pending", response_model=list[ApprovalItemResponse])
async def list_pending_approvals(
    project_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[ApprovalItem]:
    await _get_project(db, project_id, user)
    result = await db.execute(
        select(ApprovalItem)
        .where(ApprovalItem.project_id == project_id, ApprovalItem.decision.is_(None))
        .order_by(ApprovalItem.created_at.desc())
    )
    return list(result.scalars().all())


@router.post("/{project_id}/approvals/{approval_id}/decide", response_model=ApprovalItemResponse)
async def decide_approval(
    project_id: uuid.UUID,
    approval_id: uuid.UUID,
    payload: ApprovalDecision,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> ApprovalItem:
    await _get_project(db, project_id, user)
    item = await db.get(ApprovalItem, approval_id)
    if item is None or item.project_id != project_id:
        raise HTTPException(status_code=404, detail="Approval item not found")
    try:
        return await approval_service.decide_approval(
            db,
            item,
            reviewer_id=user.id,
            decision=payload.decision,
            reviewer_note=payload.reviewer_note,
            edited_summary=payload.edited_summary,
        )
    except approval_service.ApprovalConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


# ---------------------------------------------------------------------------
# Agent Runs
# ---------------------------------------------------------------------------


@router.get("/{project_id}/runs", response_model=list[AgentRunResponse])
async def list_runs(
    project_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[AgentRun]:
    await _get_project(db, project_id, user)
    result = await db.execute(
        select(AgentRun)
        .where(AgentRun.project_id == project_id)
        .order_by(AgentRun.created_at.desc())
    )
    runs = list(result.scalars().all())
    # Refresh projections from the Run Engine so clients do not see a snapshot
    # frozen at creation time.
    for index, run in enumerate(runs):
        if run.external_run_id:
            runs[index] = await agent_run_service.sync_run_projection(db, run)
    return runs


@router.post(
    "/{project_id}/runs", response_model=AgentRunResponse, status_code=status.HTTP_201_CREATED
)
async def start_run(
    project_id: uuid.UUID,
    payload: AgentRunCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> AgentRun:
    project = await _get_project(db, project_id, user)
    if payload.project_id != project_id:
        raise HTTPException(status_code=400, detail="project_id in body must match the URL")

    business = await db.get(Business, project.business_id) if project.business_id else None
    if business is None:
        raise HTTPException(status_code=409, detail="Project is not linked to a workspace")

    # The Run Engine is the authority. This row is a projection keyed by its
    # stable run id, not a competing local run lifecycle.
    engine_run = await agent_run_service.start_run_for_business(
        business,
        user_id=user.id,
        goal=payload.goal,
        credits_budget=payload.credits_budget,
        max_iterations=payload.max_iterations,
    )
    run = AgentRun(
        project_id=project_id,
        user_id=user.id,
        goal=payload.goal,
        credits_budget=int(
            (engine_run.get("budget") or {}).get("total")
            or engine_run.get("credits_budget")
            or 0
        ),
        credits_used=int((engine_run.get("budget") or {}).get("used") or 0),
        max_iterations=payload.max_iterations,
        external_run_id=str(engine_run.get("id") or engine_run.get("run_id") or "") or None,
    )
    db.add(run)
    await db.commit()
    await db.refresh(run)
    return run


@router.get("/{project_id}/runs/{run_id}", response_model=AgentRunResponse)
async def get_run(
    project_id: uuid.UUID,
    run_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> AgentRun:
    await _get_project(db, project_id, user)
    run = await db.get(AgentRun, run_id)
    if run is None or run.project_id != project_id:
        raise HTTPException(status_code=404, detail="Run not found")
    return await agent_run_service.sync_run_projection(db, run)


@router.get("/{project_id}/runs/{run_id}/events", response_model=list[RunEventResponse])
async def list_run_events(
    project_id: uuid.UUID,
    run_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[RunEvent]:
    await _get_project(db, project_id, user)
    run = await db.get(AgentRun, run_id)
    if run is None or run.project_id != project_id:
        raise HTTPException(status_code=404, detail="Run not found")
    if run.external_run_id:
        await agent_run_service.sync_run_projection(db, run)
    result = await db.execute(
        select(RunEvent).where(RunEvent.agent_run_id == run_id).order_by(RunEvent.seq)
    )
    return list(result.scalars().all())


# ---------------------------------------------------------------------------
# Project Reviews
# ---------------------------------------------------------------------------


@router.get("/{project_id}/reviews", response_model=list[ProjectReviewResponse])
async def list_reviews(
    project_id: uuid.UUID,
    status_filter: str | None = None,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[ProjectReview]:
    await _get_project(db, project_id, user)
    stmt = select(ProjectReview).where(ProjectReview.project_id == project_id)
    if status_filter:
        stmt = stmt.where(ProjectReview.status == status_filter)
    stmt = stmt.order_by(ProjectReview.created_at.desc())
    result = await db.execute(stmt)
    return list(result.scalars().all())


@router.post(
    "/{project_id}/reviews",
    response_model=ProjectReviewResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_review(
    project_id: uuid.UUID,
    payload: ProjectReviewCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> ProjectReview:
    await _get_project(db, project_id, user)

    # Validate that exactly one deliverable is specified
    if not payload.brand_kit_id and not payload.site_build_id:
        raise HTTPException(status_code=400, detail="Specify brand_kit_id or site_build_id")
    if payload.brand_kit_id and payload.site_build_id:
        raise HTTPException(
            status_code=400, detail="Specify only one of brand_kit_id or site_build_id"
        )

    # Resolve the deliverable version
    version = 1
    if payload.brand_kit_id:
        kit = await db.get(BrandKit, payload.brand_kit_id)
        if kit is None or kit.project_id != project_id:
            raise HTTPException(status_code=404, detail="Brand kit not found")
        version = kit.version
    elif payload.site_build_id:
        build = await db.get(SiteBuild, payload.site_build_id)
        if build is None or build.project_id != project_id:
            raise HTTPException(status_code=404, detail="Site build not found")
        version = build.version

    review = ProjectReview(
        project_id=project_id,
        brand_kit_id=payload.brand_kit_id,
        site_build_id=payload.site_build_id,
        review_type=payload.review_type,
        notes=payload.notes,
        deliverable_version=version,
    )
    db.add(review)
    await db.commit()
    await db.refresh(review)
    return review


@router.post(
    "/{project_id}/reviews/{review_id}/decide",
    response_model=ProjectReviewResponse,
)
async def decide_review(
    project_id: uuid.UUID,
    review_id: uuid.UUID,
    payload: ProjectReviewDecision,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> ProjectReview:
    project = await _get_project(db, project_id, user)
    review = await db.get(ProjectReview, review_id)
    if review is None or review.project_id != project_id:
        raise HTTPException(status_code=404, detail="Review not found")
    if review.status not in ("pending", "in_review"):
        raise HTTPException(status_code=409, detail="This review has already been decided")

    review.status = payload.decision
    review.notes = payload.notes or review.notes
    review.revision_instructions = payload.revision_instructions
    review.reviewer_id = user.id
    review.reviewed_at = datetime.now(UTC)

    # When approved, drive the real publish transition. Publication is only
    # reported once the provider confirms it, never by setting a status here.
    if payload.decision == "approved":
        if review.brand_kit_id:
            kit = await db.get(BrandKit, review.brand_kit_id)
            if kit:
                kit.status = "approved"
                if kit.brand_id:
                    brand = await db.get(Brand, kit.brand_id)
                    if brand is not None:
                        brand.status = "approved"
        elif review.site_build_id:
            build = await db.get(SiteBuild, review.site_build_id)
            if build is not None and build.build_status == "preview_ready":
                try:
                    if build.approval_id is not None:
                        approval = await db.get(ApprovalItem, build.approval_id)
                        if approval is not None and approval.decision is None:
                            await approval_service.decide_approval(
                                db,
                                approval,
                                reviewer_id=user.id,
                                decision="approved",
                                reviewer_note=payload.notes,
                            )
                        else:
                            await site_build_service.queue_publish(db, build)
                    else:
                        await site_build_service.queue_publish(db, build)
                except (approval_service.ApprovalError, site_build_service.SiteBuildError) as exc:
                    raise HTTPException(status_code=409, detail=str(exc)) from exc

    # Revisions create a new real version and enqueue the rebuild.
    elif payload.decision == "revision_requested":
        if review.brand_kit_id:
            kit = await db.get(BrandKit, review.brand_kit_id)
            if kit:
                kit.status = "revision_requested"
                if project.business_id is not None:
                    try:
                        brand = await brand_generation.create_brand_job(
                            db, project.business_id, force=True
                        )
                        new_kit = BrandKit(
                            project_id=project.id,
                            brand_id=brand.id,
                            version=brand.version,
                            status="generating",
                        )
                        db.add(new_kit)
                        await db.commit()
                        from app.services.jobs import enqueue_brand_generation

                        await enqueue_brand_generation(project.business_id)
                    except brand_generation.BrandGenerationError as exc:
                        raise HTTPException(status_code=409, detail=str(exc)) from exc
        elif review.site_build_id:
            build = await db.get(SiteBuild, review.site_build_id)
            if build is not None:
                try:
                    await site_build_service.create_site_build(
                        db, project, brand_kit_id=build.brand_kit_id
                    )
                except site_build_service.SiteBuildError as exc:
                    raise HTTPException(status_code=409, detail=str(exc)) from exc

    await db.commit()
    await db.refresh(review)
    return review
