from decimal import Decimal

import pytest

from tests.test_expenses import expense_body, fake_rates  # noqa: F401  (autouse fixture: USD only)
from tests.test_trips import Users, create_trip


@pytest.fixture
def users(client):
    people = Users(client)
    for name in ("admin", "abhi", "rahul", "meera"):
        people.signup(name)
    return people


@pytest.fixture
def trip(users):
    created = create_trip(users.use("abhi"), name="Vietnam", member_user_ids=[users.ids["rahul"]])
    created["m"] = {m["name"]: m["id"] for m in created["members"]}
    created["base"] = f"/api/trips/{created['id']}"
    return created


def test_fixed_trip_rate_is_used_for_dong(users, trip):
    client = users.use("abhi")
    # Without a rate VND cannot be converted (frankfurter has no VND)
    assert client.post(f"{trip['base']}/expenses", json=expense_body(trip, amount=450000, currency="VND")).status_code == 422

    updated = client.patch(trip["base"], json={"fx_rates": {"vnd": "300"}})
    assert updated.status_code == 200 and updated.json()["fx_rates"] == {"VND": "300"}
    expense = client.post(f"{trip['base']}/expenses", json=expense_body(
        trip, amount=450000, currency="VND", payers=[{"member_id": trip["m"]["abhi"], "amount": 450000}])).json()
    assert Decimal(expense["fx_rate"]) == Decimal("0.0033333333")
    assert expense["base_amount"] == 150000  # ₫450,000 = ₹1,500

    # a typed rate still wins over the trip rate
    typed = client.post(f"{trip['base']}/expenses", json=expense_body(
        trip, amount=300000, currency="VND", fx_rate="0.004", payers=[{"member_id": trip["m"]["abhi"], "amount": 300000}])).json()
    assert typed["base_amount"] == 120000

    assert client.patch(trip["base"], json={"fx_rates": {"INR": "1"}}).status_code == 422
    assert client.patch(trip["base"], json={"fx_rates": {"VND": "0"}}).status_code == 422
    assert client.patch(trip["base"], json={"fx_rates": {}}).json()["fx_rates"] == {}
    assert users.use("rahul").patch(trip["base"], json={"fx_rates": {"VND": "300"}}).status_code == 403


def test_travel_documents(users, trip):
    url = f"{trip['base']}/documents"
    rahul = users.use("rahul")
    doc = rahul.post(url, json={"kind": "passport", "title": "Rahul's passport", "member_id": trip["m"]["rahul"],
                                "number": " Z1234567 ", "expires_on": "2027-06-30"})
    assert doc.status_code == 201
    assert (doc.json()["number"], doc.json()["expires_on"], doc.json()["can_edit"]) == ("Z1234567", "2027-06-30", True)
    assert rahul.post(url, json={"kind": "id card", "title": "X"}).status_code == 422
    other = create_trip(users.use("meera"))["members"][0]["id"]
    assert users.use("rahul").post(url, json={"title": "X", "member_id": other}).status_code == 422

    doc_url = f"{url}/{doc.json()['id']}"
    # trip creator can edit, other members only their own; everyone on the trip can see them
    assert users.use("abhi").get(url).json()[0]["can_edit"] is True
    edited = users.use("abhi").put(doc_url, json={"kind": "visa", "title": "Vietnam e-visa", "expires_on": "2027-04-10"})
    assert edited.json()["kind"] == "visa"
    abhi_doc = users.use("abhi").post(url, json={"title": "Group insurance", "kind": "insurance"}).json()
    assert users.use("rahul").delete(f"{url}/{abhi_doc['id']}").status_code == 403
    assert users.use("rahul").delete(doc_url).status_code == 204
    assert users.use("meera").get(url).status_code == 404


def test_journal(users, trip):
    url = f"{trip['base']}/journal"
    entry = users.use("rahul").post(url, json={"day": "2027-03-14", "text": "  Pho at 7am, Temple of Literature  "})
    assert entry.status_code == 201
    assert (entry.json()["text"], entry.json()["added_by_name"]) == ("Pho at 7am, Temple of Literature", "rahul")
    users.use("abhi").post(url, json={"day": "2027-03-13", "text": "Universal Studios!"})
    days = [e["day"] for e in users.use("rahul").get(url).json()]
    assert days == ["2027-03-13", "2027-03-14"]

    entry_url = f"{url}/{entry.json()['id']}"
    assert users.use("rahul").put(entry_url, json={"day": "2027-03-14", "text": "Updated"}).json()["text"] == "Updated"
    assert users.use("abhi").put(entry_url, json={"day": "2027-03-14", "text": "Mine"}).status_code == 200  # creator
    assert users.use("rahul").post(url, json={"day": "2027-03-14", "text": "   "}).status_code == 422
    assert users.use("meera").get(url).status_code == 404
    assert users.use("rahul").delete(entry_url).status_code == 204
