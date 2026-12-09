from __future__ import annotations

from typing import Optional

from pydantic import BaseModel


class LlmUsage(BaseModel):
    input_tokens: Optional[int] = None
    output_tokens: Optional[int] = None
    total_tokens: Optional[int] = None


class LlmTextResult(BaseModel):
    provider: str
    model: str
    response_text: Optional[str] = None
    request_status: str
    latency_ms: Optional[int] = None
    usage: Optional[LlmUsage] = None
    error_code: Optional[str] = None
    error_message: Optional[str] = None
    # Internal diagnostic metadata. Never contains credentials or auth headers.
    http_status: Optional[int] = None
    provider_status: Optional[str] = None
    exception_type: Optional[str] = None


class LlmProviderStatus(BaseModel):
    provider: str
    configured: bool
    status: str
    model: Optional[str] = None
    message: str
    timeout_seconds: Optional[int] = None
    max_retries: Optional[int] = None
