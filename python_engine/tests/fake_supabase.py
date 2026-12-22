"""In-memory stand-in for the supabase-py client, with PostgREST's rules that bit us:
- max 1000 rows per request
- bulk upsert rows must all have the same keys (PGRST102)
- one upsert statement can't contain the same conflict key twice (Postgres 21000)
"""
from __future__ import annotations

import copy
import uuid
from types import SimpleNamespace
from typing import Any, Dict, List

MAX_ROWS = 1000


class FakeError(Exception):
    pass


class Query:
    def __init__(self, db: "FakeSupabase", table: str):
        self.db, self.table = db, table
        self.filters: List = []
        self.op = "select"
        self.payload: Any = None
        self.on_conflict = None
        self._order = None
        self._range = None
        self._limit = None
        self._count = None
        self._head = False

    # builders
    def select(self, _cols="*", count=None, head=False):
        self.op, self._count, self._head = "select", count, head
        return self

    def eq(self, col, val):
        self.filters.append(lambda r: r.get(col) == val)
        return self

    def in_(self, col, vals):
        self.filters.append(lambda r: r.get(col) in vals)
        return self

    def ilike(self, col, pattern):
        needle = pattern.strip("%").lower()
        self.filters.append(lambda r: needle in str(r.get(col) or "").lower())
        return self

    def order(self, col, desc=False, nullsfirst=None):
        # Postgres default: NULLS LAST for ASC, NULLS FIRST for DESC
        self._order = (col, desc, desc if nullsfirst is None else nullsfirst)
        return self

    def range(self, start, end):
        self._range = (start, end)
        return self

    def limit(self, n):
        self._limit = n
        return self

    def upsert(self, payload, on_conflict=None):
        self.op, self.payload, self.on_conflict = "upsert", payload, on_conflict
        return self

    def insert(self, payload):
        self.op, self.payload = "insert", payload
        return self

    def update(self, payload):
        self.op, self.payload = "update", payload
        return self

    def delete(self):
        self.op = "delete"
        return self

    def _match(self, row):
        return all(f(row) for f in self.filters)

    def execute(self):
        self.db.calls.append((self.table, self.op))
        if self.table in self.db.missing_tables:
            raise FakeError(f"relation public.{self.table} does not exist")
        rows = self.db.tables.setdefault(self.table, [])
        if self.op == "select":
            out = [copy.deepcopy(r) for r in rows if self._match(r)]
            if self._order:
                col, desc, nulls_first = self._order
                vals = [r for r in out if r.get(col) is not None]
                nulls = [r for r in out if r.get(col) is None]
                vals.sort(key=lambda r: str(r.get(col)), reverse=desc)
                out = nulls + vals if nulls_first else vals + nulls
            count = len(out)
            if self._range:
                out = out[self._range[0]: self._range[1] + 1]
            if self._limit is not None:
                out = out[: self._limit]
            out = out[:MAX_ROWS]
            return SimpleNamespace(data=[] if self._head else out, count=count if self._count else None)
        if self.op in ("upsert", "insert"):
            items = self.payload if isinstance(self.payload, list) else [self.payload]
            if len(items) > 1 and any(set(i) != set(items[0]) for i in items):
                raise FakeError("PGRST102 All object keys must match")
            if self.op == "upsert":
                keys = [i.get(self.on_conflict) for i in items]
                if len(keys) != len(set(keys)):
                    raise FakeError("ON CONFLICT DO UPDATE command cannot affect row a second time")
            for bad in self.db.reject_values:
                if any(bad in map(str, i.values()) for i in items):
                    raise FakeError(f"invalid input value {bad}")
            for item in items:
                item = copy.deepcopy(item)
                existing = next((r for r in rows if self.on_conflict and r.get(self.on_conflict) == item.get(self.on_conflict)), None)
                if existing is not None:
                    existing.update(item)
                else:
                    item.setdefault("id", str(uuid.uuid4()))
                    item.setdefault("created_at", "2026-01-01T00:00:00+00:00")
                    rows.append(item)
            return SimpleNamespace(data=copy.deepcopy(items), count=None)
        if self.op == "update":
            hit = [r for r in rows if self._match(r)]
            for r in hit:
                r.update(copy.deepcopy(self.payload))
            return SimpleNamespace(data=copy.deepcopy(hit), count=None)
        if self.op == "delete":
            keep = [r for r in rows if not self._match(r)]
            removed = len(rows) - len(keep)
            self.db.tables[self.table] = keep
            return SimpleNamespace(data=[None] * removed, count=None)
        raise AssertionError(self.op)


class FakeSupabase:
    def __init__(self, tables: Dict[str, List[dict]] | None = None):
        self.tables: Dict[str, List[dict]] = copy.deepcopy(tables or {})
        self.missing_tables = set()
        self.reject_values = set()
        self.calls: List = []
        self.rpc_calls: List = []
        self.credit_map: Dict[str, str] = {}

    def table(self, name):
        return Query(self, name)

    def rpc(self, name, params):
        self.rpc_calls.append((name, params))
        return SimpleNamespace(execute=lambda: SimpleNamespace(data=self.credit_map.get(params["p_agent_code"], params["p_agent_code"])))
