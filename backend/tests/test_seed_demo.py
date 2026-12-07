import pytest
from sqlalchemy import func, select

import seed_demo
from app.config import settings
from app.logic.balances import balances
from app.models import Expense, ExpensePayer, ExpenseShare, Settlement, Trip, User


def test_seed_builds_a_consistent_demo_trip(client):
    with client.session_factory() as db:
        trip = seed_demo.seed(db)
        seed_demo.seed(db)  # running again replaces the trip
        assert db.scalar(select(func.count()).select_from(Trip)) == 1
        trip = db.scalar(select(Trip))
        assert trip.name == "Goa 2026" and len(trip.members) == 4
        expenses = db.scalars(select(Expense).where(Expense.trip_id == trip.id)).all()
        assert len(expenses) == 20
        assert sum(e.currency == "USD" for e in expenses) == 4
        shares = db.scalars(select(ExpenseShare)).all()
        for e in expenses:  # every split adds up exactly, in both currencies
            assert sum(s.owed for s in shares if s.expense_id == e.id) == e.amount
            assert sum(s.owed_base for s in shares if s.expense_id == e.id) == e.base_amount
        result = balances(expenses, db.scalars(select(ExpensePayer)).all(), shares, db.scalars(select(Settlement)).all())
        assert sum(b.balance for b in result.values()) == 0
        assert db.scalar(select(func.count()).select_from(User)) == 3

    login = client.post("/api/auth/login", json={"email": "asha@demo.example.com", "password": "demo-password"})
    assert login.status_code == 200
    assert client.get("/api/trips").json()[0]["name"] == "Goa 2026"


def test_seed_refuses_in_production(monkeypatch):
    monkeypatch.setattr(settings, "env", "production")
    with pytest.raises(SystemExit, match="ENV=production"):
        seed_demo.main()
