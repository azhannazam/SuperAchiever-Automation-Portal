# python_engine/api.py
"""SuperAchiever data-processing API (FastAPI).

Run locally:  uvicorn api:app --reload --port 8000   (from the python_engine folder)
"""
from __future__ import annotations

import logging
import os
import re
import threading
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Dict, Optional

import aiofiles
from fastapi import BackgroundTasks, Depends, FastAPI, File, HTTPException, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse

from auth import auth_disabled, require_admin
from database import count_rows, fetch_all, require_client
from excel_bot import ImportFailed, process_report_316
from history_store import HistoryStore
from import_master import import_agent_master
from status_rules import is_afyc_eligible


logger = logging.getLogger("api")

BASE_DIR = Path(__file__).parent
UPLOAD_DIR = BASE_DIR / "uploads"
LOGS_DIR = BASE_DIR / "logs"
UPLOAD_DIR.mkdir(exist_ok=True)
LOGS_DIR.mkdir(exist_ok=True)

MAX_FILE_SIZE = int(os.getenv("MAX_UPLOAD_MB", "100")) * 1024 * 1024
ALLOWED_EXTENSIONS = (".xlsx", ".xlsb", ".xls")

history = HistoryStore()
# One import at a time: keeps memory within small free-tier servers and avoids two
# imports writing the same rows concurrently.
_import_lock = threading.Lock()
_current_job: Optional[str] = None  # id of the import running in this process


@asynccontextmanager
async def lifespan(_app: FastAPI):
    history.mark_interrupted()
    yield


# The interactive API docs list every route; only offer them when asked (local dev).
_docs = os.getenv("ENABLE_API_DOCS", "").strip().lower() in ("1", "true", "yes")
app = FastAPI(title="SuperAchiever Data Processing API", lifespan=lifespan,
              docs_url="/docs" if _docs else None, redoc_url=None,
              openapi_url="/openapi.json" if _docs else None)

if auth_disabled():
    logger.warning("AUTH_DISABLED is on: the upload API accepts anyone. Never use this in production.")

_PUBLIC_PATHS = {"/", "/api/health"}


@app.middleware("http")
async def admin_gate(request: Request, call_next):
    """Refuse non-admins before an upload body is read (the route dependency alone runs
    only after FastAPI has parsed the whole multipart form), and refuse oversized bodies
    up front. CORS is added after this, so it wraps these responses too."""
    path = request.url.path
    if request.method != "OPTIONS" and path.startswith("/api") and path not in _PUBLIC_PATHS:
        length = request.headers.get("content-length")
        if length and length.isdigit() and int(length) > MAX_FILE_SIZE + 1024 * 1024:
            return JSONResponse(status_code=413, content={
                "detail": f"File too large. Maximum size is {MAX_FILE_SIZE // (1024 * 1024)}MB"})
        try:
            await run_in_threadpool(require_admin, request.headers.get("authorization"))
        except HTTPException as exc:
            return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})
    return await call_next(request)


# Every route except "/" and "/api/health" needs an admin's Supabase login token.
ADMIN = Depends(require_admin)

# Websites allowed to call this API. Set ALLOWED_ORIGINS to the deployed site's address
# (comma-separated). The default covers only the local dev server.
_origins = [o.strip().rstrip("/") for o in os.getenv(
    "ALLOWED_ORIGINS", "http://localhost:8080,http://127.0.0.1:8080").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


# --- helpers ---------------------------------------------------------------

def safe_display_name(name: str) -> str:
    """File name for display/history only: no folders, no control characters."""
    base = os.path.basename((name or "").replace("\\", "/"))
    return re.sub(r"[\x00-\x1f]", "", base)[:200] or "upload"


def check_extension(name: str) -> str:
    ext = os.path.splitext(name)[1].lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=400, detail="Invalid file type. Please upload a .xlsx, .xlsb or .xls file")
    return ext


async def save_upload(file: UploadFile) -> tuple[Path, float, str]:
    """Save to a random server-side name (never the user's file name). Returns (path, size_mb, display_name)."""
    display = safe_display_name(file.filename or "")
    ext = check_extension(display)
    path = UPLOAD_DIR / f"{uuid.uuid4().hex}{ext}"
    total = 0
    try:
        async with aiofiles.open(path, "wb") as out:
            while chunk := await file.read(1024 * 1024):
                total += len(chunk)
                if total > MAX_FILE_SIZE:
                    raise HTTPException(status_code=413,
                                        detail=f"File too large. Maximum size is {MAX_FILE_SIZE // (1024 * 1024)}MB")
                await out.write(chunk)
    except BaseException:
        path.unlink(missing_ok=True)
        raise
    if total == 0:
        path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="The uploaded file is empty")
    return path, total / (1024 * 1024), display


def new_job_id(kind: str) -> str:
    return f"{datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')}_{kind}_{uuid.uuid4().hex[:6]}"


def run_job(job_id: str, path: Path, worker: Callable[..., Dict]) -> None:
    """Background job wrapper: progress + real success/failure into history, always clean up."""
    global _current_job
    try:
        try:
            def progress(pct: int, stage: str) -> None:
                history.progress(job_id, pct, stage)

            result = worker(str(path), progress=progress)
            if not isinstance(result, dict):
                raise ImportFailed("The import finished without a result.")
            history.finish(job_id, result.get("records", 0), result)
        except ImportFailed as exc:
            history.fail(job_id, str(exc))
        except BaseException as exc:  # unexpected (also SystemExit etc.): never leave the job "processing"
            logger.exception("Job %s crashed", job_id)
            history.fail(job_id, f"Unexpected error: {exc}")
            if not isinstance(exc, Exception):
                raise
        finally:
            try:
                path.unlink(missing_ok=True)
            except OSError as exc:  # e.g. Windows file still locked; never keep the import lock because of it
                logger.warning("Could not delete upload %s: %s", path.name, exc)
    finally:
        _current_job = None
        _import_lock.release()


def start_job(background: BackgroundTasks, job_type: str, path: Path, size_mb: float, display: str,
              worker: Callable[..., Dict]) -> Dict:
    if not _import_lock.acquire(blocking=False):
        path.unlink(missing_ok=True)
        raise HTTPException(status_code=409, detail="Another upload is still processing. Please wait for it to finish.")
    global _current_job
    try:
        job_id = new_job_id("316" if job_type == "report_316" else "MASTER")
        history.start(job_id, job_type, display, size_mb)
        _current_job = job_id
    except Exception:
        _import_lock.release()
        path.unlink(missing_ok=True)
        raise
    background.add_task(run_job, job_id, path, worker)
    return {
        "job_id": job_id,
        "status": "processing",
        "message": f"File uploaded ({size_mb:.2f}MB). Processing in background.",
        "filename": display,
        "file_size_mb": round(size_mb, 2),
    }


# --- endpoints -------------------------------------------------------------

@app.get("/")
async def root():
    return {"message": "SuperAchiever Data Processing API", "status": "running",
            "endpoints": ["/api/health", "/api/stats", "/api/total-production", "/api/process-report-316",
                          "/api/import-agent-master", "/api/history", "/api/processing-status/{job_id}",
                          "/api/download-latest/{filename}", "/api/recent-cases"]}


@app.get("/api/health")
def health_check():
    try:
        count_rows("profiles")
        return {"status": "healthy", "supabase": "connected", "timestamp": datetime.now(timezone.utc).isoformat()}
    except Exception as exc:
        # Public endpoint (keep-alive pings): log the detail, don't return it.
        logger.warning("Health check could not reach Supabase: %s", exc)
        return {"status": "degraded", "supabase": "unreachable", "timestamp": datetime.now(timezone.utc).isoformat()}


@app.get("/api/stats", dependencies=[ADMIN])
def get_stats():
    try:
        latest = require_client().table("cases").select("submission_date_timestamp") \
            .order("submission_date_timestamp", desc=True, nullsfirst=False).limit(1).execute()
        return {
            "totalAgents": count_rows("profiles"),
            "totalCases": count_rows("cases"),
            "lastUpdated": latest.data[0]["submission_date_timestamp"] if latest.data else None,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
    except Exception as exc:
        logger.error("stats failed: %s", exc)
        raise HTTPException(status_code=503, detail=f"Database unavailable: {exc}")


@app.get("/api/total-production", dependencies=[ADMIN])
def get_total_production():
    """Total AFYC using the same rule as the website (approved + pending incl. postponed)."""
    try:
        rows = fetch_all("cases", "premium,status")
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Database unavailable: {exc}")
    eligible = [r for r in rows if is_afyc_eligible(r.get("status"))]
    return {"total": round(sum(float(r.get("premium") or 0) for r in eligible), 2), "count": len(eligible),
            "allCases": len(rows)}


@app.post("/api/process-report-316", dependencies=[ADMIN])
async def process_report_316_endpoint(background_tasks: BackgroundTasks, file: UploadFile = File(...)):
    path, size_mb, display = await save_upload(file)
    return start_job(background_tasks, "report_316", path, size_mb, display, process_report_316)


@app.post("/api/import-agent-master", dependencies=[ADMIN])
async def import_agent_master_endpoint(background_tasks: BackgroundTasks, file: UploadFile = File(...)):
    path, size_mb, display = await save_upload(file)
    return start_job(background_tasks, "master_import", path, size_mb, display, import_agent_master)


@app.get("/api/processing-status/{job_id}", dependencies=[ADMIN])
def get_processing_status(job_id: str):
    running_before = _current_job  # read BEFORE the history row, so a job finishing meanwhile isn't "orphaned"
    entry = history.get(job_id)
    if not entry:
        return {"status": "not_found"}
    if entry["status"] == "processing" and job_id != running_before:
        entry = history.get(job_id) or entry  # it may have just finished: read once more
    status = {"processing": "processing", "success": "completed", "error": "failed"}.get(entry["status"], entry["status"])
    error = entry.get("error")
    if status == "processing" and job_id != running_before and job_id != _current_job:
        # Not running in this process and never marked finished (server restart, lost write).
        # NOTE: assumes one backend process (uvicorn with a single worker).
        status, error = "failed", error or "The import stopped unexpectedly. Check the data, then upload again."
    return {"status": status, "progress": entry.get("progress", 0), "stage": entry.get("stage"),
            "records": entry.get("records", 0), "error": error, "details": entry.get("details") or {}}


@app.get("/api/history", dependencies=[ADMIN])
def get_history(limit: int = 20, status: Optional[str] = None, type: Optional[str] = None):
    """Upload history, newest first. e.g. ?status=success&type=report_316 for the last good case upload."""
    return history.list(limit, status=status, type=type)


@app.get("/api/download-latest/{filename}", dependencies=[ADMIN])
def download_latest(filename: str):
    """Download a generated report (e.g. the missing-agent-codes list). Only files in logs/."""
    name = os.path.basename(filename)
    if name != filename or not re.fullmatch(r"[A-Za-z0-9_.\-]+\.txt", name):
        raise HTTPException(status_code=400, detail="Invalid file name")
    path = LOGS_DIR / name
    if not path.is_file():
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(path=path, filename=name, media_type="text/plain")


@app.get("/api/recent-cases", dependencies=[ADMIN])
def get_recent_cases(limit: int = 10):
    limit = max(1, min(limit, 100))
    try:
        result = require_client().table("cases").select("*") \
            .order("submission_date_timestamp", desc=True, nullsfirst=False).limit(limit).execute()
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Database unavailable: {exc}")
    return {"cases": result.data, "count": len(result.data)}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("api:app", host="0.0.0.0", port=int(os.getenv("PORT", "8000")), reload=False)
