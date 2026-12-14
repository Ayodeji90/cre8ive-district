from __future__ import annotations

import enum
import re
from datetime import UTC, datetime
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field, field_validator


def utc_now() -> datetime:
    return datetime.now(UTC)


class ThemeType(str, enum.Enum):
    CLEAN = "clean"
    BOLD = "bold"
    WARM = "warm"
    CLASSIC = "classic"
    VIBRANT = "vibrant"


class BrandPalette(BaseModel):
    primary: str = "#1A1A1A"
    secondary: str = "#8B6914"
    accent: str = "#FF6B35"
    neutral_900: str = "#111111"
    neutral_700: str = "#444444"
    neutral_100: str = "#F8F8F5"
    bg: str = "#FFFFFF"
    surface: str = "#FAFAF7"


class TypographyPair(BaseModel):
    heading_font: str = "Plus Jakarta Sans"
    body_font: str = "Inter"


class BrandInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    brand_id: UUID = Field(default_factory=uuid4)
    name: str
    tagline: str = ""
    logo_svg: str | None = None
    palette: BrandPalette = Field(default_factory=BrandPalette)
    typography: TypographyPair = Field(default_factory=TypographyPair)

    @field_validator("logo_svg")
    @classmethod
    def validate_logo_svg(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if len(value.encode("utf-8")) > 50_000:
            raise ValueError("logo_svg exceeds 50 KB")
        return value

    @field_validator("palette")
    @classmethod
    def validate_palette(cls, value: BrandPalette) -> BrandPalette:
        for name in (
            "primary",
            "secondary",
            "accent",
            "neutral_900",
            "neutral_700",
            "neutral_100",
            "bg",
            "surface",
        ):
            if not re.fullmatch(r"#[0-9A-Fa-f]{6}", getattr(value, name)):
                raise ValueError(f"Palette {name} must use #RRGGBB")
        return value


class BusinessInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    business_id: UUID = Field(default_factory=uuid4)
    name: str
    description: str
    industry: str = ""
    services: list[str] = Field(default_factory=list)
    location: str = ""
    whatsapp_number: str = ""
    email: str = ""
    social_links: dict[str, str] = Field(default_factory=dict)

    @field_validator("whatsapp_number")
    @classmethod
    def validate_whatsapp(cls, value: str) -> str:
        value = value.strip()
        if value and not re.fullmatch(r"[1-9][0-9]{6,14}", value):
            raise ValueError("whatsapp_number must contain 7-15 digits without + or spaces")
        return value

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        value = value.strip()
        if value and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", value):
            raise ValueError("email must be a valid email address")
        return value


class SectionSpec(BaseModel):
    component: str  # e.g. "hero_centered", "services_grid", "contact_whatsapp"
    variant: str | None = None
    props: dict = Field(default_factory=dict)


class PageSpec(BaseModel):
    slug: str  # "index", "about", "services", "contact"
    title: str
    meta_description: str
    sections: list[SectionSpec] = Field(default_factory=list)


class SiteSpec(BaseModel):
    site_id: UUID = Field(default_factory=uuid4)
    business_id: UUID
    theme: ThemeType = ThemeType.WARM
    brand: BrandInput
    business: BusinessInput
    pages: list[PageSpec] = Field(default_factory=list)
    custom_domain: str | None = None
    subdomain: str = ""
    created_at: datetime = Field(default_factory=utc_now)


class QualityIssue(BaseModel):
    severity: str  # "error", "warning"
    check: str
    message: str


class QualityReport(BaseModel):
    passed: bool
    score: int | None = None
    policy_version: str = "deterministic-v1"
    tool_version: str = "website-quality-checker/1"
    issues: list[QualityIssue] = Field(default_factory=list)
    timestamp: datetime = Field(default_factory=utc_now)


class DeploymentResult(BaseModel):
    site_id: UUID
    project_id: str
    deployment_id: str
    live_url: str
    subdomain: str
    files_count: int
    deployed_at: datetime = Field(default_factory=utc_now)
    ready_state: str = "READY"


class GenerateWebsiteRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    business: BusinessInput
    brand: BrandInput
    theme: ThemeType | None = None
    subdomain: str | None = None
    custom_domain: str | None = None
    idempotency_key: str | None = Field(default=None, max_length=200)


class GenerateWebsiteResponse(BaseModel):
    site_id: UUID
    spec: SiteSpec
    pages: list[str]  # list of slugs
    quality: QualityReport
    preview_url: str | None = None
    deployment: DeploymentResult | None = None
