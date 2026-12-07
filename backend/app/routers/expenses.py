import uuid
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.auth import approved_user
from app.db import get_db
from app.logic import fx
from app.logic.money import convert, format_money
from app.logic.splits import SplitError, allocate, check_payers, split
from app.models import Activity, Expense, ExpensePayer, ExpenseShare, Trip, User
from app.routers.trips import get_trip_for_user
from app.schemas import ExpenseIn, ExpenseOut, FxRateOut, PayerOut, ShareOut

router = APIRouter(prefix="/api", tags=["expenses"])


# ---------- helpers ----------

def my_member_id(trip: Trip, user: User) -> uuid.UUID | None:
    return next((m.id for m in trip.members if m.user_id == user.id), None)


def can_edit(expense: Expense, user: User) -> bool:
    return user.is_admin or expense.added_by == user.id


def expense_out(expense: Expense, trip: Trip, user: User, names: dict[uuid.UUID, str]) -> ExpenseOut:
    me = my_member_id(trip, user)
    paid_base = (
        allocate(expense.base_amount, {p.member_id: p.amount for p in expense.payers}) if expense.payers else {}
    )
    share_base = {s.member_id: s.owed_base for s in expense.shares}
    return ExpenseOut(
        id=expense.id,
        trip_id=expense.trip_id,
        description=expense.description,
        category=expense.category,
        amount=expense.amount,
        currency=expense.currency,
        fx_rate=expense.fx_rate,
        base_amount=expense.base_amount,
        spent_on=expense.spent_on,
        note=expense.note,
        split_type=expense.split_type,
        is_personal=expense.is_personal,
        added_by=expense.added_by,
        added_by_name=names.get(expense.added_by, "Someone"),
        created_at=expense.created_at,
        payers=[PayerOut.model_validate(p) for p in expense.payers],
        shares=[ShareOut.model_validate(s) for s in expense.shares],
        my_paid_base=paid_base.get(me, 0) if me else 0,
        my_share_base=share_base.get(me, 0) if me else 0,
        can_edit=can_edit(expense, user),
    )


def user_names(db: Session, user_ids: set[uuid.UUID]) -> dict[uuid.UUID, str]:
    if not user_ids:
        return {}
    return dict(db.execute(select(User.id, User.name).where(User.id.in_(user_ids))).all())


def find_expense(trip: Trip, expense_id: uuid.UUID, db: Session) -> Expense:
    expense = db.get(Expense, expense_id)
    if expense is None or expense.trip_id != trip.id or expense.deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Expense not found")
    return expense


def require_editor(expense: Expense, user: User) -> None:
    if not can_edit(expense, user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the person who added this expense or an admin can change it",
        )


def bad_request(message: str) -> HTTPException:
    return HTTPException(status_code=422, detail=message)


def describe(expense: Expense, base_currency: str) -> str:
    text = f"{expense.description} {format_money(expense.amount, expense.currency)}"
    if expense.currency != base_currency:
        text += f" ({format_money(expense.base_amount, base_currency)})"
    return text


def log(db: Session, trip: Trip, user: User, text: str) -> None:
    db.add(Activity(trip_id=trip.id, user_id=user.id, text=text))


def trip_rate(trip: Trip, currency: str) -> Decimal | None:
    """The trip's fixed rate as "1 currency = x base" (stored the other way round: 1 base = N currency)."""
    per_base = (trip.fx_rates or {}).get(currency)
    if not per_base:
        return None
    return (Decimal(1) / Decimal(per_base)).quantize(Decimal("1e-10"), rounding=ROUND_HALF_UP)


def apply_payload(expense: Expense, payload: ExpenseIn, trip: Trip, allowed: set[uuid.UUID]) -> None:
    """Validate the payload and (re)calculate everything: rate, base amount, payers and shares."""
    paid = {}
    for payer in payload.payers:
        if payer.member_id not in allowed:
            raise bad_request("Payers must be members of this trip")
        if payer.member_id in paid:
            raise bad_request("Each payer can appear only once")
        paid[payer.member_id] = payer.amount
    try:
        check_payers(payload.amount, paid)
    except SplitError:
        raise bad_request(
            f"Payers add up to {format_money(sum(paid.values()), payload.currency)}, "
            f"but the expense is {format_money(payload.amount, payload.currency)}"
        ) from None

    # Exchange rate: 1 for the base currency; otherwise the user's rate, or today's from frankfurter.
    if payload.currency == trip.base_currency:
        rate = Decimal(1)
    else:
        rate = payload.fx_rate or trip_rate(trip, payload.currency) or fx.get_rate(
            payload.currency, trip.base_currency, payload.spent_on
        )
        if rate is None:
            raise bad_request(
                f"No exchange rate found for {payload.currency} to {trip.base_currency}. Please enter the rate."
            )
    base_amount = convert(payload.amount, payload.currency, trip.base_currency, rate)
    if base_amount <= 0:
        raise bad_request("The amount is too small after conversion")

    # Who owes what. A personal expense is not split: each payer simply covers their own part.
    values: dict[uuid.UUID, Decimal | None] = {}
    if payload.is_personal:
        owed = dict(paid)
        split_type = "equal"
    else:
        member_ids = [entry.member_id for entry in payload.split]
        if any(member_id not in allowed for member_id in member_ids):
            raise bad_request("Everyone in the split must be a member of this trip")
        values = {entry.member_id: entry.value for entry in payload.split}
        split_type = payload.split_type
        try:
            owed = split(
                payload.amount,
                split_type,
                member_ids,
                None if split_type == "equal" else values,
            )
        except SplitError as error:
            message = str(error)
            if split_type == "exact" and "add up to" in message:
                entered = sum(int(v or 0) for v in values.values())
                message = (
                    f"Exact amounts add up to {format_money(entered, payload.currency)}, "
                    f"but the expense is {format_money(payload.amount, payload.currency)}"
                )
            raise bad_request(message) from None
    owed_base = allocate(base_amount, owed)

    expense.description = payload.description
    expense.category = payload.category
    expense.amount = payload.amount
    expense.currency = payload.currency
    expense.fx_rate = rate
    expense.base_amount = base_amount
    expense.spent_on = payload.spent_on
    expense.note = payload.note
    expense.split_type = split_type
    expense.is_personal = payload.is_personal
    expense.payers = [ExpensePayer(member_id=member_id, amount=amount) for member_id, amount in paid.items()]
    expense.shares = [
        ExpenseShare(
            member_id=member_id,
            value=None if split_type == "equal" else values.get(member_id),
            owed=amount,
            owed_base=owed_base[member_id],
        )
        for member_id, amount in owed.items()
    ]


def active_member_ids(trip: Trip) -> set[uuid.UUID]:
    return {m.id for m in trip.members if m.active}


# ---------- routes ----------

@router.get("/trips/{trip_id}/expenses", response_model=list[ExpenseOut])
def list_expenses(
    trip_id: uuid.UUID,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> list[ExpenseOut]:
    trip = get_trip_for_user(trip_id, user, db)
    expenses = db.scalars(
        select(Expense)
        .options(selectinload(Expense.payers), selectinload(Expense.shares))
        .where(Expense.trip_id == trip.id, Expense.deleted.is_(False))
        .order_by(Expense.spent_on.desc(), Expense.created_at.desc())
    ).all()
    names = user_names(db, {e.added_by for e in expenses})
    return [expense_out(e, trip, user, names) for e in expenses]


@router.get("/trips/{trip_id}/expenses/{expense_id}", response_model=ExpenseOut)
def get_expense(
    trip_id: uuid.UUID,
    expense_id: uuid.UUID,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> ExpenseOut:
    trip = get_trip_for_user(trip_id, user, db)
    expense = find_expense(trip, expense_id, db)
    return expense_out(expense, trip, user, user_names(db, {expense.added_by}))


@router.post("/trips/{trip_id}/expenses", response_model=ExpenseOut, status_code=status.HTTP_201_CREATED)
def create_expense(
    trip_id: uuid.UUID,
    payload: ExpenseIn,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> ExpenseOut:
    trip = get_trip_for_user(trip_id, user, db)
    expense = Expense(trip_id=trip.id, added_by=user.id)
    apply_payload(expense, payload, trip, active_member_ids(trip))
    db.add(expense)
    log(db, trip, user, f"{user.name} added {describe(expense, trip.base_currency)}")
    db.commit()  # expense, payers, shares and the activity line in one transaction
    db.refresh(expense)
    return expense_out(expense, trip, user, {user.id: user.name})


@router.put("/trips/{trip_id}/expenses/{expense_id}", response_model=ExpenseOut)
def update_expense(
    trip_id: uuid.UUID,
    expense_id: uuid.UUID,
    payload: ExpenseIn,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> ExpenseOut:
    trip = get_trip_for_user(trip_id, user, db)
    expense = find_expense(trip, expense_id, db)
    require_editor(expense, user)
    # People already on this expense stay allowed even if they were deactivated since.
    allowed = active_member_ids(trip) | {p.member_id for p in expense.payers} | {s.member_id for s in expense.shares}
    apply_payload(expense, payload, trip, allowed)
    log(db, trip, user, f"{user.name} edited {describe(expense, trip.base_currency)}")
    db.commit()
    db.refresh(expense)
    return expense_out(expense, trip, user, user_names(db, {expense.added_by}))


@router.delete("/trips/{trip_id}/expenses/{expense_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_expense(
    trip_id: uuid.UUID,
    expense_id: uuid.UUID,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> Response:
    trip = get_trip_for_user(trip_id, user, db)
    expense = find_expense(trip, expense_id, db)
    require_editor(expense, user)
    expense.deleted = True
    log(db, trip, user, f"{user.name} deleted {describe(expense, trip.base_currency)}")
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/fx", response_model=FxRateOut)
def get_fx_rate(
    from_currency: str = Query(alias="from", min_length=3, max_length=3),
    to_currency: str = Query(alias="to", min_length=3, max_length=3),
    on: date | None = Query(default=None, alias="date"),
    _: User = Depends(approved_user),
) -> FxRateOut:
    """Rate for the expense form preview; rate is null when the currency is not supported."""
    day = on or date.today()
    source, target = from_currency.upper(), to_currency.upper()
    return FxRateOut(from_currency=source, to_currency=target, date=day, rate=fx.get_rate(source, target, day))
