from typing import Any

from pydantic import BaseModel, Field


class BusinessConceptDraft(BaseModel):
    founder_inputs: dict[str, Any] = Field(default_factory=dict)
    title: str = Field(min_length=2, max_length=160)
    one_line_summary: str = Field(min_length=8, max_length=1000)
    customer_problem: str = Field(min_length=8, max_length=2000)
    target_customer: str = Field(min_length=3, max_length=1000)
    location: str = Field(min_length=2, max_length=300)
    proposed_offer: str = Field(min_length=8, max_length=2000)
    value_proposition: str = Field(default="", max_length=2000)
    delivery_model: str = Field(default="", max_length=1500)
    revenue_model_hypothesis: str = Field(min_length=8, max_length=1500)
    pricing_hypothesis: str = Field(default="", max_length=1500)
    operating_requirements: list[str] = Field(default_factory=list, max_length=20)
    customer_acquisition_strategy: list[str] = Field(default_factory=list, max_length=12)
    competitors_and_alternatives: list[dict[str, Any]] = Field(default_factory=list, max_length=12)
    demand_signals: list[dict[str, Any]] = Field(default_factory=list, max_length=12)
    differentiation_hypotheses: list[str] = Field(default_factory=list, max_length=8)
    risks_and_unknowns: list[str] = Field(default_factory=list, max_length=12)
    validation_plan: list[str] = Field(default_factory=list, max_length=8)
    assumptions: list[dict[str, str]] = Field(default_factory=list, max_length=12)
    sources: list[str] = Field(default_factory=list, max_length=24)
