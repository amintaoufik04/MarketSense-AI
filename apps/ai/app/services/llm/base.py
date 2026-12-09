from __future__ import annotations

from typing import Protocol

from app.schemas.llm import LlmProviderStatus, LlmTextResult


class LlmProvider(Protocol):
    name: str

    def get_status(self) -> LlmProviderStatus:
        ...

    async def generate_text(self, prompt: str) -> LlmTextResult:
        ...

    async def check_connection(self) -> LlmTextResult:
        ...

    async def aclose(self) -> None:
        ...
