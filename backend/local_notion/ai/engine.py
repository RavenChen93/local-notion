"""OpenJarvis InferenceEngine routing and per-vault Fernet secrets store."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any, AsyncIterator, Dict, List, Sequence

import httpx
from cryptography.fernet import Fernet
from openjarvis.core.types import Message
from openjarvis.engine._stubs import InferenceEngine

from ..config import VaultConfig


class VaultSecretsManager:
    """Per-vault Fernet-encrypted BYOK key store isolated from global ~/.openjarvis."""

    SUPPORTED_KEYS = ("GEMINI_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY")
    PROVIDER_TO_ENV = {
        "gemini": "GEMINI_API_KEY",
        "openai": "OPENAI_API_KEY",
        "anthropic": "ANTHROPIC_API_KEY",
    }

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

    def set_provider_key(self, provider: str, api_key: str) -> None:
        env_key = self.PROVIDER_TO_ENV.get(provider.lower())
        if not env_key:
            raise ValueError(f"Unsupported provider: {provider}")
        secrets = self.load_secrets()
        secrets[env_key] = api_key.strip()
        self.save_secrets(secrets)

    def delete_provider_key(self, provider: str) -> None:
        env_key = self.PROVIDER_TO_ENV.get(provider.lower())
        if not env_key:
            raise ValueError(f"Unsupported provider: {provider}")
        secrets = self.load_secrets()
        secrets.pop(env_key, None)
        self.save_secrets(secrets)

    def get_provider_key(self, provider: str) -> str | None:
        env_key = self.PROVIDER_TO_ENV.get(provider.lower())
        if not env_key:
            return None
        return self.load_secrets().get(env_key)

    def keys_status(self) -> dict[str, bool]:
        secrets = self.load_secrets()
        return {
            prov: bool(secrets.get(env_name))
            for prov, env_name in self.PROVIDER_TO_ENV.items()
        }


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
            "usage": {
                "prompt_tokens": len(last_text.split()),
                "completion_tokens": len(reply.split()),
            },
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


class OllamaHttpEngine(InferenceEngine):
    """Local Ollama HTTP engine conforming to OpenJarvis InferenceEngine."""

    engine_id: str = "ollama"
    is_cloud: bool = False

    def __init__(self, base_url: str = "http://127.0.0.1:11434", default_model: str = "llama3.2") -> None:
        self.base_url = base_url.rstrip("/")
        self.default_model = default_model

    def health(self) -> bool:
        try:
            resp = httpx.get(f"{self.base_url}/api/tags", timeout=1.0)
            return resp.status_code == 200
        except Exception:
            return False

    def list_models(self) -> List[str]:
        try:
            resp = httpx.get(f"{self.base_url}/api/tags", timeout=1.5)
            if resp.status_code == 200:
                return [m.get("name", "") for m in resp.json().get("models", []) if m.get("name")]
        except Exception:
            pass
        return [self.default_model]

    def generate(
        self,
        messages: Sequence[Message],
        *,
        model: str = "",
        temperature: float = 0.3,
        max_tokens: int = 1024,
        **kwargs: Any,
    ) -> Dict[str, Any]:
        eff_model = model or self.default_model
        payload = {
            "model": eff_model,
            "messages": [
                {"role": getattr(m, "role", "user"), "content": getattr(m, "content", "")}
                for m in messages
            ],
            "stream": False,
            "options": {"temperature": temperature, "num_predict": max_tokens},
        }
        resp = httpx.post(f"{self.base_url}/api/chat", json=payload, timeout=45.0)
        resp.raise_for_status()
        data = resp.json()
        content = data.get("message", {}).get("content", "")
        return {
            "content": content,
            "model": eff_model,
            "usage": {
                "prompt_tokens": int(data.get("prompt_eval_count") or 0),
                "completion_tokens": int(data.get("eval_count") or 0),
            },
        }

    async def stream(
        self,
        messages: Sequence[Message],
        *,
        model: str = "",
        temperature: float = 0.3,
        max_tokens: int = 1024,
        **kwargs: Any,
    ) -> AsyncIterator[str]:
        res = self.generate(messages, model=model, temperature=temperature, max_tokens=max_tokens)
        yield str(res["content"])


class ByokCloudEngine(InferenceEngine):
    """BYOK Cloud InferenceEngine (Gemini / OpenAI / Anthropic) using per-vault encrypted keys."""

    is_cloud: bool = True

    def __init__(self, provider: str, api_key: str, default_model: str = "") -> None:
        self.provider = provider.lower()
        self.engine_id = f"byok:{self.provider}"
        self.api_key = api_key
        self.default_model = default_model or {
            "gemini": "gemini-2.5-flash",
            "openai": "gpt-4o-mini",
            "anthropic": "claude-3-5-haiku-latest",
        }.get(self.provider, "gemini-2.5-flash")

    def health(self) -> bool:
        return bool(self.api_key and len(self.api_key) >= 8)

    def list_models(self) -> List[str]:
        return [self.default_model]

    def generate(
        self,
        messages: Sequence[Message],
        *,
        model: str = "",
        temperature: float = 0.3,
        max_tokens: int = 1024,
        **kwargs: Any,
    ) -> Dict[str, Any]:
        eff_model = model or self.default_model
        prompt_text = "\n".join(
            f"{getattr(m, 'role', 'user')}: {getattr(m, 'content', '')}" for m in messages
        )
        if self.provider == "gemini":
            from google import genai  # type: ignore[import-untyped]

            client = genai.Client(api_key=self.api_key)
            resp = client.models.generate_content(model=eff_model, contents=prompt_text)
            text = getattr(resp, "text", "") or ""
            return {
                "content": text,
                "model": eff_model,
                "usage": {"prompt_tokens": len(prompt_text.split()), "completion_tokens": len(text.split())},
            }
        if self.provider == "openai":
            from openai import OpenAI

            client = OpenAI(api_key=self.api_key)
            resp = client.chat.completions.create(
                model=eff_model,
                messages=[
                    {"role": getattr(m, "role", "user"), "content": getattr(m, "content", "")}
                    for m in messages
                ],
                temperature=temperature,
                max_tokens=max_tokens,
            )
            text = resp.choices[0].message.content or ""
            return {
                "content": text,
                "model": eff_model,
                "usage": {"prompt_tokens": len(prompt_text.split()), "completion_tokens": len(text.split())},
            }
        if self.provider == "anthropic":
            import anthropic

            client = anthropic.Anthropic(api_key=self.api_key)
            resp = client.messages.create(
                model=eff_model,
                max_tokens=max_tokens,
                messages=[{"role": "user", "content": prompt_text}],
            )
            text = resp.content[0].text if resp.content else ""
            return {
                "content": text,
                "model": eff_model,
                "usage": {"prompt_tokens": len(prompt_text.split()), "completion_tokens": len(text.split())},
            }
        raise RuntimeError(f"Unsupported BYOK provider: {self.provider}")

    async def stream(
        self,
        messages: Sequence[Message],
        *,
        model: str = "",
        temperature: float = 0.3,
        max_tokens: int = 1024,
        **kwargs: Any,
    ) -> AsyncIterator[str]:
        res = self.generate(messages, model=model, temperature=temperature, max_tokens=max_tokens)
        yield str(res["content"])


class EngineRouter:
    """Unified local-first -> BYOK -> mock InferenceEngine router."""

    def __init__(
        self,
        vault_path: Path,
        *,
        secrets: VaultSecretsManager,
        mock_ai: bool = False,
    ) -> None:
        self.vault_path = Path(vault_path).resolve()
        self.secrets = secrets
        self.mock_ai = mock_ai
        self._mock_engine = MockInferenceEngine()

    def resolve_engine(self, cfg: VaultConfig) -> InferenceEngine | None:
        if self.mock_ai or cfg.ai_routing.mock_mode or cfg.ai_routing.primary == "mock":
            return self._mock_engine

        order = list(cfg.ai_routing.fallback_order or ["ollama", "gemini", "openai", "anthropic"])
        if cfg.ai_routing.primary == "byok":
            prov = cfg.ai_routing.byok_provider
            if prov in order:
                order.remove(prov)
            order.insert(0, prov)

        for candidate in order:
            c = candidate.lower()
            if c == "ollama":
                eng = OllamaHttpEngine(
                    base_url=cfg.ai_routing.ollama_base_url,
                    default_model=cfg.ai_routing.ollama_model,
                )
                if eng.health():
                    return eng
            elif c in ("gemini", "openai", "anthropic"):
                key = self.secrets.get_provider_key(c)
                if key:
                    model = cfg.ai_routing.byok_model if c == cfg.ai_routing.byok_provider else ""
                    return ByokCloudEngine(c, key, default_model=model)
        return None

    def available_engines(self, cfg: VaultConfig) -> list[dict[str, Any]]:
        items: list[dict[str, Any]] = []
        if self.mock_ai or cfg.ai_routing.mock_mode:
            items.append({"id": "mock", "type": "mock", "ready": True, "model": "mock-local"})

        ollama_eng = OllamaHttpEngine(
            base_url=cfg.ai_routing.ollama_base_url,
            default_model=cfg.ai_routing.ollama_model,
        )
        items.append(
            {
                "id": "ollama",
                "type": "local",
                "ready": ollama_eng.health(),
                "model": cfg.ai_routing.ollama_model,
            }
        )
        kstatus = self.secrets.keys_status()
        for prov in ("gemini", "openai", "anthropic"):
            items.append(
                {
                    "id": f"byok:{prov}",
                    "type": "cloud",
                    "provider": prov,
                    "ready": bool(kstatus.get(prov)),
                }
            )
        return items

    def test_provider_key(self, provider: str) -> dict[str, Any]:
        prov = provider.lower()
        if prov not in ("gemini", "openai", "anthropic"):
            raise ValueError(f"Unsupported provider: {provider}")
        key = self.secrets.get_provider_key(prov)
        if not key:
            return {"provider": prov, "valid": False, "detail": "No API key configured"}
        if self.mock_ai:
            valid = len(key.strip()) >= 8
            return {
                "provider": prov,
                "valid": valid,
                "detail": "Verified format in offline/mock mode" if valid else "Key too short",
            }
        try:
            eng = ByokCloudEngine(prov, key)
            eng.generate([Message(role="user", content="ping")], max_tokens=8)
            return {"provider": prov, "valid": True, "detail": "Live API ping succeeded"}
        except Exception as exc:
            return {"provider": prov, "valid": False, "detail": str(exc)[:200]}
