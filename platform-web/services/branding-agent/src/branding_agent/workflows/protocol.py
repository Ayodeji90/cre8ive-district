from collections.abc import AsyncIterator
from typing import Protocol

from branding_agent.domain.ai_models import (
    BrandCopy,
    BrandStrategy,
    FontPair,
    PaletteResult,
    ValidationResult,
)
from branding_agent.domain.brief import BriefExtraction
from branding_agent.domain.concept import BusinessConceptDraft


class BrandingAI(Protocol):
    async def synthesize_business_concept(
        self,
        idea: str,
        location: str,
        sources: list[dict],
        feedback: str | None = None,
        business_context: dict | None = None,
    ) -> BusinessConceptDraft: ...

    async def extract_brand_brief(
        self,
        raw_brief: str | None,
        structured_brief: dict | None,
        conversation_history: list[dict],
    ) -> BriefExtraction: ...

    def respond(
        self, conversation_context: dict, message_history: list[dict], new_message: str
    ) -> AsyncIterator[str]: ...

    async def extract_context(self, message_history: list[dict]) -> dict: ...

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
