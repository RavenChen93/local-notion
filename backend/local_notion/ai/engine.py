"""OpenJarvis InferenceEngine routing and per-vault Fernet secrets store."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any, AsyncIterator, Dict, List, Sequence

from cryptography.fernet import Fernet
from openjarvis.core.types import Message
from openjarvis.engine._stubs import InferenceEngine


class VaultSecretsManager:
    """Per-vault Fernet-encrypted BYOK key store isolated from global ~/.openjarvis."""

    SUPPORTED_KEYS = ("GEMINI_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY")

    def __init__(self, vault_path: Path) -> None:
        self.meta_dir = Path(vault_path).resolve() / ".local-notion"
        self.secrets_file = self.meta_dir / "secrets.enc"
        self.key_file = self.meta_dir / ".vault_key"

    def _get_or_create_fernet(self) -> Fernet:
        self.meta_dir.mkdir(parents=True, exist_ok=True)
        if not self.key_file.exists():
            key = Fernet.generate_key()
            tmp = self.key_file.with_suffix(".tmp")
            tmp.write_bytes(key)
            os.replace(tmp, self.key_file)
        else:
            key = self.key_file.read_bytes().strip()
        return Fernet(key)

    def load_secrets(self) -> dict[str, str]:
        if not self.secrets_file.exists():
            return {}
        fernet = self._get_or_create_fernet()
        raw = fernet.decrypt(self.secrets_file.read_bytes())
        data = json.loads(raw.decode("utf-8"))
        return {str(k): str(v) for k, v in data.items() if v}

    def save_secrets(self, secrets: dict[str, str]) -> None:
        fernet = self._get_or_create_fernet()
        payload = json.dumps(secrets, ensure_ascii=False).encode("utf-8")
        token = fernet.encrypt(payload)
        tmp = self.secrets_file.with_suffix(".enc.tmp")
        tmp.write_bytes(token)
        os.replace(tmp, self.secrets_file)


class MockInferenceEngine(InferenceEngine):
    """Deterministic InferenceEngine implementation for --mock-ai and offline tests."""

    engine_id: str = "mock"
    is_cloud: bool = False

    def __init__(self, fixtures_path: Path | None = None) -> None:
        default_fixture = (
            Path(__file__).resolve().parents[3]
            / "tests"
            / "fixtures"
            / "ai"
            / "mock_openjarvis_responses.json"
        )
        self.fixtures_path = fixtures_path or default_fixture

    def _load_fixtures(self) -> dict[str, Any]:
        if self.fixtures_path.exists():
            return json.loads(self.fixtures_path.read_text(encoding="utf-8"))
        return {}

    def generate(
        self,
        messages: Sequence[Message],
        *,
        model: str = "mock-local",
        temperature: float = 0.7,
        max_tokens: int = 1024,
        **kwargs: Any,
    ) -> Dict[str, Any]:
        fixtures = self._load_fixtures()
        last_text = ""
        if messages:
            last_msg = messages[-1]
            last_text = getattr(last_msg, "content", "") or ""
        lowered = last_text.lower()
        if "mermaid" in lowered and "inline_mermaid" in fixtures:
            reply = fixtures["inline_mermaid"]["result_text"]
        elif "rewrite" in lowered and "inline_rewrite" in fixtures:
            reply = fixtures["inline_rewrite"]["result_text"]
        elif "summary" in lowered and "summary_action_items" in fixtures:
            reply = fixtures["summary_action_items"]["summary_md"]
        elif "chat" in fixtures:
            reply = fixtures["chat"]["reply"]
        else:
            reply = f"Mock response for: {last_text[:120]}"
        return {
            "content": reply,
            "model": model,
            "usage": {"prompt_tokens": len(last_text.split()), "completion_tokens": len(reply.split())},
        }

    async def stream(
        self,
        messages: Sequence[Message],
        *,
        model: str = "mock-local",
        temperature: float = 0.7,
        max_tokens: int = 1024,
        **kwargs: Any,
    ) -> AsyncIterator[str]:
        result = self.generate(
            messages,
            model=model,
            temperature=temperature,
            max_tokens=max_tokens,
            **kwargs,
        )
        for token in str(result["content"]).split(" "):
            yield token + " "

    def list_models(self) -> List[str]:
        return ["mock-local"]

    def health(self) -> bool:
        return True
