"""Persisted market research runs and versioned, user-approved concepts."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.models.mixins import JSONType, TimestampMixin, UUIDMixin


class MarketResearchRun(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "market_research_runs"

    business_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("businesses.id", ondelete="CASCADE"), nullable=False, index=True
    )
    conversation_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("conversations.id", ondelete="SET NULL"), index=True
    )
    status: Mapped[str] = mapped_column(String(24), default="queued", nullable=False, index=True)
    raw_idea: Mapped[str] = mapped_column(Text, nullable=False)
    location: Mapped[str] = mapped_column(String(300), nullable=False)
    queries: Mapped[list[str]] = mapped_column(JSONType, default=list, nullable=False)
    sources: Mapped[list[dict[str, Any]]] = mapped_column(JSONType, default=list, nullable=False)
    findings: Mapped[list[dict[str, Any]]] = mapped_column(JSONType, default=list, nullable=False)
    error: Mapped[str | None] = mapped_column(Text)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class BusinessConcept(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "business_concepts"
    __table_args__ = (
        UniqueConstraint("business_id", "version", name="uq_business_concepts_business_id_version"),
    )

    business_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("businesses.id", ondelete="CASCADE"), nullable=False, index=True
    )
    research_run_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("market_research_runs.id", ondelete="SET NULL"), index=True
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="draft", nullable=False, index=True)
    concept: Mapped[dict[str, Any]] = mapped_column(JSONType, default=dict, nullable=False)
    approved_by: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="SET NULL")
    )
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
