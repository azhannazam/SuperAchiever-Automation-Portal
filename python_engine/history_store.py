# python_engine/history_store.py
"""Upload history + job status.

Stored in the Supabase table `upload_history` (survives server restarts on free
hosting). Falls back to uploads/history.json if that table doesn't exist yet.
"""
from __future__ import annotations

import json
import logging
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from database import require_client

logger = logging.getLogger(__name__)

LOCAL_FILE = Path(__file__).parent / "uploads" / "history.json"
_lock = threading.Lock()


def _is_missing_table(exc: Exception) -> bool:
    text = str(exc)
    return any(marker in text for marker in ("PGRST205", "42P01", "does not exist", "Could not find the table"))


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _to_api(row: Dict[str, Any]) -> Dict[str, Any]:
    """Shape returned to the frontend (keeps the old field names)."""
    return {
        "id": row.get("id"),
        "fileName": row.get("file_name"),
        "uploadDate": row.get("upload_date"),
        "status": row.get("status"),
        "progress": row.get("progress", 0),
        "stage": row.get("stage"),
        "records": row.get("records", 0) or 0,
        "type": row.get("type"),
        "file_size_mb": float(row["file_size_mb"]) if row.get("file_size_mb") is not None else None,
        "error": row.get("error"),
        "details": row.get("details") or {},
        "finishedAt": row.get("finished_at"),
    }


class HistoryStore:
    def __init__(self, client=None):
        self.client = client
        self._use_db: Optional[bool] = None
        # Final status of jobs whose history row could not be written (DB hiccup):
        # kept in memory so the status endpoint still reports the real outcome.
        self._final: Dict[str, Dict[str, Any]] = {}

    # -- backend selection -------------------------------------------------
    def _db_available(self) -> bool:
        """Use Supabase unless the upload_history table does not exist. A temporary error
        (network, timeout) is not cached, so the next call checks again."""
        if self._use_db is None:
            try:
                (self.client or require_client()).table("upload_history").select("id").limit(1).execute()
                self._use_db = True
            except Exception as exc:
                if _is_missing_table(exc):
                    logger.warning("upload_history table does not exist; using local %s", LOCAL_FILE)
                    self._use_db = False
                else:
                    logger.warning("upload_history check failed (%s); will retry", exc)
                    return True  # assume the DB; the operation itself reports/handles the error
        return self._use_db

    # -- local JSON fallback -----------------------------------------------
    def _read_local(self) -> List[Dict[str, Any]]:
        if not LOCAL_FILE.exists():
            return []
        try:
            data = json.loads(LOCAL_FILE.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return []
        rows = []
        for e in data if isinstance(data, list) else []:
            if not isinstance(e, dict) or not e.get("id"):
                continue
            # accept both the new row shape and the legacy API shape
            rows.append({
                "id": e.get("id"), "type": e.get("type"), "file_name": e.get("file_name") or e.get("fileName"),
                "status": e.get("status"), "progress": e.get("progress", 100 if e.get("status") != "processing" else 0),
                "stage": e.get("stage"), "records": e.get("records", 0), "file_size_mb": e.get("file_size_mb"),
                "error": e.get("error"), "details": e.get("details") or {},
                "upload_date": e.get("upload_date") or e.get("uploadDate"), "finished_at": e.get("finished_at"),
            })
        return rows

    def _write_local(self, rows: List[Dict[str, Any]]) -> None:
        LOCAL_FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp = LOCAL_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(rows[:100], default=str), encoding="utf-8")
        tmp.replace(LOCAL_FILE)

    # -- public API ----------------------------------------------------------
    def start(self, job_id: str, job_type: str, file_name: str, file_size_mb: float, user_id: Optional[str] = None) -> None:
        row = {"id": job_id, "type": job_type, "file_name": file_name, "status": "processing", "progress": 5,
               "stage": "Queued", "records": 0, "file_size_mb": round(file_size_mb, 2), "details": {},
               "upload_date": _now()}
        if user_id:
            row["uploaded_by"] = user_id
        self._save(row)

    def progress(self, job_id: str, progress: int, stage: str) -> None:
        self._update(job_id, {"progress": int(progress), "stage": stage})

    def finish(self, job_id: str, records: int, details: Dict[str, Any]) -> None:
        self._final_update(job_id, {"status": "success", "progress": 100, "stage": "Complete",
                                    "records": int(records), "details": details, "finished_at": _now()})

    def fail(self, job_id: str, error: str, details: Optional[Dict[str, Any]] = None) -> None:
        self._final_update(job_id, {"status": "error", "progress": 0, "stage": "Failed", "error": error[:2000],
                                    "details": details or {}, "finished_at": _now()})

    def get(self, job_id: str) -> Optional[Dict[str, Any]]:
        entry = None
        try:
            if self._db_available():
                res = (self.client or require_client()).table("upload_history").select("*") \
                    .eq("id", job_id).limit(1).execute()
                entry = _to_api(res.data[0]) if res.data else None
            else:
                with _lock:
                    entry = next((_to_api(r) for r in self._read_local() if r["id"] == job_id), None)
        except Exception as exc:
            if job_id not in self._final:
                raise
            logger.warning("Could not read history for %s (%s); using in-memory status", job_id, exc)
        if job_id in self._final:
            entry = {**(entry or _to_api({"id": job_id})), **_to_api({"id": job_id, **self._final[job_id]})}
        return entry

    def list(self, limit: int = 20, status: Optional[str] = None, type: Optional[str] = None) -> List[Dict[str, Any]]:
        """Newest first. Optional filters: status (success/error/processing), type (report_316/master_import)."""
        limit = max(1, min(int(limit), 100))
        if self._db_available():
            q = (self.client or require_client()).table("upload_history").select("*")
            if status:
                q = q.eq("status", status)
            if type:
                q = q.eq("type", type)
            res = q.order("upload_date", desc=True).limit(limit).execute()
            return [self._with_final(_to_api(r)) for r in res.data or []]
        with _lock:
            rows = sorted(self._read_local(), key=lambda r: r.get("upload_date") or "", reverse=True)
        rows = [r for r in rows if (not status or r.get("status") == status) and (not type or r.get("type") == type)]
        return [self._with_final(_to_api(r)) for r in rows[:limit]]

    def _with_final(self, entry: Dict[str, Any]) -> Dict[str, Any]:
        """Apply a final status that could not be written to storage."""
        final = self._final.get(entry.get("id"))
        return {**entry, **_to_api({"id": entry["id"], **final})} if final else entry

    def mark_interrupted(self) -> None:
        """On startup: jobs still 'processing' were killed by a restart."""
        try:
            if self._db_available():
                (self.client or require_client()).table("upload_history").update(
                    {"status": "error", "stage": "Failed", "error": "Server restarted while processing. Please upload again.",
                     "finished_at": _now()}).eq("status", "processing").execute()
            else:
                with _lock:
                    rows = self._read_local()
                    for r in rows:
                        if r["status"] == "processing":
                            r.update(status="error", stage="Failed", error="Server restarted while processing. Please upload again.")
                    self._write_local(rows)
        except Exception as exc:
            logger.warning("Could not mark interrupted jobs: %s", exc)

    # -- internals -----------------------------------------------------------
    def _save(self, row: Dict[str, Any]) -> None:
        if self._db_available():
            (self.client or require_client()).table("upload_history").upsert(row, on_conflict="id").execute()
            return
        with _lock:
            rows = [r for r in self._read_local() if r["id"] != row["id"]]
            row = {k: v for k, v in row.items() if k != "uploaded_by"}
            self._write_local([row] + rows)

    def _final_update(self, job_id: str, changes: Dict[str, Any], attempts: int = 3) -> None:
        """Record a job's final status, retrying so it is not left 'processing' after a DB blip."""
        for attempt in range(attempts):
            if self._update(job_id, changes):
                self._final.pop(job_id, None)
                return
            time.sleep(0.5 * (2 ** attempt))
        self._final[job_id] = changes

    def _update(self, job_id: str, changes: Dict[str, Any]) -> bool:
        try:
            if self._db_available():
                (self.client or require_client()).table("upload_history").update(changes).eq("id", job_id).execute()
                return True
            with _lock:
                rows = self._read_local()
                for r in rows:
                    if r["id"] == job_id:
                        r.update(changes)
                self._write_local(rows)
            return True
        except Exception as exc:  # history must never break an import
            logger.error("Could not update history for %s: %s", job_id, exc)
            return False
