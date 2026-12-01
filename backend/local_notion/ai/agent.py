"""OpenJarvis NativeReActAgent + L1/L2/L3 Autonomy + Trace Undo contracts (M1 scaffold)."""

from __future__ import annotations

from pathlib import Path
from typing import Literal

AutonomyLevel = Literal["L1", "L2", "L3"]


class LocalNotionAgentRunner:
    """Orchestrates NativeReActAgent with TraceStore & ApprovalStore (expanded in M3)."""

    def __init__(
        self,
        vault_path: Path,
        autonomy_level: AutonomyLevel = "L3",
        mock_ai: bool = False,
    ) -> None:
        self.vault_path = Path(vault_path).resolve()
        self.autonomy_level = autonomy_level
        self.mock_ai = mock_ai
