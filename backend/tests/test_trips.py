import pytest

from app.auth import COOKIE_NAME

PASSWORD = "correct-horse-battery"


class Users:
    """Signs people up and switches the test client between their sessions."""

    def __init__(self, client):
        self.client = client
        self.tokens: dict[str, str] = {}
        self.ids: dict[str, str] = {}

    def signup(self, name: str, approve: bool = True) -> str:
        email = "admin@example.com" if name == "admin" else f"{name}@example.com"
        self.client.cookies.clear()
        response = self.client.post("/api/auth/signup", json={"name": name, "email": email, "password": PASSWORD})
        assert response.status_code == 201
        self.tokens[name] = self.client.cookies.get(COOKIE_NAME)
        self.ids[name] = response.json()["user"]["id"]
        if approve and name != "admin":
            self.use("admin")
            assert self.client.post(f"/api/admin/users/{self.ids[name]}/approve").status_code == 200
        return self.ids[name]

    def use(self, name: str):
        self.client.cookies.clear()
        self.client.cookies.set(COOKIE_NAME, self.tokens[name])
        return self.client


@pytest.fixture
def users(client):
    people = Users(client)
    people.signup("admin")
    people.signup("asha")
    people.signup("ravi")
    people.signup("meera")
    return people


def create_trip(client, **overrides):
    body = {"name": "Goa", "destination": "Goa", "start_date": "2027-01-10", "end_date": "2027-01-14"} | overrides
    response = client.post("/api/trips", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def trip_routes(trip_id: str, member_id: str) -> list[tuple[str, str, dict | None]]:
    """Every /api/trips/{id}/... route, with a valid body."""
    return [
        ("GET", f"/api/trips/{trip_id}", None),
        ("PATCH", f"/api/trips/{trip_id}", {"name": "Mine"}),
        ("DELETE", f"/api/trips/{trip_id}", None),
        ("POST", f"/api/trips/{trip_id}/archive", None),
        ("GET", f"/api/trips/{trip_id}/members", None),
        ("POST", f"/api/trips/{trip_id}/members", {"guest_name": "Zed"}),
        ("PATCH", f"/api/trips/{trip_id}/members/{member_id}", {"name": "Zed"}),
    ]


def call(client, method, url, body):
    return client.request(method, url, json=body)


def test_create_with_members_and_guests(users):
    trip = create_trip(
        users.use("asha"),
        budget=5_000_000,
        member_user_ids=[users.ids["ravi"], users.ids["asha"], users.ids["ravi"]],
        guest_names=["Kiran"],
    )
    assert (trip["base_currency"], trip["budget"], trip["can_manage"]) == ("INR", 5_000_000, True)
    assert [(m["name"], m["is_guest"], m["active"]) for m in trip["members"]] == [
        ("asha", False, True),
        ("ravi", False, True),
        ("Kiran", True, True),
    ]
    colors = [m["color"] for m in trip["members"]]
    assert len(set(colors)) == 3 and all(c.startswith("#") for c in colors)


def test_cannot_create_with_pending_user(users):
    pending = users.signup("newbie", approve=False)
    response = users.use("asha").post("/api/trips", json={"name": "X", "member_user_ids": [pending]})
    assert response.status_code == 400


def test_non_members_get_404_on_every_trip_route(users):
    trip = create_trip(users.use("asha"))
    member_id = trip["members"][0]["id"]
    client = users.use("ravi")
    assert client.get("/api/trips").json() == []
    for method, url, body in trip_routes(trip["id"], member_id):
        assert call(client, method, url, body).status_code == 404, (method, url)


def test_pending_users_get_403(users):
    trip = create_trip(users.use("asha"))
    users.signup("newbie", approve=False)
    client = users.use("newbie")
    assert client.get("/api/trips").status_code == 403
    assert client.post("/api/trips", json={"name": "X"}).status_code == 403
    assert client.get("/api/users/approved").status_code == 403
    for method, url, body in trip_routes(trip["id"], trip["members"][0]["id"]):
        assert call(client, method, url, body).status_code == 403, (method, url)


def test_members_can_view_but_not_manage(users):
    trip = create_trip(users.use("asha"), member_user_ids=[users.ids["ravi"]])
    asha_member = trip["members"][0]
    client = users.use("ravi")
    assert client.get(f"/api/trips/{trip['id']}").json()["can_manage"] is False
    assert [t["id"] for t in client.get("/api/trips").json()] == [trip["id"]]
    assert len(client.get(f"/api/trips/{trip['id']}/members").json()) == 2
    for method, url, body in trip_routes(trip["id"], asha_member["id"])[1:4] + trip_routes(trip["id"], asha_member["id"])[5:]:
        assert call(client, method, url, body).status_code == 403, (method, url)


def test_admin_sees_any_trip_and_all_list(users):
    trip = create_trip(users.use("asha"))
    admin = users.use("admin")
    assert admin.get(f"/api/trips/{trip['id']}").json()["can_manage"] is True
    assert admin.get("/api/trips").json() == []
    assert [t["id"] for t in admin.get("/api/trips?all=true").json()] == [trip["id"]]
    # ?all=true does nothing for non-admins
    assert users.use("ravi").get("/api/trips?all=true").json() == []


def test_trips_listed_newest_first(users):
    client = users.use("asha")
    first = create_trip(client, name="First")
    second = create_trip(client, name="Second")
    assert [t["id"] for t in client.get("/api/trips").json()] == [second["id"], first["id"]]


def test_deactivating_member_removes_access_and_reactivating_restores_it(users):
    trip = create_trip(users.use("asha"), member_user_ids=[users.ids["ravi"]])
    asha_member, ravi_member = trip["members"]
    client = users.use("asha")
    member_url = f"/api/trips/{trip['id']}/members"

    assert client.patch(f"{member_url}/{asha_member['id']}", json={"active": False}).status_code == 400
    response = client.patch(f"{member_url}/{ravi_member['id']}", json={"active": False})
    assert response.status_code == 200 and response.json()["active"] is False
    assert users.use("ravi").get(f"/api/trips/{trip['id']}").status_code == 404
    assert users.use("ravi").get("/api/trips").json() == []

    # Adding the same user again brings back the same member (history kept).
    again = users.use("asha").post(member_url, json={"user_id": users.ids["ravi"]})
    assert again.status_code == 201 and again.json()["id"] == ravi_member["id"]
    assert users.use("ravi").get(f"/api/trips/{trip['id']}").status_code == 200


def test_guests_rename_upi_and_duplicates(users):
    client = users.use("asha")
    trip = create_trip(client)
    url = f"/api/trips/{trip['id']}/members"
    guest = client.post(url, json={"guest_name": "  Kiran "})
    assert guest.status_code == 201
    guest = guest.json()
    assert (guest["name"], guest["is_guest"], guest["user_id"]) == ("Kiran", True, None)

    assert client.post(url, json={"guest_name": "kiran"}).status_code == 409
    assert client.post(url, json={"user_id": users.ids["asha"]}).status_code == 409
    assert client.post(url, json={}).status_code == 422
    assert client.post(url, json={"guest_name": "A", "user_id": users.ids["ravi"]}).status_code == 422

    assert client.patch(f"{url}/{guest['id']}", json={"name": "asha"}).status_code == 409
    assert client.patch(f"{url}/{guest['id']}", json={"upi_id": "not a upi"}).status_code == 422
    renamed = client.patch(f"{url}/{guest['id']}", json={"name": "Kiran K", "upi_id": "kiran@okaxis"})
    assert renamed.status_code == 200
    assert (renamed.json()["name"], renamed.json()["upi_id"]) == ("Kiran K", "kiran@okaxis")


def test_creator_links_guest_to_user(users):
    client = users.use("asha")
    trip = create_trip(client, guest_names=["Meera G"])
    guest = trip["members"][-1]
    url = f"/api/trips/{trip['id']}/members/{guest['id']}"

    assert client.patch(url, json={"user_id": users.ids["asha"]}).status_code == 409
    linked = client.patch(url, json={"user_id": users.ids["meera"]})
    assert linked.status_code == 200
    assert (linked.json()["id"], linked.json()["is_guest"]) == (guest["id"], False)
    assert users.use("meera").get(f"/api/trips/{trip['id']}").status_code == 200
    # Already linked: cannot be linked again.
    assert users.use("asha").patch(url, json={"user_id": users.ids["ravi"]}).status_code == 400


def test_update_archive_and_delete(users):
    client = users.use("asha")
    trip = create_trip(client, guest_names=["Kiran"])
    url = f"/api/trips/{trip['id']}"

    assert client.patch(url, json={"end_date": "2027-01-01"}).status_code == 422
    assert client.patch(url, json={"base_currency": "eur!"}).status_code == 422
    assert client.patch(url, json={"name": None}).status_code == 422
    updated = client.patch(url, json={"base_currency": "eur", "budget": None})
    assert updated.status_code == 200
    assert updated.json()["base_currency"] == "EUR"

    archived = client.post(f"{url}/archive")
    assert archived.status_code == 200 and archived.json()["archived"] is True
    assert client.post(f"{url}/archive", json={"archived": False}).json()["archived"] is False

    assert client.delete(url).status_code == 204
    assert client.get(url).status_code == 404
    assert client.get("/api/trips").json() == []


def test_member_picker_lists_approved_users_with_id_and_name(users):
    users.signup("newbie", approve=False)
    listed = users.use("ravi").get("/api/users/approved").json()
    assert [u["name"] for u in listed] == ["admin", "asha", "meera", "ravi"]
    assert set(listed[0]) == {"id", "name"}
