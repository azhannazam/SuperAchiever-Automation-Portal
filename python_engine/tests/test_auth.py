"""The upload API is admin-only: token required, admin role required."""
import pytest
from fastapi.testclient import TestClient

import api
import auth


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("AUTH_DISABLED", "")
    auth.clear_cache()
    calls = []

    def fake_lookup(token):
        calls.append(token)
        if token == "boom":
            raise RuntimeError("supabase down")
        return {"admin-token": "admin-id"}.get(token)

    monkeypatch.setattr(auth, "lookup_admin", fake_lookup)
    monkeypatch.setattr(api.history, "list", lambda *a, **k: [])
    with TestClient(api.app) as c:
        c.calls = calls
        yield c
    auth.clear_cache()


def test_health_is_public(client):
    assert client.get("/api/health").status_code == 200


def test_missing_token_is_401(client):
    r = client.get("/api/history")
    assert r.status_code == 401
    assert client.post("/api/process-report-316").status_code == 401


def test_agent_token_is_403(client):
    r = client.get("/api/history", headers={"Authorization": "Bearer agent-token"})
    assert r.status_code == 403


def test_admin_token_allowed_and_cached(client):
    h = {"Authorization": "Bearer admin-token"}
    assert client.get("/api/history", headers=h).status_code == 200
    assert client.get("/api/history", headers=h).status_code == 200
    assert client.calls.count("admin-token") == 1


def test_verification_failure_is_503(client):
    r = client.get("/api/history", headers={"Authorization": "Bearer boom"})
    assert r.status_code == 503


def test_every_api_route_except_health_is_protected():
    open_paths = {"/", "/api/health"}
    for route in api.app.routes:
        path = getattr(route, "path", "")
        if not path.startswith("/api") or path in open_paths:
            continue
        deps = [d.call for d in route.dependant.dependencies]
        assert auth.require_admin in deps, path


def test_cors_rejects_unknown_origin(client):
    r = client.options("/api/history", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "GET"})
    assert "access-control-allow-origin" not in {k.lower() for k in r.headers}


def test_upload_refused_before_body_is_read(client, monkeypatch):
    # The route handler (which reads the form) must never run for a signed-out caller.
    ran = []
    monkeypatch.setattr(api, "save_upload", lambda *a, **k: ran.append(1))
    r = client.post("/api/process-report-316", files={"file": ("r.xlsx", b"x" * 2048)})
    assert r.status_code == 401
    assert ran == []


def test_oversized_upload_refused_up_front(client):
    r = client.post("/api/process-report-316", content=b"",
                    headers={"Authorization": "Bearer admin-token",
                             "Content-Length": str(api.MAX_FILE_SIZE + 5 * 1024 * 1024)})
    assert r.status_code == 413


def test_gate_errors_carry_cors_headers(client):
    r = client.get("/api/history", headers={"Origin": "http://localhost:8080"})
    assert r.status_code == 401
    assert r.headers.get("access-control-allow-origin") == "http://localhost:8080"


def test_api_docs_hidden_by_default(client):
    assert client.get("/docs").status_code == 404
    assert client.get("/openapi.json").status_code == 404
