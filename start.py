"""Single-command launcher for Local Notion+ Windows Local Web App."""

from __future__ import annotations

import argparse
import os
import sys
import threading
import webbrowser
from pathlib import Path

import uvicorn

REPO_ROOT = Path(__file__).resolve().parent
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from local_notion.api.app import create_app  # noqa: E402
from local_notion.config import AppSettings, ensure_vault_structure  # noqa: E402


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="start.py",
        description="Launch Local Notion+ (FastAPI backend + React SPA).",
    )
    parser.add_argument(
        "--host",
        default="127.0.0.1",
        help="Bind host (default: 127.0.0.1)",
    )
    parser.add_argument(
        "--port",
        type=int,
        default=8765,
        help="Bind port (default: 8765)",
    )
    parser.add_argument(
        "--vault",
        type=Path,
        default=Path(os.environ.get("LOCAL_NOTION_VAULT", "./LocalNotionVault")),
        help="Path to LocalNotionVault directory",
    )
    parser.add_argument(
        "--no-browser",
        action="store_true",
        help="Do not automatically open the browser on startup",
    )
    parser.add_argument(
        "--mock-ai",
        action="store_true",
        help="Enable deterministic MockInferenceEngine for offline/CI runs",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    vault_path = Path(args.vault).resolve()
    ensure_vault_structure(vault_path)

    if args.mock_ai:
        os.environ["LOCAL_NOTION_MOCK_AI"] = "1"

    settings = AppSettings(
        vault_path=vault_path,
        host=args.host,
        port=args.port,
        mock_ai=bool(args.mock_ai),
        open_browser=not args.no_browser,
        frontend_dist=(REPO_ROOT / "frontend" / "dist").resolve(),
    )
    app = create_app(settings)

    if settings.open_browser:
        url = f"http://{args.host}:{args.port}/"
        threading.Timer(1.0, lambda: webbrowser.open(url)).start()

    uvicorn.run(app, host=args.host, port=args.port, log_level="info")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
