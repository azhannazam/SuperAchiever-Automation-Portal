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

url = os.getenv("SUPABASE_URL") or os.getenv("VITE_SUPABASE_URL")
key = os.getenv("SUPABASE_SERVICE_ROLE_KEY")

if not url or not key:
    print("⚠️ WARNING: Missing Supabase credentials (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY)")
    supabase = None
else:
    supabase = create_client(url, key)
    print("✅ Supabase client initialised")
