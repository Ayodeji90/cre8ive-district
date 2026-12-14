from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class ConceptResearchRequest(BaseModel):
    conversation_id: UUID | None = None
    idea: str = Field(min_length=12, max_length=20_000)
    location: str = Field(min_length=2, max_length=300)


class ConceptDecisionRequest(BaseModel):
    decision: Literal["approved", "revise"]
    feedback: str | None = Field(default=None, max_length=2_000)


class ConceptResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    business_id: UUID
    research_run_id: UUID | None
    version: int
    status: str
    concept: dict[str, Any]
    approved_at: datetime | None
    created_at: datetime


class ResearchRunResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    business_id: UUID
    conversation_id: UUID | None
    status: str
    location: str
    queries: list[str]
    sources: list[dict[str, Any]]
    findings: list[dict[str, Any]]
    error: str | None
    started_at: datetime | None
    completed_at: datetime | None
