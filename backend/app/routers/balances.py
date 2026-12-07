import uuid
from datetime import date
from urllib.parse import quote, urlencode

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth import approved_user
from app.db import get_db
from app.logic.balances import MemberBalance, balances, settle_up, spending
from app.logic.money import decimals, format_money, to_decimal_string
from app.models import Activity, Expense, ExpensePayer, ExpenseShare, Member, Settlement, Trip, User
from app.routers.trips import get_trip_for_user
from app.schemas import (
    ActivityOut,
    BalancesOut,
    BiggestExpense,
    CategoryTotal,
    DayTotal,
    MemberBalanceOut,
    MemberTotal,
    PaymentOut,
    SettlementIn,
    SettlementOut,
    SpendingOut,
    MemberSpendingOut,
    CategoryAmount,
    StatsOut,
    TopSpender,
)

router = APIRouter(prefix="/api", tags=["balances"])


# ---------- helpers ----------

def trip_balances(trip: Trip, db: Session) -> dict[uuid.UUID, MemberBalance]:
    """Balances for every member of the trip (in member order) from all non-deleted rows."""
    live = (Expense.trip_id == trip.id, Expense.deleted.is_(False))
    expenses = db.scalars(select(Expense).where(*live)).all()
    payers = db.scalars(select(ExpensePayer).join(Expense).where(*live)).all()
    shares = db.scalars(select(ExpenseShare).join(Expense).where(*live)).all()
    settlements = db.scalars(
        select(Settlement).where(Settlement.trip_id == trip.id, Settlement.deleted.is_(False))
    ).all()
    return balances(expenses, payers, shares, settlements, member_ids=[m.id for m in trip.members])


def my_member_id(trip: Trip, user: User) -> uuid.UUID | None:
    return next((m.id for m in trip.members if m.user_id == user.id), None)


def upi_link(upi_id: str, name: str, amount: int, trip_name: str) -> str:
    """upi://pay link that GPay / PhonePe / Paytm open on a phone. amount is in paise."""
    params = {"pa": upi_id, "pn": name, "am": to_decimal_string(amount, "INR"), "cu": "INR", "tn": trip_name}
    return "upi://pay?" + urlencode(params, quote_via=quote)


def members_by_id(trip: Trip) -> dict[uuid.UUID, Member]:
    return {m.id: m for m in trip.members}


def user_names(db: Session, ids: set[uuid.UUID]) -> dict[uuid.UUID, str]:
    if not ids:
        return {}
    return dict(db.execute(select(User.id, User.name).where(User.id.in_(ids))).all())


def settlement_out(s: Settlement, user: User, names: dict[uuid.UUID, str]) -> SettlementOut:
    return SettlementOut(
        id=s.id,
        from_member=s.from_member,
        to_member=s.to_member,
        amount=s.amount,
        method=s.method,
        note=s.note,
        paid_on=s.paid_on,
        added_by=s.added_by,
        added_by_name=names.get(s.added_by, "Someone"),
        created_at=s.created_at,
        can_delete=user.is_admin or s.added_by == user.id,
    )


# ---------- balances ----------

@router.get("/trips/{trip_id}/balances", response_model=BalancesOut)
def get_balances(
    trip_id: uuid.UUID,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> BalancesOut:
    trip = get_trip_for_user(trip_id, user, db)
    members = members_by_id(trip)
    result = trip_balances(trip, db)
    # Inactive members are shown only while they still have money to settle or history.
    shown = {
        member_id: b for member_id, b in result.items()
        if members[member_id].active or b.balance != 0 or b.paid or b.share
    }
    payments = settle_up({m: b.balance for m, b in shown.items()}, min_amount=10 ** decimals(trip.base_currency))
    return BalancesOut(
        currency=trip.base_currency,
        my_member_id=my_member_id(trip, user),
        members=[
            MemberBalanceOut(
                member_id=member_id,
                name=members[member_id].name,
                color=members[member_id].color,
                active=members[member_id].active,
                paid=b.paid,
                share=b.share,
                sent=b.sent,
                received=b.received,
                balance=b.balance,
            )
            for member_id, b in shown.items()
        ],
        payments=[
            PaymentOut(
                from_member=p.from_member,
                to_member=p.to_member,
                amount=p.amount,
                upi_link=(
                    upi_link(members[p.to_member].upi_id, members[p.to_member].name, p.amount, trip.name)
                    if trip.base_currency == "INR" and members[p.to_member].upi_id
                    else None
                ),
            )
            for p in payments
        ],
    )


# ---------- settlements ----------

@router.get("/trips/{trip_id}/settlements", response_model=list[SettlementOut])
def list_settlements(
    trip_id: uuid.UUID,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> list[SettlementOut]:
    trip = get_trip_for_user(trip_id, user, db)
    rows = db.scalars(
        select(Settlement)
        .where(Settlement.trip_id == trip.id, Settlement.deleted.is_(False))
        .order_by(Settlement.paid_on.desc(), Settlement.created_at.desc())
    ).all()
    names = user_names(db, {s.added_by for s in rows})
    return [settlement_out(s, user, names) for s in rows]


@router.post("/trips/{trip_id}/settlements", response_model=SettlementOut, status_code=status.HTTP_201_CREATED)
def create_settlement(
    trip_id: uuid.UUID,
    payload: SettlementIn,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> SettlementOut:
    """Record a payment back (any amount: partial payments are fine)."""
    trip = get_trip_for_user(trip_id, user, db)
    members = members_by_id(trip)
    if payload.from_member not in members or payload.to_member not in members:
        raise HTTPException(status_code=422, detail="Both people must be members of this trip")
    settlement = Settlement(
        trip_id=trip.id,
        from_member=payload.from_member,
        to_member=payload.to_member,
        amount=payload.amount,
        method=payload.method,
        note=payload.note,
        paid_on=payload.paid_on or date.today(),
        added_by=user.id,
    )
    db.add(settlement)
    text = (
        f"{members[payload.from_member].name} paid {members[payload.to_member].name} "
        f"{format_money(payload.amount, trip.base_currency)}"
    )
    if user.name not in (members[payload.from_member].name, members[payload.to_member].name):
        text += f" (recorded by {user.name})"
    db.add(Activity(trip_id=trip.id, user_id=user.id, text=text))
    db.commit()
    db.refresh(settlement)
    return settlement_out(settlement, user, {user.id: user.name})


@router.delete("/trips/{trip_id}/settlements/{settlement_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_settlement(
    trip_id: uuid.UUID,
    settlement_id: uuid.UUID,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> Response:
    trip = get_trip_for_user(trip_id, user, db)
    settlement = db.get(Settlement, settlement_id)
    if settlement is None or settlement.trip_id != trip.id or settlement.deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment not found")
    if not (user.is_admin or settlement.added_by == user.id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the person who recorded this payment or an admin can delete it",
        )
    settlement.deleted = True
    members = members_by_id(trip)
    db.add(Activity(
        trip_id=trip.id,
        user_id=user.id,
        text=(
            f"{user.name} deleted the payment {members[settlement.from_member].name} → "
            f"{members[settlement.to_member].name} {format_money(settlement.amount, trip.base_currency)}"
        ),
    ))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------- stats (dashboard) ----------

@router.get("/trips/{trip_id}/stats", response_model=StatsOut)
def get_stats(
    trip_id: uuid.UUID,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> StatsOut:
    """Dashboard: what the trip has cost, per person (their part of each expense), by category and by day.
    Every expense counts (personal ones too). Nothing here is about who owes whom."""
    trip = get_trip_for_user(trip_id, user, db)
    live = (Expense.trip_id == trip.id, Expense.deleted.is_(False))
    amount_sum = func.coalesce(func.sum(Expense.base_amount), 0)

    total, count = db.execute(select(amount_sum, func.count(Expense.id)).where(*live)).one()
    by_category = [
        CategoryTotal(category=category, amount=amount, count=n)
        for category, amount, n in db.execute(
            select(Expense.category, amount_sum, func.count(Expense.id))
            .where(*live)
            .group_by(Expense.category)
            .order_by(amount_sum.desc())
        ).all()
    ]
    by_day = [
        DayTotal(day=day, amount=amount)
        for day, amount in db.execute(
            select(Expense.spent_on, amount_sum).where(*live).group_by(Expense.spent_on).order_by(Expense.spent_on)
        ).all()
    ]
    biggest = db.scalars(
        select(Expense).where(*live).order_by(Expense.base_amount.desc(), Expense.created_at).limit(1)
    ).first()

    # What the trip has cost each person: their part of every expense, whoever paid.
    members = members_by_id(trip)
    expenses = db.scalars(select(Expense).where(*live)).all()
    shares = db.scalars(select(ExpenseShare).join(Expense).where(*live)).all()
    spent = spending(expenses, shares, member_ids=list(members))
    by_member = sorted(
        (
            MemberTotal(member_id=m_id, name=members[m_id].name, color=members[m_id].color, spent=s.spent, expense_count=s.expense_count)
            for m_id, s in spent.items()
            if members[m_id].active or s.spent
        ),
        key=lambda m: -m.spent,
    )
    top = by_member[0] if by_member else None
    active_count = sum(1 for m in trip.members if m.active)

    activity = db.execute(
        select(Activity.text, User.name, Activity.created_at)
        .outerjoin(User, User.id == Activity.user_id)
        .where(Activity.trip_id == trip.id)
        .order_by(Activity.created_at.desc())
        .limit(10)
    ).all()

    return StatsOut(
        currency=trip.base_currency,
        total_spent=total,
        expense_count=count,
        member_count=active_count,
        per_person=total // active_count if active_count else 0,
        budget=trip.budget,
        budget_used_pct=round(total * 100 / trip.budget, 1) if trip.budget else None,
        by_category=by_category,
        by_day=by_day,
        by_member=by_member,
        biggest_expense=(
            BiggestExpense(id=biggest.id, description=biggest.description, amount=biggest.base_amount, spent_on=biggest.spent_on)
            if biggest else None
        ),
        most_expensive_day=max(by_day, key=lambda d: d.amount, default=None),
        top_spender=TopSpender(member_id=top.member_id, name=top.name, amount=top.spent) if top and top.spent > 0 else None,
        recent_activity=[ActivityOut(text=text, user_name=name, created_at=at) for text, name, at in activity],
    )


# ---------- spending: who spent what (no owing) ----------

def _by_category(amounts: dict[str, int]) -> list[CategoryAmount]:
    return [CategoryAmount(category=c, amount=a) for c, a in sorted(amounts.items(), key=lambda kv: -kv[1]) if a]


@router.get("/trips/{trip_id}/spending", response_model=SpendingOut)
def get_spending(
    trip_id: uuid.UUID,
    user: User = Depends(approved_user),
    db: Session = Depends(get_db),
) -> SpendingOut:
    """What the trip has cost each member so far (their part of every expense), and on what."""
    trip = get_trip_for_user(trip_id, user, db)
    live = (Expense.trip_id == trip.id, Expense.deleted.is_(False))
    expenses = db.scalars(select(Expense).where(*live)).all()
    shares = db.scalars(select(ExpenseShare).join(Expense).where(*live)).all()
    members = members_by_id(trip)
    result = spending(expenses, shares, member_ids=list(members))
    rows = [
        MemberSpendingOut(
            member_id=member_id,
            name=members[member_id].name,
            color=members[member_id].color,
            active=members[member_id].active,
            spent=s.spent,
            expense_count=s.expense_count,
            by_category=_by_category(s.by_category or {}),
        )
        for member_id, s in result.items()
        if members[member_id].active or s.spent
    ]
    rows.sort(key=lambda r: -r.spent)
    return SpendingOut(
        currency=trip.base_currency,
        total=sum(e.base_amount for e in expenses),
        my_member_id=my_member_id(trip, user),
        members=rows,
    )
