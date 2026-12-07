import csv
import io

import pytest

from tests.test_expenses import expense_body, fake_rates  # noqa: F401  (autouse fixture)
from tests.test_trips import Users, create_trip


@pytest.fixture
def users(client):
    people = Users(client)
    for name in ("admin", "abhi", "rahul", "meera"):
        people.signup(name)
    return people


@pytest.fixture
def trip(users):
    created = create_trip(users.use("abhi"), name="Goa 2026", member_user_ids=[users.ids["rahul"]], guest_names=["Kiran"])
    created["m"] = {m["name"]: m["id"] for m in created["members"]}
    created["base"] = f"/api/trips/{created['id']}"
    return created


def test_checklist(users, trip):
    client = users.use("rahul")
    url = f"{trip['base']}/checklist"
    item = client.post(url, json={"text": "  Sunscreen ", "assigned_to": trip["m"]["Kiran"]})
    assert item.status_code == 201 and item.json()["text"] == "Sunscreen"

    starter = client.post(f"{url}/starter").json()
    assert [i["text"] for i in starter] == ["Sunscreen", "Phone chargers", "ID cards", "Medicines", "Power bank", "Travel adapter"]
    assert len(client.post(f"{url}/starter").json()) == 6  # no duplicates

    item_url = f"{url}/{item.json()['id']}"
    done = client.patch(item_url, json={"done": True, "assigned_to": None})
    assert (done.json()["done"], done.json()["assigned_to"]) == (True, None)
    assert client.patch(item_url, json={"done": None}).status_code == 422
    other = create_trip(users.use("meera"))["members"][0]["id"]
    assert users.use("rahul").patch(item_url, json={"assigned_to": other}).status_code == 422
    assert users.use("rahul").delete(item_url).status_code == 204
    assert len(users.use("rahul").get(url).json()) == 5


def test_polls_one_changeable_vote_per_member(users, trip):
    url = f"{trip['base']}/polls"
    assert users.use("abhi").post(url, json={"question": "Where?", "options": ["Beach"]}).status_code == 422
    assert users.use("abhi").post(url, json={"question": "Where?", "options": ["A", "a"]}).status_code == 422
    assert users.use("abhi").post(url, json={"question": "Where?", "options": list("ABCDEFG")}).status_code == 422

    poll = users.use("rahul").post(url, json={"question": "Dinner?", "options": ["Shack", "Thali", "Pizza"]}).json()
    vote_url = f"{url}/{poll['id']}/vote"
    users.use("abhi").post(vote_url, json={"option": 0})
    users.use("rahul").post(vote_url, json={"option": 0})
    changed = users.use("rahul").post(vote_url, json={"option": 1}).json()
    assert [(o["text"], o["votes"], o["voters"]) for o in changed["options"]] == [
        ("Shack", 1, ["abhi"]), ("Thali", 1, ["rahul"]), ("Pizza", 0, []),
    ]
    assert (changed["total_votes"], changed["my_vote"]) == (2, 1)
    assert users.use("rahul").post(vote_url, json={"option": 3}).status_code == 422
    # an admin who is not on the trip can see it but not vote
    assert users.use("admin").post(vote_url, json={"option": 0}).status_code == 403

    assert users.use("rahul").delete(f"{url}/{poll['id']}").status_code == 403
    assert users.use("abhi").delete(f"{url}/{poll['id']}").status_code == 204


def test_export_csv(users, trip):
    client = users.use("abhi")
    m = trip["m"]
    client.post(f"{trip['base']}/expenses", json=expense_body(trip, description="Dinner", amount=240000))
    client.post(f"{trip['base']}/expenses", json=expense_body(
        trip, description="=HYPERLINK(1)", amount=1050, currency="USD",
        payers=[{"member_id": m["abhi"], "amount": 525}, {"member_id": m["rahul"], "amount": 525}],
        split=[{"member_id": m["abhi"]}, {"member_id": m["rahul"]}],
    ))
    response = users.use("rahul").get(f"{trip['base']}/export.csv")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/csv")
    assert 'filename="Goa-2026-expenses.csv"' in response.headers["content-disposition"]
    rows = list(csv.reader(io.StringIO(response.text.lstrip("\ufeff"))))
    assert rows[0] == ["Date", "Description", "Category", "Paid by", "Amount", "Currency", "Exchange rate", "Amount (INR)",
                       "Personal", "Note", "abhi share (INR)", "rahul share (INR)", "Kiran share (INR)"]
    assert rows[1] == ["2027-01-10", "Dinner", "Food", "abhi", "2400.00", "INR", "1", "2400.00", "", "", "800.00", "800.00", "800.00"]
    # $10.50 at 83.42 = ₹875.91; formula text is neutralised
    assert rows[2][:8] == ["2027-01-10", "'=HYPERLINK(1)", "Food", "abhi (5.25), rahul (5.25)", "10.50", "USD", "83.42", "875.91"]
    assert rows[2][10:] == ["437.96", "437.95", ""]
    assert users.use("meera").get(f"{trip['base']}/export.csv").status_code == 404
