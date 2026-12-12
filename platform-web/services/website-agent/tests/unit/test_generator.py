import httpx
import pytest

from website_agent.application.generator import (
    ContentGenerator,
    NvidiaNimWebsiteCopyClient,
    WebsiteCopyGenerationError,
    select_theme_for_industry,
    slugify,
    validate_custom_domain,
)
from website_agent.config import Settings
from website_agent.domain.spec import (
    BrandInput,
    BusinessInput,
    ThemeType,
)


def test_slugify():
    assert slugify("Adé Beads & Crafts") == "ade-beads-crafts"
    assert slugify("Lagos Tech Studio!") == "lagos-tech-studio"


def test_custom_domain_is_normalized_and_rejects_urls():
    assert validate_custom_domain("WWW.Example.com.") == "www.example.com"
    with pytest.raises(WebsiteCopyGenerationError, match="Invalid custom domain"):
        validate_custom_domain("https://example.com/path")


@pytest.mark.asyncio
async def test_custom_domain_is_persisted_on_generated_site_spec():
    generator = ContentGenerator(stub_mode=True)
    spec = await generator.generate_site_spec(
        BrandInput(name="Example Studio"),
        BusinessInput(name="Example Studio", description="Design services."),
        custom_domain="WWW.Example.com.",
    )

    assert spec.custom_domain == "www.example.com"


def test_theme_selection_by_industry():
    assert select_theme_for_industry("Software & AI Platform") == ThemeType.CLEAN
    assert select_theme_for_industry("Fashion and Streetwear") == ThemeType.BOLD
    assert select_theme_for_industry("Artisan Bakery & Cafe") == ThemeType.WARM
    assert select_theme_for_industry("Luxury Real Estate & Hotels") == ThemeType.CLASSIC


def test_nvidia_nim_models_accept_a_comma_separated_fallback_list():
    settings = Settings(
        _env_file=None,
        NVIDIA_NIM_MODELS="org/model-a, org/model-b",
        NVIDIA_NIM_MODEL="org/legacy-model",
    )

    assert settings.nvidia_nim_models == ["org/model-a", "org/model-b"]


@pytest.mark.asyncio
async def test_nvidia_nim_copy_client_uses_next_model_when_model_is_unavailable(monkeypatch):
    request = httpx.Request("POST", "https://nim.example/v1/chat/completions")
    responses = [
        httpx.Response(404, request=request),
        httpx.Response(
            200,
            request=request,
            json={"choices": [{"message": {"content": '{"headline":"Ready"}'}}]},
        ),
    ]

    class FakeAsyncClient:
        def __init__(self, timeout):
            self.calls = []

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, traceback):
            return None

        async def post(self, url, **kwargs):
            self.calls.append(kwargs)
            return responses.pop(0)

    fake_client = FakeAsyncClient(timeout=45)
    monkeypatch.setattr(httpx, "AsyncClient", lambda timeout: fake_client)
    client = NvidiaNimWebsiteCopyClient("nim-key", "https://nim.example/v1", ["model-a", "model-b"])

    result = await client.complete([{"role": "user", "content": "write copy"}])

    assert result == '{"headline":"Ready"}'
    assert [call["json"]["model"] for call in fake_client.calls] == ["model-a", "model-b"]


@pytest.mark.asyncio
async def test_nvidia_nim_copy_client_does_not_retry_authentication_errors(monkeypatch):
    request = httpx.Request("POST", "https://nim.example/v1/chat/completions")

    class FakeAsyncClient:
        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, traceback):
            return None

        async def post(self, url, **kwargs):
            return httpx.Response(401, request=request)

    monkeypatch.setattr(httpx, "AsyncClient", lambda timeout: FakeAsyncClient())
    client = NvidiaNimWebsiteCopyClient("nim-key", "https://nim.example/v1", ["model-a", "model-b"])

    with pytest.raises(WebsiteCopyGenerationError, match="Website copy generation failed"):
        await client.complete([{"role": "user", "content": "write copy"}])


@pytest.mark.asyncio
async def test_content_generator_creates_complete_site_spec():
    generator = ContentGenerator(stub_mode=True)
    brand = BrandInput(name="Yaba Design Studio", tagline="Smart Design for Growing Brands")
    business = BusinessInput(
        name="Yaba Design Studio",
        description="Branding, digital strategy, and website design agency.",
        industry="Design & Technology",
        services=["Brand Strategy", "Website Design", "Packaging"],
        whatsapp_number="2348099887766",
    )

    spec = await generator.generate_site_spec(brand, business)

    assert spec.brand.name == "Yaba Design Studio"
    assert spec.subdomain == "yaba-design-studio"
    assert len(spec.pages) == 4

    slugs = [p.slug for p in spec.pages]
    assert "index" in slugs
    assert "about" in slugs
    assert "services" in slugs
    assert "contact" in slugs
