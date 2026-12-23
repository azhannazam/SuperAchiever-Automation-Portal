"""Test setup: never talk to the real Supabase project."""
import os
import sys
from pathlib import Path

# Make python_engine importable and make sure no real credentials are used.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
os.environ["SUPABASE_URL"] = ""
os.environ["VITE_SUPABASE_URL"] = ""
os.environ["SUPABASE_SERVICE_ROLE_KEY"] = ""
import dotenv  # noqa: E402

dotenv.load_dotenv = lambda *a, **k: False  # don't read the real .env in tests

# The existing API tests exercise behaviour behind the admin check; tests/test_auth.py
# turns it back on to test the check itself.
os.environ["AUTH_DISABLED"] = "1"
