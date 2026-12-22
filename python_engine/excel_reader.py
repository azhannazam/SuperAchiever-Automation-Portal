# python_engine/excel_reader.py
"""Stream rows from .xlsx / .xlsb / .xls files with low memory use.

The whole sheet is never loaded into a DataFrame: rows are yielded one by one,
so very large reports (1M rows, ~100MB) fit in a small (512MB) server.
"""
from __future__ import annotations

import os
from typing import Any, Callable, Iterator, List, Optional, Sequence, Tuple

HEADER_SCAN_ROWS = 30


def _iter_xlsx(path: str) -> Iterator[Tuple[str, Iterator[Sequence[Any]]]]:
    from openpyxl import load_workbook

    wb = load_workbook(path, read_only=True, data_only=True)
    try:
        for ws in wb.worksheets:
            yield ws.title, ws.iter_rows(values_only=True)
    finally:
        wb.close()


def _iter_xlsb(path: str) -> Iterator[Tuple[str, Iterator[Sequence[Any]]]]:
    from pyxlsb import open_workbook

    with open_workbook(path) as wb:
        for name in wb.sheets:
            with wb.get_sheet(name) as sheet:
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


def iter_sheets(path: str) -> Iterator[Tuple[str, Iterator[Sequence[Any]]]]:
    ext = os.path.splitext(path)[1].lower()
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


def open_table(path: str, score_header: Callable[[List[str]], int], min_score: int) -> SheetRows:
    """Find the first sheet/row whose header scores >= min_score and return a row stream after it.

    Raises ValueError (with what was seen) if no sheet has a recognisable header.
    """
    seen: List[str] = []
    sheets = iter_sheets(path)
    for sheet_name, rows in sheets:
        for idx in range(HEADER_SCAN_ROWS):
            try:
                row = next(rows)
            except StopIteration:
                break
            headers = ["" if v is None else str(v).strip() for v in row]
            score = score_header(headers)
            if score >= min_score:
                return SheetRows(sheet_name, idx + 1, headers, rows, owner=sheets)
            if idx < 3 and any(headers):
                seen.append(f"{sheet_name}!row{idx + 1}: {', '.join(h for h in headers if h)[:200]}")
    if hasattr(sheets, "close"):
        sheets.close()
    detail = "; ".join(seen[:6]) or "no data found"
    raise ValueError(f"Could not find the header row in any sheet. First rows seen: {detail}")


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
