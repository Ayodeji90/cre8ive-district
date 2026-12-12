"""Durable jobs, households, entitlements, and separate publish state.

Revision ID: i8e1f4a6c023
Revises: h7d0e6f3a912
Create Date: 2026-12-06 00:00:00.000000+00:00
"""

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

from alembic import op

revision = "i8e1f4a6c023"
down_revision = "h7d0e6f3a912"
branch_labels = None
depends_on = None
json_type = sa.JSON().with_variant(JSONB(), "postgresql")


def upgrade() -> None:
    # Orders: explicit entitlements and refund accounting.
    op.add_column(
        "orders",
        sa.Column("entitlements", json_type, server_default="[]", nullable=False),
    )
    op.add_column("orders", sa.Column("refund_ref", sa.String(length=120), nullable=True))
    op.add_column("orders", sa.Column("refunded_at", sa.DateTime(timezone=True), nullable=True))
    op.create_index("ix_orders_refund_ref", "orders", ["refund_ref"], unique=False)

    # Brands: durable generation job + persisted validation.
    op.add_column(
        "brands", sa.Column("order_id", sa.Uuid(), nullable=True)
    )
    op.create_foreign_key(
        "fk_brands_order_id_orders", "brands", "orders", ["order_id"], ["id"], ondelete="SET NULL"
    )
    op.create_index("ix_brands_order_id", "brands", ["order_id"], unique=False)
    op.add_column(
        "brands", sa.Column("validation", json_type, server_default="{}", nullable=False)
    )
    op.add_column("brands", sa.Column("job_token", sa.String(length=36), nullable=True))
    op.add_column(
        "brands",
        sa.Column("attempt_count", sa.Integer(), server_default="0", nullable=False),
    )
    op.add_column(
        "brands", sa.Column("last_attempt_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column("brands", sa.Column("last_error", sa.Text(), nullable=True))
    op.create_index("ix_brands_job_token", "brands", ["job_token"], unique=False)

    # Websites: draft preview is not publication.
    op.add_column("websites", sa.Column("site_id", sa.String(length=100), nullable=True))
    op.add_column("websites", sa.Column("preview_url", sa.String(length=500), nullable=True))
    op.add_column(
        "websites", sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column(
        "websites", sa.Column("published_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column("websites", sa.Column("approval_id", sa.Uuid(), nullable=True))
    op.create_index("ix_websites_site_id", "websites", ["site_id"], unique=False)

    # Site builds: durable build/publish jobs.
    op.add_column("brand_kits", sa.Column("brand_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        "fk_brand_kits_brand_id_brands",
        "brand_kits",
        "brands",
        ["brand_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index("ix_brand_kits_brand_id", "brand_kits", ["brand_id"], unique=False)
    op.add_column("site_builds", sa.Column("published_url", sa.String(length=500), nullable=True))
    op.add_column("site_builds", sa.Column("job_token", sa.String(length=36), nullable=True))
    op.add_column(
        "site_builds",
        sa.Column("attempt_count", sa.Integer(), server_default="0", nullable=False),
    )
    op.add_column(
        "site_builds", sa.Column("last_attempt_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column("site_builds", sa.Column("approval_id", sa.Uuid(), nullable=True))
    op.create_index("ix_site_builds_job_token", "site_builds", ["job_token"], unique=False)

    # Agent runs: Project rows project the Run Engine's stable run id.
    op.add_column("agent_runs", sa.Column("external_run_id", sa.String(length=100), nullable=True))
    op.create_index(
        "ix_agent_runs_external_run_id", "agent_runs", ["external_run_id"], unique=False
    )

    # Durable outbox for post-payment work.
    op.create_table(
        "outbox_jobs",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("kind", sa.String(length=40), nullable=False),
        sa.Column("payload", json_type, server_default="{}", nullable=False),
        sa.Column("status", sa.String(length=16), server_default="pending", nullable=False),
        sa.Column("attempts", sa.Integer(), server_default="0", nullable=False),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column("available_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("processed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("idempotency_key", sa.String(length=200), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("idempotency_key", name="uq_outbox_jobs_idempotency_key"),
    )
    op.create_index("ix_outbox_jobs_kind", "outbox_jobs", ["kind"], unique=False)
    op.create_index("ix_outbox_jobs_status", "outbox_jobs", ["status"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_outbox_jobs_status", table_name="outbox_jobs")
    op.drop_index("ix_outbox_jobs_kind", table_name="outbox_jobs")
    op.drop_table("outbox_jobs")

    op.drop_index("ix_agent_runs_external_run_id", table_name="agent_runs")
    op.drop_column("agent_runs", "external_run_id")

    op.drop_index("ix_site_builds_job_token", table_name="site_builds")
    op.drop_column("site_builds", "approval_id")
    op.drop_column("site_builds", "last_attempt_at")
    op.drop_column("site_builds", "attempt_count")
    op.drop_column("site_builds", "job_token")
    op.drop_column("site_builds", "published_url")
    op.drop_index("ix_brand_kits_brand_id", table_name="brand_kits")
    op.drop_constraint("fk_brand_kits_brand_id_brands", "brand_kits", type_="foreignkey")
    op.drop_column("brand_kits", "brand_id")

    op.drop_index("ix_websites_site_id", table_name="websites")
    op.drop_column("websites", "approval_id")
    op.drop_column("websites", "published_at")
    op.drop_column("websites", "approved_at")
    op.drop_column("websites", "preview_url")
    op.drop_column("websites", "site_id")

    op.drop_index("ix_brands_job_token", table_name="brands")
    op.drop_column("brands", "last_error")
    op.drop_column("brands", "last_attempt_at")
    op.drop_column("brands", "attempt_count")
    op.drop_column("brands", "job_token")
    op.drop_column("brands", "validation")
    op.drop_index("ix_brands_order_id", table_name="brands")
    op.drop_constraint("fk_brands_order_id_orders", "brands", type_="foreignkey")
    op.drop_column("brands", "order_id")

    op.drop_index("ix_orders_refund_ref", table_name="orders")
    op.drop_column("orders", "refunded_at")
    op.drop_column("orders", "refund_ref")
    op.drop_column("orders", "entitlements")
