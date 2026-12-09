from __future__ import annotations

from app.schemas.llm import LlmProviderStatus, LlmTextResult
from app.services.llm.base import LlmProvider


class LlmService:
    def __init__(self, provider: LlmProvider) -> None:
        self.provider = provider

    def get_provider_status(self) -> LlmProviderStatus:
        return self.provider.get_status()

    async def generate_text(self, prompt: str) -> LlmTextResult:
        return await self.provider.generate_text(prompt)

    async def check_connection(self) -> LlmTextResult:
        return await self.provider.check_connection()

    async def aclose(self) -> None:
        await self.provider.aclose()
