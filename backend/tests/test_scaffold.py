"""M1 scaffold, health, vault initialization, SPA fallback, CLI, and fixture tests."""

from __future__ import annotations

import csv
import json
import subprocess
import sys
import wave
from pathlib import Path

import soundfile as sf
import yaml
from fastapi.testclient import TestClient

REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from openjarvis.core.types import Message, Role  # noqa: E402
from openjarvis.engine._stubs import InferenceEngine  # noqa: E402

import start  # noqa: E402
from local_notion.ai.engine import MockInferenceEngine, VaultSecretsManager  # noqa: E402
from local_notion.api.app import create_app  # noqa: E402
from local_notion.config import AppSettings, ensure_vault_structure  # noqa: E402
from local_notion.storage.fts_index import check_fts5_support  # noqa: E402


def test_ensure_vault_structure_creates_canonical_dirs(tmp_path: Path) -> None:
    vault = tmp_path / "TestVault"
    cfg = ensure_vault_structure(vault)

    for rel in (
        "pages",
        "databases",
        "meetings",
        "attachments",
        ".trash",
        ".local-notion",
        ".local-notion/snapshots",
        ".local-notion/graphify-out",
    ):
        assert (vault / rel).is_dir(), f"Missing canonical directory: {rel}"

    config_file = vault / ".local-notion" / "config.json"
    assert config_file.is_file()
    raw_text = config_file.read_text(encoding="utf-8")
    assert "GEMINI_API_KEY" not in raw_text
    assert cfg.vault_path == str(vault.resolve())
    assert cfg.autonomy_level == "L3"


def test_sqlite_fts5_support(tmp_path: Path) -> None:
    db_file = tmp_path / "index.sqlite"
    ok, sqlite_ver = check_fts5_support(db_file)
    assert ok is True
    assert sqlite_ver.startswith("3.")
    assert db_file.is_file()


def test_health_endpoint_and_spa_fallback(tmp_path: Path) -> None:
    vault = tmp_path / "HealthVault"
    dist = tmp_path / "dist"
    assets = dist / "assets"
    assets.mkdir(parents=True, exist_ok=True)
    (dist / "index.html").write_text("<html><body>Local Notion+</body></html>", encoding="utf-8")
    (assets / "app.js").write_text("console.log('ok');", encoding="utf-8")

    settings = AppSettings(
        vault_path=vault,
        mock_ai=True,
        open_browser=False,
        frontend_dist=dist,
    )
    app = create_app(settings)
    client = TestClient(app)

    res = client.get("/api/health")
    assert res.status_code == 200
    payload = res.json()
    assert payload["status"] == "ok"
    assert payload["vault_path"] == str(vault.resolve())
    assert payload["fts5"] is True
    assert payload["openjarvis_version"] == "1.0.4"
    assert payload["graphify_version"] == "0.9.124"
    assert payload["mock_ai"] is True

    root_res = client.get("/")
    assert root_res.status_code == 200
    assert "text/html" in root_res.headers["content-type"]
    assert "Local Notion+" in root_res.text

    spa_res = client.get("/page/demo-page")
    assert spa_res.status_code == 200
    assert "Local Notion+" in spa_res.text

    missing_api = client.get("/api/does-not-exist")
    assert missing_api.status_code == 404
    assert missing_api.json()["error"]["code"] == "NOT_FOUND"

    missing_ws = client.get("/ws/does-not-exist")
    assert missing_ws.status_code == 404
    assert missing_ws.json()["error"]["code"] == "NOT_FOUND"


def test_mock_inference_engine_and_per_vault_secrets(tmp_path: Path) -> None:
    engine = MockInferenceEngine()
    assert isinstance(engine, InferenceEngine)
    assert engine.health() is True
    assert "mock-local" in engine.list_models()

    out = engine.generate([Message(role=Role.USER, content="Please generate a mermaid diagram")])
    assert "flowchart LR" in out["content"]

    vault_a = tmp_path / "VaultA"
    vault_b = tmp_path / "VaultB"
    mgr_a = VaultSecretsManager(vault_a)
    mgr_b = VaultSecretsManager(vault_b)

    mgr_a.save_secrets({"GEMINI_API_KEY": "secret-a"})
    assert mgr_a.load_secrets()["GEMINI_API_KEY"] == "secret-a"
    assert mgr_b.load_secrets() == {}
    assert "secret-a" not in (vault_a / ".local-notion" / "secrets.enc").read_text(
        encoding="utf-8", errors="ignore"
    )


def test_start_py_cli_parsing_and_help(tmp_path: Path) -> None:
    ns = start.parse_args(
        ["--host", "127.0.0.1", "--port", "18765", "--vault", str(tmp_path), "--no-browser", "--mock-ai"]
    )
    assert ns.host == "127.0.0.1"
    assert ns.port == 18765
    assert ns.vault == tmp_path
    assert ns.no_browser is True
    assert ns.mock_ai is True

    proc = subprocess.run(
        [sys.executable, str(REPO_ROOT / "start.py"), "--help"],
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0
    assert "--mock-ai" in proc.stdout
    assert "--vault" in proc.stdout


def test_fixtures_structural_validity() -> None:
    fixtures = REPO_ROOT / "tests" / "fixtures"

    # 1. Markdown pages with YAML frontmatter
    overview = (fixtures / "vault" / "pages" / "project-overview.md").read_text(encoding="utf-8")
    assert overview.startswith("---\n")
    fm_block, body = overview.split("\n---\n", 1)
    fm = yaml.safe_load(fm_block.removeprefix("---\n"))
    assert fm["id"] == "page_overview"
    assert fm["title"] == "Project Overview"
    assert "```python" in body
    assert "```mermaid" in body
    assert "[[weekly-sync]]" in body

    weekly = (fixtures / "vault" / "pages" / "weekly-sync.md").read_text(encoding="utf-8")
    assert "ln://page/page_overview" in weekly

    # 2. Hybrid database fixtures (_schema.json + data.csv + rows/*.md)
    db_dir = fixtures / "vault" / "databases" / "project_tasks"
    schema = json.loads((db_dir / "_schema.json").read_text(encoding="utf-8"))
    view_types = {v["type"] for v in schema["views"]}
    assert view_types == {"table", "board", "list"}

    with (db_dir / "data.csv").open(encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    assert len(rows) == 3
    assert rows[0]["id"] == "TASK-001"
    for col in schema["columns"]:
        assert col["name"] in rows[0]

    for row_id in ("TASK-001", "TASK-002"):
        row_md = (db_dir / "rows" / f"{row_id}.md").read_text(encoding="utf-8")
        assert f"id: {row_id}" in row_md

    # 3. Mounted sample files
    mount_dir = fixtures / "mounted_sample"
    assert (mount_dir / "notes.md").is_file()
    assert (mount_dir / "readme.txt").is_file()
    with (mount_dir / "budget.csv").open(encoding="utf-8", newline="") as f:
        budget_rows = list(csv.DictReader(f))
    assert len(budget_rows) == 3

    # 4. Valid 16kHz 16-bit mono PCM .wav fixture
    wav_path = fixtures / "audio" / "meeting_sample.wav"
    with wave.open(str(wav_path), "rb") as w:
        assert w.getnchannels() == 1
        assert w.getsampwidth() == 2
        assert w.getframerate() == 16000
        assert w.getnframes() == 32000
    audio_data, sample_rate = sf.read(str(wav_path))
    assert sample_rate == 16000
    assert len(audio_data) == 32000

    # 5. Mock AI JSON fixtures
    ai_dir = fixtures / "ai"
    resp = json.loads((ai_dir / "mock_openjarvis_responses.json").read_text(encoding="utf-8"))
    assert {"chat", "inline_rewrite", "inline_mermaid", "react_tool_call", "summary_action_items"} <= set(resp.keys())

    transcript = json.loads((ai_dir / "mock_diarized_transcript.json").read_text(encoding="utf-8"))
    assert len(transcript["segments"]) >= 2
    assert len(transcript["action_items"]) >= 1

    glossary = json.loads((ai_dir / "mock_glossary.json").read_text(encoding="utf-8"))
    assert len(glossary["members"]) >= 1
    assert len(glossary["terms"]) >= 1
