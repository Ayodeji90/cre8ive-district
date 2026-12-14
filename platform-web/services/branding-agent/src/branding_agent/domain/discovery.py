"""Structured state for idea-to-business discovery."""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

DiscoveryFieldId = Literal[
    "business_name",
    "industry",
    "core_offering",
    "target_customer",
    "customer_problem",
    "market_or_geography",
    "delivery_model",
    "revenue_model",
    "value_proposition",
    "pricing_hypothesis",
    "operating_requirements",
    "customer_acquisition",
    "differentiation",
    "constraints_and_risks",
]

RESEARCH_REQUIRED_FIELDS = (
    "core_offering",
    "target_customer",
    "customer_problem",
    "market_or_geography",
    "delivery_model",
    "revenue_model",
)
FOUNDER_CONFIRMATION_FIELDS = ("core_offering", "market_or_geography")


class BusinessDiscoveryFact(BaseModel):
    model_config = ConfigDict(extra="forbid")

    field_id: DiscoveryFieldId
    value: str | list[str] | None = Field(default=None, max_length=2_000)
    status: Literal["confirmed", "recommended", "research_finding", "unknown", "deferred"]
    provenance: Literal["founder", "assistant_recommendation", "research", "derived", "unknown"]
    evidence: str | None = Field(default=None, max_length=1_000)
    rationale: str | None = Field(default=None, max_length=1_000)
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)

    @model_validator(mode="after")
    def validate_provenance(self) -> BusinessDiscoveryFact:
        has_value = bool(self.value) and (
            not isinstance(self.value, str) or bool(self.value.strip())
        )
        if self.status == "confirmed" and (self.provenance != "founder" or not self.evidence):
            raise ValueError("Confirmed facts require founder provenance and an evidence quote")
        if self.status == "recommended" and (
            self.provenance != "assistant_recommendation" or not self.rationale
        ):
            raise ValueError("Recommendations require rationale and assistant provenance")
        if self.status == "research_finding" and (
            self.provenance != "research" or not self.evidence
        ):
            raise ValueError("Research findings require source evidence")
        if self.status in ("unknown", "deferred") and has_value:
            raise ValueError("Unknown or deferred fields must not carry a value")
        return self


class FollowUpOption(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: str = Field(min_length=1, max_length=120)
    value: str = Field(min_length=1, max_length=500)


class BusinessDiscoveryQuestion(BaseModel):
    model_config = ConfigDict(extra="forbid")

    field_id: DiscoveryFieldId
    question: str = Field(min_length=1, max_length=500)
    why_it_matters: str = Field(min_length=1, max_length=500)
    options: list[FollowUpOption] = Field(default_factory=list, max_length=3)


class BusinessDiscoveryAssessment(BaseModel):
    """LLM-extracted facts plus a deterministic completeness result."""

    model_config = ConfigDict(extra="forbid")

    schema_version: Literal["1.1.0"] = "1.1.0"
    fields: list[BusinessDiscoveryFact] = Field(default_factory=list, max_length=20)
    missing_required_fields: list[DiscoveryFieldId] = Field(default_factory=list)
    research_ready: bool = False
    next_question: BusinessDiscoveryQuestion | None = None

    @model_validator(mode="after")
    def calculate_readiness(self) -> BusinessDiscoveryAssessment:
        facts = {fact.field_id: fact for fact in self.fields}
        if len(facts) != len(self.fields):
            raise ValueError("Discovery fields must not contain duplicate field IDs")

        missing: list[DiscoveryFieldId] = []
        for field_id in RESEARCH_REQUIRED_FIELDS:
            fact = facts.get(field_id)  # type: ignore[arg-type]
            valid = (
                fact is not None
                and fact.status in {"confirmed", "recommended"}
                and bool(fact.value)
            )
            if field_id in FOUNDER_CONFIRMATION_FIELDS:
                valid = valid and fact is not None and fact.status == "confirmed"
            if not valid:
                missing.append(field_id)  # type: ignore[arg-type]

        self.missing_required_fields = missing
        self.research_ready = not missing
        if self.next_question is not None and missing:
            if self.next_question.field_id not in missing:
                raise ValueError("The next question must address a missing required field")
        return self


BusinessDiscoveryJSON = Annotated[
    BusinessDiscoveryAssessment,
    Field(description="Versioned business-discovery state and completeness assessment"),
]
