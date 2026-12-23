# python_engine/excel_reader.py
"""Stream rows from .xlsx / .xlsb / .xls files with low memory use.

The whole sheet is never loaded into a DataFrame: rows are yielded one by one,
so very large reports (1M rows, ~100MB) fit in a small (512MB) server.
"""
from __future__ import annotations

import itertools
import os
import shutil
import tempfile
import zipfile
from typing import Any, Callable, Iterator, List, Optional, Sequence, Tuple

HEADER_SCAN_ROWS = 30
# Excel files often keep about a million blank but formatted rows below the data
# (formatting applied to whole columns). After this many blank rows in a row the
# table is taken to have ended, instead of reading to the bottom of the sheet.
BLANK_RUN_LIMIT = 2000


def _is_blank(row: Sequence[Any]) -> bool:
    return all(v is None or (isinstance(v, str) and not v.strip()) for v in row)


def until_blank_run(rows: Iterator[Sequence[Any]], limit: int = BLANK_RUN_LIMIT) -> Iterator[Sequence[Any]]:
    """Yield rows, keeping blank rows inside the table, but stop after `limit` blank rows in a row."""
    pending: List[Sequence[Any]] = []
    for row in rows:
        if _is_blank(row):
            pending.append(row)
            if len(pending) >= limit:
                return
            continue
        if pending:
            yield from pending
            pending = []
        yield row


def _iter_xlsx(path: str) -> Iterator[Tuple[str, Iterator[Sequence[Any]]]]:
    from openpyxl import load_workbook

    # Open via a file handle: openpyxl refuses paths whose extension isn't .xlsx/.xlsm,
    # even when the content is a real .xlsx (e.g. a file renamed to .xls).
    handle = open(path, "rb")
    try:
        wb = load_workbook(handle, read_only=True, data_only=True)
        try:
            for ws in wb.worksheets:
                yield ws.title, ws.iter_rows(values_only=True)
        finally:
            wb.close()
    finally:
        handle.close()


def _open_xlsb_sheet(wb: Any, index: int) -> Any:
    """Like pyxlsb's Workbook.get_sheet, but copies the sheet to a temporary file in 1 MB
    chunks. pyxlsb 1.0.10 reads the whole unpacked sheet into memory first; a real report
    of 7 MB unpacks to ~280 MB, which alone exceeds a 512 MB free server at peak."""
    try:
        from pyxlsb.worksheet import Worksheet
        name, target = wb._sheets[index][0], wb._sheets[index][1].split("/")
        member = "xl/{}/{}".format(target[0], target[-1])
        temp = tempfile.TemporaryFile()
        with wb._zf.open(member, "r") as src:
            shutil.copyfileobj(src, temp, 1024 * 1024)
        temp.seek(0)
        return Worksheet(name=name, fp=temp, rels_fp=None, stringtable=wb.stringtable, debug=wb._debug)
    except (AttributeError, ImportError, TypeError):  # a different pyxlsb version
        return wb.get_sheet(index + 1)


def _iter_xlsb(path: str) -> Iterator[Tuple[str, Iterator[Sequence[Any]]]]:
    from pyxlsb import open_workbook

    with open_workbook(path) as wb:
        for index, name in enumerate(wb.sheets):
            with _open_xlsb_sheet(wb, index) as sheet:
                yield name, ([cell.v for cell in row] for row in sheet.rows(sparse=False))


def _iter_xls(path: str) -> Iterator[Tuple[str, Iterator[Sequence[Any]]]]:
    import xlrd

    book = xlrd.open_workbook(path, on_demand=True)
    try:
        for idx in range(book.nsheets):
            sheet = book.sheet_by_index(idx)

            def rows(sheet=sheet):
                for r in range(sheet.nrows):
                    values = []
                    for cell in sheet.row(r):
                        if cell.ctype == xlrd.XL_CELL_DATE:
                            try:
                                values.append(xlrd.xldate.xldate_as_datetime(cell.value, book.datemode))
                                continue
                            except Exception:
                                pass
                        values.append(cell.value)
                    yield values

            yield sheet.name, rows()
            book.unload_sheet(idx)
    finally:
        book.release_resources()


def _sniff(path: str) -> Optional[str]:
    """Real format from the file's first bytes, so a renamed file still opens with the right reader."""
    try:
        with open(path, "rb") as f:
            head = f.read(8)
    except OSError:
        return None
    if head.startswith(b"\xD0\xCF\x11\xE0"):
        return ".xls"
    if head.startswith(b"PK"):
        try:
            with zipfile.ZipFile(path) as z:
                names = set(z.namelist())
        except zipfile.BadZipFile:
            return None
        if "xl/workbook.bin" in names:
            return ".xlsb"
        if "xl/workbook.xml" in names:
            return ".xlsx"
    return None


def iter_sheets(path: str) -> Iterator[Tuple[str, Iterator[Sequence[Any]]]]:
    ext = os.path.splitext(path)[1].lower()
    if ext not in (".xlsx", ".xlsm", ".xlsb", ".xls"):
        raise ValueError(f"Unsupported file type '{ext}'. Upload .xlsx, .xlsb or .xls")
    ext = _sniff(path) or ext
    if ext == ".xlsb":
        return _iter_xlsb(path)
    if ext == ".xls":
        return _iter_xls(path)
    if ext in (".xlsx", ".xlsm"):
        return _iter_xlsx(path)
    raise ValueError(f"Unsupported file type '{ext}'. Upload .xlsx, .xlsb or .xls")


class SheetRows:
    """Header + remaining rows of the sheet chosen by `score_header`. Call close() when done."""

    def __init__(self, sheet: str, header_row: int, headers: List[str], rows: Iterator[Sequence[Any]], owner: Any = None):
        # `owner` is the sheet generator holding the workbook open; keep a reference
        # so the file isn't closed while rows are still being read.
        self._owner = owner
        self.sheet = sheet
        self.header_row = header_row  # 1-based Excel row number
        self.headers = headers
        self.rows = rows

    def close(self) -> None:
        if self._owner is not None and hasattr(self._owner, "close"):
            self._owner.close()
            self._owner = None


_HEADER_WORDS = ("AGENT", "PROPOSAL", "POLICY", "STATUS", "CODE", "DATE", "RANK", "NAME", "AFYC", "PREMIUM")


def _looks_like_header(cells: List[str]) -> bool:
    """A row of column titles (not data): several cells, at least two of them with header words."""
    filled = [c.upper() for c in cells if c]
    return len(filled) >= 3 and sum(any(w in c for w in _HEADER_WORDS) for c in filled) >= 2


def open_table(path: str, score_header: Callable[[List[str]], int], min_score: int) -> SheetRows:
    """Find the first sheet whose top rows contain a header scoring >= min_score, and return
    a row stream after the best-scoring row (so a "parameters" block above the real table,
    such as "Agent Code: ALL", is not mistaken for the header).

    Raises ValueError if no sheet has a recognisable header. The message only quotes the
    most header-like row of each sheet, never data rows (they may hold personal data).
    """
    seen: List[str] = []
    sheets = iter_sheets(path)
    for sheet_name, rows in sheets:
        top = list(itertools.islice(rows, HEADER_SCAN_ROWS))
        best_idx, best_score, best_headers = -1, 0, []
        hint = None  # most header-looking row, for the error message
        for idx, row in enumerate(top):
            headers = ["" if v is None else str(v).strip() for v in row]
            score = score_header(headers)
            if score > best_score:
                best_idx, best_score, best_headers = idx, score, headers
            if hint is None and _looks_like_header(headers):
                hint = (idx, headers)
        if best_score >= min_score:
            rest = until_blank_run(itertools.chain(top[best_idx + 1:], rows))
            return SheetRows(sheet_name, best_idx + 1, best_headers, rest, owner=sheets)
        if hint:
            seen.append(f"'{sheet_name}' row {hint[0] + 1} has: {', '.join(h for h in hint[1] if h)[:200]}")
        elif top:
            seen.append(f"'{sheet_name}': no recognisable column names")
    if hasattr(sheets, "close"):
        sheets.close()
    detail = "; ".join(seen[:6]) or "the file has no data"
    raise ValueError(f"Could not find the header row in any sheet ({detail})")


def row_dict(headers: List[str], row: Sequence[Any]) -> dict:
    return {h: (row[i] if i < len(row) else None) for i, h in enumerate(headers) if h}


def count_hint(path: str) -> Optional[int]:
    """Best-effort total row count (xlsx only) for progress reporting."""
    if os.path.splitext(path)[1].lower() not in (".xlsx", ".xlsm"):
        return None
    try:
        from openpyxl import load_workbook

        wb = load_workbook(path, read_only=True)
        try:
            return max((ws.max_row or 0) for ws in wb.worksheets) or None
        finally:
            wb.close()
    except Exception:
        return None
