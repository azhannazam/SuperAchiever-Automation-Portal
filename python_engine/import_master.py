# python_engine/import_master.py
"""Master Listing import: upsert agent profiles and handle terminations.

Real master listing columns: NO, NAME, AGENT CODE, LEADER, EFFECTIVE, RANK,
AGENT STATUS, INTRODUCER, INTRODUCER RANK, Phone No, Email, District, State.
LEADER / INTRODUCER contain people's NAMES (not agent codes).
"""
from __future__ import annotations

import logging
import sys
from collections import Counter
from datetime import date
from typing import Any, Callable, Dict, List, Optional, Tuple

from database import chunked, fetch_all, require_client, upsert_rows
from excel_bot import ImportFailed
from excel_reader import open_table, row_dict
from normalize import norm_code, norm_header, norm_name, norm_text, parse_date

logger = logging.getLogger(__name__)

EXACT_ALIASES: Dict[str, List[str]] = {
    "agent_code": ["AGENT CODE", "AGENTCODE", "AGENT ID", "CODE"],
    "full_name": ["NAME", "AGENT NAME", "FULL NAME"],
    "email": ["EMAIL", "E MAIL", "EMAIL ADDRESS"],
    "rank": ["RANK", "DESIGNATION", "AGENT RANK"],
    "introducer_name": ["INTRODUCER", "INTRODUCER NAME"],
    "leader_name": ["LEADER", "LEADER NAME"],
    "agent_status": ["AGENT STATUS", "STATUS"],
    "join_date": ["EFFECTIVE", "EFFECTIVE DATE", "JOIN DATE", "DATE JOINED", "JOINED DATE"],
    "terminated_date": ["TERMINATED DATE", "TERMINATION DATE", "DATE TERMINATED"],
}

# A master listing must have these, otherwise it is probably the wrong file (e.g. a
# Report 316 uploaded with the wrong button) and importing it would blank every profile.
REQUIRED_COLUMNS = {"agent_code": "AGENT CODE", "full_name": "NAME", "rank": "RANK", "agent_status": "AGENT STATUS"}
# Columns that only appear in case reports, never in a master listing.
CASE_REPORT_HEADERS = {"PROPOSAL NO", "PROPOSALNO", "PROPOSAL NUMBER", "POLICY NO", "POLICY NUMBER", "AFYC"}

STATUS_MAP = {"ACTIVE": "active", "TERMINATED": "terminated", "SUSPENDED": "suspended", "SUSPEND": "suspended",
              "INACTIVE": "terminated", "REMOVED": "terminated", "RESIGNED": "terminated"}


def map_master_columns(headers: List[str]) -> Dict[str, str]:
    """Exact header matches only (the loose matching used before mapped e.g. 'INTRODUCER RANK' to rank)."""
    mapping: Dict[str, str] = {}
    used = set()
    for target, aliases in EXACT_ALIASES.items():
        wanted = {norm_header(a) for a in aliases}
        for header in headers:
            if header and header not in used and norm_header(header) in wanted:
                mapping[target] = header
                used.add(header)
                break
    return mapping


def master_header_score(headers: List[str]) -> int:
    mapping = map_master_columns(headers)
    return len(mapping) if "agent_code" in mapping else 0


def check_master_columns(headers: List[str], mapping: Dict[str, str]) -> None:
    """Refuse files that are not a complete master listing."""
    case_cols = [h for h in headers if h and norm_header(h) in CASE_REPORT_HEADERS]
    if case_cols:
        raise ImportFailed(f"This looks like a case report (it has a '{case_cols[0]}' column), not a master "
                           "listing. Use the Report 316 upload for case reports.")
    missing = [label for target, label in REQUIRED_COLUMNS.items() if target not in mapping]
    if missing:
        raise ImportFailed(f"The master listing is missing required column(s): {', '.join(missing)}. "
                           "Nothing was changed.")


def normalized_status(value: Any) -> str:
    """Status as the app understands it (also maps values written by the old importer)."""
    text = norm_name(value)
    return STATUS_MAP.get(text, text.lower()) if text else "active"


def rank_category(rank: Optional[str]) -> str:
    """Port of src/lib/ranks.ts rankCategory (GAD checked before AD)."""
    r = norm_name(rank)
    if "GROUP AGENCY DIRECTOR" in r or r == "GAD":
        return "GAD"
    if "AGENCY DIRECTOR" in r or r == "AD":
        return "AD"
    if "AGENCY GROWTH MANAGER" in r or r in ("AGM", "SAGM"):
        return "AGM"
    return "AGENT"


def map_status(value: Any, unknown: Counter) -> str:
    text = norm_name(value)
    if not text:
        return "active"
    if text in STATUS_MAP:
        return STATUS_MAP[text]
    unknown[text] += 1
    return text.lower()


def parse_profile_row(row: dict, mapping: Dict[str, str], unknown_status: Counter,
                      stats: Optional[Counter] = None) -> Optional[dict]:
    """Profile fields for one row. Only columns present in the file are included, so an
    optional column that is missing (e.g. no Email column) never blanks existing data."""
    stats = stats if stats is not None else Counter()

    def get(t):
        col = mapping.get(t)
        return row.get(col) if col else None

    code = norm_code(get("agent_code"))
    if not code:
        return None
    fields: Dict[str, Any] = {
        "agent_code": code,
        "full_name": norm_text(get("full_name")) or "Unknown Agent",
        "rank": norm_text(get("rank")) or "",
        "status": map_status(get("agent_status"), unknown_status),
    }
    if "email" in mapping:
        email = norm_text(get("email"))
        if email and "@" not in email:
            stats["invalid_emails"] += 1
        fields["email"] = email.lower() if email and "@" in email else None
    if "introducer_name" in mapping:
        fields["introducer_name"] = norm_text(get("introducer_name")) or ""
    if "leader_name" in mapping:
        fields["leader_name"] = norm_text(get("leader_name")) or ""
    if "join_date" in mapping:
        join = parse_date(get("join_date"))
        fields["join_date"] = join.isoformat() if join else None
    if "terminated_date" in mapping:
        term = parse_date(get("terminated_date"))
        fields["terminated_date"] = term.isoformat() if term else None
    return fields


class Directory:
    """Lookup of people by code and by normalised name (new listing wins over DB)."""

    def __init__(self, existing: List[dict], new: List[dict]):
        self.by_code: Dict[str, dict] = {}
        for p in existing:
            if p.get("agent_code"):
                self.by_code[p["agent_code"].strip().upper()] = {**p, "status": normalized_status(p.get("status"))}
        for p in new:  # the new listing's values win, fields it lacks keep the DB value
            key = p["agent_code"].strip().upper()
            self.by_code[key] = {**self.by_code.get(key, {}), **p}
        self.by_name: Dict[str, dict] = {}
        for p in self.by_code.values():
            n = norm_name(p.get("full_name"))
            if not n:
                continue
            current = self.by_name.get(n)
            # Same name twice: prefer the active person.
            if current is None or (current.get("status") != "active" and p.get("status") == "active"):
                self.by_name[n] = p

    def find(self, ref: Optional[str]) -> Optional[dict]:
        if not ref:
            return None
        return self.by_code.get(str(ref).strip().upper()) or self.by_name.get(norm_name(ref))

    def gad(self) -> Optional[dict]:
        for p in self.by_code.values():
            if rank_category(p.get("rank")) == "GAD" and p.get("status", "active") == "active":
                return p
        return None


def find_upline(person: dict, directory: Directory, max_depth: int = 6) -> Tuple[Optional[str], Optional[str]]:
    """Who receives credit when `person` is terminated: walk up leader (then introducer) names
    until an active AD/GAD (for agents/AGMs) or GAD (for ADs). Falls back to the GAD."""
    cat = rank_category(person.get("rank"))
    if cat == "GAD":
        return None, None
    transfer_type = {"AGENT": "agent_to_ad", "AGM": "agm_to_ad", "AD": "ad_to_gad"}[cat]
    targets = ("GAD",) if cat == "AD" else ("AD", "GAD")
    current, seen = person, {person["agent_code"]}
    for _ in range(max_depth):
        parent = directory.find(current.get("leader_name")) or directory.find(current.get("introducer_name"))
        if not parent or parent["agent_code"] in seen:
            break
        seen.add(parent["agent_code"])
        if rank_category(parent.get("rank")) in targets and parent.get("status", "active") == "active":
            return parent["agent_code"], transfer_type
        current = parent
    gad = directory.gad()
    return (gad["agent_code"], transfer_type) if gad and gad["agent_code"] != person["agent_code"] else (None, None)


def create_transfer(db, agent_code: str, transferred_to: str, effective_date: str, transfer_type: str,
                    reason: Optional[str] = None) -> None:
    """Record a credit transfer. `current_transfers` is a database VIEW (latest transfer per
    agent), so only agent_transfers is written; a trigger re-credits existing cases."""
    reason = reason or f"Agent terminated. Credit transferred to {transferred_to}"
    db.table("agent_transfers").insert({
        "agent_code": agent_code,
        "transferred_to": transferred_to,
        "transfer_date": date.today().isoformat(),
        "effective_date": effective_date,
        "reason": reason,
        "transfer_type": transfer_type,
        "notes": f"Auto-generated from master listing import. Effective from {effective_date}",
    }).execute()


def import_agent_master(file_path: str, progress: Optional[Callable[[int, str], None]] = None,
                        client=None) -> Dict[str, Any]:
    """Import a master listing. Returns a result dict; raises ImportFailed on unusable files."""
    db = client or require_client()
    report = lambda pct, msg: progress(pct, msg) if progress else None  # noqa: E731

    report(10, "Reading master listing...")
    try:
        table = open_table(file_path, master_header_score, min_score=3)
    except ValueError as exc:
        raise ImportFailed(f"{exc}. Expected columns like NAME, AGENT CODE, RANK, AGENT STATUS.") from exc
    except Exception as exc:
        raise ImportFailed(f"Could not open the file as Excel ({type(exc).__name__}: {exc}).") from exc
    mapping = map_master_columns(table.headers)
    unknown_status: Counter = Counter()
    row_stats: Counter = Counter()
    new_profiles: Dict[str, dict] = {}
    skipped = data_rows = 0
    try:
        check_master_columns(table.headers, mapping)
        for raw in table.rows:
            if not raw or all(v is None or str(v).strip() == "" for v in raw):
                continue
            data_rows += 1
            parsed = parse_profile_row(row_dict(table.headers, raw), mapping, unknown_status, row_stats)
            if parsed is None:
                skipped += 1
                continue
            if parsed["agent_code"] in new_profiles:
                row_stats["duplicate_rows"] += 1
            new_profiles[parsed["agent_code"]] = parsed  # last row wins for duplicate codes
    finally:
        table.close()
    if not new_profiles:
        raise ImportFailed("No agent rows found (every row is missing an agent code).")
    unknown_rows = sum(unknown_status.values())
    if unknown_rows > len(new_profiles) / 2:
        raise ImportFailed(
            f"Most AGENT STATUS values are not recognised ({', '.join(list(unknown_status)[:5])}). Expected "
            "ACTIVE / TERMINATED / SUSPENDED / RESIGNED. Nothing was changed.")

    report(40, "Comparing with current agents...")
    existing = fetch_all("profiles", "agent_code,full_name,rank,status,leader_name,introducer_name",
                         order="agent_code", client=db)
    old_status = {(p.get("agent_code") or "").strip().upper(): normalized_status(p.get("status")) for p in existing}

    report(55, "Saving agents...")
    saved, errors = 0, []
    for batch in chunked(list(new_profiles.values()), 500):
        s, e = upsert_rows("profiles", batch, "agent_code", client=db)
        saved += s  # keys are unique (deduplicated above), so this counts distinct agents
        errors.extend(e)

    # Status changes -> transfers
    report(80, "Updating transfers...")
    directory = Directory(existing, list(new_profiles.values()))
    terminated, reactivated, transfer_errors = [], [], []
    transfers_created = 0
    for code, p in new_profiles.items():
        before = old_status.get(code.upper())
        if before is None:
            continue  # new agent: nothing to transfer
        if before == "active" and p["status"] == "terminated":
            terminated.append(code)
            upline, transfer_type = find_upline(p, directory)
            if not upline:
                transfer_errors.append(f"{code}: no upline found")
                continue
            effective = p.get("terminated_date") or date.today().isoformat()
            try:
                create_transfer(db, code, upline, effective, transfer_type)
                transfers_created += 1
            except Exception as exc:
                transfer_errors.append(f"{code}: {exc}")
        elif before == "terminated" and p["status"] == "active":
            reactivated.append(code)
            # A transfer to themself from today ends the earlier transfer: get_credited_agent
            # uses the latest transfer on or before each case's date, so older cases stay
            # with the upline and new ones are the agent's again.
            try:
                create_transfer(db, code, code, date.today().isoformat(), "reactivated",
                                reason="Agent reactivated. Credit returns to the agent")
            except Exception as exc:
                transfer_errors.append(f"{code} (reactivated): {exc}")

    statuses = Counter(p["status"] for p in new_profiles.values())
    result = {
        "records": saved,
        "rows_in_file": data_rows,
        "duplicate_rows": row_stats["duplicate_rows"],
        "invalid_emails": row_stats["invalid_emails"],
        "new_agents": sum(1 for c in new_profiles if c.upper() not in old_status),
        "updated_agents": sum(1 for c in new_profiles if c.upper() in old_status),
        "skipped_rows": skipped,
        "failed_rows": len(errors),
        "errors_sample": errors[:20],
        "status_counts": dict(statuses),
        "unknown_status_values": dict(unknown_status),
        "with_email": sum(1 for p in new_profiles.values() if p.get("email")),
        "terminated_detected": len(terminated),
        "reactivated_detected": len(reactivated),
        "transfers_created": transfers_created,
        "transfer_errors": transfer_errors[:20],
        "sheet": table.sheet,
        "header_row": table.header_row,
        "column_mapping": mapping,
    }
    logger.info("Master import finished: %s", {k: v for k, v in result.items() if k not in ("errors_sample", "transfer_errors")})
    report(100, "Complete")
    return result


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python import_master.py <master_listing.xlsx>")
        sys.exit(1)
    print(import_agent_master(sys.argv[1]))
