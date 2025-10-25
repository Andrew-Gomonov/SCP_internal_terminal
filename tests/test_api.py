# tests/test_api.py
import os
from contextlib import contextmanager

import pytest

from backend import fetcher
from backend.app import app


@pytest.fixture(autouse=True)
def reset_caches():
    fetcher.clear_caches()
    yield
    fetcher.clear_caches()


@pytest.fixture
def client():
    app.config["TESTING"] = True
    with app.test_client() as client:
        yield client


@contextmanager
def temp_env(var, value):
    original = os.environ.get(var)
    os.environ[var] = value
    try:
        yield
    finally:
        if original is None:
            os.environ.pop(var, None)
        else:
            os.environ[var] = original


def test_root_served(client):
    response = client.get("/")
    assert response.status_code == 200
    assert b"SCP Viewer" in response.data


def test_rejects_foreign_domain(client):
    response = client.get("/api/fetch", query_string={"url": "https://example.com"})
    assert response.status_code == 400


def test_test_mode_fixture(client):
    with temp_env("TEST_MODE", "1"):
        response = client.get("/api/fetch", query_string={"url": "test://scp-173"})
    assert response.status_code == 200
    payload = response.get_json()
    assert payload["id"] == "SCP-173"
    assert payload["cached"] is False


def test_fetch_uses_cache(client, monkeypatch):
    with temp_env("TEST_MODE", "0"):
        call_count = {"value": 0}

        def fake_request(url):
            call_count["value"] += 1
            return ("<article><h1>Cached</h1><p>Body</p></article>", url)

        monkeypatch.setattr(fetcher, "_perform_request", fake_request)
        monkeypatch.setattr(fetcher, "_ensure_robots_allowed", lambda url: None)

        url = "https://scpfoundation.net/scp-9999"
        first = client.get("/api/fetch", query_string={"url": url})
        assert first.status_code == 200
        first_payload = first.get_json()
        assert first_payload["cached"] is False

        second = client.get("/api/fetch", query_string={"url": url})
        assert second.status_code == 200
        second_payload = second.get_json()
        assert second_payload["cached"] is True
        assert call_count["value"] == 1
