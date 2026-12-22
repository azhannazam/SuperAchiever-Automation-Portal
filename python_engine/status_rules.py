# python_engine/status_rules.py
"""Python port of src/lib/caseStatus.ts - keep the two in sync.

Each status is in exactly one category; Postponed counts as pending;
AFYC counts approved + pending only.
"""
import re
from typing import Optional


def classify_status(status: Optional[str]) -> str:
    s = re.sub(r"\s+", " ", (status or "").strip().lower())
    if not s:
        return "pending"
    if re.search(r"\bnot (in ?force|approved|issued)\b", s):
        return "other"
    if re.search(r"declin|reject|cancel|withdr[ae]w|\bntu\b|not taken", s):
        return "declined"
    if re.search(r"lapse|surrender|terminat|matur|death claim|expired", s):
        return "other"
    if "postpon" in s:
        return "pending"
    if re.search(r"pending|underwrit|counter|payment|\bentered\b|in progress|review|requirement", s):
        return "pending"
    if re.search(r"in ?force|approved|issued", s):
        return "approved"
    return "other"


def is_afyc_eligible(status: Optional[str]) -> bool:
    return classify_status(status) in ("approved", "pending")
