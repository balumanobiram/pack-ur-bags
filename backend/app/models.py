import uuid
from datetime import date, datetime, time, timezone
from decimal import Decimal

from typing import Any

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    Time,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending', 'approved', 'denied', 'disabled')",
            name="ck_users_status",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    upi_id: Mapped[str | None] = mapped_column(String(120), nullable=True)
    default_currency: Mapped[str] = mapped_column(String(3), nullable=False, default="INR")
    status: Mapped[str] = mapped_column(String(10), nullable=False, default="pending")
    is_admin: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    approved_by: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id"), nullable=True
    )
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc)
    )


# Fixed expense categories (no table).
CATEGORIES = ("Food", "Stay", "Travel", "Local transport", "Activities", "Shopping", "Other")
SPLIT_TYPES = ("equal", "exact", "percent", "shares")
PLAN_ITEM_TYPES = ("activity", "flight", "train", "bus", "cab", "hotel")

# JSONB on Postgres, plain JSON elsewhere (SQLite in tests).
JsonType = JSON().with_variant(JSONB(), "postgresql")


def _id() -> Mapped[uuid.UUID]:
    return mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)


def _created_at() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))


def _trip_fk() -> Mapped[uuid.UUID]:
    return mapped_column(Uuid(as_uuid=True), ForeignKey("trips.id", ondelete="CASCADE"), nullable=False, index=True)


def _user_fk(nullable: bool = False) -> Mapped[Any]:
    return mapped_column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=nullable)


def _member_fk(nullable: bool = False) -> Mapped[Any]:
    # Members are only ever deleted together with their trip, so rows pointing at them go too
    # (an optional reference is just cleared). Without this, Postgres refuses to delete a trip.
    on_delete = "SET NULL" if nullable else "CASCADE"
    return mapped_column(
        Uuid(as_uuid=True), ForeignKey("members.id", ondelete=on_delete), nullable=nullable, index=True
    )


class Trip(Base):
    __tablename__ = "trips"
    __table_args__ = (
        CheckConstraint("budget IS NULL OR budget >= 0", name="ck_trips_budget_non_negative"),
    )

    id: Mapped[uuid.UUID] = _id()
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    destination: Mapped[str | None] = mapped_column(String(120), nullable=True)
    start_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    end_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    base_currency: Mapped[str] = mapped_column(String(3), nullable=False, default="INR")
    # Budget in the smallest unit of base_currency (paise, cents).
    budget: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    archived: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # Fixed exchange rates set by hand: {"VND": "300"} = 1 base-currency unit is 300 VND.
    # Used before frankfurter.app (which does not cover every currency, e.g. VND).
    fx_rates: Mapped[dict[str, str]] = mapped_column(JsonType, nullable=False, default=dict)
    created_by: Mapped[uuid.UUID] = _user_fk()
    created_at: Mapped[datetime] = _created_at()

    # The database deletes children (ON DELETE CASCADE); the ORM must not try to.
    members: Mapped[list["Member"]] = relationship(
        back_populates="trip",
        order_by="Member.created_at",
        passive_deletes="all",
    )


class Member(Base):
    """A person who shares the trip's money: an approved user, or a guest (user_id NULL)."""

    __tablename__ = "members"
    __table_args__ = (UniqueConstraint("trip_id", "user_id", name="uq_members_trip_user"),)

    id: Mapped[uuid.UUID] = _id()
    trip_id: Mapped[uuid.UUID] = _trip_fk()
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id"), nullable=True, index=True
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    color: Mapped[str] = mapped_column(String(7), nullable=False)
    upi_id: Mapped[str | None] = mapped_column(String(120), nullable=True)
    # Inactive members keep their history but lose access to the trip.
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = _created_at()

    trip: Mapped[Trip] = relationship(back_populates="members")


class Expense(Base):
    __tablename__ = "expenses"
    __table_args__ = (
        CheckConstraint(f"split_type IN {SPLIT_TYPES}", name="ck_expenses_split_type"),
        CheckConstraint("amount > 0", name="ck_expenses_amount_positive"),
    )

    id: Mapped[uuid.UUID] = _id()
    trip_id: Mapped[uuid.UUID] = _trip_fk()
    added_by: Mapped[uuid.UUID] = _user_fk()
    description: Mapped[str] = mapped_column(String(200), nullable=False)
    category: Mapped[str] = mapped_column(String(30), nullable=False, default="Other")
    amount: Mapped[int] = mapped_column(BigInteger, nullable=False)  # smallest unit of `currency`
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    fx_rate: Mapped[Decimal] = mapped_column(Numeric(20, 10), nullable=False, default=Decimal(1))
    base_amount: Mapped[int] = mapped_column(BigInteger, nullable=False)  # smallest unit of trip base currency
    spent_on: Mapped[date] = mapped_column(Date, nullable=False)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    split_type: Mapped[str] = mapped_column(String(10), nullable=False, default="equal")
    is_personal: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    deleted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = _created_at()

    payers: Mapped[list["ExpensePayer"]] = relationship(
        cascade="all, delete-orphan", passive_deletes=True, order_by="ExpensePayer.created_at"
    )
    shares: Mapped[list["ExpenseShare"]] = relationship(
        cascade="all, delete-orphan", passive_deletes=True, order_by="ExpenseShare.created_at"
    )


class ExpensePayer(Base):
    __tablename__ = "expense_payers"

    id: Mapped[uuid.UUID] = _id()
    expense_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("expenses.id", ondelete="CASCADE"), nullable=False, index=True
    )
    member_id: Mapped[uuid.UUID] = _member_fk()
    amount: Mapped[int] = mapped_column(BigInteger, nullable=False)  # original currency
    created_at: Mapped[datetime] = _created_at()


class ExpenseShare(Base):
    __tablename__ = "expense_shares"

    id: Mapped[uuid.UUID] = _id()
    expense_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("expenses.id", ondelete="CASCADE"), nullable=False, index=True
    )
    member_id: Mapped[uuid.UUID] = _member_fk()
    # What the user typed: a percent, a number of shares, or an exact amount; NULL for equal splits.
    value: Mapped[Decimal | None] = mapped_column(Numeric(20, 4), nullable=True)
    owed: Mapped[int] = mapped_column(BigInteger, nullable=False)  # original currency
    owed_base: Mapped[int] = mapped_column(BigInteger, nullable=False)  # trip base currency
    created_at: Mapped[datetime] = _created_at()


class Settlement(Base):
    __tablename__ = "settlements"
    __table_args__ = (CheckConstraint("amount > 0", name="ck_settlements_amount_positive"),)

    id: Mapped[uuid.UUID] = _id()
    trip_id: Mapped[uuid.UUID] = _trip_fk()
    from_member: Mapped[uuid.UUID] = _member_fk()
    to_member: Mapped[uuid.UUID] = _member_fk()
    amount: Mapped[int] = mapped_column(BigInteger, nullable=False)  # trip base currency
    method: Mapped[str | None] = mapped_column(String(30), nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    paid_on: Mapped[date] = mapped_column(Date, nullable=False)
    added_by: Mapped[uuid.UUID] = _user_fk()
    deleted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = _created_at()


class Activity(Base):
    __tablename__ = "activity"

    id: Mapped[uuid.UUID] = _id()
    trip_id: Mapped[uuid.UUID] = _trip_fk()
    user_id: Mapped[uuid.UUID | None] = _user_fk(nullable=True)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = _created_at()


class PlanItem(Base):
    __tablename__ = "plan_items"
    __table_args__ = (CheckConstraint(f"type IN {PLAN_ITEM_TYPES}", name="ck_plan_items_type"),)

    id: Mapped[uuid.UUID] = _id()
    trip_id: Mapped[uuid.UUID] = _trip_fk()
    type: Mapped[str] = mapped_column(String(10), nullable=False, default="activity")
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    day: Mapped[date | None] = mapped_column(Date, nullable=True)
    start_time: Mapped[time | None] = mapped_column(Time, nullable=True)
    end_time: Mapped[time | None] = mapped_column(Time, nullable=True)
    from_place: Mapped[str | None] = mapped_column(String(200), nullable=True)
    to_place: Mapped[str | None] = mapped_column(String(200), nullable=True)
    # PNR, seat, flight no., confirmation no., rooms, address, phone…
    details: Mapped[dict[str, Any]] = mapped_column(JsonType, nullable=False, default=dict)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    added_by: Mapped[uuid.UUID] = _user_fk()
    created_at: Mapped[datetime] = _created_at()


class ChecklistItem(Base):
    __tablename__ = "checklist_items"

    id: Mapped[uuid.UUID] = _id()
    trip_id: Mapped[uuid.UUID] = _trip_fk()
    text: Mapped[str] = mapped_column(String(200), nullable=False)
    assigned_to: Mapped[uuid.UUID | None] = _member_fk(nullable=True)
    done: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = _created_at()


class Poll(Base):
    __tablename__ = "polls"

    id: Mapped[uuid.UUID] = _id()
    trip_id: Mapped[uuid.UUID] = _trip_fk()
    question: Mapped[str] = mapped_column(String(300), nullable=False)
    options: Mapped[list[str]] = mapped_column(JsonType, nullable=False, default=list)
    votes: Mapped[dict[str, int]] = mapped_column(JsonType, nullable=False, default=dict)  # {user_id: option_index}
    created_at: Mapped[datetime] = _created_at()


DOCUMENT_KINDS = ("passport", "visa", "insurance", "ticket", "other")


class TravelDocument(Base):
    """Passport, visa, insurance… typed in as text (no uploads)."""

    __tablename__ = "travel_documents"
    __table_args__ = (CheckConstraint(f"kind IN {DOCUMENT_KINDS}", name="ck_travel_documents_kind"),)

    id: Mapped[uuid.UUID] = _id()
    trip_id: Mapped[uuid.UUID] = _trip_fk()
    member_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("members.id", ondelete="CASCADE"), nullable=True, index=True
    )
    kind: Mapped[str] = mapped_column(String(20), nullable=False, default="other")
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    number: Mapped[str | None] = mapped_column(String(100), nullable=True)
    expires_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    added_by: Mapped[uuid.UUID] = _user_fk()
    created_at: Mapped[datetime] = _created_at()


class JournalEntry(Base):
    """A few lines about a trip day (text only)."""

    __tablename__ = "journal_entries"

    id: Mapped[uuid.UUID] = _id()
    trip_id: Mapped[uuid.UUID] = _trip_fk()
    day: Mapped[date] = mapped_column(Date, nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    added_by: Mapped[uuid.UUID] = _user_fk()
    created_at: Mapped[datetime] = _created_at()
