from decimal import Decimal

import pytest
from sqlalchemy import select

from app.logic import fx
from app.models import Activity, Expense
from tests.test_trips import Users, create_trip


@pytest.fixture
def users(client):
    people = Users(client)
    for name in ("admin", "asha", "ravi", "meera"):
        people.signup(name)
    return people


@pytest.fixture
def trip(users):
    """Goa trip by asha with ravi and guest Kiran (meera is not on it)."""
    created = create_trip(users.use("asha"), member_user_ids=[users.ids["ravi"]], guest_names=["Kiran"])
    created["m"] = {m["name"]: m["id"] for m in created["members"]}
    return created


@pytest.fixture(autouse=True)
def fake_rates(monkeypatch):
    rates = {("USD", "INR"): Decimal("83.42")}
    monkeypatch.setattr(fx, "get_rate", lambda f, t, d: Decimal(1) if f == t else rates.get((f, t)))


def expense_body(trip, **overrides):
    """Paid by the trip's first member, split equally among all its members."""
    ids = [m["id"] for m in trip["members"]]
    body = {
        "description": "Dinner",
        "category": "Food",
        "amount": 240000,
        "currency": "INR",
        "spent_on": "2027-01-10",
        "payers": [{"member_id": ids[0], "amount": overrides.get("amount", 240000)}],
        "split": [{"member_id": member_id} for member_id in ids],
    }
    return body | overrides


def post(client, trip, **overrides):
    return client.post(f"/api/trips/{trip['id']}/expenses", json=expense_body(trip, **overrides))


def owed_by_name(trip, expense, field="owed"):
    names = {v: k for k, v in trip["m"].items()}
    return {names[s["member_id"]]: s[field] for s in expense["shares"]}


def test_equal_split_with_activity_line(client, users, trip):
    response = post(users.use("asha"), trip)
    assert response.status_code == 201, response.text
    expense = response.json()
    assert owed_by_name(trip, expense) == {"asha": 80000, "ravi": 80000, "Kiran": 80000}
    assert (expense["base_amount"], Decimal(expense["fx_rate"])) == (240000, 1)
    assert (expense["my_paid_base"], expense["my_share_base"], expense["can_edit"]) == (240000, 80000, True)
    assert expense["added_by_name"] == "asha"

    with client.session_factory() as db:
        assert db.scalars(select(Activity.text)).all() == ["asha added Dinner ₹2,400"]

    ravi_view = users.use("ravi").get(f"/api/trips/{trip['id']}/expenses").json()[0]
    assert (ravi_view["my_paid_base"], ravi_view["my_share_base"], ravi_view["can_edit"]) == (0, 80000, False)


def test_rounding_leftover_and_left_out_person(users, trip):
    m = trip["m"]
    expense = post(
        users.use("asha"), trip, amount=10000,
        split=[{"member_id": m["ravi"]}, {"member_id": m["Kiran"]}, {"member_id": m["asha"]}],
    ).json()
    assert owed_by_name(trip, expense) == {"ravi": 3334, "Kiran": 3333, "asha": 3333}

    expense = post(users.use("asha"), trip, amount=10000, split=[{"member_id": m["ravi"]}, {"member_id": m["Kiran"]}]).json()
    assert owed_by_name(trip, expense) == {"ravi": 5000, "Kiran": 5000}
    assert expense["my_share_base"] == 0


def test_shares_percent_and_exact(users, trip):
    m = trip["m"]
    client = users.use("asha")
    shares = post(client, trip, amount=10000, split_type="shares", split=[
        {"member_id": m["asha"], "value": 2}, {"member_id": m["ravi"], "value": 1}, {"member_id": m["Kiran"], "value": 1},
    ]).json()
    assert owed_by_name(trip, shares) == {"asha": 5000, "ravi": 2500, "Kiran": 2500}
    assert [Decimal(s["value"]) for s in shares["shares"]] == [2, 1, 1]

    percent = post(client, trip, amount=10000, split_type="percent", split=[
        {"member_id": m["asha"], "value": "50"}, {"member_id": m["ravi"], "value": "50"},
    ]).json()
    assert owed_by_name(trip, percent) == {"asha": 5000, "ravi": 5000}

    exact = post(client, trip, amount=10000, split_type="exact", split=[
        {"member_id": m["asha"], "value": 7000}, {"member_id": m["ravi"], "value": 3000},
    ]).json()
    assert owed_by_name(trip, exact) == {"asha": 7000, "ravi": 3000}


def test_split_errors_are_clear(users, trip):
    m = trip["m"]
    client = users.use("asha")
    bad_percent = post(client, trip, split_type="percent", split=[
        {"member_id": m["asha"], "value": "33.33"}, {"member_id": m["ravi"], "value": "33.33"}, {"member_id": m["Kiran"], "value": "33.33"},
    ])
    assert bad_percent.status_code == 422
    assert bad_percent.json()["detail"] == "Percentages add up to 99.99%, not 100%"

    bad_exact = post(client, trip, split_type="exact", split=[
        {"member_id": m["asha"], "value": 100000}, {"member_id": m["ravi"], "value": 100000},
    ])
    assert bad_exact.json()["detail"] == "Exact amounts add up to ₹2,000, but the expense is ₹2,400"

    bad_payers = post(client, trip, payers=[{"member_id": m["asha"], "amount": 100000}])
    assert bad_payers.json()["detail"] == "Payers add up to ₹1,000, but the expense is ₹2,400"

    assert post(client, trip, split=[]).status_code == 422
    assert post(client, trip, category="Snacks").status_code == 422


def test_several_payers(users, trip):
    m = trip["m"]
    expense = post(users.use("ravi"), trip, amount=90000, payers=[
        {"member_id": m["asha"], "amount": 60000}, {"member_id": m["ravi"], "amount": 30000},
    ]).json()
    assert (expense["my_paid_base"], expense["my_share_base"]) == (30000, 30000)


def test_usd_expense_in_inr_trip(client, users, trip):
    client = users.use("asha")
    expense = post(client, trip, amount=10000, currency="USD").json()  # $100 at 83.42
    assert (Decimal(expense["fx_rate"]), expense["base_amount"]) == (Decimal("83.42"), 834200)
    assert owed_by_name(trip, expense) == {"asha": 3334, "ravi": 3333, "Kiran": 3333}
    assert owed_by_name(trip, expense, "owed_base") == {"asha": 278123, "ravi": 278039, "Kiran": 278038}
    assert sum(s["owed_base"] for s in expense["shares"]) == 834200

    typed = post(client, trip, amount=10000, currency="USD", fx_rate="80").json()
    assert typed["base_amount"] == 800000

    with client.session_factory() as db:
        assert db.scalars(select(Activity.text)).first() == "asha added Dinner $100 (₹8,342)"


def test_unsupported_currency_needs_a_typed_rate(users, trip):
    client = users.use("asha")
    response = post(client, trip, amount=1000000, currency="VND")
    assert response.status_code == 422
    assert "Please enter the rate" in response.json()["detail"]
    ok = post(client, trip, amount=1000000, currency="VND", fx_rate="0.0033")
    assert ok.status_code == 201 and ok.json()["base_amount"] == 330000  # ₫1,000,000 -> ₹3,300


def test_jpy_amounts(users, trip):
    expense = post(users.use("asha"), trip, amount=1000, currency="JPY", fx_rate="0.56").json()
    assert owed_by_name(trip, expense) == {"asha": 334, "ravi": 333, "Kiran": 333}
    assert expense["base_amount"] == 56000


def test_personal_expense_is_not_split(users, trip):
    expense = post(users.use("asha"), trip, is_personal=True).json()
    assert owed_by_name(trip, expense) == {"asha": 240000}
    assert expense["my_paid_base"] == expense["my_share_base"] == 240000


def test_members_must_belong_to_trip(users, trip):
    other = create_trip(users.use("meera"))
    outsider = other["members"][0]["id"]
    client = users.use("asha")
    assert post(client, trip, payers=[{"member_id": outsider, "amount": 240000}]).status_code == 422
    assert post(client, trip, split=[{"member_id": outsider}]).status_code == 422


def test_list_newest_first(users, trip):
    client = users.use("asha")
    post(client, trip, description="Old", spent_on="2027-01-09")
    post(client, trip, description="New", spent_on="2027-01-11")
    post(client, trip, description="Mid", spent_on="2027-01-10")
    listed = client.get(f"/api/trips/{trip['id']}/expenses").json()
    assert [e["description"] for e in listed] == ["New", "Mid", "Old"]


def test_edit_and_delete_permissions(client, users, trip):
    created = post(users.use("asha"), trip).json()
    url = f"/api/trips/{trip['id']}/expenses/{created['id']}"
    changed = expense_body(trip, description="Lunch", amount=90000)

    assert users.use("ravi").put(url, json=changed).status_code == 403
    assert users.use("ravi").delete(url).status_code == 403

    edited = users.use("asha").put(url, json=changed)
    assert edited.status_code == 200
    assert (edited.json()["description"], edited.json()["amount"]) == ("Lunch", 90000)
    assert sum(s["owed"] for s in edited.json()["shares"]) == 90000
    assert len(edited.json()["payers"]) == 1

    assert users.use("admin").delete(url).status_code == 204
    assert users.use("asha").get(url).status_code == 404
    assert users.use("asha").get(f"/api/trips/{trip['id']}/expenses").json() == []
    with client.session_factory() as db:
        assert db.scalar(select(Expense.deleted)) is True  # kept, only marked deleted
        assert db.scalars(select(Activity.text).order_by(Activity.created_at)).all() == [
            "asha added Dinner ₹2,400",
            "asha edited Lunch ₹900",
            "admin deleted Lunch ₹900",
        ]


def test_non_members_get_404(users, trip):
    created = post(users.use("asha"), trip).json()
    client = users.use("meera")
    base = f"/api/trips/{trip['id']}/expenses"
    assert client.get(base).status_code == 404
    assert client.post(base, json=expense_body(trip)).status_code == 404
    assert client.get(f"{base}/{created['id']}").status_code == 404
    assert client.put(f"{base}/{created['id']}", json=expense_body(trip)).status_code == 404
    assert client.delete(f"{base}/{created['id']}").status_code == 404


def test_fx_endpoint(users):
    client = users.use("ravi")
    response = client.get("/api/fx?from=usd&to=INR&date=2026-12-06")
    assert response.json() == {"from_currency": "USD", "to_currency": "INR", "date": "2026-12-06", "rate": "83.42"}
    assert client.get("/api/fx?from=XYZ&to=INR").json()["rate"] is None


def test_server_ignores_amounts_calculated_by_the_browser(users, trip):
    """base_amount, owed and owed_base sent by a client are ignored: the server works them out itself."""
    m = trip["m"]
    body = expense_body(trip, amount=10000, currency="USD")
    body |= {"base_amount": 1, "fx_rate": None, "my_share_base": 0}
    body["split"] = [{"member_id": m["asha"], "owed": 1, "owed_base": 1}, {"member_id": m["ravi"], "owed": 9999}]
    expense = post(users.use("asha"), trip, **{k: v for k, v in body.items() if k != "amount"}, amount=10000).json()
    assert expense["base_amount"] == 834200  # $100 x 83.42, not the 1 sent
    assert owed_by_name(trip, expense) == {"asha": 5000, "ravi": 5000}
