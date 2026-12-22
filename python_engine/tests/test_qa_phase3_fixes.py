"""Regression tests for the Phase 3 QA findings (fake database only)."""
import shutil
from datetime import date

import pytest
from fastapi.testclient import TestClient

import api
import history_store
import import_master
from excel_bot import ImportFailed, map_columns, process_report_316
from fake_supabase import FakeSupabase
from normalize import norm_code, parse_date, parse_entry_month, parse_frequency, parse_number
from status_rules import classify_status
from test_import_pipeline import HEAD, MASTER_HEAD, master_row, profiles, write_xlsx


# 1. A case report uploaded as a master listing must be refused, and a listing missing an
#    optional column must not blank that field for every agent.
def test_master_refuses_case_report(tmp_path):
    db = FakeSupabase({"profiles": profiles("A1")})
    path = write_xlsx(tmp_path / "r.xlsx", [["PROPOSAL NO", "AGENT CODE", "AGENT NAME", "STATUS", "AFYC"],
                                            ["P1", "A1", "Person", "Inforce", 100]])
    with pytest.raises(ImportFailed, match="case report"):
        import_master.import_agent_master(path, client=db)
    assert db.tables["profiles"][0]["status"] == "active"


def test_master_requires_rank_and_status(tmp_path):
    path = write_xlsx(tmp_path / "m.xlsx", [["NAME", "AGENT CODE", "AGENT STATUS"], ["X", "A1", "ACTIVE"]])
    with pytest.raises(ImportFailed, match="RANK"):
        import_master.import_agent_master(path, client=FakeSupabase())


def test_master_missing_optional_column_keeps_existing_values(tmp_path):
    db = FakeSupabase({"profiles": [{"agent_code": "A1", "full_name": "Old", "rank": "AGENT", "status": "active",
                                     "email": "keep@x.com", "leader_name": "Boss"}]})
    path = write_xlsx(tmp_path / "m.xlsx", [["NAME", "AGENT CODE", "RANK", "AGENT STATUS"], ["New Name", "A1", "AGENT", "ACTIVE"]])
    import_master.import_agent_master(path, client=db)
    row = db.tables["profiles"][0]
    assert row["full_name"] == "New Name" and row["email"] == "keep@x.com" and row["leader_name"] == "Boss"


def test_master_mostly_unknown_statuses_is_refused(tmp_path):
    rows = [MASTER_HEAD] + [master_row(i, f"P{i}", f"A{i}", "", "AGENT", "Inforce") for i in range(5)]
    with pytest.raises(ImportFailed, match="not recognised"):
        import_master.import_agent_master(write_xlsx(tmp_path / "m.xlsx", rows), client=FakeSupabase())


def test_master_counts_duplicates_and_invalid_emails(tmp_path):
    rows = [MASTER_HEAD, master_row(1, "One", "A1", "", "AGENT", "ACTIVE", email="bad-email"),
            master_row(2, "One again", "A1", "", "AGENT", "ACTIVE"), master_row(3, "Two", "A2", "", "AGENT", "ACTIVE")]
    r = import_master.import_agent_master(write_xlsx(tmp_path / "m.xlsx", rows), client=FakeSupabase())
    assert (r["rows_in_file"], r["records"], r["duplicate_rows"], r["invalid_emails"]) == (3, 2, 1, 1)


def test_old_removed_status_counts_as_terminated_on_reactivation(tmp_path):
    db = FakeSupabase({"profiles": [{"agent_code": "A1", "full_name": "X", "rank": "AGENT", "status": "removed"}],
                       "agent_transfers": [{"agent_code": "A1", "transferred_to": "AD1"}]})
    rows = [MASTER_HEAD, master_row(1, "X", "A1", "", "AGENT", "ACTIVE")]
    r = import_master.import_agent_master(write_xlsx(tmp_path / "m.xlsx", rows), client=db)
    last = db.tables["agent_transfers"][-1]
    assert r["reactivated_detected"] == 1 and last["transferred_to"] == "A1" and last["transfer_type"] == "reactivated"
    assert "current_transfers" not in db.tables or db.tables["current_transfers"] == []  # view: never written


# 2. Dates with a time part and other common formats.
@pytest.mark.parametrize("raw", ["15/01/2026 10:30", "15/01/2026 10:30:00", "2026-01-15T00:00:00", "15-Jan-26",
                                 "15-01-26", "Jan 15, 2026", "15/01/26", "2026-01-15T00:00:00.000Z", "15/01/2026 9:05 AM"])
def test_dates_with_time_and_short_years(raw):
    assert parse_date(raw) == date(2026, 1, 15)


def test_unreadable_dates_are_reported(tmp_path):
    db = FakeSupabase({"profiles": profiles("A1")})
    path = write_xlsx(tmp_path / "r.xlsx", [HEAD, ["n", "", "A1", "P1", 1, "Inforce", "someday", "", "", "", ""]])
    r = process_report_316(path, client=db)
    assert r["unreadable_submission_dates"] == 1 and r["unreadable_date_sample"] == ["someday"]


# 3. Mapping: the most specific alias wins wherever the columns are; premium/policy/inforce aliases.
@pytest.mark.parametrize("headers,target,expected", [
    (["PROPOSAL NO", "AGENT", "AGENT CODE"], "AGENT_CODE", "AGENT CODE"),
    (["PROPOSAL NO", "AGENT CODE", "MONTH", "ENTRY MONTH"], "ENTRY_MONTH", "ENTRY MONTH"),
    (["PROPOSAL NO", "AGENT CODE", "STATUS", "PROPOSAL STATUS"], "PROPOSAL_STATUS", "PROPOSAL STATUS"),
    (["PROPOSAL NO", "AGENT CODE", "EFFECTIVE DATE", "RISK COMMENCEMENT DATE"], "RISK_COMMENCEMENT_DATE", "RISK COMMENCEMENT DATE"),
    (["POLICY NO", "AGENT CODE"], "PROPOSALNO", "POLICY NO"),
    (["PROPOSAL NO", "AGENT CODE", "PREMIUM"], "AFYC", "PREMIUM"),
    (["PROPOSAL NO", "AGENT CODE", "PREMIUM", "AFYC"], "AFYC", "AFYC"),
    (["PROPOSAL NO", "AGENT CODE", "INFORCE DATE"], "RISK_COMMENCEMENT_DATE", "INFORCE DATE"),
])
def test_mapping_priority(headers, target, expected):
    assert map_columns(headers)[target] == expected


# 4. A parameters block above the table is not taken as the header.
def test_parameter_rows_above_header(tmp_path):
    db = FakeSupabase({"profiles": profiles("A1")})
    path = write_xlsx(tmp_path / "r.xlsx", [["Agent Code:", "ALL", "Proposal No:", "ALL"], [], HEAD,
                                            ["n", "", "A1", "P1", 5, "Inforce", "05/01/2026", "", "", "", ""]])
    r = process_report_316(path, client=db)
    assert r["header_row"] == 3 and r["records"] == 1


# 5/6. History: final status survives a DB blip; transient errors don't pin the local file.
def test_finish_retries_then_keeps_status_in_memory(monkeypatch):
    monkeypatch.setattr(history_store.time, "sleep", lambda s: None)
    db = FakeSupabase({"upload_history": []})
    store = history_store.HistoryStore(client=db)
    store.start("j", "report_316", "f.xlsx", 1)
    monkeypatch.setattr(store, "_update", lambda job_id, changes: False)
    store.finish("j", 7, {})
    assert store.get("j")["status"] == "success" and store.get("j")["records"] == 7


def test_transient_error_does_not_switch_to_local_file(tmp_path, monkeypatch):
    monkeypatch.setattr(history_store, "LOCAL_FILE", tmp_path / "h.json")
    db = FakeSupabase({"upload_history": []})
    real_table = db.table
    calls = {"n": 0}

    def flaky(name):
        calls["n"] += 1
        if calls["n"] == 1:
            raise ConnectionError("timed out")
        return real_table(name)

    monkeypatch.setattr(db, "table", flaky)
    store = history_store.HistoryStore(client=db)
    store.mark_interrupted()  # first call fails with a network error
    store.start("j", "report_316", "f.xlsx", 1)
    assert len(db.tables["upload_history"]) == 1 and not (tmp_path / "h.json").exists()


def test_local_history_ignores_junk_entries(tmp_path, monkeypatch):
    monkeypatch.setattr(history_store, "LOCAL_FILE", tmp_path / "h.json")
    (tmp_path / "h.json").write_text('[{"id":"a","status":"success","uploadDate":"2026-01-01"}, "junk", null]')
    db = FakeSupabase()
    db.missing_tables = {"upload_history"}
    assert [r["id"] for r in history_store.HistoryStore(client=db).list()] == ["a"]


def test_status_endpoint_reports_orphaned_processing_job_as_failed(monkeypatch):
    db = FakeSupabase({"upload_history": []})
    store = history_store.HistoryStore(client=db)
    store.start("old", "report_316", "f.xlsx", 1)  # never finished, not running
    monkeypatch.setattr(api, "history", store)
    with TestClient(api.app) as c:
        assert c.get("/api/processing-status/old").json()["status"] == "failed"


# 7. The import lock is released even if deleting the upload fails.
def test_lock_released_when_unlink_fails(tmp_path, monkeypatch):
    db = FakeSupabase({"upload_history": []})
    monkeypatch.setattr(api, "history", history_store.HistoryStore(client=db))

    class StuckPath(type(tmp_path)):
        def unlink(self, missing_ok=False):
            raise PermissionError("file in use")

    assert api._import_lock.acquire(blocking=False)
    api.run_job("j", StuckPath(tmp_path / "x.xlsx"), lambda p, progress: {"records": 1})
    assert api._import_lock.acquire(blocking=False)
    api._import_lock.release()


# 8. records = distinct proposals saved, even when a duplicate lands in another batch.
def test_records_counts_distinct_proposals(tmp_path):
    db = FakeSupabase({"profiles": profiles("A1")})
    rows = [HEAD] + [["n", "", "A1", f"P{i}", 1, "Inforce", "05/01/2026", "", "", "", ""] for i in range(5)]
    rows.append(["n", "", "A1", "P0", 2, "Inforce", "05/01/2026", "", "", "", ""])
    r = process_report_316(write_xlsx(tmp_path / "r.xlsx", rows), client=db, batch_size=2)
    assert r["records"] == 5 == r["unique_proposals"] and len(db.tables["cases"]) == 5


# 9. Transferred agents are credited even when the submission date is missing.
def test_transfer_without_submission_date(tmp_path):
    db = FakeSupabase({"profiles": profiles("T1", "BOSS"), "agent_transfers": [{"agent_code": "T1"}]})
    db.credit_map = {"T1": "BOSS"}
    path = write_xlsx(tmp_path / "r.xlsx", [HEAD, ["n", "", "T1", "P1", 1, "Inforce", "", "", "", "", ""]])
    process_report_316(path, client=db)
    assert db.tables["cases"][0]["credited_agent_id"] == "BOSS"


# 10/11. Entry month, frequency, numbers, placeholder codes.
def test_entry_month_frequency_numbers_codes():
    assert parse_entry_month(202601) == "2026-01-01"
    assert parse_entry_month(3, date(2026, 5, 1)) == "2026-03-01"
    assert parse_entry_month("Ogos 2026") == "2026-08-01" and parse_entry_month("Mac", date(2026, 1, 1)) == "2026-03-01"
    assert [parse_frequency(x) for x in ("Q", "M", "A", "H")] == ["Quarterly", "Monthly", "Yearly", "Half-Yearly"]
    assert parse_number("1,234.50-") == -1234.5 and parse_number("RM (200.00)") == -200
    assert parse_number("1e5") == 100000 and parse_number("1E+05") == 100000
    assert norm_code("-") is None and norm_code("N/A") is None


# 14. File renamed to the wrong extension still opens; status parity edge cases.
def test_xlsx_renamed_to_xls_still_opens(tmp_path):
    db = FakeSupabase({"profiles": profiles("A1")})
    src = write_xlsx(tmp_path / "r.xlsx", [HEAD, ["n", "", "A1", "P1", 1, "Inforce", "05/01/2026", "", "", "", ""]])
    renamed = tmp_path / "r.xls"
    shutil.copy(src, renamed)
    assert process_report_316(str(renamed), client=db)["records"] == 1


def test_status_parity_edge_cases():
    assert classify_status("\ufeff") == "pending"      # JS trims BOM
    assert classify_status("ntué") == "declined"        # JS \b is ASCII-only, so "ntu" + "é" is a word end


# Re-verification round
def test_status_poll_does_not_report_a_job_that_just_finished_as_failed(monkeypatch):
    db = FakeSupabase({"upload_history": []})
    store = history_store.HistoryStore(client=db)
    store.start("j", "report_316", "f.xlsx", 1)
    monkeypatch.setattr(api, "history", store)
    monkeypatch.setattr(api, "_current_job", "j")
    real_get = store.get
    calls = {"n": 0}

    def slow_get(job_id):
        entry = real_get(job_id)
        calls["n"] += 1
        if calls["n"] == 1:  # job finishes while the first read is in flight
            store.finish("j", 3, {})
            api._current_job = None
        return entry

    monkeypatch.setattr(store, "get", slow_get)
    # (called directly: the TestClient startup would mark the job interrupted first)
    assert api.get_processing_status("j")["status"] in ("processing", "completed")  # never "failed"
    assert api.get_processing_status("j")["status"] == "completed"


def test_history_list_shows_final_status_kept_in_memory(monkeypatch):
    monkeypatch.setattr(history_store.time, "sleep", lambda s: None)
    db = FakeSupabase({"upload_history": []})
    store = history_store.HistoryStore(client=db)
    store.start("j", "report_316", "f.xlsx", 1)
    monkeypatch.setattr(store, "_update", lambda job_id, changes: False)
    store.fail("j", "boom")
    assert store.list()[0]["status"] == "error"


@pytest.mark.parametrize("raw,expected", [("50 - 60", 50), ("2026-01-15", 2026), ("RM- 50", -50), ("-RM 50", -50)])
def test_negative_sign_only_when_attached(raw, expected):
    assert parse_number(raw) == expected


def test_zero_codes_and_timezone_dates():
    assert norm_code(0) is None and norm_code(0.0) is None
    assert parse_date("2026-01-15T16:30:00Z") == date(2026, 1, 16)  # 00:30 on 16 Jan in Malaysia


def test_worker_without_result_is_a_failure(monkeypatch, tmp_path):
    db = FakeSupabase({"upload_history": []})
    store = history_store.HistoryStore(client=db)
    monkeypatch.setattr(api, "history", store)
    store.start("j", "report_316", "f.xlsx", 1)
    assert api._import_lock.acquire(blocking=False)
    api.run_job("j", tmp_path / "x.xlsx", lambda p, progress: None)
    assert store.get("j")["status"] == "error"
