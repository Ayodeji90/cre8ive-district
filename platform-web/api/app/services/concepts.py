"""Market research orchestration and versioned concept decisions."""

from __future__ import annotations

import re
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.models import Business, BusinessConcept, Conversation, MarketResearchRun

SEARCH_URL = "https://api.tavily.com/search"
MAX_QUERIES = 4
MAX_SOURCES = 12


def build_queries(
    idea: str, location: str, business_profile: dict[str, Any] | None = None
) -> list[str]:
    """Build a bounded search plan from the business discovery profile."""
    profile = business_profile or {}

    def clean(value: Any, limit: int = 180) -> str:
        if not isinstance(value, str):
            return ""
        return " ".join(value.split())[:limit]

    def first(*values: Any, default: str = "") -> str:
        return next((value for item in values if (value := clean(item))), default)

    offer = first(profile.get("core_offering"), idea, default="small business offer")
    customer = first(profile.get("target_customer"), default="target customers")
    need = first(profile.get("customer_problem"), default="customer needs")
    geography = first(profile.get("market_or_geography"), location, default="")
    industry = first(profile.get("industry"))
    delivery = first(profile.get("delivery_model"))
    revenue = first(profile.get("revenue_model"))

    industry_phrase = f" {industry}" if industry else ""
    delivery_phrase = f" {delivery}" if delivery else ""
    revenue_phrase = f" {revenue}" if revenue else ""
    queries = [
        f"{customer} {need} {offer}{industry_phrase} {geography}".strip(),
        f"{offer}{industry_phrase} alternatives competitors serving {customer} {geography}".strip(),
        f"{offer}{industry_phrase} prices pricing {revenue_phrase} {geography}".strip(),
        f"{offer}{industry_phrase} suppliers operating costs {delivery_phrase} {geography}".strip(),
    ]
    # Keep queries distinct for short or repetitive ideas while preserving order.
    return list(dict.fromkeys(" ".join(query.split()) for query in queries))[:MAX_QUERIES]


async def search_market(queries: list[str]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    settings = get_settings()
    if not settings.TAVILY_API_KEY.strip():
        raise RuntimeError(
            "Market research is not configured. Set TAVILY_API_KEY to enable research."
        )

    sources_by_url: dict[str, dict[str, Any]] = {}
    async with httpx.AsyncClient(timeout=httpx.Timeout(25, connect=5)) as client:
        for query in queries:
            response = await client.post(
                SEARCH_URL,
                headers={"Authorization": f"Bearer {settings.TAVILY_API_KEY}"},
                json={
                    "query": query,
                    "search_depth": "basic",
                    "topic": "general",
                    "max_results": 5,
                    "include_answer": False,
                    "include_raw_content": False,
                    "include_images": False,
                },
            )
            response.raise_for_status()
            payload = response.json()
            for result in payload.get("results", []):
                url = str(result.get("url") or "").strip()
                if not url.startswith(("https://", "http://")):
                    continue
                source = sources_by_url.setdefault(
                    url,
                    {
                        "title": str(result.get("title") or url)[:300],
                        "url": url,
                        "published_at": result.get("published_date"),
                        "retrieved_at": datetime.now(UTC).isoformat(),
                        "snippet": str(result.get("content") or "")[:1800],
                        "score": result.get("score"),
                        "queries": [],
                    },
                )
                source["queries"].append(query)

    sources = sorted(
        sources_by_url.values(), key=lambda item: item.get("score") or 0, reverse=True
    )[:MAX_SOURCES]
    findings = [
        {
            "source_url": item["url"],
            "claim": item["snippet"],
            "title": item["title"],
            "query": item["queries"][0] if item["queries"] else None,
        }
        for item in sources
        if item["snippet"]
    ]
    return sources, findings


def draft_concept(
    business: Business,
    run: MarketResearchRun,
    sources: list[dict[str, Any]],
    feedback: str | None = None,
) -> dict[str, Any]:
    preferences = business.preferences or {}
    audience = preferences.get("target_audience")
    source_ids = [item["url"] for item in sources]
    competitors = [
        {"name": item["title"], "url": item["url"], "evidence": item["snippet"][:500]}
        for item in sources[:6]
    ]
    signals = [
        {"summary": item["snippet"][:500], "source_url": item["url"]}
        for item in sources[:8]
        if item["snippet"]
    ]
    location = run.location
    assumptions = [
        {
            "statement": "The initial customer segment is not yet confirmed.",
            "reason": "Validate through customer interviews.",
        },
        {
            "statement": "Pricing and willingness to pay need local validation.",
            "reason": "Search results are not a substitute for customer interviews or transaction data.",
        },
    ]
    if not sources:
        assumptions.append(
            {
                "statement": "No market sources were returned.",
                "reason": "Research results were empty; treat this concept as an unvalidated draft.",
            }
        )
    return {
        "founder_inputs": {
            "idea": run.raw_idea,
            "industry": business.industry,
            "target_customer": audience,
            "customer_problem": preferences.get("customer_problem"),
            "market_or_geography": location,
            "operating_environment": preferences.get("operating_environment"),
            "delivery_model": preferences.get("delivery_model"),
            "revenue_model": preferences.get("revenue_model"),
            "pricing_hypothesis": preferences.get("pricing_hypothesis"),
            "operating_requirements": preferences.get("operating_requirements", []),
            "customer_acquisition": preferences.get("customer_acquisition"),
            "differentiation": preferences.get("differentiation", []),
            "constraints_and_risks": preferences.get("constraints_and_risks", []),
            "business_assumptions": preferences.get("business_assumptions", []),
            "business_discovery": preferences.get("business_discovery", {}),
        },
        "title": business.name
        if business.name and business.name.lower() != "my business"
        else "Business concept",
        "one_line_summary": run.raw_idea,
        "customer_problem": "Problem hypothesis to validate with prospective customers, based on this idea: "
        + run.raw_idea,
        "target_customer": audience
        or "To be confirmed with the founder and local customer interviews.",
        "location": location,
        "proposed_offer": run.raw_idea,
        "value_proposition": "A provisional customer benefit to validate against the alternatives found in research.",
        "delivery_model": preferences.get("delivery_model")
        or "To be selected based on customer access and founder resources.",
        "revenue_model_hypothesis": "Pricing and revenue model are hypotheses; confirm through local competitor pricing and customer interviews.",
        "pricing_hypothesis": preferences.get("pricing_hypothesis")
        or "Compare local alternatives and test willingness to pay before setting a final price.",
        "operating_requirements": preferences.get("operating_requirements", []),
        "customer_acquisition_strategy": [preferences["customer_acquisition"]]
        if preferences.get("customer_acquisition")
        else ["Interview prospective customers and run a small pilot."],
        "competitors_and_alternatives": competitors,
        "demand_signals": signals,
        "differentiation_hypotheses": [
            "Use the founder's specific customer insight and local context to shape the offer; validate before making market claims."
        ],
        "risks_and_unknowns": [
            "Online search coverage may miss offline competitors and informal providers.",
            "Search visibility does not measure demand or willingness to pay.",
        ],
        "validation_plan": [
            "Interview 5 to 10 people in the intended customer segment.",
            "Compare the offer and price with the linked local alternatives.",
            "Run a small, measurable pilot before investing in a full launch.",
        ],
        "assumptions": assumptions,
        "sources": source_ids,
        "revision_feedback": feedback,
        "evidence_status": "researched" if sources else "no_sources",
        "generated_at": datetime.now(UTC).isoformat(),
    }


async def create_research_run(
    db: AsyncSession,
    business: Business,
    *,
    idea: str,
    location: str,
    conversation_id: uuid.UUID | None = None,
    feedback: str | None = None,
    business_profile: dict[str, Any] | None = None,
) -> MarketResearchRun:
    run = MarketResearchRun(
        business_id=business.id,
        conversation_id=conversation_id,
        status="queued",
        raw_idea=idea.strip(),
        location=location.strip(),
        queries=build_queries(idea, location, business_profile),
    )
    db.add(run)
    await db.flush()
    run_error_feedback = feedback
    # Keep revision context on the durable record without leaking it into the search query plan.
    if run_error_feedback:
        run.findings = [{"revision_feedback": run_error_feedback}]
    await db.commit()
    await db.refresh(run)
    return run


async def execute_research_run(db: AsyncSession, ai: Any, run_id: uuid.UUID) -> BusinessConcept:
    run = await db.get(MarketResearchRun, run_id, with_for_update=True)
    if run is None:
        raise LookupError("Research run not found")
    if run.status == "completed":
        concept = await db.scalar(
            select(BusinessConcept).where(BusinessConcept.research_run_id == run.id)
        )
        if concept is None:
            raise LookupError("Completed research run has no saved business concept")
        return concept
    run.status = "running"
    run.started_at = datetime.now(UTC)
    run.error = None
    await db.commit()
    try:
        sources, findings = await search_market(run.queries)
        business = await db.get(Business, run.business_id)
        if business is None:
            raise LookupError("Business not found")
        feedback = next(
            (
                item.get("revision_feedback")
                for item in run.findings
                if item.get("revision_feedback")
            ),
            None,
        )
        result = await ai.synthesize_business_concept(
            idea=run.raw_idea,
            location=run.location,
            sources=sources,
            feedback=feedback,
            business_context={
                "industry": business.industry,
                "target_customer": (business.preferences or {}).get("target_audience"),
                "customer_problem": (business.preferences or {}).get("customer_problem"),
                "value_proposition": (business.preferences or {}).get("value_proposition"),
                "operating_environment": (business.preferences or {}).get("operating_environment"),
                "delivery_model": (business.preferences or {}).get("delivery_model"),
                "revenue_model": (business.preferences or {}).get("revenue_model"),
                "pricing_hypothesis": (business.preferences or {}).get("pricing_hypothesis"),
                "operating_requirements": (business.preferences or {}).get(
                    "operating_requirements", []
                ),
                "customer_acquisition": (business.preferences or {}).get("customer_acquisition"),
                "differentiation": (business.preferences or {}).get("differentiation", []),
                "constraints_and_risks": (business.preferences or {}).get(
                    "constraints_and_risks", []
                ),
                "business_assumptions": (business.preferences or {}).get(
                    "business_assumptions", []
                ),
                "business_discovery": (business.preferences or {}).get("business_discovery", {}),
            },
        )
        result = dict(result)
        result["research_status"] = "researched" if sources else "no_sources"
        result["generated_at"] = datetime.now(UTC).isoformat()
        result["sources"] = sources
        preferences = business.preferences or {}
        result["founder_inputs"] = {
            "idea": run.raw_idea,
            "industry": business.industry,
            "target_customer": preferences.get("target_audience"),
            "customer_problem": preferences.get("customer_problem"),
            "value_proposition": preferences.get("value_proposition"),
            "market_or_geography": run.location,
            "operating_environment": preferences.get("operating_environment"),
            "delivery_model": preferences.get("delivery_model"),
            "revenue_model": preferences.get("revenue_model"),
            "pricing_hypothesis": preferences.get("pricing_hypothesis"),
            "operating_requirements": preferences.get("operating_requirements", []),
            "customer_acquisition": preferences.get("customer_acquisition"),
            "differentiation": preferences.get("differentiation", []),
            "constraints_and_risks": preferences.get("constraints_and_risks", []),
            "business_assumptions": preferences.get("business_assumptions", []),
            "business_discovery": preferences.get("business_discovery", {}),
        }
        run.sources = sources
        run.findings = findings
        run.status = "completed"
        run.completed_at = datetime.now(UTC)
        next_version = (
            await db.scalar(
                select(func.coalesce(func.max(BusinessConcept.version), 0)).where(
                    BusinessConcept.business_id == business.id
                )
            )
            or 0
        ) + 1
        concept = BusinessConcept(
            business_id=business.id,
            research_run_id=run.id,
            version=next_version,
            status="draft",
            concept=result,
        )
        db.add(concept)
        if run.conversation_id:
            conversation = await db.get(Conversation, run.conversation_id)
            if conversation is not None:
                context = dict(conversation.context or {})
                context["concept_status"] = "concept_review"
                context["conversation_stage"] = "concept_review"
                context["business_concept"] = {
                    "id": str(concept.id),
                    "version": concept.version,
                    "draft": result,
                }
                conversation.context = context
        await db.commit()
        await db.refresh(concept)
        return concept
    except Exception as exc:
        await db.rollback()
        failed = await db.get(MarketResearchRun, run_id)
        if failed is not None:
            failed.status = "failed"
            failed.error = re.sub(r"(?i)(bearer\s+)[^\s]+", r"\1[redacted]", str(exc))[:1000]
            failed.completed_at = datetime.now(UTC)
            await db.commit()
        raise


async def latest_concept(
    db: AsyncSession,
    business_id: uuid.UUID,
    *,
    conversation_id: uuid.UUID | None = None,
) -> BusinessConcept | None:
    query = select(BusinessConcept).where(BusinessConcept.business_id == business_id)
    if conversation_id is not None:
        query = query.join(
            MarketResearchRun, BusinessConcept.research_run_id == MarketResearchRun.id
        ).where(MarketResearchRun.conversation_id == conversation_id)
    return await db.scalar(query.order_by(BusinessConcept.version.desc()))


async def approve_concept(
    db: AsyncSession,
    business: Business,
    concept: BusinessConcept,
    user_id: uuid.UUID,
) -> dict[str, Any]:
    """Approve a draft concept and queue brand generation for a clear user decision."""
    if concept.business_id != business.id or concept.status != "draft":
        raise ValueError("Only a draft concept for this business can be approved")

    concept.status = "approved"
    concept.approved_by = user_id
    concept.approved_at = datetime.now(UTC)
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
    run = await db.get(MarketResearchRun, concept.research_run_id)
    if run is not None and run.conversation_id is not None:
        conversation = await db.get(Conversation, run.conversation_id)
        if conversation is not None:
            context = dict(conversation.context or {})
            context["concept_status"] = "approved"
            context["conversation_stage"] = "brand_generation"
            context["ready_to_generate"] = True
            context["business_concept"] = {
                "id": str(concept.id),
                "version": concept.version,
                "status": "approved",
                "concept": concept.concept,
            }
            conversation.context = context
    await db.commit()

    from app.services.brand_gen import BrandGenerationError, create_brand_job
    from app.services.jobs import enqueue_brand_generation

    try:
        brand = await create_brand_job(db, business.id)
    except BrandGenerationError:
        raise
    enqueued = await enqueue_brand_generation(business.id)
    return {
        "status": "approved",
        "concept_id": str(concept.id),
        "brand_id": str(brand.id),
        "brand_generation_queued": enqueued,
        "website_waits_for_brand": True,
    }


async def reconcile_research_runs(
    *, stale_after_seconds: int = 900, limit: int = 50
) -> dict[str, int]:
    from app.db import async_session_factory
    from app.services.jobs import enqueue_market_research

    stale_before = datetime.now(UTC) - timedelta(seconds=stale_after_seconds)
    async with async_session_factory() as db:
        rows = list(
            (
                await db.execute(
                    select(MarketResearchRun)
                    .where(
                        MarketResearchRun.status.in_(("queued", "queue_failed")),
                    )
                    .order_by(MarketResearchRun.created_at.asc())
                    .limit(limit)
                )
            )
            .scalars()
            .all()
        )
        rows.extend(
            list(
                (
                    await db.execute(
                        select(MarketResearchRun)
                        .where(
                            MarketResearchRun.status == "running",
                            MarketResearchRun.started_at < stale_before,
                        )
                        .order_by(MarketResearchRun.started_at.asc())
                        .limit(max(0, limit - len(rows)))
                    )
                )
                .scalars()
                .all()
            )
        )
        found = queued = 0
        for run in rows:
            found += 1
            run.status = "queued"
            await db.commit()
            if await enqueue_market_research(run.id):
                queued += 1
    return {"found": found, "queued": queued}
