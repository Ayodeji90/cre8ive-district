"""Durable outbox for side effects that must accompany a database commit.

Credit grants and job dispatch must not be split across transactions where a
later failure silently loses work. Payment fulfillment writes an outbox row in
the same transaction as the order/ledger change; a worker (or the request path)
dispatches it afterwards and retries anything left pending.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.models.mixins import JSONType, TimestampMixin, UUIDMixin

PENDING = "pending"
RUNNING = "running"
DONE = "done"
FAILED = "failed"


class OutboxJob(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "outbox_jobs"

    kind: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    payload: Mapped[dict[str, Any]] = mapped_column(JSONType, default=dict, nullable=False)
    status: Mapped[str] = mapped_column(String(16), default=PENDING, nullable=False, index=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)
    last_error: Mapped[str | None] = mapped_column(Text)
    available_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    processed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Unique so retrying a webhook cannot enqueue the same paid work twice.
    idempotency_key: Mapped[str] = mapped_column(String(200), unique=True, nullable=False)


__all__ = ["FAILED", "PENDING", "RUNNING", "DONE", "OutboxJob"]
