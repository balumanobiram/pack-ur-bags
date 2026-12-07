"""Step 6 audit: every /api route is protected the way CLAUDE.md says, checked for ALL routes automatically."""
import inspect
import re
import uuid

import pytest
from fastapi.routing import APIRoute

from app.auth import admin_user, approved_user
from app.main import app
from tests.test_trips import Users

PUBLIC = {("POST", "/api/auth/signup"), ("POST", "/api/auth/login"), ("GET", "/api/health")}
# Allowed for any logged-in account, so pending/denied users can see their own status and log out.
SESSION_ONLY = {("GET", "/api/auth/me"), ("POST", "/api/auth/logout")}


def api_routes():
    for route in app.routes:
        if isinstance(route, APIRoute) and route.path.startswith("/api"):
            for method in route.methods:
                yield method, route


def dependency_calls(dependant):
    for dep in dependant.dependencies:
        yield dep.call
        yield from dependency_calls(dep)


def fill(path: str) -> str:
    """Path with every {param} replaced by a random id."""
    return re.sub(r"\{[^}]+\}", lambda _: str(uuid.uuid4()), path)


def test_every_route_requires_an_approved_user_or_admin():
    for method, route in api_routes():
        key = (method, route.path)
        calls = set(dependency_calls(route.dependant))
        if key in PUBLIC or key in SESSION_ONLY:
            continue
        assert approved_user in calls or admin_user in calls, f"{method} {route.path} is not protected"
        if route.path.startswith("/api/admin"):
            assert admin_user in calls, f"{method} {route.path} must require an admin"


def test_every_trip_route_uses_get_trip_for_user():
    for method, route in api_routes():
        if route.path.startswith("/api/trips/{trip_id}"):
            source = inspect.getsource(route.endpoint)
            assert "get_trip_for_user(" in source, f"{method} {route.path} skips get_trip_for_user"


@pytest.mark.parametrize("status_name", ["pending", "denied", "disabled"])
def test_unapproved_accounts_get_403_everywhere(client, status_name):
    people = Users(client)
    people.signup("admin")
    user_id = people.signup("newbie", approve=False)
    if status_name != "pending":
        people.use("admin").post(f"/api/admin/users/{user_id}/{'deny' if status_name == 'denied' else 'disable'}")
    for method, route in api_routes():
        if (method, route.path) in PUBLIC or (method, route.path) in SESSION_ONLY:
            continue
        people.use("newbie")
        response = client.request(method, fill(route.path), json={})
        assert response.status_code == 403, f"{status_name}: {method} {route.path} -> {response.status_code}"


def test_logged_out_requests_get_401(client):
    for method, route in api_routes():
        if (method, route.path) in PUBLIC:
            continue
        client.cookies.clear()
        assert client.request(method, fill(route.path), json={}).status_code == 401, f"{method} {route.path}"


def test_non_admins_get_403_on_admin_routes(client):
    people = Users(client)
    people.signup("admin")
    people.signup("member")
    for method, route in api_routes():
        if route.path.startswith("/api/admin"):
            people.use("member")
            assert client.request(method, fill(route.path), json={}).status_code == 403, f"{method} {route.path}"
