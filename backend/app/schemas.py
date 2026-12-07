import re
import uuid
from datetime import date, datetime, time
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from app.models import CATEGORIES


class SignupRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)

    @field_validator("name")
    @classmethod
    def trim_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Name cannot be blank")
        return value

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return str(value).strip().lower()


class LoginRequest(BaseModel):
    email: EmailStr
    password: str

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return str(value).strip().lower()


class ProfileUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    upi_id: str | None = Field(default=None, max_length=120)
    default_currency: str | None = Field(default=None, min_length=3, max_length=3)

    @field_validator("name")
    @classmethod
    def trim_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if not value:
            raise ValueError("Name cannot be blank")
        return value

    @field_validator("upi_id")
    @classmethod
    def validate_upi_id(cls, value: str | None) -> str | None:
        if value is None or value == "":
            return value
        if not re.fullmatch(r"[\w.-]+@[\w.-]+", value):
            raise ValueError("Enter a valid UPI ID, such as name@bank")
        return value

    @field_validator("default_currency")
    @classmethod
    def uppercase_currency(cls, value: str | None) -> str | None:
        return value.upper() if value is not None else None


class UserResponse(BaseModel):
    id: uuid.UUID
    email: EmailStr
    name: str
    upi_id: str | None
    default_currency: str
    status: Literal["pending", "approved", "denied", "disabled"]
    is_admin: bool
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class AuthResponse(BaseModel):
    user: UserResponse
    message: str | None = None


class MessageResponse(BaseModel):
    message: str


def _trim_optional(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    return value or None


def _required_text(value: str | None, label: str = "Name") -> str:
    value = (value or "").strip()
    if not value:
        raise ValueError(f"{label} cannot be blank")
    return value


def _currency_code(value: str | None) -> str:
    value = (value or "").strip().upper()
    if not re.fullmatch(r"[A-Z]{3}", value):
        raise ValueError("Use a 3-letter currency code, such as INR")
    return value


def _upi_id(value: str | None) -> str | None:
    value = _trim_optional(value)
    if value is not None and not re.fullmatch(r"[\w.-]+@[\w.-]+", value):
        raise ValueError("Enter a valid UPI ID, such as name@bank")
    return value


class TripCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    destination: str | None = Field(default=None, max_length=120)
    start_date: date | None = None
    end_date: date | None = None
    base_currency: str = "INR"
    budget: int | None = Field(default=None, ge=0, description="Smallest unit of base_currency")
    # Other people to add; the creator is always added.
    member_user_ids: list[uuid.UUID] = Field(default_factory=list, max_length=100)
    guest_names: list[str] = Field(default_factory=list, max_length=100)

    @field_validator("name")
    @classmethod
    def trim_name(cls, value: str) -> str:
        return _required_text(value)

    @field_validator("destination")
    @classmethod
    def trim_destination(cls, value: str | None) -> str | None:
        return _trim_optional(value)

    @field_validator("base_currency")
    @classmethod
    def currency(cls, value: str) -> str:
        return _currency_code(value)

    @field_validator("guest_names")
    @classmethod
    def trim_guests(cls, value: list[str]) -> list[str]:
        names = [name.strip()[:120] for name in value if name.strip()]
        if len({name.lower() for name in names}) != len(names):
            raise ValueError("Guest names must be different")
        return names

    @model_validator(mode="after")
    def check_dates(self) -> "TripCreate":
        if self.start_date and self.end_date and self.end_date < self.start_date:
            raise ValueError("End date cannot be before start date")
        return self


def _fixed_rates(value: dict[str, Decimal] | None) -> dict[str, str]:
    """{"vnd": 300} -> {"VND": "300"}: 1 base-currency unit = 300 VND. Rates must be > 0."""
    if value is None:
        raise ValueError("Send {} to clear the fixed rates")
    rates = {}
    for code, rate in value.items():
        code = _currency_code(code)
        if not rate.is_finite() or rate <= 0:
            raise ValueError(f"The rate for {code} must be more than zero")
        rates[code] = format(rate.normalize(), "f")
    if len(rates) > 30:
        raise ValueError("At most 30 fixed rates")
    return rates


class TripUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    destination: str | None = Field(default=None, max_length=120)
    start_date: date | None = None
    end_date: date | None = None
    base_currency: str | None = None
    budget: int | None = Field(default=None, ge=0)

    @field_validator("name")
    @classmethod
    def trim_name(cls, value: str | None) -> str:
        return _required_text(value)

    @field_validator("destination")
    @classmethod
    def trim_destination(cls, value: str | None) -> str | None:
        return _trim_optional(value)

    @field_validator("base_currency")
    @classmethod
    def currency(cls, value: str | None) -> str:
        return _currency_code(value)

    # Fixed exchange rates: {"VND": "300"} means 1 unit of the base currency = 300 VND.
    fx_rates: dict[str, str] | None = None

    @field_validator("fx_rates", mode="before")
    @classmethod
    def check_rates(cls, value: object) -> dict[str, str]:
        if value is not None and not isinstance(value, dict):
            raise ValueError("fx_rates must be an object like {\"VND\": \"300\"}")
        try:
            numbers = None if value is None else {str(k): Decimal(str(v)) for k, v in value.items()}
        except ArithmeticError:
            raise ValueError("Rates must be numbers") from None
        return _fixed_rates(numbers)


class ArchiveRequest(BaseModel):
    archived: bool = True


class MemberResponse(BaseModel):
    id: uuid.UUID
    user_id: uuid.UUID | None
    name: str
    color: str
    upi_id: str | None
    active: bool
    is_guest: bool

    model_config = ConfigDict(from_attributes=True)


class TripResponse(BaseModel):
    id: uuid.UUID
    name: str
    destination: str | None
    start_date: date | None
    end_date: date | None
    base_currency: str
    budget: int | None
    archived: bool
    fx_rates: dict[str, str]  # {"VND": "300"}: 1 base-currency unit = 300 VND
    created_by: uuid.UUID
    created_at: datetime
    members: list[MemberResponse]
    can_manage: bool


class MemberCreate(BaseModel):
    user_id: uuid.UUID | None = None
    guest_name: str | None = Field(default=None, max_length=120)

    @field_validator("guest_name")
    @classmethod
    def trim_guest_name(cls, value: str | None) -> str | None:
        return _trim_optional(value)

    @model_validator(mode="after")
    def exactly_one(self) -> "MemberCreate":
        if (self.user_id is None) == (self.guest_name is None):
            raise ValueError("Give either a user or a guest name")
        return self


class MemberUpdate(BaseModel):
    """Rename, set UPI ID, (de)activate, or link a guest to a user (user_id)."""

    name: str | None = Field(default=None, max_length=120)
    upi_id: str | None = Field(default=None, max_length=120)
    active: bool | None = None
    user_id: uuid.UUID | None = None

    @field_validator("name")
    @classmethod
    def trim_name(cls, value: str | None) -> str:
        return _required_text(value)

    @field_validator("upi_id")
    @classmethod
    def check_upi(cls, value: str | None) -> str | None:
        return _upi_id(value)

    @field_validator("active", "user_id")
    @classmethod
    def not_null(cls, value: object) -> object:
        if value is None:
            raise ValueError("Cannot be empty")
        return value


class UserOption(BaseModel):
    id: uuid.UUID
    name: str

    model_config = ConfigDict(from_attributes=True)


# ---------- expenses ----------

class PayerIn(BaseModel):
    member_id: uuid.UUID
    amount: int = Field(gt=0, description="Smallest unit of the expense currency")


class SplitEntryIn(BaseModel):
    member_id: uuid.UUID
    # exact: amount in smallest units; percent: percent; shares: share count; equal: ignored.
    value: Decimal | None = None


class ExpenseIn(BaseModel):
    description: str = Field(min_length=1, max_length=200)
    category: str = "Other"
    amount: int = Field(gt=0, description="Smallest unit of `currency`")
    currency: str
    fx_rate: Decimal | None = Field(default=None, gt=0, description="1 currency = fx_rate base currency")
    spent_on: date
    note: str | None = Field(default=None, max_length=2000)
    split_type: Literal["equal", "exact", "percent", "shares"] = "equal"
    is_personal: bool = False
    payers: list[PayerIn] = Field(min_length=1, max_length=100)
    # People included in the split, in order (left-out people are simply not listed).
    split: list[SplitEntryIn] = Field(default_factory=list, max_length=100)

    @field_validator("description")
    @classmethod
    def trim_description(cls, value: str) -> str:
        return _required_text(value, "Description")

    @field_validator("note")
    @classmethod
    def trim_note(cls, value: str | None) -> str | None:
        return _trim_optional(value)

    @field_validator("currency")
    @classmethod
    def currency_code(cls, value: str) -> str:
        return _currency_code(value)

    @field_validator("category")
    @classmethod
    def known_category(cls, value: str) -> str:
        if value not in CATEGORIES:
            raise ValueError(f"Category must be one of: {', '.join(CATEGORIES)}")
        return value


class PayerOut(BaseModel):
    member_id: uuid.UUID
    amount: int

    model_config = ConfigDict(from_attributes=True)


class ShareOut(BaseModel):
    member_id: uuid.UUID
    value: Decimal | None
    owed: int
    owed_base: int

    model_config = ConfigDict(from_attributes=True)


class ExpenseOut(BaseModel):
    id: uuid.UUID
    trip_id: uuid.UUID
    description: str
    category: str
    amount: int
    currency: str
    fx_rate: Decimal
    base_amount: int
    spent_on: date
    note: str | None
    split_type: str
    is_personal: bool
    added_by: uuid.UUID
    added_by_name: str
    created_at: datetime
    payers: list[PayerOut]
    shares: list[ShareOut]
    # From the viewer's side, in the trip's base currency.
    my_paid_base: int
    my_share_base: int
    can_edit: bool


class FxRateOut(BaseModel):
    from_currency: str
    to_currency: str
    date: date
    rate: Decimal | None


# ---------- balances, settlements, stats ----------

class MemberBalanceOut(BaseModel):
    member_id: uuid.UUID
    name: str
    color: str
    active: bool
    paid: int
    share: int
    sent: int
    received: int
    balance: int  # > 0 gets back, < 0 owes


class PaymentOut(BaseModel):
    from_member: uuid.UUID
    to_member: uuid.UUID
    amount: int
    upi_link: str | None  # only for INR trips when the receiver has a UPI ID


class BalancesOut(BaseModel):
    currency: str
    my_member_id: uuid.UUID | None
    members: list[MemberBalanceOut]
    payments: list[PaymentOut]


class SettlementIn(BaseModel):
    from_member: uuid.UUID
    to_member: uuid.UUID
    amount: int = Field(gt=0, description="Smallest unit of the trip's base currency")
    paid_on: date | None = None
    method: str | None = Field(default=None, max_length=30)
    note: str | None = Field(default=None, max_length=500)

    @field_validator("method", "note")
    @classmethod
    def trim(cls, value: str | None) -> str | None:
        return _trim_optional(value)

    @model_validator(mode="after")
    def different_people(self) -> "SettlementIn":
        if self.from_member == self.to_member:
            raise ValueError("Someone cannot pay themselves")
        return self


class SettlementOut(BaseModel):
    id: uuid.UUID
    from_member: uuid.UUID
    to_member: uuid.UUID
    amount: int
    method: str | None
    note: str | None
    paid_on: date
    added_by: uuid.UUID
    added_by_name: str
    created_at: datetime
    can_delete: bool


class CategoryTotal(BaseModel):
    category: str
    amount: int
    count: int


class DayTotal(BaseModel):
    day: date
    amount: int


class MemberTotal(BaseModel):
    """What the trip has cost one person: their part of every expense (personal ones included)."""

    member_id: uuid.UUID
    name: str
    color: str
    spent: int
    expense_count: int


class BiggestExpense(BaseModel):
    id: uuid.UUID
    description: str
    amount: int
    spent_on: date


class TopSpender(BaseModel):
    member_id: uuid.UUID
    name: str
    amount: int


class ActivityOut(BaseModel):
    text: str
    user_name: str | None
    created_at: datetime


class StatsOut(BaseModel):
    currency: str
    total_spent: int
    expense_count: int
    member_count: int
    per_person: int
    budget: int | None
    budget_used_pct: float | None
    by_category: list[CategoryTotal]
    by_day: list[DayTotal]
    by_member: list[MemberTotal]
    biggest_expense: BiggestExpense | None
    most_expensive_day: DayTotal | None
    top_spender: TopSpender | None
    recent_activity: list[ActivityOut]


class CategoryAmount(BaseModel):
    category: str
    amount: int


class MemberSpendingOut(BaseModel):
    """What the trip has cost one person, and on what."""

    member_id: uuid.UUID
    name: str
    color: str
    active: bool
    spent: int
    expense_count: int
    by_category: list[CategoryAmount]


class SpendingOut(BaseModel):
    currency: str
    total: int
    my_member_id: uuid.UUID | None
    members: list[MemberSpendingOut]


# ---------- plan ----------

PlanType = Literal["activity", "flight", "train", "bus", "cab", "hotel"]
TRANSPORT_TYPES = ("flight", "train", "bus", "cab")


class PlanRoom(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    member_ids: list[uuid.UUID] = Field(default_factory=list, max_length=50)

    model_config = ConfigDict(extra="forbid")


class PlanDetails(BaseModel):
    """Booking details typed in by hand (no uploads). Transport: number, pnr, seat, arrival_date,
    travellers. Hotel: phone, confirmation, check_out, rooms."""

    number: str | None = Field(default=None, max_length=50)  # flight / train / bus number
    pnr: str | None = Field(default=None, max_length=100)  # PNR or booking reference
    seat: str | None = Field(default=None, max_length=100)
    arrival_date: date | None = None
    travellers: list[uuid.UUID] | None = Field(default=None, max_length=100)
    phone: str | None = Field(default=None, max_length=40)
    confirmation: str | None = Field(default=None, max_length=100)
    check_out: date | None = None
    rooms: list[PlanRoom] | None = Field(default=None, max_length=30)
    # IANA time zone the times are in, e.g. "Asia/Ho_Chi_Minh" (optional; the app can guess from the place).
    timezone: str | None = Field(default=None, max_length=40, pattern=r"^[A-Za-z]+(?:/[A-Za-z0-9_+\-]+){1,2}$")

    model_config = ConfigDict(extra="forbid")

    @field_validator("number", "pnr", "seat", "phone", "confirmation")
    @classmethod
    def trim(cls, value: str | None) -> str | None:
        return _trim_optional(value)


class PlanItemIn(BaseModel):
    type: PlanType = "activity"
    title: str = Field(min_length=1, max_length=200)
    day: date | None = None
    start_time: time | None = None
    end_time: time | None = None
    from_place: str | None = Field(default=None, max_length=200)
    to_place: str | None = Field(default=None, max_length=200)
    details: PlanDetails = Field(default_factory=PlanDetails)
    notes: str | None = Field(default=None, max_length=5000)

    @field_validator("title")
    @classmethod
    def trim_title(cls, value: str) -> str:
        return _required_text(value, "Title")

    @field_validator("from_place", "to_place", "notes")
    @classmethod
    def trim_text(cls, value: str | None) -> str | None:
        return _trim_optional(value)

    @model_validator(mode="after")
    def check_by_type(self) -> "PlanItemIn":
        d = self.details
        transport_only = (d.number, d.pnr, d.seat, d.arrival_date, d.travellers)
        hotel_only = (d.phone, d.confirmation, d.check_out, d.rooms)
        if self.type not in TRANSPORT_TYPES and any(v is not None for v in transport_only):
            raise ValueError("Number, PNR, seat, arrival and travellers are only for flights, trains, buses and cabs")
        if self.type != "hotel" and any(v is not None for v in hotel_only):
            raise ValueError("Phone, confirmation, check-out and rooms are only for hotels")
        if self.type in ("activity", "hotel") and self.to_place:
            raise ValueError("Only journeys have a destination")
        if d.check_out and self.day and d.check_out < self.day:
            raise ValueError("Check-out cannot be before check-in")
        if d.arrival_date and self.day and d.arrival_date < self.day:
            raise ValueError("Arrival cannot be before departure")
        return self


class PlanItemOut(BaseModel):
    id: uuid.UUID
    type: str
    title: str
    day: date | None
    start_time: time | None
    end_time: time | None
    from_place: str | None
    to_place: str | None
    details: PlanDetails
    notes: str | None
    sort_order: int
    added_by: uuid.UUID
    can_edit: bool


class PlanOrderIn(BaseModel):
    """Item ids in their new order (e.g. one day's items after moving one up or down)."""

    item_ids: list[uuid.UUID] = Field(min_length=1, max_length=500)


# ---------- extras: packing checklist, polls ----------

class ChecklistItemIn(BaseModel):
    text: str = Field(min_length=1, max_length=200)
    assigned_to: uuid.UUID | None = None

    @field_validator("text")
    @classmethod
    def trim(cls, value: str) -> str:
        return _required_text(value, "Item")


class ChecklistItemUpdate(BaseModel):
    text: str | None = Field(default=None, max_length=200)
    assigned_to: uuid.UUID | None = None  # send null to unassign
    done: bool | None = None

    @field_validator("text")
    @classmethod
    def trim(cls, value: str | None) -> str:
        return _required_text(value, "Item")

    @field_validator("done")
    @classmethod
    def not_null(cls, value: bool | None) -> bool:
        if value is None:
            raise ValueError("done must be true or false")
        return value


class ChecklistItemOut(BaseModel):
    id: uuid.UUID
    text: str
    assigned_to: uuid.UUID | None
    done: bool
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class PollIn(BaseModel):
    question: str = Field(min_length=1, max_length=300)
    options: list[str] = Field(min_length=2, max_length=6)

    @field_validator("question")
    @classmethod
    def trim_question(cls, value: str) -> str:
        return _required_text(value, "Question")

    @field_validator("options")
    @classmethod
    def clean_options(cls, value: list[str]) -> list[str]:
        options = [option.strip()[:100] for option in value]
        if any(not option for option in options):
            raise ValueError("Options cannot be blank")
        if len({option.lower() for option in options}) != len(options):
            raise ValueError("Options must be different")
        return options


class VoteIn(BaseModel):
    option: int = Field(ge=0, le=5)


class PollOptionOut(BaseModel):
    text: str
    votes: int
    voters: list[str]  # member names


class PollOut(BaseModel):
    id: uuid.UUID
    question: str
    options: list[PollOptionOut]
    total_votes: int
    my_vote: int | None
    can_delete: bool
    created_at: datetime


# ---------- travel documents, journal ----------

DocumentKind = Literal["passport", "visa", "insurance", "ticket", "other"]


class TravelDocumentIn(BaseModel):
    kind: DocumentKind = "other"
    title: str = Field(min_length=1, max_length=120)
    member_id: uuid.UUID | None = None  # whose document (None = for the whole group)
    number: str | None = Field(default=None, max_length=100)
    expires_on: date | None = None
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("title")
    @classmethod
    def trim_title(cls, value: str) -> str:
        return _required_text(value, "Title")

    @field_validator("number", "notes")
    @classmethod
    def trim_text(cls, value: str | None) -> str | None:
        return _trim_optional(value)


class TravelDocumentOut(BaseModel):
    id: uuid.UUID
    kind: str
    title: str
    member_id: uuid.UUID | None
    number: str | None
    expires_on: date | None
    notes: str | None
    added_by: uuid.UUID
    created_at: datetime
    can_edit: bool


class JournalEntryIn(BaseModel):
    day: date
    text: str = Field(min_length=1, max_length=5000)

    @field_validator("text")
    @classmethod
    def trim_text(cls, value: str) -> str:
        return _required_text(value, "Note")


class JournalEntryOut(BaseModel):
    id: uuid.UUID
    day: date
    text: str
    added_by: uuid.UUID
    added_by_name: str
    created_at: datetime
    can_edit: bool
