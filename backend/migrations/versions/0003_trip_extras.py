"""Fixed exchange rates per trip, travel documents and the trip journal (additive only).

Revision ID: 0003_trip_extras
Revises: 0002_trip_tables
Create Date: 2026-12-07
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0003_trip_extras"
down_revision: Union[str, None] = "0002_trip_tables"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

UUID = postgresql.UUID(as_uuid=True)


def upgrade() -> None:
    # {"VND": "300"} means 1 unit of the trip's base currency = 300 VND.
    op.add_column(
        "trips",
        sa.Column("fx_rates", postgresql.JSONB(), server_default=sa.text("'{}'::jsonb"), nullable=False),
    )
    op.create_table(
        "travel_documents",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("trip_id", UUID, sa.ForeignKey("trips.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("member_id", UUID, sa.ForeignKey("members.id", ondelete="CASCADE"), nullable=True, index=True),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("number", sa.String(100)),
        sa.Column("expires_on", sa.Date()),
        sa.Column("notes", sa.Text()),
        sa.Column("added_by", UUID, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint(
            "kind IN ('passport', 'visa', 'insurance', 'ticket', 'other')", name="ck_travel_documents_kind"
        ),
    )
    op.create_table(
        "journal_entries",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("trip_id", UUID, sa.ForeignKey("trips.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("added_by", UUID, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("journal_entries")
    op.drop_table("travel_documents")
    op.drop_column("trips", "fx_rates")
