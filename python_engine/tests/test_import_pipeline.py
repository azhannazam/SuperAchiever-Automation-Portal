"""Tests for the Report 316 + Master Listing import pipeline (no real database)."""
from datetime import date, datetime

import pytest
from openpyxl import Workbook

import excel_bot
import import_master
from excel_bot import ImportFailed, map_columns, process_report_316
from fake_supabase import FakeSupabase
from normalize import norm_code, parse_date, parse_entry_month, parse_frequency, parse_number
from status_rules import classify_status, is_afyc_eligible


# --------------------------------------------------------------------------- helpers

def write_xlsx(path, rows, title_rows=0, sheet="Sheet1", extra_sheets=None):
    wb = Workbook()
    ws = wb.active
    ws.title = sheet
    for i in range(title_rows):
        ws.append([f"CR316 BY ADM & REGION - title line {i + 1}"])
    for r in rows:
        ws.append(r)
    for name, srows in (extra_sheets or {}).items():
        s = wb.create_sheet(name, 0)
        for r in srows:
            s.append(r)
    wb.save(path)
    return str(path)


def profiles(*codes, **extra):
    return [{"agent_code": c, "full_name": f"Person {c}", "rank": "AGENT", "status": "active", **extra} for c in codes]


HEAD = ["AGENT NAME", "AGENT STATUS", "AGENT CODE", "PROPOSAL NO", "AFYC", "PROPOSAL STATUS",
        "ENTRY DATE", "RISK COMMENCEMENT DATE", "PRODUCT NAME", "PAYMENT FREQUENCY", "ENTRY MONTH"]


# --------------------------------------------------------------------------- normalisation

@pytest.mark.parametrize("raw,expected", [
    (12345.0, "12345"), ("12345.0", "12345"), (" 4et123 ", "4ET123"), ("4ET 123", "4ET123"),
    (None, None), ("nan", None), ("", None), (987, "987"),
])
def test_norm_code(raw, expected):
    assert norm_code(raw) == expected


@pytest.mark.parametrize("raw,expected", [
    (datetime(2026, 1, 5, 17, 30), date(2026, 1, 5)),  # time dropped: calendar date only
    (date(2026, 1, 5), date(2026, 1, 5)),
    (46027, date(2026, 1, 5)),            # Excel serial (45658 = 1 Jan 2025)
    ("46027", date(2026, 1, 5)),
    ("05/01/2026", date(2026, 1, 5)),     # day-first
    ("05-01-2026", date(2026, 1, 5)),
    ("2026-01-05", date(2026, 1, 5)),
    ("2026-01-05 00:00:00", date(2026, 1, 5)),
    ("05-Jan-2026", date(2026, 1, 5)),
    ("31/02/2026", None), ("rubbish", None), (None, None), ("01/01/1990", None),
])
def test_parse_date(raw, expected):
    assert parse_date(raw) == expected


def test_entry_month_and_numbers_and_frequency():
    assert parse_entry_month("Jan", date(2026, 3, 1)) == "2026-01-01"
    assert parse_entry_month("FEBRUARY 2025") == "2025-02-01"
    assert parse_entry_month("2026-03") == "2026-03-01"
    assert parse_entry_month(datetime(2026, 4, 9)) == "2026-04-01"
    assert parse_number("RM 1,234.50") == 1234.5
    assert parse_number("(1,000)") == -1000
    assert parse_number("abc") == 0.0
    assert parse_number(float("nan")) == 0.0
    # numeric frequency codes keep the original importer's mapping
    assert [parse_frequency(v) for v in (0, 1, 2, 12, "4")] == ["Monthly", "Quarterly", "Yearly", "Monthly", "Quarterly"]
    assert parse_frequency("half yearly") == "Half-Yearly"


@pytest.mark.parametrize("status,cat", [
    ("Inforce", "approved"), ("Pending for UnderWriting", "pending"), ("Pending for Counter Offer", "pending"),
    ("Declined", "declined"), ("Postponed", "pending"), ("Pending Cancellation", "declined"),
    ("Not Inforce", "other"), ("Lapsed", "other"), ("", "pending"), ("weird", "other"),
])
def test_status_rules_match_frontend(status, cat):
    assert classify_status(status) == cat
    assert is_afyc_eligible(status) == (cat in ("approved", "pending"))


# --------------------------------------------------------------------------- column mapping

def test_mapping_prefers_exact_and_never_confuses_name_status_columns():
    m = map_columns(HEAD)
    assert m["AGENT_CODE"] == "AGENT CODE"           # not "AGENT NAME"
    assert m["PROPOSAL_STATUS"] == "PROPOSAL STATUS"  # not "AGENT STATUS"
    assert m["AGENT_NAME"] == "AGENT NAME"
    assert m["ENTRY_MONTH"] == "ENTRY MONTH"


def test_mapping_underscore_headers_and_afyc_exact_wins():
    m = map_columns(["AFYC Regular Top Up", "PROPOSALNO", "AGENT_CODE", "AFYC", "STATUS"])
    assert m["AFYC"] == "AFYC" and m["PROPOSALNO"] == "PROPOSALNO" and m["AGENT_CODE"] == "AGENT_CODE"


# --------------------------------------------------------------------------- Report 316

def test_report316_end_to_end(tmp_path):
    db = FakeSupabase({"profiles": profiles("4ET100", "4ET200"),
                       "cases": [{"policy_number": "P9", "agent_id": "4ET100", "created_at": "2025-12-01T00:00:00+00:00",
                                  "status": "Pending", "premium": 1}]})
    rows = [HEAD,
            ["Ali", "ACTIVE", "4ET100", "P1", 1000, "Inforce", "05/01/2026", "10/01/2026", "Plan A", "Monthly", "Jan"],
            ["Ali", "ACTIVE", "4et100", 2.0, "RM 2,000.50", "Postponed", datetime(2026, 1, 6), None, None, 12, "Jan"],
            ["Bob", "ACTIVE", 4.0, "P3", 50, "Declined", "07/01/2026", None, "Plan B", None, None],    # unknown agent "4"
            ["Ali", "ACTIVE", "4ET100", "P1", 1500, "Inforce", "05/01/2026", "10/01/2026", "Plan A", "Monthly", "Jan"],  # dup -> last wins
            ["Ali", "ACTIVE", "4ET100", "P9", 300, "Inforce", "01/12/2025", None, None, None, None],  # existing row update
            [None, None, None, None, None, None, None, None, None, None, None],                      # blank line
            ["Cat", "ACTIVE", None, "P4", 10, "Inforce", None, None, None, None, None]]              # no agent
    path = write_xlsx(tmp_path / "r.xlsx", rows, title_rows=2)
    result = process_report_316(path, client=db, batch_size=500)

    cases = {c["policy_number"]: c for c in db.tables["cases"]}
    assert result["rows_scanned"] == 6
    assert result["matched_rows"] == 4 and result["duplicate_rows"] == 1
    assert result["unique_proposals"] == 3 and result["records"] == 3
    assert result["skipped_unknown_agent"] == 1 and result["unknown_agent_sample"] == ["4"]
    assert result["skipped_no_agent"] == 1
    assert result["header_row"] == 3 and result["column_mapping"]["AGENT_CODE"] == "AGENT CODE"
    p1 = cases["P1"]
    assert p1["premium"] == 1500 and p1["agent_id"] == "4ET100" and p1["credited_agent_id"] == "4ET100"
    assert p1["submission_date_timestamp"] == "2026-01-05T00:00:00+00:00"
    assert p1["enforce_date"] == "2026-01-10T00:00:00+00:00"
    assert p1["entry_month"] == "2026-01-01" and p1["payment_frequency"] == "Monthly"
    assert cases["2"]["premium"] == 2000.5 and cases["2"]["status"] == "Postponed"
    assert cases["2"]["agent_id"] == "4ET100"   # lower-case code matched to stored code
    # created_at is never overwritten on update
    assert cases["P9"]["created_at"] == "2025-12-01T00:00:00+00:00" and cases["P9"]["premium"] == 300
    # new rows get the database default (the import never sends created_at)
    assert cases["P1"]["created_at"] == "2026-01-01T00:00:00+00:00"


def test_report316_batches_never_fail_on_duplicates_or_key_mismatch(tmp_path):
    db = FakeSupabase({"profiles": profiles("A1")})
    rows = [HEAD] + [["N", "ACTIVE", "A1", f"P{i % 7}", i, "Inforce", "05/01/2026" if i % 2 else None, None, None, None, None]
                     for i in range(50)]
    result = process_report_316(write_xlsx(tmp_path / "d.xlsx", rows), client=db, batch_size=5)
    assert result["failed_rows"] == 0
    assert result["records"] >= 7 and len(db.tables["cases"]) == 7
    assert {c["policy_number"]: c["premium"] for c in db.tables["cases"]}["P0"] == 49  # last occurrence wins


def test_report316_bad_row_does_not_sink_batch(tmp_path):
    db = FakeSupabase({"profiles": profiles("A1")})
    db.reject_values = {"P-BAD"}
    rows = [HEAD] + [["N", "ACTIVE", "A1", p, 1, "Inforce", None, None, None, None, None] for p in ("P1", "P-BAD", "P3")]
    result = process_report_316(write_xlsx(tmp_path / "b.xlsx", rows), client=db)
    assert result["records"] == 2 and result["failed_rows"] == 1
    assert sorted(c["policy_number"] for c in db.tables["cases"]) == ["P1", "P3"]


def test_report316_pages_past_1000_profiles(tmp_path):
    db = FakeSupabase({"profiles": profiles(*[f"A{i:04d}" for i in range(2500)])})
    rows = [HEAD, ["N", "ACTIVE", "A2499", "P1", 5, "Inforce", None, None, None, None, None]]
    result = process_report_316(write_xlsx(tmp_path / "p.xlsx", rows), client=db)
    assert result["records"] == 1 and result["skipped_unknown_agent"] == 0


def test_report316_transfers_only_query_transferred_agents(tmp_path):
    db = FakeSupabase({"profiles": profiles("A1", "A2", "AD1"),
                       "agent_transfers": [{"agent_code": "A2", "transferred_to": "AD1"}]})
    db.credit_map = {"A2": "AD1"}
    rows = [HEAD] + [["N", "ACTIVE", a, f"P{i}", 1, "Inforce", "05/01/2026", None, None, None, None]
                     for i, a in enumerate(["A1", "A2", "A2", "A1"])]
    process_report_316(write_xlsx(tmp_path / "t.xlsx", rows), client=db)
    cases = {c["policy_number"]: c for c in db.tables["cases"]}
    assert cases["P1"]["credited_agent_id"] == "AD1" and cases["P1"]["original_agent_id"] == "A2"
    assert cases["P0"]["credited_agent_id"] == "A1" and cases["P0"]["original_agent_id"] is None
    assert len(db.rpc_calls) == 1  # cached per (agent, date); A1 never queried


def test_report316_picks_the_sheet_that_has_the_data(tmp_path):
    db = FakeSupabase({"profiles": profiles("A1")})
    rows = [HEAD, ["N", "ACTIVE", "A1", "P1", 1, "Inforce", None, None, None, None, None]]
    path = write_xlsx(tmp_path / "s.xlsx", rows, extra_sheets={"Summary": [["Region", "Total"], ["North", 5]]})
    assert process_report_316(path, client=db)["sheet"] == "Sheet1"


def test_report316_clear_failures(tmp_path):
    db = FakeSupabase({"profiles": profiles("A1")})
    with pytest.raises(ImportFailed, match="header row"):
        process_report_316(write_xlsx(tmp_path / "x.xlsx", [["foo", "bar"], [1, 2]]), client=db)
    with pytest.raises(ImportFailed, match="no data rows"):
        process_report_316(write_xlsx(tmp_path / "e.xlsx", [HEAD]), client=db)
    with pytest.raises(ImportFailed, match="None of the 1 rows"):
        process_report_316(write_xlsx(tmp_path / "u.xlsx", [HEAD, ["N", "", "ZZZ", "P1", 1, "Inforce", None, None, None, None, None]]), client=db)
    with pytest.raises(ImportFailed, match="Master Listing first"):
        process_report_316(write_xlsx(tmp_path / "m.xlsx", [HEAD, ["N", "", "A1", "P1", 1, "x", None, None, None, None, None]]), client=FakeSupabase())
    bad = tmp_path / "f.xlsx"
    bad.write_bytes(b"not an excel file")
    with pytest.raises(ImportFailed, match="Could not open the file as Excel"):
        process_report_316(str(bad), client=db)
    renamed = tmp_path / "g.csv"
    renamed.write_text("a,b")
    with pytest.raises(ImportFailed, match="Unsupported file type"):
        process_report_316(str(renamed), client=db)


# --------------------------------------------------------------------------- Master listing

MASTER_HEAD = ["NO", "NAME", "AGENT CODE", "LEADER", "EFFECTIVE", "RANK", "AGENT STATUS", "INTRODUCER",
               "INTRODUCER RANK", "Phone No", "Email", "District", "State"]


def master_row(no, name, code, leader, rank, status, introducer="", email=None):
    return [no, name, code, leader, datetime(2024, 1, 1), rank, status, introducer, "AGENT", "012", email, "D", "S"]


def test_master_mapping_is_exact():
    m = import_master.map_master_columns(MASTER_HEAD)
    assert m["rank"] == "RANK" and m["agent_status"] == "AGENT STATUS" and m["full_name"] == "NAME"
    assert m["introducer_name"] == "INTRODUCER" and m["leader_name"] == "LEADER" and m["join_date"] == "EFFECTIVE"


def test_master_import_profiles_and_termination_transfer_by_leader_name(tmp_path):
    existing = [
        {"agent_code": "GAD1", "full_name": "Big Boss", "rank": "GROUP AGENCY DIRECTOR ", "status": "active"},
        {"agent_code": "AD1", "full_name": "Ad One", "rank": "AGENCY DIRECTOR ", "status": "active", "leader_name": "Big Boss"},
        {"agent_code": "AGM1", "full_name": "Agm One", "rank": "AGENCY GROWTH MANAGER", "status": "active", "leader_name": "Ad One"},
        {"agent_code": "AG1", "full_name": "Agent One", "rank": "AGENT", "status": "active", "leader_name": "Agm One"},
        {"agent_code": "AG2", "full_name": "Agent Two", "rank": "AGENT", "status": "terminated", "leader_name": "Ad One"},
    ]
    db = FakeSupabase({"profiles": existing, "agent_transfers": [{"agent_code": "AG2", "transferred_to": "AD1"}]})
    rows = [MASTER_HEAD,
            master_row(1, "Big Boss", "GAD1", "", "GROUP AGENCY DIRECTOR ", "ACTIVE", email="BOSS@X.COM"),
            master_row(2, "Ad One", "AD1", "big  boss", "AGENCY DIRECTOR ", "ACTIVE"),
            master_row(3, "Agm One", "AGM1", "AD ONE", "AGENCY GROWTH MANAGER", "ACTIVE"),
            master_row(4, "Agent One", "AG1", "Agm One", "AGENT", "TERMINATED"),        # terminated now
            master_row(5, "Agent Two", "AG2", "Ad One", "AGENT", "ACTIVE"),             # reactivated
            master_row(6, "New Person", 123.0, "Ad One", "AGENT", "ACTIVE", email="not-an-email")]
    path = write_xlsx(tmp_path / "master.xlsx", rows, title_rows=2)
    result = import_master.import_agent_master(path, client=db)

    profs = {p["agent_code"]: p for p in db.tables["profiles"]}
    assert result["records"] == 6 and result["new_agents"] == 1 and result["header_row"] == 3
    assert profs["GAD1"]["email"] == "boss@x.com" and profs["GAD1"]["rank"] == "GROUP AGENCY DIRECTOR"
    assert profs["123"]["email"] is None and profs["AG1"]["status"] == "terminated"
    assert profs["AG1"]["join_date"] == "2024-01-01"
    # AG1's leader is an AGM, so credit walks up (by NAME) to the AD, not straight to the GAD
    assert result["terminated_detected"] == 1 and result["transfers_created"] == 1
    by_agent = {t["agent_code"]: t for t in db.tables["agent_transfers"]}
    t = by_agent["AG1"]
    assert (t["agent_code"], t["transferred_to"], t["transfer_type"]) == ("AG1", "AD1", "agent_to_ad")
    # reactivated agent: a transfer back to themself ends the earlier one
    assert result["reactivated_detected"] == 1
    assert (by_agent["AG2"]["transferred_to"], by_agent["AG2"]["transfer_type"]) == ("AG2", "reactivated")


def test_master_find_upline_fallbacks():
    people = [
        {"agent_code": "GAD1", "full_name": "Boss", "rank": "GROUP AGENCY DIRECTOR", "status": "active"},
        {"agent_code": "AD1", "full_name": "Ad", "rank": "AGENCY DIRECTOR", "status": "active", "leader_name": "Boss"},
        {"agent_code": "X", "full_name": "Orphan", "rank": "AGENT", "status": "terminated", "leader_name": "Nobody"},
    ]
    d = import_master.Directory(people, [])
    assert import_master.find_upline(people[2], d) == ("GAD1", "agent_to_ad")   # unknown leader -> GAD
    assert import_master.find_upline(people[1], d) == ("GAD1", "ad_to_gad")
    assert import_master.find_upline(people[0], d) == (None, None)             # GAD has no upline


def test_master_rejects_files_without_agent_codes(tmp_path):
    with pytest.raises(ImportFailed):
        import_master.import_agent_master(write_xlsx(tmp_path / "bad.xlsx", [["Name", "Phone"], ["a", "1"]]), client=FakeSupabase())
