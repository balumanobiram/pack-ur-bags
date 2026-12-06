from app.auth import COOKIE_NAME


def signup(client, name, email):
    return client.post(
        "/api/auth/signup",
        json={"name": name, "email": email, "password": "correct-horse-battery"},
    )


def test_signup_is_pending(client):
    response = signup(client, "Guest", "guest@example.com")
    assert response.status_code == 201
    assert response.json()["user"]["status"] == "pending"
    assert response.json()["user"]["is_admin"] is False


def test_admin_email_is_auto_approved_admin(client):
    response = signup(client, "Admin", "admin@example.com")
    assert response.status_code == 201
    assert response.json()["user"]["status"] == "approved"
    assert response.json()["user"]["is_admin"] is True


def test_pending_user_is_forbidden_until_admin_approves(client):
    response = signup(client, "Guest", "guest@example.com")
    user_id = response.json()["user"]["id"]
    assert client.get("/api/admin/pending-count").status_code == 403

    admin = client
    admin.cookies.clear()
    signup(admin, "Admin", "admin@example.com")
    assert admin.get("/api/admin/pending-count").json() == {"count": 1}
    assert admin.post(f"/api/admin/users/{user_id}/approve").status_code == 200

    client.cookies.clear()
    login = client.post(
        "/api/auth/login",
        json={"email": "guest@example.com", "password": "correct-horse-battery"},
    )
    assert login.status_code == 200
    assert login.json()["user"]["status"] == "approved"
    assert client.patch("/api/auth/me", json={"name": "Approved guest"}).status_code == 200


def test_non_admin_cannot_use_admin_routes(client):
    signup(client, "Admin", "admin@example.com")
    admin_token = client.cookies.get(COOKIE_NAME)
    client.cookies.clear()
    member = signup(client, "Member", "member@example.com").json()["user"]

    client.cookies.clear()
    client.cookies.set(COOKIE_NAME, admin_token)
    assert client.post(f"/api/admin/users/{member['id']}/approve").status_code == 200

    client.cookies.clear()
    client.post(
        "/api/auth/login",
        json={"email": "member@example.com", "password": "correct-horse-battery"},
    )
    assert client.get("/api/admin/pending-count").status_code == 403


def test_health_does_not_require_database(client):
    assert client.get("/api/health").json() == {"ok": True}
