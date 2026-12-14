"""Conversation transport: persistence, Redis session context, AI hand-off."""

import json
import re
import uuid
from collections.abc import AsyncIterator
from typing import Any

import redis.asyncio as aioredis
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.llm.base import AIService
from app.logging import get_logger
from app.models import Business, BusinessConcept, Conversation, MarketResearchRun, Message

log = get_logger(__name__)

CONTEXT_TTL_SECONDS = 86_400
# Keep the model context within the Branding Agent's /v1/chat request limit.
MAX_HISTORY = 40
DISCOVERY_REQUIRED_FIELDS = (
    "core_offering",
    "target_customer",
    "customer_problem",
    "market_or_geography",
    "delivery_model",
    "revenue_model",
)
DISCOVERY_FOUNDER_FIELDS = {"core_offering", "market_or_geography"}


class ConversationNotFound(LookupError):
    pass


def _is_placeholder_business_name(value: Any) -> bool:
    if not isinstance(value, str):
        return True
    normalized = re.sub(r"[^a-z0-9]+", " ", value.strip().casefold()).strip()
    return normalized in {"", "my business", "new business", "untitled", "business"}


def _is_creation_confirmation(value: Any) -> bool:
    if not isinstance(value, str):
        return False
    return bool(
        re.fullmatch(
            r"\s*(?:yes[, ]*)?(?:please\s+)?(?:create|build|make|start)\s+(?:my|the)\s+(?:brand|website|business)(?:\s+and\s+(?:my\s+)?(?:brand|website))?(?:\s+now)?[.! ]*\s*",
            value,
            re.IGNORECASE,
        )
    )


def _merge_business_discovery(previous: Any, incoming: Any) -> dict[str, Any] | None:
    """Merge LLM-extracted discovery facts without dropping older known fields."""
    if not isinstance(incoming, dict):
        return previous if isinstance(previous, dict) else None

    previous_fields = previous.get("fields", []) if isinstance(previous, dict) else []
    incoming_fields = incoming.get("fields", [])
    if not isinstance(previous_fields, list):
        previous_fields = []
    if not isinstance(incoming_fields, list):
        incoming_fields = []

    merged: dict[str, dict[str, Any]] = {
        str(item.get("field_id")): item
        for item in previous_fields
        if isinstance(item, dict) and item.get("field_id")
    }
    for item in incoming_fields:
        if not isinstance(item, dict) or not item.get("field_id"):
            continue
        status = item.get("status")
        provenance = item.get("provenance")
        prior = merged.get(str(item["field_id"]), {})
        if prior.get("status") in {"confirmed", "recommended"} and status in {
            "unknown",
            "deferred",
        }:
            # A weaker model extraction cannot erase an earlier supported
            # answer. Corrections must arrive as a new confirmed answer.
            continue
        if status == "confirmed" and (provenance != "founder" or not item.get("evidence")):
            continue
        if status == "recommended" and (
            provenance != "assistant_recommendation" or not item.get("rationale")
        ):
            continue
        if status in {"unknown", "deferred"}:
            item = {**item, "value": None}
        merged[str(item["field_id"])] = item

    facts = list(merged.values())
    by_id = {item["field_id"]: item for item in facts}
    missing = []
    for field_id in DISCOVERY_REQUIRED_FIELDS:
        fact = by_id.get(field_id, {})
        accepted_status = fact.get("status") in {"confirmed", "recommended"}
        has_value = bool(fact.get("value"))
        if field_id in DISCOVERY_FOUNDER_FIELDS:
            accepted_status = fact.get("status") == "confirmed"
        if not (accepted_status and has_value):
            missing.append(field_id)

    next_question = incoming.get("next_question")
    # Treat the model's question as advisory only. It must refer to a required
    # field that is still missing; optional topics must never keep the founder
    # in discovery after the concept is researchable.
    if not missing:
        next_question = None
    elif not isinstance(next_question, dict) or next_question.get("field_id") not in missing:
        next_question = None

    return {
        "schema_version": "1.1.0",
        "fields": facts,
        "missing_required_fields": missing,
        "research_ready": not missing,
        "next_question": next_question,
    }


def _discovery_values(discovery: dict[str, Any] | None) -> dict[str, Any]:
    if not isinstance(discovery, dict) or not isinstance(discovery.get("fields"), list):
        return {}
    values: dict[str, Any] = {}
    for fact in discovery["fields"]:
        if not isinstance(fact, dict) or fact.get("status") not in {"confirmed", "recommended"}:
            continue
        field_id = fact.get("field_id")
        value = fact.get("value")
        if field_id and value not in (None, "", []):
            values[str(field_id)] = value
    return values


def _apply_discovery_to_business(business: Business, discovery: dict[str, Any]) -> bool:
    """Persist versioned field provenance and compatibility projections."""
    values = _discovery_values(discovery)
    preferences = dict(business.preferences or {})
    changed = False
    if preferences.get("business_discovery") != discovery:
        preferences["business_discovery"] = discovery
        changed = True
    if preferences.get("business_discovery_values") != values:
        preferences["business_discovery_values"] = values
        changed = True
    recommendations = [
        (
            f"Abija recommendation for {fact['field_id']}: {fact['value']}. "
            f"Reason: {fact['rationale']}"
        )
        for fact in discovery.get("fields", [])
        if isinstance(fact, dict) and fact.get("status") == "recommended" and fact.get("value")
    ]
    if preferences.get("business_assumptions") != recommendations:
        preferences["business_assumptions"] = recommendations
        changed = True

    projections = {
        "target_customer": ("target_audience", 1000),
        "customer_problem": ("customer_problem", 1000),
        "value_proposition": ("value_proposition", 1000),
        "market_or_geography": ("market_or_geography", 300),
        "delivery_model": ("delivery_model", 1000),
        "revenue_model": ("revenue_model", 1000),
        "pricing_hypothesis": ("pricing_hypothesis", 1000),
        "customer_acquisition": ("customer_acquisition", 1000),
        "operating_requirements": ("operating_requirements", 20),
        "differentiation": ("differentiation", 20),
        "constraints_and_risks": ("constraints_and_risks", 20),
    }
    for field_id, (key, limit) in projections.items():
        value = values.get(field_id)
        if value is None:
            continue
        if isinstance(value, list):
            normalized = [str(item)[:500] for item in value[:limit] if str(item).strip()]
        else:
            normalized = str(value).strip()[:limit]
        if normalized and preferences.get(key) != normalized:
            preferences[key] = normalized
            changed = True

    if values.get("core_offering") and isinstance(values["core_offering"], str):
        offering = values["core_offering"].strip()[:20_000]
        if business.description != offering:
            business.description = offering
            changed = True
    if values.get("market_or_geography") and isinstance(values["market_or_geography"], str):
        location = values["market_or_geography"].strip()[:120]
        if business.location != location:
            business.location = location
            changed = True
    if values.get("industry") and isinstance(values["industry"], str):
        industry = values["industry"].strip()[:80]
        if business.industry != industry:
            business.industry = industry
            changed = True
    if values.get("business_name") and isinstance(values["business_name"], str):
        name = values["business_name"].strip()[:200]
        if name and not _is_placeholder_business_name(name) and business.name != name:
            business.name = name
            changed = True

    if changed:
        business.preferences = preferences
    return changed


def chat_key(conversation_id: uuid.UUID) -> str:
    return f"chat:{conversation_id}"


async def load_context(redis: aioredis.Redis | None, conversation: Conversation) -> dict[str, Any]:
    if redis is not None:
        try:
            raw = await redis.get(chat_key(conversation.id))
            if raw:
                return json.loads(raw)
        except Exception:  # pragma: no cover - redis outage fallback
            log.warning("chat_context_read_failed", conversation_id=str(conversation.id))
    return dict(conversation.context or {})


async def save_context(
    redis: aioredis.Redis | None, conversation: Conversation, context: dict[str, Any]
) -> None:
    conversation.context = context
    if redis is not None:
        try:
            await redis.set(chat_key(conversation.id), json.dumps(context), ex=CONTEXT_TTL_SECONDS)
        except Exception:  # pragma: no cover - redis outage fallback
            log.warning("chat_context_write_failed", conversation_id=str(conversation.id))


async def get_conversation(db: AsyncSession, conversation_id: uuid.UUID) -> Conversation:
    conversation = await db.get(Conversation, conversation_id)
    if conversation is None:
        raise ConversationNotFound(str(conversation_id))
    return conversation


async def list_messages(
    db: AsyncSession, conversation_id: uuid.UUID, page: int = 1, limit: int = 50
) -> tuple[list[Message], int]:
    total = (
        await db.execute(
            select(func.count())
            .select_from(Message)
            .where(Message.conversation_id == conversation_id)
        )
    ).scalar_one()
    result = await db.execute(
        select(Message)
        .where(Message.conversation_id == conversation_id)
        .order_by(Message.created_at.asc())
        .offset((page - 1) * limit)
        .limit(limit)
    )
    return list(result.scalars().all()), total


async def list_recent_messages(
    db: AsyncSession, conversation_id: uuid.UUID, limit: int = 50
) -> list[Message]:
    """Return the newest ``limit`` messages in chronological order.

    Pagination (``list_messages``) is oldest-first for UI history; AI context
    must instead be the most recent turns, otherwise long conversations send
    stale context and drop the customer's latest answers.
    """
    result = await db.execute(
        select(Message)
        .where(Message.conversation_id == conversation_id)
        .order_by(Message.created_at.desc())
        .limit(limit)
    )
    return list(reversed(result.scalars().all()))


def to_history(messages: list[Message]) -> list[dict[str, str]]:
    return [
        {"role": "assistant" if message.role == "assistant" else "user", "content": message.content}
        for message in messages
    ]


async def add_message(
    db: AsyncSession,
    conversation: Conversation,
    *,
    role: str,
    direction: str,
    content: str,
    media_url: str | None = None,
    media_type: str | None = None,
) -> Message:
    message = Message(
        conversation_id=conversation.id,
        role=role,
        direction=direction,
        content=content,
        media_url=media_url,
        media_type=media_type,
    )
    db.add(message)
    await db.commit()
    await db.refresh(message)
    return message


async def start_conversation(
    db: AsyncSession,
    ai: AIService,
    *,
    user_id: uuid.UUID | None = None,
    business_id: uuid.UUID | None = None,
    channel: str = "webchat",
    initial_idea: str | None = None,
) -> tuple[Conversation, Message]:
    if business_id is None and user_id is not None:
        from app.models.business import Business

        business_id = await db.scalar(
            select(Business.id)
            .where(Business.owner_id == user_id)
            .order_by(Business.created_at.desc())
            .limit(1)
        )
        if business_id is None:
            new_biz = Business(
                name="My Business",
                slug=f"biz-{uuid.uuid4().hex[:8]}",
                description=initial_idea.strip() if initial_idea else None,
                status="onboarding",
                plan="free",
                credit_balance=50,
                owner_id=user_id,
            )
            db.add(new_biz)
            await db.flush()
            business_id = new_biz.id

    conversation = Conversation(
        user_id=user_id,
        business_id=business_id,
        channel=channel,
        context={
            "conversation_stage": "greeting",
            "ready_to_generate": False,
            "business_id": str(business_id) if business_id else None,
        },
    )
    db.add(conversation)
    await db.commit()
    await db.refresh(conversation)

    if initial_idea and initial_idea.strip():
        await add_message(
            db,
            conversation,
            role="customer",
            direction="inbound",
            content=initial_idea.strip(),
        )
        greeting = ""
        async for chunk in ai.respond(
            conversation.context,
            [{"role": "user", "content": initial_idea.strip()}],
            initial_idea.strip(),
        ):
            greeting += chunk
        greeting = (
            greeting.strip()
            or f"I love that concept! Let's build your brand around {initial_idea.strip()[:50]}."
        )

        try:
            initial_extract = await ai.extract_context(
                [{"role": "user", "content": initial_idea.strip()}]
            )
            if initial_extract:
                discovery = _merge_business_discovery(
                    conversation.context.get("business_discovery"),
                    initial_extract.get("business_discovery"),
                )
                if discovery is not None:
                    initial_extract["business_discovery"] = discovery
                conversation.context.update(
                    {k: v for k, v in initial_extract.items() if v is not None}
                )
                if conversation.business_id:
                    from app.models.business import Business

                    biz = await db.get(Business, conversation.business_id)
                    if biz is not None:
                        if discovery is not None:
                            _apply_discovery_to_business(biz, discovery)
                        extracted_name = initial_extract.get("business_name")
                        if extracted_name and not _is_placeholder_business_name(extracted_name):
                            biz.name = str(extracted_name).strip()
                        if initial_extract.get("industry"):
                            biz.industry = str(initial_extract["industry"]).strip()
                        if initial_extract.get("description") and not _is_creation_confirmation(
                            initial_extract["description"]
                        ):
                            biz.description = str(initial_extract["description"]).strip()
                        if initial_extract.get("location"):
                            biz.location = str(initial_extract["location"]).strip()[:120]
                        if initial_extract.get("target_audience"):
                            preferences = dict(biz.preferences or {})
                            preferences["target_audience"] = str(
                                initial_extract["target_audience"]
                            ).strip()[:1000]
                            biz.preferences = preferences
                        db.add(biz)
        except Exception:
            log.warning(
                "initial_context_extraction_failed",
                conversation_id=str(conversation.id),
                exc_info=True,
            )
    else:
        greeting = ""
        async for chunk in ai.respond(conversation.context, [], ""):
            greeting += chunk
        greeting = greeting.strip() or "Hi! What business are we building today?"

    message = await add_message(
        db,
        conversation,
        role="assistant",
        direction="outbound",
        content=greeting,
    )
    conversation.status = "active"
    await db.commit()
    await db.refresh(conversation)
    await db.refresh(message)
    return conversation, message


async def _apply_intake_analysis(
    db: AsyncSession,
    ai: AIService,
    conversation: Conversation,
    context: dict[str, Any],
    history: list[dict[str, str]],
) -> None:
    """Run the structured intake boundary when the agent supports it.

    The intake result (confirmed facts, inferred assumptions, required
    questions, readiness) becomes the shared brief for brand and website
    generation. Agents without the contract keep the legacy extraction path.
    """
    analyze = getattr(ai, "analyze_intake", None)
    if not callable(analyze) or not conversation.business_id:
        return
    from app.models.business import Business

    business = await db.get(Business, conversation.business_id)
    if business is None:
        return
    try:
        structured_name = (
            business.name if not _is_placeholder_business_name(business.name) else None
        )
        analysis = await analyze(
            business_id=str(business.id),
            raw_brief=business.description,
            structured_brief={
                key: value
                for key, value in {
                    "business_name": structured_name,
                    "industry": business.industry,
                    "target_audience": (business.preferences or {}).get("target_audience"),
                    "market_or_geography": business.location,
                    "core_offering": business.description,
                }.items()
                if value
            }
            or None,
            conversation_history=history[-40:],
        )
    except Exception:
        log.warning(
            "intake_analysis_failed",
            conversation_id=str(conversation.id),
            exc_info=True,
        )
        return

    if not isinstance(analysis, dict):
        return
    context["intake_analysis"] = analysis
    context["intake_status"] = analysis.get("status")
    context["follow_up_questions"] = analysis.get("follow_up_questions", [])
    # Intake readiness is authoritative over free-form extraction.
    context["ready_to_generate"] = analysis.get("status") == "ready"
    preferences = dict(business.preferences or {})
    preferences["intake"] = analysis
    business.preferences = preferences
    db.add(business)


async def process_message(
    db: AsyncSession,
    redis: aioredis.Redis | None,
    ai: AIService,
    conversation: Conversation,
    *,
    content: str,
    media_url: str | None = None,
    media_type: str | None = None,
) -> AsyncIterator[str]:
    """Persist inbound, stream Abija's reply, then persist and update context."""
    inbound_message = await add_message(
        db,
        conversation,
        role="customer",
        direction="inbound",
        content=content,
        media_url=media_url,
        media_type=media_type,
    )

    history_rows = await list_recent_messages(db, conversation.id, MAX_HISTORY)
    # Timestamps can tie (SQLite has second resolution), so make the turn that
    # was just persisted explicitly last rather than relying on secondary order.
    history_rows = [row for row in history_rows if row.id != inbound_message.id]
    history_rows.append(inbound_message)
    history = to_history(history_rows)
    context = await load_context(redis, conversation)

    # Extract the just-submitted turn before generating the answer so Abija can
    # acknowledge new facts and avoid asking the same question again.
    extracted: dict[str, Any] = {}
    try:
        extracted = await ai.extract_context(history)
        discovery = _merge_business_discovery(
            context.get("business_discovery"), extracted.get("business_discovery")
        )
        if discovery is not None:
            extracted["business_discovery"] = discovery
            context["business_discovery"] = discovery
            context["business_discovery_missing"] = discovery["missing_required_fields"]
            context["business_discovery_ready"] = discovery["research_ready"]
            context["business_discovery_next_question"] = discovery.get("next_question")
            values = _discovery_values(discovery)
            for field_id, context_key in (
                ("core_offering", "description"),
                ("target_customer", "target_audience"),
                ("market_or_geography", "location"),
                ("industry", "industry"),
            ):
                if values.get(field_id) is not None:
                    context[context_key] = values[field_id]
    except Exception:
        log.warning(
            "context_extraction_failed_before_reply",
            conversation_id=str(conversation.id),
            exc_info=True,
        )

    if conversation.business_id:
        latest_concept = await db.scalar(
            select(BusinessConcept)
            .join(MarketResearchRun, BusinessConcept.research_run_id == MarketResearchRun.id)
            .where(BusinessConcept.business_id == conversation.business_id)
            .where(MarketResearchRun.conversation_id == conversation.id)
            .order_by(BusinessConcept.version.desc())
        )
        if latest_concept is not None:
            context["business_concept"] = {
                "id": str(latest_concept.id),
                "version": latest_concept.version,
                "status": latest_concept.status,
                "concept": latest_concept.concept,
            }

        # A clear creation request approves an existing draft concept. Never
        # treat the same words as approval before research produced a draft.
        if (
            latest_concept is not None
            and latest_concept.status == "draft"
            and _is_creation_confirmation(content)
        ):
            business = await db.get(Business, conversation.business_id)
            if business is not None and conversation.user_id is not None:
                try:
                    from app.services.concepts import approve_concept

                    approval = await approve_concept(
                        db, business, latest_concept, conversation.user_id
                    )
                    context["business_concept"] = {
                        **context["business_concept"],
                        "status": "approved",
                    }
                    context["concept_approval"] = approval
                    context["ready_to_generate"] = True
                    context["conversation_stage"] = "brand_generation"
                except Exception:
                    log.warning(
                        "chat_concept_approval_failed",
                        conversation_id=str(conversation.id),
                        concept_id=str(latest_concept.id),
                        exc_info=True,
                    )

    reply_parts: list[str] = []
    async for chunk in ai.respond(context, history[:-1], content):
        reply_parts.append(chunk)
        yield chunk
    reply = "".join(reply_parts).strip()

    if not reply:
        reply = "Sorry, I lost that thought. Could you say that again?"

    await add_message(
        db,
        conversation,
        role="assistant",
        direction="outbound",
        content=reply,
    )

    try:
        discovery = _merge_business_discovery(
            context.get("business_discovery"), extracted.get("business_discovery")
        )
        if discovery is not None:
            extracted["business_discovery"] = discovery
            context["business_discovery"] = discovery
            context["business_discovery_missing"] = discovery["missing_required_fields"]
            context["business_discovery_ready"] = discovery["research_ready"]
            next_question = discovery.get("next_question")
            context["business_discovery_next_question"] = next_question
            values = _discovery_values(discovery)
            for field_id, context_key in (
                ("core_offering", "description"),
                ("target_customer", "target_audience"),
                ("market_or_geography", "location"),
                ("industry", "industry"),
            ):
                if values.get(field_id) is not None:
                    context[context_key] = values[field_id]
        context.update(
            {
                k: v
                for k, v in extracted.items()
                if v is not None and k not in {"ready_to_generate", "conversation_stage"}
            }
        )
        approved_concept = context.get("business_concept") or {}
        context["ready_to_generate"] = approved_concept.get("status") == "approved"
        if conversation.business_id:
            await _apply_intake_analysis(db, ai, conversation, context, history)
        if conversation.business_id:
            business = await db.get(Business, conversation.business_id)
            if business is not None:
                updated = bool(
                    discovery is not None and _apply_discovery_to_business(business, discovery)
                )
                if extracted.get("business_name") and not _is_placeholder_business_name(
                    extracted["business_name"]
                ):
                    business.name = str(extracted["business_name"]).strip()
                    if business.slug.startswith("biz-"):
                        base_slug = (
                            re.sub(r"[^a-z0-9]+", "-", business.name.lower()).strip("-")[:80]
                            or "business"
                        )
                        slug = base_slug
                        collision = await db.scalar(
                            select(Business.id).where(
                                Business.slug == slug, Business.id != business.id
                            )
                        )
                        if collision:
                            slug = f"{base_slug}-{str(business.id)[:6]}"
                        business.slug = slug
                    updated = True
                if extracted.get("industry") and str(extracted["industry"]).strip():
                    business.industry = str(extracted["industry"]).strip()
                    updated = True
                if (
                    extracted.get("description")
                    and str(extracted["description"]).strip()
                    and not _is_creation_confirmation(extracted["description"])
                ):
                    business.description = str(extracted["description"]).strip()
                    updated = True
                if extracted.get("location") and str(extracted["location"]).strip():
                    business.location = str(extracted["location"]).strip()[:120]
                    updated = True
                if extracted.get("contact_phone") and str(extracted["contact_phone"]).strip():
                    business.contact_phone = str(extracted["contact_phone"]).strip()[:20]
                    updated = True
                if extracted.get("contact_email") and str(extracted["contact_email"]).strip():
                    business.contact_email = str(extracted["contact_email"]).strip()[:200]
                    updated = True
                preferences = dict(business.preferences or {})
                for key in (
                    "target_audience",
                    "operating_environment",
                    "customer_problem",
                    "value_proposition",
                    "delivery_model",
                    "revenue_model",
                    "pricing_hypothesis",
                    "customer_acquisition",
                    "services",
                    "brand_preferences",
                    "mood",
                    "style_keywords",
                ):
                    value = extracted.get(key)
                    if (
                        isinstance(value, str)
                        and value.strip()
                        and key not in ("services", "style_keywords")
                    ):
                        preferences[key] = value.strip()[:1000]
                    elif key in ("services", "style_keywords") and isinstance(value, list):
                        preferences[key] = [
                            str(item)[:120] for item in value[:12] if str(item).strip()
                        ]
                for key in (
                    "operating_requirements",
                    "differentiation",
                    "constraints_and_risks",
                ):
                    value = extracted.get(key)
                    if isinstance(value, list):
                        preferences[key] = [
                            str(item)[:500] for item in value[:20] if str(item).strip()
                        ]
                if preferences != (business.preferences or {}):
                    business.preferences = preferences
                    updated = True
                if updated:
                    db.add(business)
                # Auto-create the canonical Project when Business becomes ready
                if business.status == "ready":
                    from app.services.project_bridge import get_or_create_project_for_business

                    try:
                        await get_or_create_project_for_business(db, business)
                    except Exception:
                        log.warning(
                            "project_bridge_failed",
                            business_id=str(business.id),
                            exc_info=True,
                        )
    except Exception:  # extraction failure should never break the chat
        log.warning(
            "context_extraction_failed",
            conversation_id=str(conversation.id),
            exc_info=True,
        )

    # The Branding Agent validates the versioned discovery schema; repeat the
    # readiness decision here before starting any paid external research.
    if conversation.business_id:
        business = await db.get(Business, conversation.business_id)
        if business is not None:
            preferences = business.preferences or {}
            discovery = preferences.get("business_discovery") or context.get("business_discovery")
            values = _discovery_values(discovery)
            missing_discovery = (
                discovery.get("missing_required_fields", list(DISCOVERY_REQUIRED_FIELDS))
                if isinstance(discovery, dict)
                else list(DISCOVERY_REQUIRED_FIELDS)
            )
            idea = str(values.get("core_offering") or business.description or "")
            location = str(values.get("market_or_geography") or business.location or "")
            if (
                isinstance(discovery, dict)
                and discovery.get("research_ready")
                and not missing_discovery
            ):
                context["ready_to_generate"] = False
                context.pop("business_discovery_missing", None)
                latest_concept = await db.scalar(
                    select(BusinessConcept)
                    .join(
                        MarketResearchRun, BusinessConcept.research_run_id == MarketResearchRun.id
                    )
                    .where(BusinessConcept.business_id == business.id)
                    .where(MarketResearchRun.conversation_id == conversation.id)
                    .order_by(BusinessConcept.version.desc())
                )
                active_run = await db.scalar(
                    select(MarketResearchRun)
                    .where(
                        MarketResearchRun.business_id == business.id,
                        MarketResearchRun.conversation_id == conversation.id,
                        MarketResearchRun.status.in_(("queued", "running", "completed")),
                    )
                    .order_by(MarketResearchRun.created_at.desc())
                )
                if latest_concept is None and active_run is None:
                    from app.services.concepts import create_research_run
                    from app.services.jobs import enqueue_market_research

                    run = await create_research_run(
                        db,
                        business,
                        idea=idea,
                        location=location,
                        conversation_id=conversation.id,
                        business_profile={
                            **values,
                            "industry": business.industry,
                        },
                    )
                    if await enqueue_market_research(run.id):
                        context["concept_status"] = "researching"
                        context["research_run_id"] = str(run.id)
                        context["conversation_stage"] = "researching"
                    else:
                        run.status = "queue_failed"
                        run.error = "Research could not be queued; try again."
                        await db.commit()
                        context["concept_status"] = "queue_failed"
                elif latest_concept is not None and latest_concept.status == "draft":
                    context["concept_status"] = "concept_review"
                    context["conversation_stage"] = "concept_review"
                    context["business_concept"] = {
                        "id": str(latest_concept.id),
                        "version": latest_concept.version,
                        "status": latest_concept.status,
                        "concept": latest_concept.concept,
                    }
                elif latest_concept is not None and latest_concept.status == "approved":
                    context["concept_status"] = "approved"
                    context["conversation_stage"] = "brand_generation"
                    context["ready_to_generate"] = True
                elif active_run is not None and active_run.status in {"queued", "running"}:
                    context["concept_status"] = "researching"
                    context["research_run_id"] = str(active_run.id)
                    context["conversation_stage"] = "researching"
            else:
                context["ready_to_generate"] = False
                context["conversation_stage"] = "concept_discovery"
                context["business_discovery_missing"] = missing_discovery

    await save_context(redis, conversation, context)
    conversation.status = "active"
    await db.commit()
