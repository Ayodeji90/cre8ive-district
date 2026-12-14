"""Regression tests for the reliability and lifecycle gaps in the platform API."""

import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import httpx
import pytest
import respx
from sqlalchemy import select

from app.models import (
    ApprovalItem,
    Brand,
    Business,
    BusinessConcept,
    Conversation,
    Message,
    Order,
    Project,
    Review,
    SiteBuild,
    Website,
)
from app.models.outbox import DONE, PENDING, OutboxJob
from app.services import credits as credits_service
from app.services import entitlements as entitlements_service
from app.services import site_builds, website_gen
from app.services.billing import apply_charge_success, apply_refund
from app.services.brand_gen import create_brand_job, generate_brand
from tests.conftest import FakeAIService


async def _business(session_factory, owner_id, *, plan="free", credits=50):
    async with session_factory() as db:
        business = Business(
            name="Gap Fix Co",
            slug=f"gap-{uuid.uuid4().hex[:10]}",
            description="Hand-thrown ceramics in Lagos",
            industry="Craft",
            plan=plan,
            credit_balance=credits,
            owner_id=owner_id,
        )
        db.add(business)
        await db.commit()
        await db.refresh(business)
        return business


async def _paid_brand_order(session_factory, business):
    async with session_factory() as db:
        order = Order(
            business_id=business.id,
            plan="brand_starter",
            amount=Decimal("20000.00"),
            status="paid",
            entitlements=["brand", "website_preview"],
        )
        db.add(order)
        await db.commit()
        await db.refresh(order)
        return order


# ---------------------------------------------------------------------------
# Refunds and durable fulfilment
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_refund_reverses_credits_once(session_factory, customer):
    business = await _business(session_factory, customer.id, credits=0)
    order = await _paid_brand_order(session_factory, business)

    async with session_factory() as db:
        await credits_service.add_credits(
            db,
            business.id,
            50,
            transaction_type="plan_grant",
            description="order grant",
            reference_id=f"order:{order.id}",
        )
        # Simulate credits already spent leaving a smaller balance.
        await credits_service.deduct_credits(db, business.id, 40, description="used")

    async with session_factory() as db:
        refunded = await apply_refund(db, str(order.id), refund_ref="ref_123")
        assert refunded is not None
        assert refunded.status == "refunded"
        assert refunded.refund_ref == "ref_123"
        balance = await credits_service.get_credit_balance(db, business.id)
        assert balance == -40  # 50 - 40 spent - 50 reversal = visible debt

    # Replaying the refund must not reverse twice.
    async with session_factory() as db:
        await apply_refund(db, str(order.id), refund_ref="ref_123")
        assert await credits_service.get_credit_balance(db, business.id) == -40


@pytest.mark.asyncio
async def test_payment_fulfillment_survives_queue_outage_and_does_not_double_grant(
    session_factory, customer, monkeypatch
):
    business = await _business(session_factory, customer.id, credits=0)
    order = await _paid_brand_order(session_factory, business)

    calls = {"count": 0}

    async def flaky_enqueue(business_id):
        calls["count"] += 1
        return calls["count"] > 1

    monkeypatch.setattr("app.services.jobs.enqueue_brand_generation", flaky_enqueue)

    async with session_factory() as db:
        paid = await apply_charge_success(db, str(order.id))
        assert paid is not None and paid.status == "paid"
        assert await credits_service.get_credit_balance(db, business.id) == 50
        outbox = (
            await db.execute(
                select(OutboxJob).where(
                    OutboxJob.idempotency_key == f"order:{order.id}:brand_generation"
                )
            )
        ).scalar_one()
        assert outbox.status == PENDING

    # A repeated provider success retries the durable outbox and must not add
    # credits a second time.
    async with session_factory() as db:
        await apply_charge_success(db, str(order.id))
        assert await credits_service.get_credit_balance(db, business.id) == 50
        outbox = (
            await db.execute(
                select(OutboxJob).where(
                    OutboxJob.idempotency_key == f"order:{order.id}:brand_generation"
                )
            )
        ).scalar_one()
        assert outbox.status == DONE


# ---------------------------------------------------------------------------
# Preview vs publication
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_preview_is_not_publication_and_requires_approval(
    session_factory, customer, monkeypatch
):
    monkeypatch.setattr(website_gen.get_settings(), "WEBSITE_PUBLISH_ENABLED", True)
    business = await _business(session_factory, customer.id, plan="starter")
    async with session_factory() as db:
        project = Project(
            user_id=customer.id,
            business_id=business.id,
            slug=f"proj-{uuid.uuid4().hex[:8]}",
            name=business.name,
        )
        db.add(project)
        db.add(
            BusinessConcept(
                business_id=business.id,
                version=1,
                status="approved",
                concept={"summary": "Hand-thrown ceramics in Lagos"},
                approved_by=customer.id,
            )
        )
        db.add(
            Brand(
                business_id=business.id,
                version=1,
                status="ready_for_review",
                validation={"passed": True},
            )
        )
        await db.commit()
        await db.refresh(project)

    async def fake_enqueue(website_id, token):
        return True

    monkeypatch.setattr("app.services.jobs.enqueue_website_job", fake_enqueue)
    monkeypatch.setattr("app.services.jobs.enqueue_website_publish", lambda *a, **k: _true())

    async with session_factory() as db:
        await website_gen.queue_website_generation(db, business.id)

    site_id = str(uuid.uuid4())
    with respx.mock:
        respx.post(f"{website_gen.get_settings().WEBSITE_AGENT_URL}/v1/websites/generate").mock(
            return_value=httpx.Response(
                201,
                json={
                    "site_id": site_id,
                    "pages": ["index", "about"],
                    "preview_url": f"/v1/websites/{site_id}/preview/index",
                    "quality": {"passed": True, "score": 90, "issues": []},
                },
            )
        )
        async with session_factory() as db:
            result = await website_gen.generate_preview_for_business(db, business.id)
            assert result["status"] == "preview_ready"
            website = (
                await db.execute(select(Website).where(Website.business_id == business.id))
            ).scalar_one()
            assert website.preview_url is not None
            assert website.deployment_url is None
            assert website.published_at is None
            approval = await db.get(ApprovalItem, website.approval_id)
            assert approval is not None and approval.decision is None

    # Requesting publication records the owner decision and queues a deploy,
    # but still does not invent a live URL.
    async with session_factory() as db:
        published = await website_gen.request_publication(db, business.id, user_id=customer.id)
        assert published["status"] == "publishing"
        website = (
            await db.execute(select(Website).where(Website.business_id == business.id))
        ).scalar_one()
        assert website.deployment_url is None
        approval = await db.get(ApprovalItem, website.approval_id)
        assert approval.decision == "approved"
        assert approval.execution_status == "queued"

    live_url = "https://gap-fix.cre8ivedistrict.app"
    with respx.mock:
        respx.post(f"{website_gen.get_settings().WEBSITE_AGENT_URL}/v1/websites/deploy").mock(
            return_value=httpx.Response(
                200,
                json={
                    "site_id": site_id,
                    "deployment_id": "dpl_1",
                    "live_url": live_url,
                    "subdomain": "gap-fix",
                },
            )
        )
        async with session_factory() as db:
            website = (
                await db.execute(select(Website).where(Website.business_id == business.id))
            ).scalar_one()
            result = await website_gen.publish_website_for_business(
                db, business.id, website_id=website.id, approval_id=website.approval_id
            )
            assert result["status"] == "deployed"
            await db.refresh(website)
            assert website.deployment_url == live_url
            approval = await db.get(ApprovalItem, website.approval_id)
            assert approval.execution_status == "succeeded"


@pytest.mark.asyncio
async def test_published_site_build_retry_returns_saved_publication(
    session_factory, customer, monkeypatch
):
    monkeypatch.setattr(website_gen.get_settings(), "WEBSITE_PUBLISH_ENABLED", True)
    business = await _business(session_factory, customer.id)
    async with session_factory() as db:
        project = Project(
            user_id=customer.id,
            business_id=business.id,
            slug=f"published-{uuid.uuid4().hex[:8]}",
            name=business.name,
        )
        db.add(project)
        await db.flush()
        build = SiteBuild(
            project_id=project.id,
            version=1,
            sandbox_id=str(uuid.uuid4()),
            build_status="published",
            published_url="https://gap-fix.cre8ivedistrict.app",
        )
        db.add(build)
        await db.commit()
        await db.refresh(build)

        result = await site_builds.publish_site_build(db, build.id)

    assert result == {
        "status": "published",
        "site_build_id": str(build.id),
        "live_url": "https://gap-fix.cre8ivedistrict.app",
    }


async def _true() -> bool:
    return True


# ---------------------------------------------------------------------------
# Chat context and brand validation
# ---------------------------------------------------------------------------


class _HistoryCapturingAI(FakeAIService):
    def __init__(self):
        self.histories = []

    async def respond(self, context, history, message):
        self.histories.append(list(history))
        yield "ok"

    async def extract_context(self, history):
        self.histories.append(list(history))
        return {"ready_to_generate": False}


@pytest.mark.asyncio
async def test_long_chat_sends_newest_turns_not_oldest(session_factory, customer):
    business = await _business(session_factory, customer.id)
    start = datetime.now(UTC) - timedelta(days=1)
    async with session_factory() as db:
        conversation = Conversation(
            user_id=customer.id,
            business_id=business.id,
            channel="webchat",
            context={"ready_to_generate": False},
        )
        db.add(conversation)
        await db.flush()
        for index in range(60):
            db.add(
                Message(
                    conversation_id=conversation.id,
                    role="customer" if index % 2 == 0 else "assistant",
                    direction="inbound" if index % 2 == 0 else "outbound",
                    content=f"oldest-{index}" if index < 10 else f"turn-{index}",
                    created_at=start + timedelta(seconds=index),
                )
            )
        await db.commit()
        await db.refresh(conversation)

        from app.services import chat as chat_service

        ai = _HistoryCapturingAI()
        async for _ in chat_service.process_message(
            db, None, ai, conversation, content="the newest customer answer"
        ):
            pass

    combined = "\n".join(msg["content"] for history in ai.histories for msg in history)
    assert "the newest customer answer" in combined
    assert "turn-59" in combined
    assert "oldest-0" not in combined
    assert "oldest-5" not in combined


class _FailingValidationAI(FakeAIService):
    async def validate_output(self, strategy, palette, fonts, logo_urls, copy=None):
        from app.schemas.ai import ValidationResult

        return ValidationResult(passed=False, failures=["logo contrast too low"])


@pytest.mark.asyncio
async def test_invalid_brand_is_failed_with_report_and_not_queued_for_review(
    session_factory, customer
):
    business = await _business(session_factory, customer.id)
    await _paid_brand_order(session_factory, business)

    async with session_factory() as db:
        brand = await create_brand_job(db, business.id)
        brand = await generate_brand(db, _FailingValidationAI(), business.id, brand=brand)
        assert brand.status == "failed"
        assert brand.validation["passed"] is False
        assert brand.validation["failures"] == ["logo contrast too low"]
        reviews = (
            (await db.execute(select(Review).where(Review.brand_id == brand.id))).scalars().all()
        )
        assert reviews == []
        assert await website_gen.latest_usable_brand(db, business.id) is None
        # Regeneration is still available as a bounded retry, not a ready item.
        retry = await create_brand_job(db, business.id, force=True)
        assert retry.version == brand.version + 1


# ---------------------------------------------------------------------------
# Agent context must not treat platform purchases as owner revenue
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_agent_context_marks_owner_sales_unavailable(
    client, session_factory, customer, monkeypatch
):
    business = await _business(session_factory, customer.id)
    await _paid_brand_order(session_factory, business)

    from app.main import settings as main_settings

    monkeypatch.setattr(main_settings, "SERVICE_API_KEY", "secret", raising=False)

    response = await client.get(
        f"/api/internal/businesses/{business.id}/agent-context",
        headers={"X-Agent-Key": "secret"},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert "total_revenue" not in body
    assert "total_orders" not in body
    assert body["platform_purchase_count"] == 1
    assert body["platform_purchase_total"] == 20000.0
    assert body["owner_sales_connected"] is False
    assert body["owner_revenue"] is None
    assert body["known_competitors_available"] is False


@pytest.mark.asyncio
async def test_entitlement_map_does_not_promote_credit_packs():
    from app.services.paystack import PLAN_ENTITLEMENTS, PLAN_UPGRADES

    assert PLAN_ENTITLEMENTS["credits_200"] == []
    assert "credits_200" not in PLAN_UPGRADES
    assert PLAN_ENTITLEMENTS["brand_starter"] == ["brand", "website_preview"]
    assert entitlements_service.WEBSITE_PUBLISH not in PLAN_ENTITLEMENTS["brand_starter"]


# ---------------------------------------------------------------------------
# Run projections must follow the Run Engine
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_run_projection_syncs_engine_state_and_events(session_factory, customer, monkeypatch):
    from app.models import AgentRun, Project, RunEvent
    from app.services import agent_runs as agent_run_service

    async with session_factory() as db:
        project = Project(user_id=customer.id, slug=f"proj-{uuid.uuid4().hex[:10]}", name="Proj")
        db.add(project)
        await db.commit()
        await db.refresh(project)
        run = AgentRun(
            project_id=project.id,
            user_id=customer.id,
            goal="Grow the ceramics studio",
            credits_budget=50,
            max_iterations=20,
            external_run_id=str(uuid.uuid4()),
        )
        db.add(run)
        await db.commit()
        await db.refresh(run)
        run_id = run.id

        async def fake_fetch_run(_run_id):
            return {
                "status": "completed",
                "budget": {"total": 50, "used": 12},
                "iteration": 3,
                "completion_reason": "Delivered three intro posts",
                "completed_at": datetime.now(UTC).isoformat(),
            }

        engine_event_id = str(uuid.uuid4())

        async def fake_fetch_events(_run_id):
            return [
                {
                    "id": engine_event_id,
                    "event_type": "task_completed",
                    "message": "Wrote intro post",
                    "task_id": str(uuid.uuid4()),
                    "metadata": {"task_type": "content_creation", "credits_used": 4},
                }
            ]

        monkeypatch.setattr(agent_run_service, "fetch_run", fake_fetch_run)
        monkeypatch.setattr(agent_run_service, "fetch_events", fake_fetch_events)

        await agent_run_service.sync_run_projection(db, run)
        await db.refresh(run)
        assert run.status == "completed"
        assert run.credits_used == 12
        assert run.iteration_count == 3
        assert run.result_summary == "Delivered three intro posts"
        assert run.finished_at is not None

        events = (
            (await db.execute(select(RunEvent).where(RunEvent.agent_run_id == run_id)))
            .scalars()
            .all()
        )
        assert len(events) == 1
        assert events[0].seq == 1
        assert events[0].event_type == "task_completed"
        assert events[0].credits_delta == 4

        # Re-syncing is idempotent: the same engine event must not duplicate.
        await agent_run_service.sync_run_projection(db, run)
        again = (
            (await db.execute(select(RunEvent).where(RunEvent.agent_run_id == run_id)))
            .scalars()
            .all()
        )
        assert len(again) == 1


@pytest.mark.asyncio
async def test_run_projection_survives_engine_outage(session_factory, customer, monkeypatch):
    from app.models import AgentRun, Project
    from app.services import agent_runs as agent_run_service

    async with session_factory() as db:
        project = Project(user_id=customer.id, slug=f"proj-{uuid.uuid4().hex[:10]}", name="Proj")
        db.add(project)
        await db.commit()
        await db.refresh(project)
        run = AgentRun(
            project_id=project.id,
            user_id=customer.id,
            goal="Grow the ceramics studio",
            credits_budget=50,
            max_iterations=20,
            external_run_id=str(uuid.uuid4()),
        )
        db.add(run)
        await db.commit()
        await db.refresh(run)

        async def unavailable(_run_id):
            return None

        async def no_events(_run_id):
            return []

        monkeypatch.setattr(agent_run_service, "fetch_run", unavailable)
        monkeypatch.setattr(agent_run_service, "fetch_events", no_events)

        await agent_run_service.sync_run_projection(db, run)
        await db.refresh(run)
        assert run.status == "running"
        assert run.credits_used == 0


# ---------------------------------------------------------------------------
# Placeholder names must never overwrite a real business name
# ---------------------------------------------------------------------------


class PlaceholderNameAI:
    async def respond(self, context, history, message):
        yield "Noted."

    async def extract_context(self, history):
        return {"business_name": "My Business", "ready_to_generate": False}


@pytest.mark.asyncio
async def test_placeholder_extraction_does_not_overwrite_business_name(session_factory, customer):
    from app.models import Business, Conversation
    from app.services import chat as chat_service

    async with session_factory() as db:
        business = Business(
            name="Lekki Leatherworks",
            slug=f"lekki-{uuid.uuid4().hex[:10]}",
            description="Handcrafted leather bags",
            owner_id=customer.id,
        )
        db.add(business)
        await db.commit()
        await db.refresh(business)
        conversation = Conversation(
            user_id=customer.id,
            business_id=business.id,
            channel="webchat",
            context={},
        )
        db.add(conversation)
        await db.commit()
        await db.refresh(conversation)

        ai = PlaceholderNameAI()
        chunks = [
            chunk
            async for chunk in chat_service.process_message(
                db, None, ai, conversation, content="We sell bags."
            )
        ]
        assert chunks

        await db.refresh(business)
        assert business.name == "Lekki Leatherworks"
