from __future__ import annotations

import os
from dataclasses import dataclass


def _read_int(name: str, default: int, *, minimum: int, maximum: int) -> int:
    raw = os.getenv(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        value = int(raw)
    except ValueError as exc:
        raise ValueError(f"{name} must be an integer") from exc
    if value < minimum or value > maximum:
        raise ValueError(f"{name} must be between {minimum} and {maximum}")
    return value


@dataclass(frozen=True)
class Settings:
    gemini_api_key: str
    gemini_model: str
    gemini_timeout_seconds: int
    gemini_max_retries: int
    port: int
    ai_internal_token: str

    @classmethod
    def from_env(cls) -> "Settings":
        return cls(
            gemini_api_key=os.getenv("GEMINI_API_KEY", "").strip(),
            gemini_model=os.getenv("GEMINI_MODEL", "").strip(),
            gemini_timeout_seconds=_read_int("GEMINI_TIMEOUT_SECONDS", 30, minimum=1, maximum=120),
            gemini_max_retries=_read_int("GEMINI_MAX_RETRIES", 2, minimum=0, maximum=5),
            port=_read_int("PORT", 8000, minimum=1, maximum=65535),
            ai_internal_token=os.getenv("AI_INTERNAL_TOKEN", "").strip(),
        )

    @property
    def internal_auth_configured(self) -> bool:
        return bool(self.ai_internal_token)

    @property
    def gemini_configured(self) -> bool:
        return bool(self.gemini_api_key) and bool(self.gemini_model)

    def gemini_configuration_message(self) -> str:
        if not self.gemini_api_key and not self.gemini_model:
            return "GEMINI_API_KEY and GEMINI_MODEL are not configured."
        if not self.gemini_api_key:
            return "GEMINI_API_KEY is not configured."
        if not self.gemini_model:
            return "GEMINI_MODEL is not configured."
        return "Gemini is configured."


settings = Settings.from_env()
