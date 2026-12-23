# python_engine/status_rules.py
"""Python port of src/lib/caseStatus.ts - keep the two in sync.

Each status is in exactly one category; Postponed counts as pending;
AFYC counts approved + pending only.
"""
import re
from typing import Optional


# Match JavaScript regex semantics: \b is ASCII-only, and JS treats U+FEFF (BOM) as whitespace.
_A = re.ASCII


def _norm(status: Optional[str]) -> str:
    return re.sub(r"[\s\ufeff]+", " ", (status or "").replace("\ufeff", " ")).strip().lower()


def classify_status(status: Optional[str]) -> str:
    s = _norm(status)
    if not s:
        return "pending"
    if re.search(r"\bnot (in ?force|approved|issued)\b", s, _A):
        return "other"
    if re.search(r"declin|reject|cancel|withdr[ae]w|\bntu\b|not taken", s, _A):
        return "declined"
    if re.search(r"lapse|surrender|terminat|matur|death claim|expired", s, _A):
        return "other"
    if "postpon" in s:
        return "pending"
    if re.search(r"pending|underwrit|counter|payment|\bentered\b|in progress|review|requirement", s, _A):
        return "pending"
    if re.search(r"in ?force|approved|issued", s, _A):
        return "approved"
    return "other"


def is_afyc_eligible(status: Optional[str]) -> bool:
    return classify_status(status) in ("approved", "pending")
