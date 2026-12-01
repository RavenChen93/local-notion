"""Graphify 0.9.124 vault knowledge graph service (M1 scaffold, expanded in M3)."""

from __future__ import annotations

from importlib.metadata import version as pkg_version
from pathlib import Path


class GraphifyService:
    """Manages <vault>/.local-notion/graphify-out/graph.json build and GraphRAG queries."""

    def __init__(self, vault_path: Path) -> None:
        self.vault_path = Path(vault_path).resolve()
        self.output_dir = self.vault_path / ".local-notion" / "graphify-out"
        self.graph_path = self.output_dir / "graph.json"

    @staticmethod
    def installed_version() -> str:
        return pkg_version("graphifyy")
