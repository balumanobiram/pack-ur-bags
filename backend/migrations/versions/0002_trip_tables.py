"""Create every trip table: trips, members, expenses, payers, shares, settlements,
activity, plan items, checklist items and polls.

Revision ID: 0002_trip_tables
Revises: 0001_create_users
Create Date: 2026-12-06
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0002_trip_tables"
down_revision: Union[str, None] = "0001_create_users"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

UUID = postgresql.UUID(as_uuid=True)


def id_column() -> sa.Column:
    return sa.Column("id", UUID, primary_key=True)


def created_at() -> sa.Column:
    return sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False)


def trip_id() -> sa.Column:
    return sa.Column("trip_id", UUID, sa.ForeignKey("trips.id", ondelete="CASCADE"), nullable=False, index=True)


def user_ref(name: str, nullable: bool = False) -> sa.Column:
    return sa.Column(name, UUID, sa.ForeignKey("users.id"), nullable=nullable)


def member_ref(name: str, nullable: bool = False) -> sa.Column:
    # Members are deleted only with their trip; rows that point at them go too (optional ones are cleared).
    on_delete = "SET NULL" if nullable else "CASCADE"
    return sa.Column(name, UUID, sa.ForeignKey("members.id", ondelete=on_delete), nullable=nullable, index=True)


def expense_id() -> sa.Column:
    return sa.Column("expense_id", UUID, sa.ForeignKey("expenses.id", ondelete="CASCADE"), nullable=False, index=True)


def upgrade() -> None:
    op.create_table(
        "trips",
        id_column(),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("destination", sa.String(120)),
        sa.Column("start_date", sa.Date()),
        sa.Column("end_date", sa.Date()),
        sa.Column("base_currency", sa.String(3), server_default="INR", nullable=False),
        sa.Column("budget", sa.BigInteger()),
        sa.Column("archived", sa.Boolean(), server_default=sa.false(), nullable=False),
        user_ref("created_by"),
        created_at(),
        sa.CheckConstraint("budget IS NULL OR budget >= 0", name="ck_trips_budget_non_negative"),
    )
    op.create_table(
        "members",
        id_column(),
        trip_id(),
        sa.Column("user_id", UUID, sa.ForeignKey("users.id"), index=True),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("color", sa.String(7), nullable=False),
        sa.Column("upi_id", sa.String(120)),
        sa.Column("active", sa.Boolean(), server_default=sa.true(), nullable=False),
        created_at(),
        sa.UniqueConstraint("trip_id", "user_id", name="uq_members_trip_user"),
    )
    op.create_table(
        "expenses",
        id_column(),
        trip_id(),
        user_ref("added_by"),
        sa.Column("description", sa.String(200), nullable=False),
        sa.Column("category", sa.String(30), server_default="Other", nullable=False),
        sa.Column("amount", sa.BigInteger(), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("fx_rate", sa.Numeric(20, 10), server_default="1", nullable=False),
        sa.Column("base_amount", sa.BigInteger(), nullable=False),
        sa.Column("spent_on", sa.Date(), nullable=False),
        sa.Column("note", sa.Text()),
        sa.Column("split_type", sa.String(10), server_default="equal", nullable=False),
        sa.Column("is_personal", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("deleted", sa.Boolean(), server_default=sa.false(), nullable=False),
        created_at(),
        sa.CheckConstraint(
            "split_type IN ('equal', 'exact', 'percent', 'shares')", name="ck_expenses_split_type"
        ),
        sa.CheckConstraint("amount > 0", name="ck_expenses_amount_positive"),
    )
    op.create_table(
        "expense_payers",
        id_column(),
        expense_id(),
        member_ref("member_id"),
        sa.Column("amount", sa.BigInteger(), nullable=False),
        created_at(),
    )
    op.create_table(
        "expense_shares",
        id_column(),
        expense_id(),
        member_ref("member_id"),
        sa.Column("value", sa.Numeric(20, 4)),
        sa.Column("owed", sa.BigInteger(), nullable=False),
        sa.Column("owed_base", sa.BigInteger(), nullable=False),
        created_at(),
    )
    op.create_table(
        "settlements",
        id_column(),
        trip_id(),
        member_ref("from_member"),
        member_ref("to_member"),
        sa.Column("amount", sa.BigInteger(), nullable=False),
        sa.Column("method", sa.String(30)),
        sa.Column("note", sa.Text()),
        sa.Column("paid_on", sa.Date(), nullable=False),
        user_ref("added_by"),
        sa.Column("deleted", sa.Boolean(), server_default=sa.false(), nullable=False),
        created_at(),
        sa.CheckConstraint("amount > 0", name="ck_settlements_amount_positive"),
    )
    op.create_table(
        "activity",
        id_column(),
        trip_id(),
        user_ref("user_id", nullable=True),
        sa.Column("text", sa.Text(), nullable=False),
        created_at(),
    )
    op.create_table(
        "plan_items",
        id_column(),
        trip_id(),
        sa.Column("type", sa.String(10), server_default="activity", nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("day", sa.Date()),
        sa.Column("start_time", sa.Time()),
        sa.Column("end_time", sa.Time()),
        sa.Column("from_place", sa.String(200)),
        sa.Column("to_place", sa.String(200)),
        sa.Column("details", postgresql.JSONB(), server_default=sa.text("'{}'::jsonb"), nullable=False),
        sa.Column("notes", sa.Text()),
        sa.Column("sort_order", sa.Integer(), server_default="0", nullable=False),
        user_ref("added_by"),
        created_at(),
        sa.CheckConstraint(
            "type IN ('activity', 'flight', 'train', 'bus', 'cab', 'hotel')", name="ck_plan_items_type"
        ),
    )
    op.create_table(
        "checklist_items",
        id_column(),
        trip_id(),
        sa.Column("text", sa.String(200), nullable=False),
        member_ref("assigned_to", nullable=True),
        sa.Column("done", sa.Boolean(), server_default=sa.false(), nullable=False),
        created_at(),
    )
    op.create_table(
        "polls",
        id_column(),
        trip_id(),
        sa.Column("question", sa.String(300), nullable=False),
        sa.Column("options", postgresql.JSONB(), server_default=sa.text("'[]'::jsonb"), nullable=False),
        sa.Column("votes", postgresql.JSONB(), server_default=sa.text("'{}'::jsonb"), nullable=False),
        created_at(),
    )


def downgrade() -> None:
    for table in (
        "polls",
        "checklist_items",
        "plan_items",
        "activity",
        "settlements",
        "expense_shares",
        "expense_payers",
        "expenses",
        "members",
        "trips",
    ):
        op.drop_table(table)
