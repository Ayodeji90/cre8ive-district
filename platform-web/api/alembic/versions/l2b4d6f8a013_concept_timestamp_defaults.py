"""Give concept workflow timestamps database defaults.

Revision ID: l2b4d6f8a013
Revises: k1a3c5e7f902
"""

import sqlalchemy as sa

from alembic import op

revision = "l2b4d6f8a013"
down_revision = "k1a3c5e7f902"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for table_name in ("market_research_runs", "business_concepts"):
        with op.batch_alter_table(table_name) as batch_op:
            batch_op.alter_column(
                "created_at",
                existing_type=sa.DateTime(timezone=True),
                existing_nullable=False,
                server_default=sa.func.now(),
            )
            batch_op.alter_column(
                "updated_at",
                existing_type=sa.DateTime(timezone=True),
                existing_nullable=False,
                server_default=sa.func.now(),
            )


def downgrade() -> None:
    for table_name in ("business_concepts", "market_research_runs"):
        with op.batch_alter_table(table_name) as batch_op:
            batch_op.alter_column(
                "updated_at",
                existing_type=sa.DateTime(timezone=True),
                existing_nullable=False,
                server_default=None,
            )
            batch_op.alter_column(
                "created_at",
                existing_type=sa.DateTime(timezone=True),
                existing_nullable=False,
                server_default=None,
            )
