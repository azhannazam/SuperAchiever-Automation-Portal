# python_engine/supabase_client.py
# Single shared Supabase client for the whole backend.
import os
import sys
from pathlib import Path

from dotenv import load_dotenv
from supabase import create_client

# Windows consoles default to cp1252 and crash on the emoji used in log lines.
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass

# Local dev: read the root .env. On a host (Render etc.) real env vars win.
env_path = Path(__file__).parent.parent / ".env"
load_dotenv(dotenv_path=env_path, override=False)

def _clean(value):
    """Settings pasted into a hosting dashboard often carry quotes, spaces or a trailing slash."""
    if value is None:
        return None
    value = value.strip().strip('"').strip("'").strip()
    return value or None


url = _clean(os.getenv("SUPABASE_URL")) or _clean(os.getenv("VITE_SUPABASE_URL"))
key = _clean(os.getenv("SUPABASE_SERVICE_ROLE_KEY"))
if url:
    url = url.rstrip("/")
    for suffix in ("/rest/v1", "/auth/v1"):  # a copied API endpoint instead of the project URL
        if url.endswith(suffix):
            url = url[: -len(suffix)]

if not url or not key:
    print("⚠️ WARNING: Missing Supabase credentials (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY)")
    supabase = None
elif not url.startswith(("https://", "http://")):
    # Never print the value itself: it may be a key pasted into the wrong box.
    raise SystemExit(
        "SUPABASE_URL is not a web address. It must look like https://<project>.supabase.co "
        "(Supabase -> Project Settings -> API -> Project URL), without quotes."
    )
else:
    try:
        supabase = create_client(url, key)
    except Exception as exc:
        raise SystemExit(
            f"Could not set up Supabase ({type(exc).__name__}: {exc}). Check that SUPABASE_URL is the "
            "Project URL (https://<project>.supabase.co) and SUPABASE_SERVICE_ROLE_KEY is the service_role key."
        ) from None
    print("✅ Supabase client initialised")
