"""The AI layer's output contract.

These models are the shared boundary between the backend orchestrator and the
AI engineer's services. Changing a field here changes both sides.
"""

import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from branding_agent.domain.discovery import BusinessDiscoveryAssessment


class BrandBriefExtract(BaseModel):
    business_discovery: BusinessDiscoveryAssessment = Field(
        default_factory=BusinessDiscoveryAssessment
    )
    business_name: str | None = None
    description: str | None = None
    industry: str | None = None
    target_audience: str | None = None
    location: str | None = None
    operating_environment: str | None = None
    customer_problem: str | None = None
    value_proposition: str | None = None
    delivery_model: str | None = None
    revenue_model: str | None = None
    pricing_hypothesis: str | None = None
    operating_requirements: list[str] = Field(default_factory=list)
    customer_acquisition: str | None = None
    differentiation: list[str] = Field(default_factory=list)
    constraints_and_risks: list[str] = Field(default_factory=list)
    business_assumptions: list[str] = Field(default_factory=list)
    style_keywords: list[str] = Field(default_factory=list)
    mood: str | None = None
    conversation_stage: str = "greeting"
    ready_to_generate: bool = False


class BrandStrategy(BaseModel):
    primary_name: str
    name_alternatives: list[str] = Field(default_factory=list)
    positioning: str
    tagline: str
    voice_attributes: list[str] = Field(default_factory=list)
    brand_story: str
    elevator_pitch: str
    target_description: str
    industry_keywords: list[str] = Field(default_factory=list)


class ColorPalette(BaseModel):
    model_config = ConfigDict(extra="forbid")

    primary: str
    secondary: str
    accent: str
    neutral: str
    background: str

    @field_validator("primary", "secondary", "accent", "neutral", "background")
    @classmethod
    def normalize_hex_color(cls, value: str) -> str:
        if not re.fullmatch(r"#[0-9A-Fa-f]{6}", value.strip()):
            raise ValueError("Colors must use the #RRGGBB format")
        return value.strip().upper()


class PaletteResult(BaseModel):
    palette: ColorPalette
    contrast_scores: dict[str, float] = Field(default_factory=dict)
    passes_wcag_aa: bool = False


class FontSpec(BaseModel):
    family: str
    weight: int = 400


class FontPair(BaseModel):
    heading: FontSpec
    body: FontSpec


class BrandCopy(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tagline_variants: list[str] = Field(default_factory=list)
    instagram_bio: str = ""
    linkedin_summary: str = ""
    whatsapp_status: str = ""
    elevator_pitch: str = ""
    one_liner: str = ""
    social_hashtags: list[str] = Field(default_factory=list)


class ValidationResult(BaseModel):
    passed: bool
    failures: list[str] = Field(default_factory=list)


class LogoAsset(BaseModel):
    url: str
    size: str | None = None
    format: str | None = None


class LogoConceptResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    asset_id: str | None = None
    status: Literal["succeeded", "failed"]
    url: str | None = None
    provider: str | None = None
    prompt_used: str | None = None
    cost_usd: float = 0.0
    cost_estimate: bool = True
    safe_error_category: str | None = None
