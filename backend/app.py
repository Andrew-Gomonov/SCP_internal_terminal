# backend/app.py
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict
from urllib.parse import urlparse

PROJECT_ROOT = Path(__file__).resolve().parent.parent
from flask import Flask, Response, abort, jsonify, request, send_from_directory

try:
    from . import fetcher, parser
except ImportError:  # pragma: no cover - fallback for direct execution
    import sys

    sys.path.append(str(PROJECT_ROOT))
    from backend import fetcher, parser  # type: ignore


FRONTEND_DIR = PROJECT_ROOT / "frontend"
LICENSE_NOTICE = (
    "Источник: scpfoundation.net — материалы под лицензией CC BY-SA 3.0"
)


app = Flask(__name__, static_folder=None)


@app.after_request
def add_cors_headers(response: Response) -> Response:
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Methods"] = "GET, OPTIONS"
    response.headers["Access-Control-Allow-Headers"] = "Content-Type"
    return response


@app.route("/", methods=["GET"])
def index() -> Response:
    return send_from_directory(FRONTEND_DIR, "index.html")


@app.route("/static/<path:filename>", methods=["GET"])
def static_files(filename: str) -> Response:
    return send_from_directory(FRONTEND_DIR, filename)


def _build_fixture_response() -> Dict[str, Any]:
    sample_html = (
        "<h1>SCP-173</h1>"
        "<p>Originates from the SCP Foundation collaborative writing project.</p>"
        "<h2>Special Containment Procedures</h2>"
        "<p>Item must be kept in a locked container at all times.</p>"
    )
    now = datetime(2025, 1, 1, tzinfo=timezone.utc).isoformat().replace("+00:00", "Z")
    return {
        "title": "SCP-173",
        "id": "SCP-173",
        "html": sample_html,
        "images": ["https://scpfoundation.net/local--files/scp-173/173.jpg"],
        "sourceUrl": "https://scpfoundation.net/scp-173",
        "licenseNotice": LICENSE_NOTICE,
        "dateFetched": now,
        "cached": False,
    }


def _is_allowed_domain(url: str) -> bool:
    parsed = urlparse(url)
    return parsed.netloc.lower().endswith("scpfoundation.net")


@app.route("/api/fetch", methods=["GET"])
def api_fetch() -> Response:
    raw_url = request.args.get("url", "").strip()
    if not raw_url:
        abort(400, description="Parameter 'url' is required.")

    if raw_url.startswith(("test://", "TEST://")) and os.getenv("TEST_MODE") == "1":
        return jsonify(_build_fixture_response())

    if len(raw_url) > 1024:
        abort(400, description="URL is too long.")

    parsed = urlparse(raw_url)
    if parsed.scheme not in ("http", "https"):
        abort(400, description="Only http and https URLs are supported.")

    if not _is_allowed_domain(raw_url):
        abort(400, description="Only scpfoundation.net URLs are allowed.")

    try:
        fetch_result = fetcher.fetch(raw_url)
        parsed_article = parser.parse_article(fetch_result["resolved_url"], fetch_result["html"])
    except fetcher.DomainNotAllowedError as exc:
        abort(400, description=str(exc))
    except fetcher.RobotsDisallowedError as exc:
        abort(403, description=str(exc))
    except fetcher.RateLimitError as exc:
        abort(429, description=str(exc))
    except fetcher.FetchError as exc:
        abort(502, description=str(exc))

    response_payload: Dict[str, Any] = {
        "title": parsed_article["title"],
        "id": parsed_article["id"],
        "html": parsed_article["html"],
        "images": parsed_article["images"],
        "sourceUrl": fetch_result["resolved_url"],
        "licenseNotice": LICENSE_NOTICE,
        "dateFetched": fetch_result["fetched_at"],
        "cached": fetch_result["cached"],
    }
    return jsonify(response_payload)


def create_app() -> Flask:
    return app


if __name__ == "__main__":
    debug_mode = os.getenv("FLASK_DEBUG") == "1"
    app.run(host="127.0.0.1", port=5000, debug=debug_mode)
