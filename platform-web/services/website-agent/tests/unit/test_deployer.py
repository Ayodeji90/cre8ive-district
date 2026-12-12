import pytest

from website_agent.application.generator import ContentGenerator
from website_agent.config import Settings
from website_agent.domain.spec import BrandInput, BusinessInput
from website_agent.providers.vercel import LiveVercelDeployer, MockVercelDeployer
from website_agent.rendering.assembler import LayoutAssembler


@pytest.mark.asyncio
async def test_mock_vercel_deployer():
    generator = ContentGenerator(stub_mode=True)
    assembler = LayoutAssembler()
    deployer = MockVercelDeployer(domain_suffix="cre8ive.ng")

    brand = BrandInput(name="Eko Logistics", tagline="Fast Delivery")
    business = BusinessInput(
        name="Eko Logistics",
        description="Courier and freight delivery services across Lagos state.",
        whatsapp_number="2348123456789",
    )

    spec = await generator.generate_site_spec(brand, business)
    files = assembler.assemble(spec)

    result = await deployer.deploy(spec, files)
    assert result.site_id == spec.site_id
    assert result.ready_state == "READY"
    assert "eko-logistics.cre8ive.ng" in result.live_url
    assert result.files_count == len(files)


@pytest.mark.asyncio
async def test_custom_domain_is_used_for_deployment_url():
    generator = ContentGenerator(stub_mode=True)
    spec = await generator.generate_site_spec(
        BrandInput(name="Example Studio"),
        BusinessInput(name="Example Studio", description="Design services."),
        custom_domain="www.example.com",
    )

    result = await MockVercelDeployer().deploy(spec, {})

    assert result.live_url == "https://www.example.com"


@pytest.mark.asyncio
async def test_live_deployer_finds_existing_deployment_by_idempotency_key():
    deployer = LiveVercelDeployer(
        Settings(_env_file=None, VERCEL_TOKEN="test-token")
    )
    existing = {"id": "dpl_existing", "meta": {"idempotencyKey": "publish:site:1"}}

    class FakeResponse:
        def raise_for_status(self):
            return None

        def json(self):
            return {"deployments": [existing]}

    class FakeClient:
        async def get(self, url, *, headers, params):
            assert url.endswith("/v6/deployments")
            assert params["projectId"] == "prj_test"
            assert params["limit"] == 100
            return FakeResponse()

    result = await deployer._find_deployment(
        FakeClient(), "prj_test", "publish:site:1"
    )

    assert result == existing
