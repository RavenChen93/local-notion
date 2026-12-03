"""Pytest fixtures and live server lifecycle harness for Local Notion+ E2E tests."""

from __future__ import annotations

import os
import socket
import subprocess
import sys
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import TextIO

import httpx
import pytest

from .helpers import REPO_ROOT, seed_mount_from_fixtures, seed_vault_from_fixtures


@dataclass(slots=True)
class E2EServer:
    """Handle to a running Local Notion+ server (spawned subprocess or attached URL)."""

    base_url: str
    ws_url: str
    vault_dir: Path | None
    process: subprocess.Popen[str] | None
    mock_ai: bool
    log_path: Path | None
    attached: bool = False

    def url(self, path: str) -> str:
        return f"{self.base_url.rstrip('/')}/{path.lstrip('/')}"

    def ws(self, path: str) -> str:
        return f"{self.ws_url.rstrip('/')}/{path.lstrip('/')}"


def _allocate_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _http_to_ws_url(http_url: str) -> str:
    clean = http_url.rstrip("/")
    if clean.startswith("https://"):
        return "wss://" + clean[len("https://") :]
    if clean.startswith("http://"):
        return "ws://" + clean[len("http://") :]
    raise ValueError(f"Unsupported URL scheme for E2E attach: {http_url}")


def _read_log_tail(log_path: Path | None, max_chars: int = 4000) -> str:
    if log_path is None or not log_path.exists():
        return "<no server log>"
    text = log_path.read_text(encoding="utf-8", errors="replace")
    return text[-max_chars:]


def _wait_for_health(
    base_url: str,
    proc: subprocess.Popen[str] | None,
    log_path: Path | None,
    timeout: float = 30.0,
) -> dict:
    deadline = time.monotonic() + timeout
    last_error: str = ""
    with httpx.Client(timeout=2.0) as client:
        while time.monotonic() < deadline:
            if proc is not None and proc.poll() is not None:
                raise RuntimeError(
                    f"start.py exited prematurely with code {proc.returncode}.\n"
                    f"Server log:\n{_read_log_tail(log_path)}"
                )
            try:
                resp = client.get(f"{base_url}/api/health")
                if resp.status_code == 200:
                    return resp.json()
                last_error = f"HTTP {resp.status_code}: {resp.text}"
            except httpx.HTTPError as exc:
                last_error = str(exc)
            time.sleep(0.15)
    raise TimeoutError(
        f"Timed out waiting {timeout:.1f}s for {base_url}/api/health "
        f"(last error: {last_error}).\nServer log:\n{_read_log_tail(log_path)}"
    )


def _terminate_process(proc: subprocess.Popen[str] | None, log_handle: TextIO | None) -> None:
    try:
        if proc is not None and proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=5.0)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait(timeout=5.0)
    finally:
        if log_handle is not None:
            log_handle.close()


@contextmanager
def _managed_server(
    work_dir: Path,
    *,
    seeded: bool = True,
    mock_ai: bool = True,
) -> Iterator[E2EServer]:
    attach_url = os.environ.get("LOCAL_NOTION_E2E_URL", "").strip()
    if attach_url:
        health = _wait_for_health(attach_url.rstrip("/"), None, None, timeout=15.0)
        env_vault = os.environ.get("LOCAL_NOTION_E2E_VAULT", "").strip()
        vault_path_str = env_vault or health.get("vault_path")
        vault_dir = Path(vault_path_str) if vault_path_str else None
        yield E2EServer(
            base_url=attach_url.rstrip("/"),
            ws_url=_http_to_ws_url(attach_url),
            vault_dir=vault_dir,
            process=None,
            mock_ai=bool(health.get("mock_ai", mock_ai)),
            log_path=None,
            attached=True,
        )
        return

    vault_dir = work_dir / "vault"
    if seeded:
        seed_vault_from_fixtures(vault_dir)
    else:
        vault_dir.mkdir(parents=True, exist_ok=True)

    port = _allocate_free_port()
    base_url = f"http://127.0.0.1:{port}"
    ws_url = f"ws://127.0.0.1:{port}"

    cmd = [
        sys.executable,
        str(REPO_ROOT / "start.py"),
        "--no-browser",
        "--host",
        "127.0.0.1",
        "--port",
        str(port),
        "--vault",
        str(vault_dir),
    ]
    if mock_ai:
        cmd.append("--mock-ai")

    env = os.environ.copy()
    if not mock_ai:
        env.pop("LOCAL_NOTION_MOCK_AI", None)
    env.setdefault("PYTHONIOENCODING", "utf-8")
    env.setdefault("PYTHONUNBUFFERED", "1")

    log_path = work_dir / "server.log"
    log_handle = log_path.open("w", encoding="utf-8", buffering=1)
    proc: subprocess.Popen[str] | None = None
    try:
        proc = subprocess.Popen(
            cmd,
            cwd=str(REPO_ROOT),
            env=env,
            stdout=log_handle,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
        )
        _wait_for_health(base_url, proc, log_path, timeout=30.0)
        yield E2EServer(
            base_url=base_url,
            ws_url=ws_url,
            vault_dir=vault_dir,
            process=proc,
            mock_ai=mock_ai,
            log_path=log_path,
            attached=False,
        )
    finally:
        _terminate_process(proc, log_handle)


@pytest.fixture(scope="module")
def m1_server(tmp_path_factory: pytest.TempPathFactory) -> Iterator[E2EServer]:
    """Module-scoped --mock-ai seeded server for fast read-only M1 smoke tests."""
    work_dir = tmp_path_factory.mktemp("m1_e2e_server")
    with _managed_server(work_dir, seeded=True, mock_ai=True) as srv:
        yield srv


@pytest.fixture(scope="function")
def m1_client(m1_server: E2EServer) -> Iterator[httpx.Client]:
    """HTTP client bound to the module-scoped M1 smoke server."""
    with httpx.Client(base_url=m1_server.base_url, timeout=15.0) as client:
        yield client


@pytest.fixture(scope="function")
def server_factory(tmp_path: Path) -> Iterator[Callable[..., E2EServer]]:
    """Factory fixture spawning isolated Local Notion+ E2E servers per test."""
    stack: list[object] = []
    counter = 0

    def _spawn(*, seeded: bool = True, mock_ai: bool = True) -> E2EServer:
        nonlocal counter
        work_dir = tmp_path / f"srv_{counter}"
        work_dir.mkdir(parents=True, exist_ok=True)
        counter += 1
        cm = _managed_server(work_dir, seeded=seeded, mock_ai=mock_ai)
        srv = cm.__enter__()
        stack.append(cm)
        return srv

    try:
        yield _spawn
    finally:
        while stack:
            cm = stack.pop()
            cm.__exit__(None, None, None)


@pytest.fixture(scope="function")
def live_server(server_factory: Callable[..., E2EServer]) -> E2EServer:
    """Function-scoped --mock-ai seeded server preventing cross-test leakage."""
    return server_factory(seeded=True, mock_ai=True)


@pytest.fixture(scope="function")
def fresh_server(server_factory: Callable[..., E2EServer]) -> E2EServer:
    """Function-scoped --mock-ai unseeded server for fresh bootstrap tests."""
    return server_factory(seeded=False, mock_ai=True)


@pytest.fixture(scope="function")
def api_client(live_server: E2EServer) -> Iterator[httpx.Client]:
    """HTTP client bound to a function-scoped seeded --mock-ai server."""
    with httpx.Client(base_url=live_server.base_url, timeout=15.0) as client:
        yield client


@pytest.fixture(scope="function")
def seeded_mount_dir(tmp_path: Path) -> Path:
    """Temp directory outside the vault seeded from tests/fixtures/mounted_sample."""
    mount_dir = tmp_path / "mounted_sample"
    return seed_mount_from_fixtures(mount_dir)
