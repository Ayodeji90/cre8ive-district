"""Persist market research runs and approved business concept versions.

Revision ID: k1a3c5e7f902
Revises: j9f2a7b1c456
Create Date: 2026-12-08 00:00:00.000000+00:00
"""

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

from alembic import op

revision = "k1a3c5e7f902"
down_revision = "j9f2a7b1c456"
branch_labels = None
depends_on = None
json_type = sa.JSON().with_variant(JSONB(), "postgresql")


def upgrade() -> None:
    op.create_table(
        "market_research_runs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("business_id", sa.Uuid(), nullable=False),
        sa.Column("conversation_id", sa.Uuid(), nullable=True),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("raw_idea", sa.Text(), nullable=False),
        sa.Column("location", sa.String(length=300), nullable=False),
        sa.Column("queries", json_type, server_default="[]", nullable=False),
        sa.Column("sources", json_type, server_default="[]", nullable=False),
        sa.Column("findings", json_type, server_default="[]", nullable=False),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["business_id"], ["businesses.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["conversation_id"], ["conversations.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_market_research_runs_business_id", "market_research_runs", ["business_id"])
    op.create_index("ix_market_research_runs_conversation_id", "market_research_runs", ["conversation_id"])
    op.create_index("ix_market_research_runs_status", "market_research_runs", ["status"])

    op.create_table(
        "business_concepts",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("business_id", sa.Uuid(), nullable=False),
        sa.Column("research_run_id", sa.Uuid(), nullable=True),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("concept", json_type, server_default="{}", nullable=False),
        sa.Column("approved_by", sa.Uuid(), nullable=True),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["business_id"], ["businesses.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["research_run_id"], ["market_research_runs.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["approved_by"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("business_id", "version", name="uq_business_concepts_business_id_version"),
    )
    op.create_index("ix_business_concepts_business_id", "business_concepts", ["business_id"])
    op.create_index("ix_business_concepts_research_run_id", "business_concepts", ["research_run_id"])
    op.create_index("ix_business_concepts_status", "business_concepts", ["status"])


def downgrade() -> None:
    op.drop_index("ix_business_concepts_status", table_name="business_concepts")
    op.drop_index("ix_business_concepts_research_run_id", table_name="business_concepts")
    op.drop_index("ix_business_concepts_business_id", table_name="business_concepts")
    op.drop_table("business_concepts")
    op.drop_index("ix_market_research_runs_status", table_name="market_research_runs")
    op.drop_index("ix_market_research_runs_conversation_id", table_name="market_research_runs")
    op.drop_index("ix_market_research_runs_business_id", table_name="market_research_runs")
    op.drop_table("market_research_runs")
