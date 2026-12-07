import pytest

from tests.test_trips import Users, create_trip


@pytest.fixture
def users(client):
    people = Users(client)
    for name in ("admin", "abhi", "rahul", "meera"):
        people.signup(name)
    return people


@pytest.fixture
def trip(users):
    created = create_trip(users.use("abhi"), member_user_ids=[users.ids["rahul"]], guest_names=["Kiran"])
    created["m"] = {m["name"]: m["id"] for m in created["members"]}
    created["url"] = f"/api/trips/{created['id']}/plan"
    return created


def add(client, trip, **body):
    response = client.post(trip["url"], json={"title": "Beach", **body})
    assert response.status_code == 201, response.text
    return response.json()


def titles(client, trip):
    return [i["title"] for i in client.get(trip["url"]).json()]


def test_flight_hotel_and_activity_with_details(users, trip):
    client = users.use("rahul")  # any member can add
    m = trip["m"]
    flight = add(client, trip, type="flight", title="BLR → GOI", day="2027-01-10", start_time="06:15", end_time="07:30",
                 from_place="Bengaluru", to_place="Goa", notes="Web check-in opens 48 h before",
                 details={"number": "6E 123", "pnr": "ABC123", "seat": "12A", "travellers": [m["abhi"], m["rahul"]]})
    assert flight["details"] == {"number": "6E 123", "pnr": "ABC123", "seat": "12A", "travellers": [m["abhi"], m["rahul"]],
                                 "arrival_date": None, "phone": None, "confirmation": None, "check_out": None, "rooms": None,
                                 "timezone": None}
    assert (flight["start_time"], flight["end_time"]) == ("06:15:00", "07:30:00")

    hotel = add(client, trip, type="hotel", title="Sea Breeze Resort", day="2027-01-10", from_place="Calangute, Goa",
                details={"phone": "+91 98765 43210", "confirmation": "HB-7781", "check_out": "2027-01-13",
                         "rooms": [{"name": "Deluxe 204", "member_ids": [m["abhi"], m["Kiran"]]}]})
    assert hotel["details"]["rooms"][0]["name"] == "Deluxe 204"
    add(client, trip, title="Fort Aguada", day="2027-01-11", start_time="16:00", from_place="Fort Aguada, Goa")
    assert len(client.get(trip["url"]).json()) == 3


def test_sorted_by_day_then_time_with_undated_last(users, trip):
    client = users.use("abhi")
    add(client, trip, title="Someday")
    add(client, trip, title="Day 2 morning", day="2027-01-11", start_time="09:00")
    add(client, trip, title="Day 1 evening", day="2027-01-10", start_time="19:00")
    add(client, trip, title="Day 1 untimed", day="2027-01-10")
    add(client, trip, title="Day 1 morning", day="2027-01-10", start_time="08:00")
    assert titles(client, trip) == ["Day 1 morning", "Day 1 evening", "Day 1 untimed", "Day 2 morning", "Someday"]


def test_reorder_within_a_day(users, trip):
    client = users.use("abhi")
    a = add(client, trip, title="A", day="2027-01-10", start_time="08:00")
    b = add(client, trip, title="B", day="2027-01-10", start_time="09:00")
    c = add(client, trip, title="C", day="2027-01-10", start_time="10:00")

    rahul = users.use("rahul")  # any member can reorder
    response = rahul.patch(f"{trip['url']}/order", json={"item_ids": [a["id"], c["id"], b["id"]]})
    assert response.status_code == 200
    assert [i["title"] for i in response.json()] == ["A", "C", "B"]
    assert titles(rahul, trip) == ["A", "C", "B"]

    other = create_trip(users.use("meera"))
    foreign = add(users.use("meera"), {**other, "url": f"/api/trips/{other['id']}/plan"}, title="X")
    bad = users.use("abhi").patch(f"{trip['url']}/order", json={"item_ids": [a["id"], foreign["id"]]})
    assert bad.status_code == 422
    assert users.use("abhi").patch(f"{trip['url']}/order", json={"item_ids": [a["id"], a["id"]]}).status_code == 422


def test_changing_time_puts_item_back_in_time_order(users, trip):
    client = users.use("abhi")
    add(client, trip, title="A", day="2027-01-10", start_time="08:00")
    b = add(client, trip, title="B", day="2027-01-10", start_time="09:00")
    client.put(f"{trip['url']}/{b['id']}", json={"title": "B", "day": "2027-01-10", "start_time": "07:00"})
    assert titles(client, trip) == ["B", "A"]


def test_validation_by_type(users, trip):
    client = users.use("abhi")
    m = trip["m"]
    bad = [
        {"type": "activity", "details": {"pnr": "X"}},
        {"type": "flight", "details": {"rooms": []}},
        {"type": "hotel", "day": "2027-01-10", "details": {"check_out": "2027-01-09"}},
        {"type": "train", "day": "2027-01-10", "details": {"arrival_date": "2027-01-09"}},
        {"type": "flight", "details": {"wifi": "yes"}},
        {"type": "boat"},
        {"type": "activity", "to_place": "Somewhere"},
        {"title": "  "},
    ]
    for body in bad:
        assert client.post(trip["url"], json={"title": "T", **body}).status_code == 422, body

    other = create_trip(users.use("meera"))["members"][0]["id"]
    response = users.use("abhi").post(trip["url"], json={"title": "T", "type": "bus", "details": {"travellers": [other]}})
    assert response.status_code == 422
    assert add(users.use("abhi"), trip, type="bus", details={"travellers": [m["Kiran"]]})["details"]["travellers"] == [m["Kiran"]]


def test_edit_and_delete_permissions(users, trip):
    item = add(users.use("rahul"), trip, title="Rahul's plan")
    url = f"{trip['url']}/{item['id']}"
    assert users.use("rahul").get(trip["url"]).json()[0]["can_edit"] is True

    # abhi created the trip, so he can edit; a plain member cannot edit someone else's item
    abhi_item = add(users.use("abhi"), trip, title="Abhi's plan")
    assert users.use("rahul").put(f"{trip['url']}/{abhi_item['id']}", json={"title": "Mine"}).status_code == 403
    assert users.use("rahul").delete(f"{trip['url']}/{abhi_item['id']}").status_code == 403

    assert users.use("abhi").put(url, json={"title": "Edited", "type": "cab"}).json()["type"] == "cab"
    assert users.use("rahul").delete(url).status_code == 204
    assert titles(users.use("rahul"), trip) == ["Abhi's plan"]


def test_non_members_get_404(users, trip):
    item = add(users.use("abhi"), trip)
    client = users.use("meera")
    assert client.get(trip["url"]).status_code == 404
    assert client.post(trip["url"], json={"title": "X"}).status_code == 404
    assert client.put(f"{trip['url']}/{item['id']}", json={"title": "X"}).status_code == 404
    assert client.delete(f"{trip['url']}/{item['id']}").status_code == 404
    assert client.patch(f"{trip['url']}/order", json={"item_ids": [item["id"]]}).status_code == 404


def test_plan_item_time_zone(users, trip):
    client = users.use("abhi")
    item = add(client, trip, title="Fort Aguada", details={"timezone": "Asia/Kolkata"})
    assert item["details"]["timezone"] == "Asia/Kolkata"
    assert add(client, trip, type="flight", title="X", details={"timezone": "America/Argentina/Buenos_Aires"})
    assert client.post(trip["url"], json={"title": "Bad", "details": {"timezone": "not a zone; drop"}}).status_code == 422
