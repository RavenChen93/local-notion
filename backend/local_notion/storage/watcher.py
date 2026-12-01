"""Bidirectional watchdog file sync & echo-suppression contracts (M1 scaffold)."""

from __future__ import annotations

import threading
import time
from pathlib import Path


class WriteTokenRegistry:
    """Tracks recent atomic app writes (path, sha256) to suppress watchdog echo events."""

    def __init__(self, ttl_seconds: float = 1.5) -> None:
        self._ttl_seconds = ttl_seconds
        self._lock = threading.Lock()
        self._tokens: dict[str, tuple[str, float]] = {}

    def register(self, path: Path, sha256_hex: str) -> None:
        norm = str(Path(path).resolve()).lower()
        with self._lock:
            self._tokens[norm] = (sha256_hex, time.monotonic() + self._ttl_seconds)

    def consume_if_match(self, path: Path, sha256_hex: str) -> bool:
        norm = str(Path(path).resolve()).lower()
        now = time.monotonic()
        with self._lock:
            entry = self._tokens.get(norm)
            if entry is None:
                return False
            expected_hash, expires_at = entry
            if now > expires_at:
                del self._tokens[norm]
                return False
            if expected_hash == sha256_hex:
                del self._tokens[norm]
                return True
            return False


class VaultWatcher:
    """Bidirectional watchdog observer scaffold (full runtime lifecycle implemented in M2)."""

    DEBOUNCE_SECONDS: float = 0.25

    def __init__(self, vault_path: Path) -> None:
        self.vault_path = Path(vault_path).resolve()
        self.tokens = WriteTokenRegistry()
        self.running = False
