# python_engine/excel_bot.py
"""Report 316 import: stream the Excel file, map columns, and upsert cases.

Returns a detailed result (rows scanned, saved, skipped and why, unknown agent codes,
column mapping) so the admin can see exactly what happened. Raises ImportFailed
when the file cannot be imported at all, so the job is reported as failed.
"""
from __future__ import annotations

import logging
import os
from collections import Counter
from datetime import datetime
from typing import Any, Callable, Dict, List, Optional

from database import BatchWriter, TransferResolver, fetch_all, now_iso, require_client
from excel_reader import open_table, row_dict
from normalize import (date_to_db, is_blank, norm_code, norm_header, norm_text, parse_date, parse_entry_month,
                       parse_frequency, parse_number)

logger = logging.getLogger(__name__)
if not logging.getLogger().handlers:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(levelname)s - %(message)s", datefmt="%H:%M:%S")


class ImportFailed(Exception):
    """The file could not be imported (wrong format, missing columns, ...)."""


# Target -> accepted header names, MOST SPECIFIC FIRST (compared after norm_header:
# upper-case, '_' '.' etc. -> space). An earlier alias beats a later one wherever the
# columns sit in the sheet, e.g. "AGENT CODE" wins over a column just called "AGENT".
EXACT_ALIASES: Dict[str, List[str]] = {
    "PROPOSALNO": ["PROPOSALNO", "PROPOSAL NO", "PROPOSAL NUMBER", "NO PROPOSAL", "PROPOSAL",
                   "POLICY NO", "POLICY NUMBER", "POLICYNO", "POLICY"],
    "AGENT_CODE": ["AGENT CODE", "AGENTCODE", "AGENT ID", "AGENT NO", "AGENT"],
    "AGENT_NAME": ["AGENT NAME"],
    # AFYC is preferred; a plain premium column is only used when there is no AFYC column.
    "AFYC": ["AFYC", "ANNUALISED FIRST YEAR COMMISSION", "ANNUALIZED FIRST YEAR COMMISSION",
             "PREMIUM", "ANNUAL PREMIUM", "MODAL PREMIUM"],
    "PROPOSAL_STATUS": ["PROPOSAL STATUS", "POLICY STATUS", "POLY STATUS", "STATUS"],
    "ENTRY_DATE": ["ENTRY DATE", "SUBMISSION DATE", "PROPOSAL RECEIVED DATE", "RECEIVED DATE"],
    "RISK_COMMENCEMENT_DATE": ["RISK COMMENCEMENT DATE", "COMMENCEMENT DATE", "ENFORCE DATE", "INFORCE DATE",
                               "IN FORCE DATE", "EFFECTIVE DATE", "ISSUE DATE"],
    "PRODUCT_NAME": ["PRODUCT NAME", "PRODUCT"],
    "PAYMENT_FREQUENCY": ["PAYMENT FREQUENCY", "FREQUENCY", "PAY FREQ", "PAYMENT TERM", "PREMIUM FREQUENCY",
                          "PAYMENT MODE", "FREQ"],
    "ENTRY_MONTH": ["ENTRY MONTH", "ENTRY MONTHLY", "MONTH"],
}

# Fallback "header contains ..." rules, with words that must NOT appear (avoids e.g.
# AGENT_CODE grabbing "AGENT NAME", or STATUS grabbing "AGENT STATUS").
CONTAINS_RULES: Dict[str, tuple] = {
    "PROPOSALNO": (["PROPOSAL NO", "PROPOSALNO", "POLICY NO"], ["DATE", "STATUS"]),
    "AGENT_CODE": (["AGENT CODE", "AGENTCODE", "AGENT ID"], ["NAME", "LEADER", "INTRODUCER"]),
    "AGENT_NAME": (["AGENT NAME"], ["LEADER", "INTRODUCER"]),
    "AFYC": (["AFYC"], []),
    "PROPOSAL_STATUS": (["PROPOSAL STATUS", "POLICY STATUS", "STATUS"], ["AGENT", "DATE", "LEADER"]),
    "ENTRY_DATE": (["ENTRY DATE", "SUBMISSION DATE", "RECEIVED DATE"], []),
    "RISK_COMMENCEMENT_DATE": (["COMMENCEMENT DATE", "ENFORCE DATE", "INFORCE DATE", "EFFECTIVE DATE"], []),
    "PRODUCT_NAME": (["PRODUCT NAME"], []),
    "PAYMENT_FREQUENCY": (["FREQUENCY", "FREQ", "PAYMENT MODE"], []),
    "ENTRY_MONTH": (["ENTRY MONTH"], []),
}

REQUIRED = ("PROPOSALNO", "AGENT_CODE")


def map_columns(headers: List[str]) -> Dict[str, str]:
    """Map target fields to actual header text. Exact matches win; each column is used once."""
    normalized = {h: norm_header(h) for h in headers if h}
    mapping: Dict[str, str] = {}
    used = set()
    for target, aliases in EXACT_ALIASES.items():
        for alias in aliases:  # priority order
            wanted = norm_header(alias).replace(" ", "")
            match = next((h for h, key in normalized.items()
                          if h not in used and key.replace(" ", "") == wanted), None)
            if match:
                mapping[target] = match
                used.add(match)
                break
    for target, (needles, forbidden) in CONTAINS_RULES.items():
        if target in mapping:
            continue
        for header, key in normalized.items():
            if header in used or any(f in key for f in forbidden):
                continue
            if any(n in key for n in needles):
                mapping[target] = header
                used.add(header)
                break
    return mapping


def header_score(headers: List[str]) -> int:
    mapping = map_columns(headers)
    if not all(r in mapping for r in REQUIRED):
        return 0
    return len(mapping)


def load_profile_codes(client=None) -> Dict[str, str]:
    """UPPER(agent_code) -> agent_code as stored in profiles."""
    rows = fetch_all("profiles", "agent_code", order="agent_code", client=client)
    codes: Dict[str, str] = {}
    for r in rows:
        code = (r.get("agent_code") or "").strip()
        if code:
            codes[code.upper()] = code
    return codes


def _write_missing_codes_log(counter: Counter) -> Optional[str]:
    if not counter:
        return None
    logs_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "logs")
    os.makedirs(logs_dir, exist_ok=True)
    path = os.path.join(logs_dir, f"missing_agent_codes_{datetime.now().strftime('%Y%m%d_%H%M%S')}.txt")
    with open(path, "w", encoding="utf-8") as f:
        f.write(f"Agent codes in the report that are not in the master listing ({len(counter)} codes)\n")
        f.write(f"Generated: {datetime.now().isoformat()}\n" + "=" * 50 + "\n")
        for code, rows in counter.most_common():
            f.write(f"{code}\t{rows} rows\n")
    return path


def process_report_316(file_path: str, progress: Optional[Callable[[int, str], None]] = None,
                       client=None, batch_size: int = 500) -> Dict[str, Any]:
    """Import a Report 316 file. Returns a result dict; raises ImportFailed on unusable files."""
    if not os.path.exists(file_path):
        raise ImportFailed(f"File not found: {os.path.basename(file_path)}")
    db = client or require_client()
    report = lambda pct, msg: progress(pct, msg) if progress else None  # noqa: E731

    report(10, "Reading header...")
    try:
        table = open_table(file_path, header_score, min_score=len(REQUIRED))
    except ValueError as exc:
        raise ImportFailed(f"{exc}. The report needs at least a proposal number and an agent code column.") from exc
    except Exception as exc:  # corrupt / password-protected / not really Excel
        raise ImportFailed(f"Could not open the file as Excel ({type(exc).__name__}: {exc}). "
                           "Check it opens in Excel and is saved as .xlsx, .xlsb or .xls.") from exc

    mapping = map_columns(table.headers)
    logger.info("Sheet '%s', header row %d, mapping: %s", table.sheet, table.header_row, mapping)

    writer = BatchWriter("cases", "policy_number", batch_size=batch_size, client=db)
    stats = Counter()
    unknown_agents: Counter = Counter()
    statuses: Counter = Counter()
    seen_proposals = set()

    def get(row: dict, target: str) -> Any:
        col = mapping.get(target)
        return row.get(col) if col else None

    def date_of(row: dict, target: str, counter: str):
        raw_value = get(row, target)
        parsed = parse_date(raw_value)
        if parsed is None and not is_blank(raw_value):
            stats[counter] += 1
            if len(bad_dates) < 10:
                bad_dates.append(str(raw_value)[:40])
        return parsed

    bad_dates: List[str] = []
    try:
        report(15, "Loading agents...")
        profile_codes = load_profile_codes(db)
        if not profile_codes:
            raise ImportFailed("No agents in the database yet. Import the Master Listing first.")
        transfers = TransferResolver(db)

        for raw in table.rows:
            if not raw or all(v is None or str(v).strip() == "" for v in raw):
                continue
            stats["rows_scanned"] += 1
            if stats["rows_scanned"] % 20000 == 0:
                report(min(90, 20 + stats["rows_scanned"] // 20000), f"Scanned {stats['rows_scanned']:,} rows...")
            row = row_dict(table.headers, raw)

            agent = norm_code(get(row, "AGENT_CODE"))
            if not agent:
                stats["skipped_no_agent"] += 1
                continue
            proposal = norm_code(get(row, "PROPOSALNO"))
            if not proposal:
                stats["skipped_no_proposal"] += 1
                continue
            canonical = profile_codes.get(agent.upper())
            if not canonical:
                unknown_agents[agent] += 1
                stats["skipped_unknown_agent"] += 1
                continue

            submission = date_of(row, "ENTRY_DATE", "unreadable_submission_dates")
            enforce = date_of(row, "RISK_COMMENCEMENT_DATE", "unreadable_enforce_dates")
            submission_db = date_to_db(submission)
            status = norm_text(get(row, "PROPOSAL_STATUS")) or "pending"
            statuses[status] += 1
            credited = transfers.credited_agent(canonical, submission_db)

            if proposal in seen_proposals:
                stats["duplicate_rows"] += 1
            seen_proposals.add(proposal)

            writer.add({
                "policy_number": proposal,
                "agent_id": canonical,
                "credited_agent_id": credited,
                "original_agent_id": canonical if credited != canonical else None,
                "client_name": norm_text(get(row, "AGENT_NAME")) or f"Agent {canonical}",
                "premium": parse_number(get(row, "AFYC")),
                "status": status,
                "submission_date_timestamp": submission_db,
                "enforce_date": date_to_db(enforce),
                "product_type": norm_text(get(row, "PRODUCT_NAME")) or "Standard",
                "payment_frequency": parse_frequency(get(row, "PAYMENT_FREQUENCY")),
                "entry_month": parse_entry_month(get(row, "ENTRY_MONTH"), submission),
                "updated_at": now_iso(),
            })
            stats["matched_rows"] += 1
        report(92, "Saving last batch...")
        writer.flush()
    finally:
        table.close()

    if stats["rows_scanned"] == 0:
        raise ImportFailed("The report has a header but no data rows.")
    if stats["matched_rows"] == 0:
        raise ImportFailed(
            f"None of the {stats['rows_scanned']:,} rows belong to agents in the master listing "
            f"({len(unknown_agents)} unknown agent codes, e.g. {', '.join(list(unknown_agents)[:5])}).")

    missing_log = _write_missing_codes_log(unknown_agents)
    result = {
        "records": len(writer.saved_keys),
        "unique_proposals": len(seen_proposals),
        "unreadable_submission_dates": stats["unreadable_submission_dates"],
        "unreadable_enforce_dates": stats["unreadable_enforce_dates"],
        "unreadable_date_sample": bad_dates,
        "rows_scanned": stats["rows_scanned"],
        "matched_rows": stats["matched_rows"],
        "duplicate_rows": stats["duplicate_rows"],
        "skipped_unknown_agent": stats["skipped_unknown_agent"],
        "skipped_no_agent": stats["skipped_no_agent"],
        "skipped_no_proposal": stats["skipped_no_proposal"],
        "unknown_agent_codes": len(unknown_agents),
        "unknown_agent_sample": [c for c, _ in unknown_agents.most_common(50)],
        "failed_rows": len(writer.errors),
        "errors_sample": writer.errors[:20],
        "status_values": dict(statuses.most_common(30)),
        "sheet": table.sheet,
        "header_row": table.header_row,
        "column_mapping": mapping,
        "missing_codes_log": os.path.basename(missing_log) if missing_log else None,
    }
    logger.info("Report 316 import finished: %s", {k: v for k, v in result.items() if k not in ("unknown_agent_sample", "errors_sample")})
    report(100, "Complete")
    return result


# Backwards-compatible names used by older scripts.
def process_report_316_large_file(file_path: str, *_args, **_kwargs):
    return process_report_316(file_path)
