# python_engine/normalize.py
"""Value normalisation shared by the Report 316 and Master Listing imports."""
from __future__ import annotations

import math
import re
from datetime import date, datetime, timedelta
from typing import Any, Optional

_EXCEL_EPOCH = datetime(1899, 12, 30)


def is_blank(value: Any) -> bool:
    if value is None:
        return True
    if isinstance(value, float) and math.isnan(value):
        return True
    text = str(value).strip()
    return text == "" or text.lower() in {"nan", "nat", "none", "null"}


def norm_code(value: Any) -> Optional[str]:
    """Agent codes / proposal numbers: strip, drop Excel float artefacts ("12345.0" -> "12345"), upper-case."""
    if is_blank(value):
        return None
    if isinstance(value, bool):
        return None
    if isinstance(value, float):
        if value.is_integer():
            return str(int(value))
        return repr(value)
    if isinstance(value, int):
        return str(value)
    text = str(value).strip()
    if re.fullmatch(r"\d+\.0+", text):
        text = text.split(".")[0]
    return re.sub(r"\s+", "", text).upper() or None


def norm_text(value: Any) -> Optional[str]:
    if is_blank(value):
        return None
    return re.sub(r"\s+", " ", str(value)).strip() or None


def norm_name(value: Any) -> str:
    """Upper-case, single-spaced name for matching leader/introducer names to profiles."""
    return (norm_text(value) or "").upper()


def norm_header(value: Any) -> str:
    """Header comparison key: upper-case, '_' '.' '-' and runs of spaces -> single space."""
    text = str(value or "").upper().replace("\n", " ")
    text = re.sub(r"[_.\-:/()]+", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def parse_number(value: Any) -> float:
    """AFYC / premium: numbers, or strings like 'RM 1,234.50' / '(1,000)'. Invalid -> 0.0."""
    if is_blank(value) or isinstance(value, bool):
        return 0.0
    if isinstance(value, (int, float)):
        return float(value) if math.isfinite(float(value)) else 0.0
    text = str(value).strip()
    negative = text.startswith("(") and text.endswith(")")
    cleaned = re.sub(r"[^0-9.\-]", "", text)
    try:
        number = float(cleaned)
    except ValueError:
        return 0.0
    return -abs(number) if negative else number


_DATE_FORMATS = ("%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%Y-%m-%d", "%Y/%m/%d", "%d-%b-%Y", "%d %b %Y",
                 "%d-%B-%Y", "%d %B %Y", "%d/%m/%y", "%d%m%Y", "%Y%m%d")


def parse_date(value: Any) -> Optional[date]:
    """Calendar date from datetime/date, Excel serial numbers or day-first strings."""
    if is_blank(value):
        return None
    if isinstance(value, datetime):
        result = value.date()
    elif isinstance(value, date):
        result = value
    elif isinstance(value, (int, float)) and not isinstance(value, bool):
        if not 1 <= float(value) <= 2958465:
            return None
        result = (_EXCEL_EPOCH + timedelta(days=float(value))).date()
    else:
        text = str(value).strip()
        if re.fullmatch(r"\d+(\.\d+)?", text) and len(text.split(".")[0]) == 5:
            return parse_date(float(text))  # serial number stored as text
        text = text.split(" ")[0] if re.match(r"^\d{4}-\d{2}-\d{2} \d", text) else text
        result = None
        for fmt in _DATE_FORMATS:
            try:
                result = datetime.strptime(text, fmt).date()
                break
            except ValueError:
                continue
        if result is None:
            return None
    return result if 2000 <= result.year <= 2100 else None


def date_to_db(value: Optional[date]) -> Optional[str]:
    """Store calendar dates as midnight (same convention as existing rows: UTC midnight)."""
    return f"{value.isoformat()}T00:00:00+00:00" if value else None


_MONTHS = {m: i for i, m in enumerate(
    ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"], start=1)}


def parse_entry_month(value: Any, fallback: Optional[date] = None) -> Optional[str]:
    """'Jan' / 'January' / 'Jan 2026' / '2026-01' / a date -> first day of month 'YYYY-MM-01'."""
    if is_blank(value):
        return None
    if isinstance(value, (datetime, date)) or (isinstance(value, (int, float)) and not isinstance(value, bool) and value > 400):
        d = parse_date(value)
        return d.replace(day=1).isoformat() if d else None
    text = str(value).strip().upper()
    m = re.fullmatch(r"([A-Z]{3})[A-Z]*\.?\s*[-/ ]?\s*(\d{2,4})?", text)
    if m and m.group(1) in _MONTHS:
        year = m.group(2)
        y = int(year) + (2000 if year and len(year) == 2 else 0) if year else (fallback.year if fallback else date.today().year)
        return date(y, _MONTHS[m.group(1)], 1).isoformat()
    m = re.fullmatch(r"(\d{4})[-/](\d{1,2})", text) or re.fullmatch(r"(\d{4})(\d{2})", text)
    if m and 1 <= int(m.group(2)) <= 12:
        return date(int(m.group(1)), int(m.group(2)), 1).isoformat()
    m = re.fullmatch(r"(\d{1,2})[-/](\d{4})", text)
    if m and 1 <= int(m.group(1)) <= 12:
        return date(int(m.group(2)), int(m.group(1)), 1).isoformat()
    d = parse_date(value)
    return d.replace(day=1).isoformat() if d else None


def parse_frequency(value: Any) -> Optional[str]:
    if is_blank(value):
        return None
    text = str(value).strip().upper()
    if re.fullmatch(r"\d+(\.0+)?", text):
        # Numeric codes: same mapping the original importer used.
        code = text.split(".")[0]
        return {"0": "Monthly", "1": "Quarterly", "2": "Yearly", "3": "Monthly", "4": "Quarterly",
                "5": "Yearly", "12": "Monthly"}.get(code, code)
    if "MONTH" in text:
        return "Monthly"
    if "QUARTER" in text:
        return "Quarterly"
    if "HALF" in text or "SEMI" in text:
        return "Half-Yearly"
    if "YEAR" in text or "ANNUAL" in text:
        return "Yearly"
    if "SINGLE" in text:
        return "Single"
    return norm_text(value)
