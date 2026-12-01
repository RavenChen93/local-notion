"""Workspace configuration, settings, and canonical vault initialization."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, Field


class AIRoutingConfig(BaseModel):
    primary: Literal["ollama", "byok", "mock"] = "ollama"
    ollama_base_url: str = "http://127.0.0.1:11434"
    ollama_model: str = "llama3.2"
    byok_provider: Literal["gemini", "openai", "anthropic"] = "gemini"
    byok_model: str = "gemini-2.5-flash"
    fallback_order: list[str] = Field(
        default_factory=lambda: ["ollama", "gemini", "openai", "anthropic"]
    )
    mock_mode: bool = False


class AudioConfig(BaseModel):
    input_device: str = "default"
    loopback_device: str = "default"
    chunk_seconds: int = 600


class UIConfig(BaseModel):
    theme: Literal["light", "dark"] = "light"
    sidebar_collapsed: bool = False


class VaultConfig(BaseModel):
    version: int = 1
    workspace_id: str = "ws_default"
    workspace_name: str = "Local Notion+"
    vault_path: str
    autonomy_level: Literal["L1", "L2", "L3"] = "L3"
    active_glossary_id: str = "gls_default"
    glossaries: list[dict[str, Any]] = Field(default_factory=list)
    mounts: list[dict[str, Any]] = Field(default_factory=list)
    ai_routing: AIRoutingConfig = Field(default_factory=AIRoutingConfig)
    audio: AudioConfig = Field(default_factory=AudioConfig)
    ui: UIConfig = Field(default_factory=UIConfig)


class AppSettings(BaseModel):
    vault_path: Path = Field(
        default_factory=lambda: Path(
            os.environ.get("LOCAL_NOTION_VAULT", "./LocalNotionVault")
        ).resolve()
    )
    host: str = "127.0.0.1"
    port: int = 8765
    mock_ai: bool = False
    open_browser: bool = True
    frontend_dist: Path = Field(
        default_factory=lambda: (
            Path(__file__).resolve().parents[2] / "frontend" / "dist"
        )
    )


def ensure_vault_structure(vault_path: Path) -> VaultConfig:
    """Create canonical LocalNotionVault directories and default config.json if missing."""
    vault = Path(vault_path).resolve()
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
        (vault / rel).mkdir(parents=True, exist_ok=True)

    config_file = vault / ".local-notion" / "config.json"
    if config_file.exists():
        raw = json.loads(config_file.read_text(encoding="utf-8"))
        raw["vault_path"] = str(vault)
        return VaultConfig.model_validate(raw)

    cfg = VaultConfig(vault_path=str(vault))
    tmp = config_file.with_suffix(".json.tmp")
    tmp.write_text(
        json.dumps(cfg.model_dump(mode="json"), indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    os.replace(tmp, config_file)
    return cfg
