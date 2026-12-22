"""API + history tests (fake database, no real Supabase)."""
import time

import pytest
from fastapi.testclient import TestClient

import api
import history_store
from excel_bot import ImportFailed
from fake_supabase import FakeSupabase


@pytest.fixture
def client(tmp_path, monkeypatch):
    db = FakeSupabase({"profiles": [{"agent_code": "A1"}], "cases": [
        {"id": "1", "policy_number": "P1", "premium": 100, "status": "Inforce", "submission_date_timestamp": "2026-01-02T00:00:00+00:00"},
        {"id": "2", "policy_number": "P2", "premium": 50, "status": "Postponed", "submission_date_timestamp": "2026-01-03T00:00:00+00:00"},
        {"id": "3", "policy_number": "P3", "premium": 999, "status": "Declined", "submission_date_timestamp": None},
    ], "upload_history": []})
    monkeypatch.setattr(api, "UPLOAD_DIR", tmp_path / "uploads")
    monkeypatch.setattr(api, "LOGS_DIR", tmp_path / "logs")
    (tmp_path / "uploads").mkdir()
    (tmp_path / "logs").mkdir()
    store = history_store.HistoryStore(client=db)
    monkeypatch.setattr(api, "history", store)
    monkeypatch.setattr(api, "require_client", lambda: db)
    monkeypatch.setattr(api, "count_rows", lambda table, **k: len(db.tables.get(table, [])))
    monkeypatch.setattr(api, "fetch_all", lambda table, cols="*", **k: db.tables[table])
    with TestClient(api.app) as c:
        c.db, c.store, c.tmp = db, store, tmp_path
        yield c


def wait_done(c, job_id, timeout=5):
    end = time.time() + timeout
    while time.time() < end:
        s = c.get(f"/api/processing-status/{job_id}").json()
        if s["status"] != "processing":
            return s
        time.sleep(0.05)
    raise AssertionError("job did not finish")


def test_health_stats_total_production(client):
    assert client.get("/api/health").json()["status"] == "healthy"
    stats = client.get("/api/stats").json()
    assert stats["totalCases"] == 3 and stats["lastUpdated"] == "2026-01-03T00:00:00+00:00"
    tp = client.get("/api/total-production").json()
    assert tp == {"total": 150.0, "count": 2, "allCases": 3}   # declined excluded


def test_upload_rejects_bad_type_and_empty(client):
    r = client.post("/api/process-report-316", files={"file": ("x.csv", b"a,b")})
    assert r.status_code == 400
    r = client.post("/api/process-report-316", files={"file": ("x.xlsx", b"")})
    assert r.status_code == 400
    assert list((client.tmp / "uploads").iterdir()) == []


def test_upload_success_flow_and_safe_names(client, monkeypatch):
    seen = {}

    def fake_worker(path, progress):
        seen["path"] = path
        progress(50, "half")
        return {"records": 7, "rows_scanned": 9}

    monkeypatch.setattr(api, "process_report_316", fake_worker)
    r = client.post("/api/process-report-316", files={"file": ("../../evil/..\\CR316 Jan.XLSX", b"PK..data")})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["filename"] == "CR316 Jan.XLSX"
    status = wait_done(client, body["job_id"])
    assert status["status"] == "completed" and status["records"] == 7 and status["details"]["rows_scanned"] == 9
    # saved under a random name inside uploads/, then deleted
    assert seen["path"].startswith(str(client.tmp / "uploads")) and "evil" not in seen["path"]
    assert list((client.tmp / "uploads").iterdir()) == []
    hist = client.get("/api/history").json()
    assert hist[0]["fileName"] == "CR316 Jan.XLSX" and hist[0]["status"] == "success" and hist[0]["records"] == 7


def test_failed_import_is_reported_as_failed(client, monkeypatch):
    def boom(path, progress):
        raise ImportFailed("No agents in the database yet")

    monkeypatch.setattr(api, "import_agent_master", boom)
    r = client.post("/api/import-agent-master", files={"file": ("m.xlsx", b"x")})
    status = wait_done(client, r.json()["job_id"])
    assert status["status"] == "failed" and "No agents" in status["error"]
    assert client.get("/api/history").json()[0]["status"] == "error"


def test_one_import_at_a_time(client, monkeypatch):
    assert api._import_lock.acquire(blocking=False)
    try:
        r = client.post("/api/process-report-316", files={"file": ("a.xlsx", b"x")})
        assert r.status_code == 409
        assert list((client.tmp / "uploads").iterdir()) == []
    finally:
        api._import_lock.release()


def test_unknown_job_and_download_safety(client):
    assert client.get("/api/processing-status/nope").json() == {"status": "not_found"}
    (client.tmp / "logs" / "missing_agent_codes_1.txt").write_text("A1")
    assert client.get("/api/download-latest/missing_agent_codes_1.txt").status_code == 200
    assert client.get("/api/download-latest/..%2F..%2F.env").status_code in (400, 404)
    assert client.get("/api/download-latest/history.json").status_code == 400


def test_history_marks_interrupted_jobs_and_falls_back_to_local_file(tmp_path, monkeypatch):
    db = FakeSupabase({"upload_history": []})
    store = history_store.HistoryStore(client=db)
    store.start("j1", "report_316", "f.xlsx", 1.0)
    store.mark_interrupted()
    assert store.get("j1")["status"] == "error" and "restarted" in store.get("j1")["error"]

    # no upload_history table -> local JSON file (legacy entries still readable)
    monkeypatch.setattr(history_store, "LOCAL_FILE", tmp_path / "history.json")
    (tmp_path / "history.json").write_text('[{"id": "old", "fileName": "legacy.xlsx", "uploadDate": "2026-03-01T00:00:00", "status": "success", "records": 5, "type": "report_316"}]')
    nodb = FakeSupabase()
    nodb.missing_tables = {"upload_history"}
    local = history_store.HistoryStore(client=nodb)
    local.start("j2", "master_import", "m.xlsx", 0.1)
    local.finish("j2", 3, {"x": 1})
    items = local.list()
    assert [i["id"] for i in items] == ["j2", "old"]
    assert items[0]["status"] == "success" and items[1]["fileName"] == "legacy.xlsx"


def test_history_filters_for_last_good_case_upload(client):
    s = client.store
    s.start("a", "report_316", "good.xlsx", 1)
    s.finish("a", 10, {})
    s.start("b", "master_import", "master.xlsx", 1)
    s.finish("b", 5, {})
    s.start("c", "report_316", "bad.xlsx", 1)
    s.fail("c", "broken")
    rows = client.get("/api/history?limit=1&status=success&type=report_316").json()
    assert [r["fileName"] for r in rows] == ["good.xlsx"]
