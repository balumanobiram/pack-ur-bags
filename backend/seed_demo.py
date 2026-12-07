"""Demo data: a "Goa 2026" trip with 4 members and ~20 expenses (some in USD) to try every screen.

NEVER run this against the live database. It refuses when ENV=production, and also when the
database already has real (non-demo) users. Use a separate schema for demo data, e.g. in PowerShell:

    $env:DB_SCHEMA = "tripsplit_demo"
    .venv\\Scripts\\alembic upgrade head
    .venv\\Scripts\\python seed_demo.py
    .venv\\Scripts\\uvicorn app.main:app --reload     # with the same DB_SCHEMA set

Then log in as asha@demo.example.com (or ravi@ / meera@demo.example.com), password: demo-password
Running it again replaces the demo trip.
"""
import sys
from datetime import date, time
from decimal import Decimal

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.auth import hash_password
from app.config import settings
from app.models import Activity, ChecklistItem, Expense, Member, PlanItem, Poll, Settlement, Trip, User
from app.routers.expenses import apply_payload, describe
from app.routers.trips import MEMBER_COLORS
from app.schemas import ExpenseIn

DEMO_DOMAIN = "@demo.example.com"
DEMO_PASSWORD = "demo-password"
TRIP_NAME = "Goa 2026"
USD_RATE = Decimal("85.20")  # fixed, so the seed never calls the internet


def demo_user(db: Session, name: str) -> User:
    email = f"{name.lower()}{DEMO_DOMAIN}"
    user = db.scalar(select(User).where(User.email == email))
    if user is None:
        user = User(email=email, name=name, password_hash=hash_password(DEMO_PASSWORD), status="approved",
                    upi_id=f"{name.lower()}@okdemo")
        db.add(user)
        db.flush()
    return user


def seed(db: Session) -> Trip:
    asha, ravi, meera = (demo_user(db, n) for n in ("Asha", "Ravi", "Meera"))

    # Replace an earlier demo trip (the database cascades to everything in it).
    db.execute(delete(Trip).where(Trip.name == TRIP_NAME, Trip.created_by == asha.id))

    trip = Trip(name=TRIP_NAME, destination="North Goa", start_date=date(2026, 1, 10), end_date=date(2026, 1, 14),
                base_currency="INR", budget=12_000_000, created_by=asha.id)
    db.add(trip)
    for index, (user, name) in enumerate([(asha, "Asha"), (ravi, "Ravi"), (meera, "Meera"), (None, "Kiran")]):
        trip.members.append(Member(user_id=user.id if user else None, name=name, color=MEMBER_COLORS[index],
                                   upi_id=user.upi_id if user else None))
    db.flush()
    m = {member.name: member.id for member in trip.members}
    everyone = list(m)

    def add(by: User, day: int, description: str, category: str, amount: int, paid: dict[str, int] | str,
            split: list[str] | dict[str, object] = everyone, split_type: str = "equal", currency: str = "INR",
            personal: bool = False, note: str | None = None) -> None:
        payers = {paid: amount} if isinstance(paid, str) else paid
        entries = [{"member_id": m[n]} for n in split] if isinstance(split, list) else [
            {"member_id": m[n], "value": v} for n, v in split.items()]
        payload = ExpenseIn(
            description=description, category=category, amount=amount, currency=currency,
            fx_rate=USD_RATE if currency == "USD" else None, spent_on=date(2026, 1, day), note=note,
            split_type=split_type, is_personal=personal,
            payers=[{"member_id": m[n], "amount": a} for n, a in payers.items()], split=entries,
        )
        expense = Expense(trip_id=trip.id, added_by=by.id)
        apply_payload(expense, payload, trip, set(m.values()))
        db.add(expense)
        db.add(Activity(trip_id=trip.id, user_id=by.id, text=f"{by.name} added {describe(expense, 'INR')}"))

    # amounts in paise (INR) or cents (USD)
    add(asha, 10, "Flights BLR → GOI", "Travel", 2_840_000, "Asha", note="IndiGo 6E 123, 4 seats")
    add(ravi, 10, "Villa (4 nights)", "Stay", 64_000, "Ravi", currency="USD", note="Booked on Airbnb in USD")
    add(meera, 10, "Airport cab", "Local transport", 180_000, "Meera")
    add(asha, 10, "Dinner at Britto's", "Food", 456_000, "Asha")
    add(ravi, 11, "Breakfast", "Food", 92_000, "Ravi")
    add(meera, 11, "Scooter rental (2 days)", "Local transport", 240_000, "Meera", split=["Asha", "Meera", "Kiran"])
    add(asha, 11, "Scuba diving", "Activities", 22_000, "Asha", currency="USD", split={"Asha": 1, "Ravi": 1, "Kiran": 2},
        split_type="shares", note="Kiran did two dives")
    add(ravi, 11, "Beach shack lunch", "Food", 310_000, {"Ravi": 200_000, "Meera": 110_000})
    add(meera, 11, "Sunscreen & hats", "Shopping", 85_000, "Meera", personal=True)
    add(asha, 12, "Fort Aguada tickets", "Activities", 40_000, "Asha")
    add(ravi, 12, "Petrol", "Local transport", 120_000, "Ravi", split=["Ravi", "Meera", "Kiran"])
    add(asha, 12, "Seafood dinner", "Food", 720_000, "Asha", split={"Asha": 30, "Ravi": 30, "Meera": 20, "Kiran": 20},
        split_type="percent")
    add(meera, 12, "Club entry", "Activities", 600_000, "Meera", split={"Asha": 200_000, "Ravi": 200_000, "Meera": 200_000},
        split_type="exact")
    add(ravi, 13, "Dudhsagar jeep tour", "Activities", 9_000, "Ravi", currency="USD")
    add(asha, 13, "Cashew & feni shopping", "Shopping", 260_000, "Asha", split=["Asha", "Ravi"])
    add(meera, 13, "Lunch at Fisherman's Wharf", "Food", 388_000, "Meera")
    add(ravi, 13, "Souvenirs", "Shopping", 150_000, "Ravi", personal=True)
    add(asha, 14, "Breakfast", "Food", 64_000, "Asha")
    add(meera, 14, "Cab to airport", "Local transport", 210_000, "Meera")
    add(ravi, 14, "Airport snacks", "Other", 1_800, "Ravi", currency="USD", split=["Ravi", "Kiran"])

    db.add(Settlement(trip_id=trip.id, from_member=m["Kiran"], to_member=m["Asha"], amount=500_000, method="UPI",
                      paid_on=date(2026, 1, 14), added_by=asha.id))
    db.add_all([
        PlanItem(trip_id=trip.id, type="flight", title="BLR → GOI", day=date(2026, 1, 10), start_time=time(6, 15),
                 end_time=time(7, 30), from_place="Bengaluru (BLR)", to_place="Goa (GOI)", added_by=asha.id, sort_order=0,
                 details={"number": "6E 123", "pnr": "DEMO42", "travellers": [str(v) for v in m.values()]}),
        PlanItem(trip_id=trip.id, type="hotel", title="Casa Verde Villa", day=date(2026, 1, 10), start_time=time(14, 0),
                 from_place="Anjuna, North Goa", added_by=ravi.id, sort_order=1,
                 details={"check_out": "2026-01-14", "phone": "+91 98765 43210", "confirmation": "HMDEMO77",
                          "rooms": [{"name": "Sea view", "member_ids": [str(m["Asha"]), str(m["Meera"])]},
                                    {"name": "Garden", "member_ids": [str(m["Ravi"]), str(m["Kiran"])]}]}),
        PlanItem(trip_id=trip.id, type="activity", title="Sunset at Fort Aguada", day=date(2026, 1, 12),
                 start_time=time(17, 0), from_place="Fort Aguada, Goa", added_by=meera.id, sort_order=0),
        PlanItem(trip_id=trip.id, type="flight", title="GOI → BLR", day=date(2026, 1, 14), start_time=time(20, 40),
                 end_time=time(21, 50), from_place="Goa (GOI)", to_place="Bengaluru (BLR)", added_by=asha.id,
                 sort_order=0, details={"number": "6E 456", "pnr": "DEMO43"}),
    ])
    for text, who, done in [("Phone chargers", None, True), ("ID cards", None, True), ("Sunscreen", "Meera", False),
                            ("Speaker", "Ravi", False), ("Medicines", "Asha", False)]:
        db.add(ChecklistItem(trip_id=trip.id, text=text, assigned_to=m[who] if who else None, done=done))
    db.add(Poll(trip_id=trip.id, question="Day 3 dinner?", options=["Seafood shack", "Thali place", "Pizza"],
                votes={str(asha.id): 0, str(ravi.id): 0, str(meera.id): 1}))
    db.commit()
    return trip


def main() -> None:
    if settings.env.lower() == "production":
        sys.exit("Refusing to run: ENV=production. Demo data must never go into the live app.")
    from app.db import SessionLocal

    with SessionLocal() as db:
        real_users = db.scalar(select(func.count()).select_from(User).where(User.email.not_like(f"%{DEMO_DOMAIN}")))
        if real_users:
            sys.exit(
                f"Refusing to run: the '{settings.db_schema}' schema has {real_users} real user(s), so it looks like "
                "the live database. Set DB_SCHEMA to a demo schema (e.g. tripsplit_demo), run alembic upgrade head, "
                "and try again."
            )
        trip = seed(db)
        expenses = db.scalar(select(func.count()).select_from(Expense).where(Expense.trip_id == trip.id))
        print(f"Created '{TRIP_NAME}' with {len(trip.members)} members and {expenses} expenses "
              f"in schema '{settings.db_schema}'.")
        print(f"Log in as asha{DEMO_DOMAIN} (or ravi/meera{DEMO_DOMAIN}), password: {DEMO_PASSWORD}")


if __name__ == "__main__":
    main()
