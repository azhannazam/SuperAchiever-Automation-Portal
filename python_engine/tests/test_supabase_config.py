"""Pasted dashboard values are cleaned, and a bad URL fails with a clear message (no secrets)."""
import importlib
import sys

import pytest


def load(monkeypatch, url, key="k" * 40):
    monkeypatch.setenv("SUPABASE_URL", url)
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", key)
    calls = []
    import supabase as sb
    monkeypatch.setattr(sb, "create_client", lambda u, k: calls.append((u, k)) or object())
    sys.modules.pop("supabase_client", None)
    mod = importlib.import_module("supabase_client")
    return mod, calls


def test_quotes_spaces_and_trailing_parts_are_removed(monkeypatch):
    mod, calls = load(monkeypatch, '  "https://abc.supabase.co/rest/v1/" ')
    assert calls == [("https://abc.supabase.co", "k" * 40)]


def test_key_in_url_box_gives_clear_error_without_echoing_it(monkeypatch):
    secret = "eyJhbGciOiJIUzI1NiJ9.secret"
    with pytest.raises(SystemExit) as exc:
        load(monkeypatch, secret)
    assert "Project URL" in str(exc.value) and secret not in str(exc.value)


def teardown_module():
    sys.modules.pop("supabase_client", None)
