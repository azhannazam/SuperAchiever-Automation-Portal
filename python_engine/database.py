# python_engine/database.py
"""Database access for the import pipeline (Supabase / PostgREST)."""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, Iterable, List, Optional, Tuple

from supabase_client import supabase

logger = logging.getLogger(__name__)

PAGE_SIZE = 1000  # PostgREST max rows per request


def require_client():
    if supabase is None:
        raise RuntimeError("Supabase is not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing)")
    return supabase


def fetch_all(table: str, columns: str = "*", order: str = "id", build: Optional[Callable[[Any], Any]] = None,
              client=None) -> List[dict]:
    """Fetch every row of a table, paging past the 1000-row limit (stable order)."""
    db = client or require_client()
    rows: List[dict] = []
    start = 0
    while True:
        query = db.table(table).select(columns)
        if build:
            query = build(query)
        result = query.order(order).range(start, start + PAGE_SIZE - 1).execute()
        page = result.data or []
        rows.extend(page)
        if len(page) < PAGE_SIZE:
            return rows
        start += PAGE_SIZE


def count_rows(table: str, client=None, build: Optional[Callable[[Any], Any]] = None) -> int:
    """Exact row count without downloading rows."""
    db = client or require_client()
    query = db.table(table).select("*", count="exact", head=True)
    if build:
        query = build(query)
    result = query.execute()
    return int(getattr(result, "count", 0) or 0)


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class TransferResolver:
    """Resolves who gets credit for an agent's case on a given date.

    Only agents that appear in agent_transfers can be credited to someone else, so the
    `get_credited_agent` database function is called just for them (cached), instead of
    once per row as before.
    """

    def __init__(self, client=None):
        self.db = client or require_client()
        self._cache: Dict[Tuple[str, str], str] = {}
        try:
            rows = fetch_all("agent_transfers", "agent_code", client=self.db)
            self.transferred = {str(r["agent_code"]).strip().upper() for r in rows if r.get("agent_code")}
        except Exception as exc:  # table missing etc. -> no transfers
            logger.warning("Could not load agent_transfers (%s); assuming no transfers", exc)
            self.transferred = set()

    def credited_agent(self, agent_code: str, on_date: Optional[str]) -> str:
        if agent_code.upper() not in self.transferred:
            return agent_code
        if not on_date:  # no usable submission date: use today (Malaysia), as the old importer did
            on_date = (datetime.now(timezone.utc) + timedelta(hours=8)).date().isoformat()
        key = (agent_code, on_date[:10])
        if key not in self._cache:
            try:
                result = self.db.rpc("get_credited_agent",
                                     {"p_agent_code": agent_code, "p_submission_date": on_date[:10]}).execute()
                self._cache[key] = (result.data or agent_code) if isinstance(result.data, str) else agent_code
            except Exception as exc:
                logger.error("get_credited_agent failed for %s: %s", agent_code, exc)
                self._cache[key] = agent_code
        return self._cache[key]


def upsert_rows(table: str, rows: List[dict], on_conflict: str, client=None) -> Tuple[int, List[str]]:
    """Upsert a batch. If the batch fails, retry row by row so one bad row can't sink the rest.

    All rows must have the same keys (PostgREST requirement for bulk upserts).
    Returns (rows_saved, error_messages).
    """
    saved_keys, errors = _upsert_keys(table, rows, on_conflict, client)
    return len(saved_keys), errors


def _upsert_keys(table: str, rows: List[dict], on_conflict: str, client=None) -> Tuple[List[Any], List[str]]:
    """Like upsert_rows, but returns the conflict keys that were saved."""
    if not rows:
        return [], []
    db = client or require_client()
    keys = set(rows[0])
    assert all(set(r) == keys for r in rows), "bulk upsert rows must share the same keys"
    try:
        db.table(table).upsert(rows, on_conflict=on_conflict).execute()
        return [r.get(on_conflict) for r in rows], []
    except Exception as batch_error:
        logger.warning("Batch upsert of %d rows failed (%s); retrying row by row", len(rows), batch_error)
    saved, errors = [], []
    for row in rows:
        try:
            db.table(table).upsert(row, on_conflict=on_conflict).execute()
            saved.append(row.get(on_conflict))
        except Exception as exc:
            errors.append(f"{row.get(on_conflict)}: {exc}")
    return saved, errors


class BatchWriter:
    """Buffers rows keyed by a unique column and upserts them in batches.

    A key seen again while still buffered replaces the earlier row ("last row wins"),
    so a single upsert statement never contains the same key twice.
    """

    def __init__(self, table: str, key: str, batch_size: int = 500, client=None):
        self.table, self.key, self.batch_size, self.client = table, key, batch_size, client
        self.buffer: Dict[str, dict] = {}
        self.saved = 0              # rows written (a key written in two batches counts twice)
        self.saved_keys: set = set()  # distinct keys now in the table from this import
        self.duplicates_merged = 0
        self.errors: List[str] = []

    def add(self, row: dict) -> None:
        k = row[self.key]
        if k in self.buffer:
            self.duplicates_merged += 1
        self.buffer[k] = row
        if len(self.buffer) >= self.batch_size:
            self.flush()

    def flush(self) -> None:
        if not self.buffer:
            return
        saved, errors = _upsert_keys(self.table, list(self.buffer.values()), self.key, client=self.client)
        self.saved += len(saved)
        self.saved_keys.update(saved)
        self.errors.extend(errors)
        self.buffer = {}


def chunked(items: List[Any], size: int) -> Iterable[List[Any]]:
    for i in range(0, len(items), size):
        yield items[i:i + size]
