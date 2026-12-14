"""Persist normalized brief and exact approved logo selection.

Revision ID: j9f2a7b1c456
Revises: i8e1f4a6c023
Create Date: 2026-12-06 22:45:00.000000+00:00
"""

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

from alembic import op

revision = "j9f2a7b1c456"
down_revision = "i8e1f4a6c023"
branch_labels = None
depends_on = None
json_type = sa.JSON().with_variant(JSONB(), "postgresql")


def upgrade() -> None:
    op.add_column("brands", sa.Column("selected_logo_asset_id", sa.String(length=128), nullable=True))
    op.add_column(
        "brands",
        sa.Column("normalized_brief", json_type, server_default="{}", nullable=False),
    )
    op.add_column(
        "brands",
        sa.Column("brand_package", json_type, server_default="{}", nullable=False),
    )


def downgrade() -> None:
    op.drop_column("brands", "brand_package")
    op.drop_column("brands", "normalized_brief")
    op.drop_column("brands", "selected_logo_asset_id")
