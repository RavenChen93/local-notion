"""Health endpoint router."""

from __future__ import annotations

from importlib.metadata import PackageNotFoundError, version as pkg_version

from fastapi import APIRouter, Request

from ..storage.fts_index import check_fts5_support
from .schemas import HealthResponse

router = APIRouter(prefix="/api", tags=["health"])


def _safe_version(dist_name: str) -> str:
    try:
        return pkg_version(dist_name)
    except PackageNotFoundError:
        return "unknown"


@router.get("/health", response_model=HealthResponse)
def get_health(request: Request) -> HealthResponse:
    settings = request.app.state.settings
    index_db = settings.vault_path / ".local-notion" / "index.sqlite"
    fts5_ok, sqlite_ver = check_fts5_support(index_db)
    return HealthResponse(
        status="ok",
        vault_path=str(settings.vault_path),
        fts5=fts5_ok,
        sqlite_version=sqlite_ver,
        openjarvis_version=_safe_version("OpenJarvis"),
        graphify_version=_safe_version("graphifyy"),
        mock_ai=settings.mock_ai,
    )
