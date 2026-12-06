from urllib.parse import parse_qs, urlparse

import pytest
from sqlalchemy import select

from app.models import Activity
from tests.test_expenses import expense_body, fake_rates, post  # noqa: F401  (fixture re-used)
from tests.test_trips import Users, create_trip


@pytest.fixture
def users(client):
    people = Users(client)
    for name in ("admin", "abhi", "rahul", "sara", "meera"):
        people.signup(name)
    return people


@pytest.fixture
def trip(users):
    """Goa (INR) by abhi with rahul and sara."""
    created = create_trip(users.use("abhi"), name="Goa", member_user_ids=[users.ids["rahul"], users.ids["sara"]])
    created["m"] = {m["name"]: m["id"] for m in created["members"]}
    members_url = f"/api/trips/{created['id']}/members"
    users.use("abhi").patch(f"{members_url}/{created['m']['abhi']}", json={"upi_id": "abhi@okaxis"})
    return created


def pay(trip, payer, amount, **extra):
    m = trip["m"]
    return expense_body(
        trip, amount=amount, payers=[{"member_id": m[payer], "amount": amount}],
        split=[{"member_id": m[n]} for n in ("abhi", "rahul", "sara")], **extra,
    )


def by_name(trip, rows, key="member_id"):
    names = {v: k for k, v in trip["m"].items()}
    return {names[r[key]]: r for r in rows}


def get_balances(client, trip):
    response = client.get(f"/api/trips/{trip['id']}/balances")
    assert response.status_code == 200, response.text
    return response.json()


def test_balances_and_suggested_payments_with_upi_link(users, trip):
    client = users.use("abhi")
    client.post(f"/api/trips/{trip['id']}/expenses", json=pay(trip, "abhi", 375000))  # ₹3,750 / 3

    data = get_balances(users.use("rahul"), trip)
    members = by_name(trip, data["members"])
    assert {n: m["balance"] for n, m in members.items()} == {"abhi": 250000, "rahul": -125000, "sara": -125000}
    assert (members["abhi"]["paid"], members["abhi"]["share"]) == (375000, 125000)
    assert data["my_member_id"] == trip["m"]["rahul"]

    payments = data["payments"]
    assert [(p["from_member"], p["to_member"], p["amount"]) for p in payments] == [
        (trip["m"]["rahul"], trip["m"]["abhi"], 125000),
        (trip["m"]["sara"], trip["m"]["abhi"], 125000),
    ]
    link = urlparse(payments[0]["upi_link"])
    assert link.scheme == "upi"
    assert parse_qs(link.query) == {"pa": ["abhi@okaxis"], "pn": ["abhi"], "am": ["1250.00"], "cu": ["INR"], "tn": ["Goa"]}


def test_no_upi_link_without_upi_id_or_outside_inr(users, trip):
    client = users.use("abhi")
    client.post(f"/api/trips/{trip['id']}/expenses", json=pay(trip, "rahul", 30000))
    assert all(p["upi_link"] is None for p in get_balances(client, trip)["payments"])  # rahul has no UPI ID

    eur = create_trip(client, base_currency="EUR", member_user_ids=[users.ids["rahul"]])
    eur["m"] = {m["name"]: m["id"] for m in eur["members"]}
    client.patch(f"/api/trips/{eur['id']}/members/{eur['m']['rahul']}", json={"upi_id": "rahul@ybl"})
    client.post(f"/api/trips/{eur['id']}/expenses", json=expense_body(
        eur, currency="EUR", amount=1000, payers=[{"member_id": eur["m"]["rahul"], "amount": 1000}],
        split=[{"member_id": eur["m"]["abhi"]}, {"member_id": eur["m"]["rahul"]}],
    ))
    payments = get_balances(client, eur)["payments"]
    assert len(payments) == 1 and payments[0]["upi_link"] is None


def test_personal_expenses_do_not_change_balances(users, trip):
    client = users.use("abhi")
    client.post(f"/api/trips/{trip['id']}/expenses", json=pay(trip, "sara", 50000, is_personal=True))
    data = get_balances(client, trip)
    assert all(m["balance"] == 0 for m in data["members"])
    assert data["payments"] == []


def test_partial_settlement_and_activity(client, users, trip):
    client_abhi = users.use("abhi")
    client_abhi.post(f"/api/trips/{trip['id']}/expenses", json=pay(trip, "abhi", 375000))
    url = f"/api/trips/{trip['id']}/settlements"

    rahul = users.use("rahul")
    created = rahul.post(url, json={"from_member": trip["m"]["rahul"], "to_member": trip["m"]["abhi"], "amount": 100000, "method": "UPI"})
    assert created.status_code == 201, created.text
    assert created.json()["can_delete"] is True

    data = get_balances(rahul, trip)
    balances = {n: m["balance"] for n, m in by_name(trip, data["members"]).items()}
    assert balances == {"abhi": 150000, "rahul": -25000, "sara": -125000}
    assert sum(balances.values()) == 0
    assert [p["amount"] for p in data["payments"]] == [125000, 25000]

    listed = users.use("sara").get(url).json()
    assert len(listed) == 1 and listed[0]["can_delete"] is False
    assert users.use("sara").delete(f"{url}/{listed[0]['id']}").status_code == 403

    rahul = users.use("rahul")
    assert rahul.delete(f"{url}/{listed[0]['id']}").status_code == 204
    assert rahul.get(url).json() == []
    assert by_name(trip, get_balances(rahul, trip)["members"])["rahul"]["balance"] == -125000

    with client.session_factory() as db:
        texts = db.scalars(select(Activity.text).order_by(Activity.created_at)).all()
    assert texts[1:] == ["rahul paid abhi ₹1,000", "rahul deleted the payment rahul → abhi ₹1,000"]


def test_settlement_validation(users, trip):
    url = f"/api/trips/{trip['id']}/settlements"
    client = users.use("sara")
    m = trip["m"]
    assert client.post(url, json={"from_member": m["sara"], "to_member": m["sara"], "amount": 100}).status_code == 422
    assert client.post(url, json={"from_member": m["sara"], "to_member": m["abhi"], "amount": 0}).status_code == 422
    other = create_trip(users.use("meera"))["members"][0]["id"]
    client = users.use("sara")
    assert client.post(url, json={"from_member": m["sara"], "to_member": other, "amount": 100}).status_code == 422
    recorded = users.use("admin").post(url, json={"from_member": m["sara"], "to_member": m["abhi"], "amount": 500})
    assert recorded.status_code == 201


def test_stats(users, trip):
    client = users.use("abhi")
    url = f"/api/trips/{trip['id']}/expenses"
    client.post(url, json=pay(trip, "abhi", 300000, description="Hotel", category="Stay", spent_on="2027-01-10"))
    client.post(url, json=pay(trip, "rahul", 60000, description="Lunch", category="Food", spent_on="2027-01-10"))
    client.post(url, json=pay(trip, "sara", 90000, description="Dinner", category="Food", spent_on="2027-01-11"))
    client.post(url, json=pay(trip, "sara", 15000, description="Sunscreen", category="Shopping", spent_on="2027-01-11", is_personal=True))
    client.patch(f"/api/trips/{trip['id']}", json={"budget": 500000})

    stats = users.use("rahul").get(f"/api/trips/{trip['id']}/stats").json()
    assert (stats["total_spent"], stats["expense_count"], stats["member_count"]) == (465000, 4, 3)
    assert stats["per_person"] == 155000
    assert stats["budget_used_pct"] == 93.0
    assert [(c["category"], c["amount"], c["count"]) for c in stats["by_category"]] == [
        ("Stay", 300000, 1), ("Food", 150000, 2), ("Shopping", 15000, 1),
    ]
    assert stats["by_day"] == [{"day": "2027-01-10", "amount": 360000}, {"day": "2027-01-11", "amount": 105000}]
    # each person's part of every expense; sara's personal sunscreen counts for her
    assert [(m["name"], m["spent"], m["expense_count"]) for m in stats["by_member"]] == [
        ("sara", 165000, 4), ("abhi", 150000, 3), ("rahul", 150000, 3),
    ]
    assert stats["biggest_expense"]["description"] == "Hotel"
    assert stats["most_expensive_day"] == {"day": "2027-01-10", "amount": 360000}
    assert stats["top_spender"] == {"member_id": trip["m"]["sara"], "name": "sara", "amount": 165000}
    assert len(stats["recent_activity"]) == 4
    assert stats["recent_activity"][0]["text"] == "abhi added Sunscreen ₹150"


def test_empty_stats(users, trip):
    stats = users.use("abhi").get(f"/api/trips/{trip['id']}/stats").json()
    assert (stats["total_spent"], stats["by_category"], stats["by_day"], stats["biggest_expense"], stats["top_spender"]) == (0, [], [], None, None)
    assert all(m["spent"] == 0 for m in stats["by_member"])


def test_non_members_get_404(users, trip):
    client = users.use("meera")
    for path in ("balances", "settlements", "stats"):
        assert client.get(f"/api/trips/{trip['id']}/{path}").status_code == 404
    body = {"from_member": trip["m"]["rahul"], "to_member": trip["m"]["abhi"], "amount": 100}
    assert client.post(f"/api/trips/{trip['id']}/settlements", json=body).status_code == 404


def test_spending_page_matches_the_flights_and_dinner_example(users, trip):
    """A pays flights ₹30,000 split equally with B; B pays dinner ₹5,000, A 3,000 / B 2,000 -> A 18,000, B 17,000."""
    client = users.use("abhi")
    m = trip["m"]
    url = f"/api/trips/{trip['id']}/expenses"
    client.post(url, json=expense_body(
        trip, description="Flights", category="Travel", amount=3000000,
        payers=[{"member_id": m["abhi"], "amount": 3000000}],
        split=[{"member_id": m["abhi"]}, {"member_id": m["rahul"]}],
    ))
    client.post(url, json=expense_body(
        trip, description="Dinner", category="Food", amount=500000, split_type="exact",
        payers=[{"member_id": m["rahul"], "amount": 500000}],
        split=[{"member_id": m["abhi"], "value": 300000}, {"member_id": m["rahul"], "value": 200000}],
    ))
    # a payment back between them changes nothing here
    client.post(f"/api/trips/{trip['id']}/settlements", json={"from_member": m["rahul"], "to_member": m["abhi"], "amount": 100000})

    data = users.use("sara").get(f"/api/trips/{trip['id']}/spending").json()
    assert data["total"] == 3500000
    assert [(r["name"], r["spent"], r["expense_count"]) for r in data["members"]] == [
        ("abhi", 1800000, 2), ("rahul", 1700000, 2), ("sara", 0, 0),
    ]
    assert data["members"][0]["by_category"] == [
        {"category": "Travel", "amount": 1500000}, {"category": "Food", "amount": 300000},
    ]
    assert data["my_member_id"] == m["sara"]
    assert users.use("meera").get(f"/api/trips/{trip['id']}/spending").status_code == 404

    stats = users.use("abhi").get(f"/api/trips/{trip['id']}/stats").json()
    assert [(r["name"], r["spent"]) for r in stats["by_member"]][:2] == [("abhi", 1800000), ("rahul", 1700000)]
