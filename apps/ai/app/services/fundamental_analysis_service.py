from __future__ import annotations

import json
import re
from typing import Any, Optional

from app.schemas.fundamental_analysis import (
    FundamentalAnalysisData,
    FundamentalAnalysisRequest,
    FundamentalAnalysisResult,
)
from app.schemas.llm import LlmTextResult
from app.services.fundamental_analysis_prompt import PROMPT_VERSION, build_fundamental_analysis_prompt
from app.services.llm.llm_service import LlmService


class FundamentalAnalysisServiceError(Exception):
    def __init__(
        self,
        *,
        status: str,
        message: str,
        error_code: Optional[str] = None,
        latency_ms: Optional[int] = None,
        usage: Optional[dict[str, Any]] = None,
    ) -> None:
        super().__init__(message)
        self.status = status
        self.message = message
        self.error_code = error_code or status
        self.latency_ms = latency_ms
        self.usage = usage


class FundamentalAnalysisService:
    def __init__(self, llm_service: LlmService, *, prompt_version: str = PROMPT_VERSION) -> None:
        self.llm_service = llm_service
        self.prompt_version = prompt_version

    def _parse_model_json(self, raw_text: str) -> dict[str, Any]:
        text = (raw_text or "").strip()
        if not text:
            raise ValueError("empty response")

        # Defensive: accept a pure JSON object or a fenced JSON block; reject anything else.
        fenced = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, flags=re.DOTALL | re.IGNORECASE)
        candidate = fenced.group(1).strip() if fenced else text

        try:
            data = json.loads(candidate)
        except json.JSONDecodeError:
            # Last resort: extract the outermost JSON object if the model wrapped it in prose.
            start = candidate.find("{")
            end = candidate.rfind("}")
            if start == -1 or end == -1 or end <= start:
                raise
            data = json.loads(candidate[start : end + 1])

        if not isinstance(data, dict):
            raise ValueError("analysis payload must be a JSON object")
        return data

    def _usage_dict(self, result: LlmTextResult) -> Optional[dict[str, Any]]:
        if result.usage is None:
            return None
        return result.usage.model_dump(exclude_none=True)

    def _normalize_llm_failure(self, result: LlmTextResult) -> FundamentalAnalysisServiceError:
        status = result.request_status or "UNKNOWN_ERROR"
        code = result.error_code or status
        safe_message = result.error_message or "Gemini request failed."
        # Extra defense: never surface a key-like token even if upstream redaction changes.
        safe_message = re.sub(r"AIza[0-9A-Za-z_\-]{10,}", "[REDACTED_API_KEY]", str(safe_message))
        safe_message = re.sub(r"(?i)(bearer\s+)[A-Za-z0-9\-._~+/]+=*", r"\1[REDACTED]", safe_message)

        if status in {"NOT_CONFIGURED", "AUTH_ERROR", "RATE_LIMITED", "TIMEOUT", "NETWORK_ERROR", "MODEL_NOT_FOUND", "PROVIDER_ERROR", "INVALID_REQUEST", "EMPTY_RESPONSE"}:
            message = safe_message
        else:
            message = "Unexpected Gemini error."

        return FundamentalAnalysisServiceError(
            status=status,
            message=message,
            error_code=code,
            latency_ms=result.latency_ms,
            usage=self._usage_dict(result),
        )

    async def analyze(self, request: FundamentalAnalysisRequest) -> FundamentalAnalysisResult:
        provider_status = self.llm_service.get_provider_status()
        prompt = build_fundamental_analysis_prompt(request.model_dump())

        llm_result = await self.llm_service.generate_text(prompt)

        if llm_result.request_status != "CONNECTED":
            raise self._normalize_llm_failure(llm_result)

        raw_text = llm_result.response_text or ""
        try:
            payload = self._parse_model_json(raw_text)
            analysis = FundamentalAnalysisData.model_validate(payload)
        except Exception as exc:
            raise FundamentalAnalysisServiceError(
                status="INVALID_MODEL_OUTPUT",
                message="Gemini returned an invalid or non-compliant analysis payload.",
                error_code="INVALID_MODEL_OUTPUT",
                latency_ms=llm_result.latency_ms,
                usage=self._usage_dict(llm_result),
            ) from exc

        return FundamentalAnalysisResult(
            article_id=request.article_id,
            provider=llm_result.provider or provider_status.provider,
            model=llm_result.model or provider_status.model or "unknown",
            prompt_version=self.prompt_version,
            latency_ms=llm_result.latency_ms,
            usage=self._usage_dict(llm_result),
            analysis=analysis,
        )
