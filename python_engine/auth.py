"""Admin-only access to the upload API.

The website sends the signed-in user's Supabase access token as
`Authorization: Bearer <token>`. The token is checked with Supabase Auth, then the
user must have role 'admin' in public.user_roles. Results are cached briefly so a
page that polls job status doesn't hit Supabase on every request.
"""
from __future__ import annotations

import hashlib
import logging
import os
import threading
import time
from typing import Callable, Dict, Optional, Tuple

from fastapi import Header, HTTPException

from database import require_client

logger = logging.getLogger(__name__)

CACHE_SECONDS = 60
_cache: Dict[str, Tuple[float, str]] = {}  # token hash -> (expires_at, user_id)
_lock = threading.Lock()


def auth_disabled() -> bool:
    """Only for local development and tests: AUTH_DISABLED=1 skips the admin check."""
    return os.getenv("AUTH_DISABLED", "").strip().lower() in ("1", "true", "yes")


def _default_lookup(token: str) -> Optional[str]:
    """Return the user id if the token is valid and the user is an admin, else None."""
    db = require_client()
    try:
        resp = db.auth.get_user(token)
    except Exception as exc:  # invalid/expired token raises
        logger.info("Rejected token: %s", type(exc).__name__)
        return None
    user = getattr(resp, "user", None)
    if not user or not getattr(user, "id", None):
        return None
    rows = db.table("user_roles").select("role").eq("user_id", user.id).limit(1).execute().data or []
    return user.id if rows and rows[0].get("role") == "admin" else None


# Swappable in tests.
lookup_admin: Callable[[str], Optional[str]] = _default_lookup


def require_admin(authorization: Optional[str] = Header(default=None)) -> str:
    """FastAPI dependency: 401 without a valid token, 403 for signed-in non-admins."""
    if auth_disabled():
        return "dev"
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Sign in as an admin to use this.")
    token = authorization[7:].strip()
    if not token:
        raise HTTPException(status_code=401, detail="Sign in as an admin to use this.")

    key = hashlib.sha256(token.encode()).hexdigest()
    now = time.monotonic()
    with _lock:
        hit = _cache.get(key)
        if hit and hit[0] > now:
            return hit[1]

    try:
        user_id = lookup_admin(token)
    except Exception as exc:
        logger.error("Admin check failed: %s", exc)
        raise HTTPException(status_code=503, detail="Couldn't verify your login right now. Try again.")
    if not user_id:
        raise HTTPException(status_code=403, detail="Only admins can use this.")

    with _lock:
        if len(_cache) > 500:
            _cache.clear()
        _cache[key] = (now + CACHE_SECONDS, user_id)
    return user_id


def clear_cache() -> None:
    with _lock:
        _cache.clear()
