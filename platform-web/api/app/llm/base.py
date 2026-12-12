"""Client-side contract for the remote Branding Agent."""

from collections.abc import AsyncIterator
from typing import Protocol

from app.schemas.ai import (
    BrandCopy,
    BrandStrategy,
    FontPair,
    PaletteResult,
    ValidationResult,
)


class AIServiceNotConfigured(RuntimeError):
    pass


class AIService(Protocol):
    async def synthesize_business_concept(
        self,
        idea: str,
        location: str,
        sources: list[dict],
        feedback: str | None = None,
        business_context: dict | None = None,
    ) -> dict: ...

    def respond(
        self,
        conversation_context: dict,
        message_history: list[dict],
        new_message: str,
    ) -> AsyncIterator[str]:
        """Yield reply chunks. The default implementation yields a friendly
        fallback so callers that cannot reach a remote AI agent still get a
        usable (if unbranded) greeting instead of an error."""
        yield "Hi! What business are we building today?\n"

    async def extract_context(self, message_history: list[dict]) -> dict: ...

    async def analyze_intake(
        self,
        *,
        business_id: str | None = None,
        raw_brief: str | None = None,
        structured_brief: dict | None = None,
        conversation_history: list[dict] | None = None,
        allow_name_generation: bool = False,
    ) -> dict: ...

    async def generate_strategy_package(self, brief: dict) -> dict: ...

    async def generate_strategy(
        self, description: str, industry: str, preferences: dict
    ) -> BrandStrategy: ...

    async def generate_logos(
        self, strategy: BrandStrategy, industry: str, style_keywords: list[str] | None = None
    ) -> list[str]: ...

    async def derive_palette(self, strategy: BrandStrategy, industry: str) -> PaletteResult: ...

    async def select_fonts(self, strategy: BrandStrategy) -> FontPair: ...

    async def generate_copy(self, strategy: BrandStrategy) -> BrandCopy: ...

    async def validate_output(
        self,
        strategy: BrandStrategy,
        palette: PaletteResult,
        fonts: FontPair,
        logo_urls: list[str],
        copy: BrandCopy | None = None,
    ) -> ValidationResult: ...
