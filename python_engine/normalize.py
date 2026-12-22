# python_engine/normalize.py
"""Value normalisation shared by the Report 316 and Master Listing imports."""
from __future__ import annotations

import math
import re
from datetime import date, datetime, timedelta, timezone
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
    if isinstance(value, (int, float)) and value == 0:
        return None  # blank formula cells come through as 0
    if isinstance(value, float):
        if value.is_integer():
            return str(int(value))
        return repr(value)
    if isinstance(value, int):
        return str(value)
    text = str(value).strip()
    if re.fullmatch(r"\d+\.0+", text):
        text = text.split(".")[0]
    text = re.sub(r"\s+", "", text).upper()
    # Placeholders such as "-", "N/A" or "NIL" are not real codes (otherwise every
    # such row would collapse into one case keyed "-").
    if not re.search(r"[A-Z0-9]", text) or text in _PLACEHOLDER_CODES:
        return None
    return text


_PLACEHOLDER_CODES = {"N/A", "NA", "NIL", "NONE", "NULL", "TBA", "TBC", "-", "0"}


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
    compact = re.sub(r"[\s,]", "", text)
    try:  # plain and scientific notation ("1e5", "1E+05", "-12.5")
        number = float(compact)
        return number if math.isfinite(number) else 0.0
    except ValueError:
        pass
    match = re.search(r"\d[\d,]*(?:\.\d+)?|\.\d+", text)
    if not match:
        return 0.0
    number = float(match.group(0).replace(",", ""))
    before, after = text[:match.start()], text[match.end():]
    # "(1,000)", "RM (200.00)", "1,234.50-", "-RM 50", "RM -50" -- but not "50 - 60" or "Ref-1"
    prefix = re.sub(r"(?i)\s|RM|MYR|\$", "", before)
    negative = (prefix.endswith("(") and after.strip().startswith(")")) or prefix in ("-", "-(") \
        or re.fullmatch(r"-\s*", after.strip()) is not None
    return -number if negative else number


_DATE_FORMATS = (
    "%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%Y-%m-%d", "%Y/%m/%d", "%Y.%m.%d",
    "%d-%b-%Y", "%d %b %Y", "%d-%B-%Y", "%d %B %Y", "%d/%b/%Y",
    "%d/%m/%y", "%d-%m-%y", "%d.%m.%y", "%d-%b-%y", "%d %b %y", "%d/%b/%y",
    "%b %d, %Y", "%B %d, %Y", "%b %d %Y", "%B %d %Y", "%d%m%Y", "%Y%m%d",
)
# Trailing time part: " 10:30", " 10:30:00", "T00:00:00", " 9:05 AM", "T00:00:00.000Z", "+08:00"
_TIME_SUFFIX = re.compile(r"[ T]\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?\s*([AP]M)?\s*(Z|[+-]\d{2}:?\d{2})?$", re.I)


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
        # An explicit timezone ("...T16:30:00Z", "+00:00") is converted to Malaysia time first.
        if re.search(r"\d{2}:\d{2}(:\d{2}(\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})$", text, re.I) and re.match(r"\d{4}-\d{2}-\d{2}", text):
            try:
                aware = datetime.fromisoformat(text.replace("z", "Z").replace("Z", "+00:00").replace(" ", "T", 1))
                result = (aware.astimezone(timezone.utc) + timedelta(hours=8)).date()
                return result if 2000 <= result.year <= 2100 else None
            except ValueError:
                pass
        text = _TIME_SUFFIX.sub("", text).strip()
        result = None
        for fmt in _DATE_FORMATS:
            try:
                candidate = datetime.strptime(text, fmt).date()
            except ValueError:
                continue
            if 2000 <= candidate.year <= 2100:  # e.g. "15/01/26" must not become year 26
                result = candidate
                break
        if result is None:
            return None
    return result if 2000 <= result.year <= 2100 else None


def date_to_db(value: Optional[date]) -> Optional[str]:
    """Store calendar dates as midnight (same convention as existing rows: UTC midnight)."""
    return f"{value.isoformat()}T00:00:00+00:00" if value else None


_MONTHS = {m: i for i, m in enumerate(
    ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"], start=1)}
_MONTHS.update({"MAC": 3, "MEI": 5, "OGO": 8, "OKT": 10, "DIS": 12})  # Malay month names


def parse_entry_month(value: Any, fallback: Optional[date] = None) -> Optional[str]:
    """'Jan' / 'January' / 'Jan 2026' / '2026-01' / a date -> first day of month 'YYYY-MM-01'."""
    if is_blank(value):
        return None
    if isinstance(value, (int, float)) and not isinstance(value, bool) and float(value).is_integer():
        n = int(value)
        if 1 <= n <= 12:  # month number
            return date(fallback.year if fallback else date.today().year, n, 1).isoformat()
        if 190001 <= n <= 210012 and 1 <= n % 100 <= 12:  # YYYYMM stored as a number
            return date(n // 100, n % 100, 1).isoformat()
    if isinstance(value, (datetime, date)) or (isinstance(value, (int, float)) and not isinstance(value, bool) and value > 400):
        d = parse_date(value)
        return d.replace(day=1).isoformat() if d else None
    text = str(value).strip().upper()
    m = re.fullmatch(r"([A-Z]{3})[A-Z]*\.?\s*[-/ ]?\s*(\d{2,4})?", text)
    if m and m.group(1) in _MONTHS:
        year = m.group(2)
        y = int(year) + (2000 if year and len(year) == 2 else 0) if year else (fallback.year if fallback else date.today().year)
        return date(y, _MONTHS[m.group(1)], 1).isoformat()
    if re.fullmatch(r"\d{1,2}", text) and 1 <= int(text) <= 12:
        return date(fallback.year if fallback else date.today().year, int(text), 1).isoformat()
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
    letter = {"M": "Monthly", "Q": "Quarterly", "H": "Half-Yearly", "HY": "Half-Yearly",
              "A": "Yearly", "Y": "Yearly", "SP": "Single"}.get(text)
    if letter:
        return letter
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
