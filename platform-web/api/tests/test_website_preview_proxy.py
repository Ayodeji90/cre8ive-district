import uuid

import httpx
import pytest
from jose import jwt

from app.config import get_settings
from app.models import Business, User, Website
from app.routers import websites as websites_router


def _auth_headers(user):
    settings = get_settings()
    token = jwt.encode(
        {"sub": str(user.id), "email": user.email, "role": user.role},
        settings.JWT_SECRET,
        algorithm=settings.JWT_ALGORITHM,
    )
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_authenticated_preview_proxy_hides_service_key_and_rewrites_relative_urls(
    client, session_factory, customer, monkeypatch
):
    business = Business(
        name="Preview Business",
        slug=f"preview-{uuid.uuid4().hex[:8]}",
        owner_id=customer.id,
        plan="free",
        credit_balance=0,
    )
    site_id = uuid.uuid4()
    async with session_factory() as db:
        db.add(business)
        await db.flush()
        db.add(
            Website(
                business_id=business.id,
                site_id=str(site_id),
                status="preview_ready",
                pages=[],
            )
        )
        await db.commit()

    calls = {}

    class FakeAgentClient:
        def __init__(self, *, base_url, headers, timeout):
            calls["base_url"] = base_url
            calls["headers"] = headers
            calls["timeout"] = timeout

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return None

        async def get(self, path):
            calls["path"] = path
            return httpx.Response(
                200,
                request=httpx.Request("GET", "http://agent" + path),
                content=b"<!doctype html><html><head></head><body><a href='about.html'>About</a></body></html>",
                headers={"content-type": "text/html; charset=utf-8"},
            )

    monkeypatch.setattr(websites_router.httpx, "AsyncClient", FakeAgentClient)
    monkeypatch.setattr(
        websites_router,
        "get_settings",
        lambda: type(
            "Settings",
            (),
            {
                "WEBSITE_AGENT_URL": "http://agent/",
                "WEBSITE_AGENT_API_KEY": "internal-secret",
            },
        )(),
    )

    response = await client.get(
        f"/api/websites/preview/{site_id}/index",
        headers=_auth_headers(customer),
    )

    assert response.status_code == 200
    assert '<base href="/api/websites/preview/' + str(site_id) + '/">' in response.text
    assert calls["headers"]["X-Agent-Key"] == "internal-secret"
    assert calls["path"] == f"/v1/websites/{site_id}/preview/index"

    outsider = User(
        id=uuid.uuid4(),
        email="outsider@example.com",
        name="Outsider",
        role="customer",
    )
    async with session_factory() as db:
        db.add(outsider)
        await db.commit()
    denied = await client.get(
        f"/api/websites/preview/{site_id}/index",
        headers=_auth_headers(outsider),
    )

    assert denied.status_code == 403
