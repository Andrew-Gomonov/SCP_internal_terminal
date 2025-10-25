# backend/fetcher.py
import os
import threading
import time
from datetime import datetime, timezone
from typing import Dict, Tuple
from urllib import robotparser
from urllib.parse import urljoin, urlparse, urlunparse

import requests
from cachetools import TTLCache


class FetchError(Exception):
    """Base class for fetch-related errors."""


class DomainNotAllowedError(FetchError):
    """Raised when the requested URL is outside the permitted domain."""


class RobotsDisallowedError(FetchError):
    """Raised when robots.txt disallows fetching the resource."""


class RateLimitError(FetchError):
    """Raised when outbound requests exceed the allowed rate."""


_FETCH_CACHE: TTLCache = TTLCache(maxsize=128, ttl=600)
_ROBOT_CACHE: TTLCache = TTLCache(maxsize=16, ttl=3600)
_RATE_LIMIT_SECONDS = 1.0
_RATE_LOCK = threading.Lock()
_LAST_REQUEST_TS = 0.0
_USER_AGENT = (
    "SCPViewer/1.0 (+https://scpfoundation.net/) Python-requests"
)


def _normalize_url(raw_url: str) -> str:
    parsed = urlparse(raw_url)
    if parsed.scheme not in ("http", "https"):
        raise FetchError("Only http and https URLs are supported.")
    if not parsed.netloc:
        raise FetchError("URL is missing a host.")
    netloc = parsed.netloc.lower()
    sanitized = parsed._replace(netloc=netloc)
    return urlunparse(sanitized)


def _ensure_allowed_domain(url: str) -> None:
    host = urlparse(url).netloc
    if not host.endswith("scpfoundation.net"):
        raise DomainNotAllowedError("Only scpfoundation.net URLs are allowed.")


def _ensure_robots_allowed(url: str) -> None:
    if os.getenv("TEST_MODE") == "1":
        return

    parsed = urlparse(url)
    origin = f"{parsed.scheme}://{parsed.netloc}"
    rp: robotparser.RobotFileParser
    try:
        rp = _ROBOT_CACHE[origin]
    except KeyError:
        rp = robotparser.RobotFileParser()
        rp.set_url(urljoin(origin, "/robots.txt"))
        try:
            rp.read()
        except Exception as exc:  # pragma: no cover - network errors
            raise FetchError("Failed to read robots.txt") from exc
        _ROBOT_CACHE[origin] = rp

    if not rp.can_fetch(_USER_AGENT, url):
        raise RobotsDisallowedError("robots.txt forbids accessing this URL.")


def _await_rate_limit() -> None:
    if os.getenv("TEST_MODE") == "1":
        return

    global _LAST_REQUEST_TS
    with _RATE_LOCK:
        now = time.monotonic()
        delta = now - _LAST_REQUEST_TS
        if delta < _RATE_LIMIT_SECONDS:
            sleep_for = _RATE_LIMIT_SECONDS - delta
            if sleep_for > 0:
                time.sleep(sleep_for)
        _LAST_REQUEST_TS = time.monotonic()


def _perform_request(url: str) -> Tuple[str, str]:
    headers = {"User-Agent": _USER_AGENT}
    _await_rate_limit()
    last_error: Exception | None = None
    for attempt in range(2):
        try:
            response = requests.get(
                url,
                headers=headers,
                timeout=10,
                allow_redirects=True,
            )
        except requests.RequestException as exc:
            last_error = exc
            time.sleep(0.3)
            continue

        if response.status_code >= 400:
            raise FetchError(f"Upstream returned status {response.status_code}.")

        content_type = response.headers.get("Content-Type", "")
        if "text/html" not in content_type:
            raise FetchError("Resource is not HTML content.")

        response.encoding = response.encoding or response.apparent_encoding
        return response.text, response.url

    raise FetchError("Failed to fetch remote document.") from last_error


def fetch(raw_url: str) -> Dict[str, str]:
    normalized = _normalize_url(raw_url)
    _ensure_allowed_domain(normalized)

    try:
        cached_entry = _FETCH_CACHE[normalized]
        return {
            "html": cached_entry["html"],
            "resolved_url": cached_entry["resolved_url"],
            "fetched_at": cached_entry["fetched_at"],
            "cached": True,
        }
    except KeyError:
        pass

    _ensure_robots_allowed(normalized)
    html, resolved_url = _perform_request(normalized)

    fetched_at = (
        datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    )
    record = {
        "html": html,
        "resolved_url": resolved_url,
        "fetched_at": fetched_at,
    }
    _FETCH_CACHE[normalized] = record
    return {
        "html": html,
        "resolved_url": resolved_url,
        "fetched_at": fetched_at,
        "cached": False,
    }


def clear_caches() -> None:
    _FETCH_CACHE.clear()
    _ROBOT_CACHE.clear()
