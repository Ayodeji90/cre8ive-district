import uuid

import pytest

from app.config import get_settings
from app.models import Business, Website
from app.services import jobs, website_gen
from tests.conftest import auth_headers


@pytest.fixture(autouse=True)
def publishing_disabled(monkeypatch):
    monkeypatch.setattr(get_settings(), "WEBSITE_PUBLISH_ENABLED", False)


@pytest.mark.asyncio
async def test_publish_service_refuses_before_database_or_provider_access():
    with pytest.raises(website_gen.WebsiteGenerationError, match="publishing is disabled"):
        await website_gen.publish_website_for_business(None, uuid.uuid4())


@pytest.mark.asyncio
async def test_publish_request_refuses_before_database_or_queue_access():
    with pytest.raises(website_gen.WebsiteGenerationError, match="publishing is disabled"):
        await website_gen.request_publication(None, uuid.uuid4(), user_id=uuid.uuid4())


@pytest.mark.asyncio
async def test_publish_job_is_not_enqueued_when_flag_is_off():
    assert await jobs.enqueue_website_publish(uuid.uuid4()) is False


@pytest.mark.asyncio
async def test_publish_api_route_returns_unavailable_when_flag_is_off(
    client, customer, session_factory
):
    business = Business(
        owner_id=customer.id,
        name="Private Preview Co",
        slug=f"preview-{uuid.uuid4().hex[:10]}",
    )
    async with session_factory() as db:
        db.add(business)
        await db.commit()
        await db.refresh(business)

    response = await client.post(
        f"/api/websites/{business.id}/publish", headers=auth_headers(customer)
    )

    assert response.status_code == 503
    assert response.json()["detail"] == "Website publishing is disabled."


@pytest.mark.asyncio
async def test_website_status_suppresses_existing_live_fields_when_flag_is_off(
    client, customer, session_factory
):
    business = Business(
        owner_id=customer.id,
        name="Existing Published Co",
        slug=f"published-{uuid.uuid4().hex[:10]}",
    )
    async with session_factory() as db:
        db.add(business)
        await db.flush()
        db.add(
            Website(
                business_id=business.id,
                site_id=str(uuid.uuid4()),
                status="deployed",
                preview_url="/private-preview",
                deployment_url="https://public.example.com",
                custom_domain="public.example.com",
            )
        )
        await db.commit()

    response = await client.get(
        f"/api/websites/{business.id}/status", headers=auth_headers(customer)
    )

    assert response.status_code == 200
    assert response.json()["status"] == "preview_ready"
    assert response.json()["deployment_url"] is None
    assert response.json()["custom_domain"] is None
    assert response.json()["publish_enabled"] is False
