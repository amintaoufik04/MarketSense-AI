from __future__ import annotations

import asyncio
import logging
import re
import time
from typing import Any, Optional

from google import genai
from google.genai import errors as genai_errors
from google.genai import types

from app.schemas.llm import LlmProviderStatus, LlmTextResult, LlmUsage
from app.services.llm.base import LlmProvider

logger = logging.getLogger("marketsense.llm.gemini")


def _safe_error_message(status: str) -> str:
    messages = {
        "NOT_CONFIGURED": "Gemini is not configured.",
        "AUTH_ERROR": "Gemini authentication failed.",
        "RATE_LIMITED": "Gemini quota or rate limit reached.",
        "TIMEOUT": "Gemini request timed out.",
        "NETWORK_ERROR": "Gemini network connection failed.",
        "INVALID_REQUEST": "Gemini rejected the request.",
        "MODEL_NOT_FOUND": "Configured Gemini model was not found or is unavailable.",
        "PROVIDER_ERROR": "Gemini provider error.",
        "UNKNOWN_ERROR": "Unexpected Gemini error.",
        "EMPTY_RESPONSE": "Gemini returned an empty response.",
    }
    return messages.get(status, "Gemini request failed.")


class GeminiProvider(LlmProvider):
    name = "gemini"

    def __init__(
        self,
        *,
        api_key: str,
        model: str,
        timeout_seconds: int,
        max_retries: int,
        client: Any | None = None,
    ) -> None:
        self.api_key = (api_key or "").strip()
        self.model = (model or "").strip()
        self.timeout_seconds = timeout_seconds
        self.max_retries = max_retries
        self._client = client
        self._client_owned = client is None

    @property
    def configured(self) -> bool:
        return bool(self.api_key) and bool(self.model)

    def configuration_message(self) -> str:
        if not self.api_key and not self.gemini_model_name_present():
            return "GEMINI_API_KEY and GEMINI_MODEL are not configured."
        if not self.api_key:
            return "GEMINI_API_KEY is not configured."
        if not self.model:
            return "GEMINI_MODEL is not configured."
        return "Gemini is configured."

    def gemini_model_name_present(self) -> bool:
        return bool(self.model)

    def get_status(self) -> LlmProviderStatus:
        configured = self.configured
        status = "READY" if configured else "NOT_CONFIGURED"
        return LlmProviderStatus(
            provider=self.name,
            configured=configured,
            status=status,
            model=self.model or None,
            message=self.configuration_message(),
            timeout_seconds=self.timeout_seconds,
            max_retries=self.max_retries,
        )

    def _get_client(self) -> Any:
        if not self.configured:
            raise RuntimeError("Gemini provider is not configured")
        if self._client is None:
            http_options = types.HttpOptions(
                # HttpOptions.timeout is expressed in milliseconds.
                timeout=self.timeout_seconds * 1000,
                retry_options=types.HttpRetryOptions(attempts=max(1, self.max_retries + 1)),
            )
            self._client = genai.Client(api_key=self.api_key, http_options=http_options)
        return self._client

    async def aclose(self) -> None:
        client = self._client
        if client is None or not self._client_owned:
            self._client = None
            return
        close = getattr(client, "close", None)
        if callable(close):
            result = close()
            if asyncio.iscoroutine(result):
                await result
        else:
            aio = getattr(client, "aio", None)
            aio_close = getattr(aio, "close", None) if aio is not None else None
            if callable(aio_close):
                result = aio_close()
                if asyncio.iscoroutine(result):
                    await result
        self._client = None

    def _usage(self, response: Any) -> Optional[LlmUsage]:
        usage = getattr(response, "usage_metadata", None)
        if usage is None:
            return None
        input_tokens = getattr(usage, "prompt_token_count", None)
        output_tokens = getattr(usage, "candidates_token_count", None)
        total_tokens = getattr(usage, "total_token_count", None)
        if input_tokens is None and output_tokens is None and total_tokens is None:
            return None
        return LlmUsage(
            input_tokens=input_tokens,
            output_tokens=output_tokens,
            total_tokens=total_tokens,
        )

    def _extract_text(self, response: Any) -> str:
        text = getattr(response, "text", None)
        if isinstance(text, str) and text.strip():
            return text.strip()
        candidates = getattr(response, "candidates", None) or []
        parts: list[str] = []
        for candidate in candidates:
            content = getattr(candidate, "content", None)
            content_parts = getattr(content, "parts", None) or []
            for part in content_parts:
                part_text = getattr(part, "text", None)
                if isinstance(part_text, str) and part_text.strip():
                    parts.append(part_text.strip())
        return "\n".join(parts).strip()

    def _sanitize_text(self, value: Any) -> str:
        """Return a log-safe string with credentials/tokens removed.

        This is the single choke point before any provider message reaches the
        logs or an ``LlmTextResult``; it never re-exposes ``GEMINI_API_KEY``.
        """
        text = str(value or "")
        if not text:
            return ""
        if self.api_key:
            text = text.replace(self.api_key, "[REDACTED_API_KEY]")
        # Google API key shape (e.g. AIza...).
        text = re.sub(r"AIza[0-9A-Za-z_\-]{10,}", "[REDACTED_API_KEY]", text)
        # Explicit api key assignments, including Google's x-goog-api-key header.
        text = re.sub(
            r"(?i)(x-goog-api-key\s*[:=]\s*)([^\s,;&\"']+)", r"\1[REDACTED]", text
        )
        text = re.sub(
            r"(?i)(api[_-]?key\s*[=:]\s*)([^\s,;&\"']+)", r"\1[REDACTED]", text
        )
        # API keys/params carried in a URL query string.
        text = re.sub(r"(?i)([?&](?:key|api_key|access_token)\s*=\s*)([^\s,;&\"']+)", r"\1[REDACTED]", text)
        # Raw bearer tokens.
        text = re.sub(
            r"(?i)(bearer\s+)[A-Za-z0-9\-._~+/]+=*", r"\1[REDACTED]", text
        )
        # Authorization headers: redact the entire value (scheme + token).
        text = re.sub(
            r"(?i)(authorization\s*[:=]\s*)([^\r\n,;\"']+)", r"\1[REDACTED]", text
        )
        text = re.sub(
            r"(?i)((?:token|secret|password)\s*[=:]\s*)([^\s,;&\"']+)", r"\1[REDACTED]", text
        )
        text = re.sub(r"\s+", " ", text).strip()
        return text[:1000]

    def _extract_error_message(self, error: Any) -> str:
        message = getattr(error, "message", None)
        if message:
            return str(message)
        details = getattr(error, "details", None)
        if isinstance(details, dict):
            err = details.get("error")
            if isinstance(err, dict) and err.get("message"):
                return str(err["message"])
            if details.get("message"):
                return str(details["message"])
        return ""

    def _extract_error_reasons(self, error: Any) -> str:
        details = getattr(error, "details", None)
        reasons: list[str] = []
        if isinstance(details, dict):
            err = details.get("error", details)
            if isinstance(err, dict):
                items = err.get("details") or []
                if isinstance(items, list):
                    for item in items:
                        if isinstance(item, dict) and item.get("reason"):
                            reasons.append(str(item["reason"]))
        return " ".join(reasons)

    def _classify_api_error(
        self, error: Any
    ) -> tuple[str, Optional[int], Optional[str], str, str]:
        """Map a Gemini APIError to (status, http_status, provider_status, message, code)."""
        raw_http = getattr(error, "code", None)
        http_status: Optional[int]
        if isinstance(raw_http, int):
            http_status = raw_http
        else:
            try:
                http_status = int(raw_http)  # type: ignore[arg-type]
            except (TypeError, ValueError):
                http_status = None

        provider_status = str(getattr(error, "status", "") or "").strip().upper() or None
        message = self._extract_error_message(error)
        reasons = self._extract_error_reasons(error)
        haystack = f"{provider_status or ''} {message} {reasons}".lower()

        auth_markers = (
            "api_key_invalid",
            "api key not valid",
            "api key expired",
            "invalid api key",
            "unauthenticated",
            "permission_denied",
            "permission denied",
            "invalid credentials",
            "credential",
        )

        if (
            http_status in (401, 403)
            or provider_status in {"UNAUTHENTICATED", "PERMISSION_DENIED"}
            or any(marker in haystack for marker in auth_markers)
        ):
            status = "AUTH_ERROR"
        elif (
            http_status == 429
            or provider_status == "RESOURCE_EXHAUSTED"
            or "quota" in haystack
            or "rate limit" in haystack
            or "resource_exhausted" in haystack
        ):
            status = "RATE_LIMITED"
        elif http_status == 404 or provider_status == "NOT_FOUND":
            status = "MODEL_NOT_FOUND"
        elif (
            http_status == 408
            or provider_status in {"DEADLINE_EXCEEDED", "TIMEOUT"}
            or "timeout" in haystack
            or "timed out" in haystack
            or "deadline exceeded" in haystack
        ):
            status = "TIMEOUT"
        elif isinstance(http_status, int) and http_status >= 500:
            status = "PROVIDER_ERROR"
        elif (
            http_status == 400
            or provider_status in {"INVALID_ARGUMENT", "FAILED_PRECONDITION", "OUT_OF_RANGE"}
            or (isinstance(http_status, int) and 400 <= http_status < 500)
        ):
            status = "INVALID_REQUEST"
        else:
            status = "UNKNOWN_ERROR"

        code = provider_status or (str(http_status) if http_status is not None else status)
        return status, http_status, provider_status, message, code

    def _error_result(
        self,
        *,
        status: str,
        started: float,
        code: Optional[str] = None,
        message: Optional[str] = None,
        http_status: Optional[int] = None,
        provider_status: Optional[str] = None,
        exception_type: Optional[str] = None,
    ) -> LlmTextResult:
        safe_message = self._sanitize_text(message) if message else _safe_error_message(status)
        if not safe_message:
            safe_message = _safe_error_message(status)
        details = []
        if http_status is not None:
            details.append(f"http_status={http_status}")
        safe_provider_status = self._sanitize_text(provider_status) if provider_status else None
        if safe_provider_status and safe_provider_status != status:
            details.append(f"code={safe_provider_status}")
        if exception_type:
            details.append(f"type={exception_type}")
        error_message = safe_message
        if details:
            error_message = f"{safe_message} [{', '.join(details)}]"
        return LlmTextResult(
            provider=self.name,
            model=self.model or "unconfigured",
            response_text=None,
            request_status=status,
            latency_ms=int((time.perf_counter() - started) * 1000),
            usage=None,
            error_code=code or status,
            error_message=error_message,
            http_status=http_status,
            provider_status=safe_provider_status,
            exception_type=exception_type,
        )

    @staticmethod
    def _looks_like_timeout(exc: BaseException) -> bool:
        if isinstance(exc, asyncio.TimeoutError):
            return True
        name = type(exc).__name__.lower()
        if "timeout" in name or "timedout" in name:
            return True
        message = str(exc).lower()
        return (
            "timeout" in message
            or "timed out" in message
            or "deadline exceeded" in message
        )

    @staticmethod
    def _looks_like_network(exc: BaseException) -> bool:
        if isinstance(exc, (ConnectionError, OSError)):
            return True
        name = type(exc).__name__.lower()
        if any(key in name for key in ("connect", "network", "transport", "ssl", "dns", "unreachable")):
            return True
        message = str(exc).lower()
        return any(
            key in message
            for key in (
                "connection",
                "network",
                "name resolution",
                "ssl",
                "unreachable",
                "transport",
            )
        )

    async def generate_text(self, prompt: str) -> LlmTextResult:
        started = time.perf_counter()
        if not self.configured:
            return self._error_result(status="NOT_CONFIGURED", started=started)

        try:
            client = self._get_client()
            response = await client.aio.models.generate_content(
                model=self.model,
                contents=prompt,
            )
            text = self._extract_text(response)
            if not text:
                return self._error_result(status="EMPTY_RESPONSE", started=started)

            return LlmTextResult(
                provider=self.name,
                model=self.model,
                response_text=text,
                request_status="CONNECTED",
                latency_ms=int((time.perf_counter() - started) * 1000),
                usage=self._usage(response),
            )
        except asyncio.TimeoutError as exc:
            safe_message = self._sanitize_text(str(exc)) or "<empty>"
            logger.warning(
                "Gemini request timed out type=%s message=%s",
                type(exc).__name__,
                safe_message,
            )
            return self._error_result(
                status="TIMEOUT",
                started=started,
                message=str(exc) or "Request timed out.",
                exception_type=type(exc).__name__,
            )
        except genai_errors.APIError as exc:
            status, http_status, provider_status, raw_message, code = self._classify_api_error(exc)
            safe_message = self._sanitize_text(raw_message) or "<empty>"
            logger.warning(
                "Gemini API error status=%s http_status=%s provider_status=%s type=%s message=%s",
                status,
                http_status,
                self._sanitize_text(provider_status or ""),
                type(exc).__name__,
                safe_message,
            )
            return self._error_result(
                status=status,
                started=started,
                code=code,
                message=raw_message or None,
                http_status=http_status,
                provider_status=provider_status,
                exception_type=type(exc).__name__,
            )
        except Exception as exc:
            name = type(exc).__name__
            safe_message = self._sanitize_text(str(exc)) or "<empty>"
            if self._looks_like_timeout(exc):
                logger.warning(
                    "Gemini request timed out type=%s message=%s", name, safe_message
                )
                return self._error_result(
                    status="TIMEOUT",
                    started=started,
                    message=str(exc) or "Request timed out.",
                    exception_type=name,
                )
            if self._looks_like_network(exc):
                logger.warning(
                    "Gemini network error type=%s message=%s", name, safe_message
                )
                return self._error_result(
                    status="NETWORK_ERROR",
                    started=started,
                    message=str(exc) or "Network error.",
                    exception_type=name,
                )
            # Do not use logger.exception here: the raw exception string may carry
            # credentials. The sanitized message above is logged instead.
            logger.error(
                "Unexpected Gemini provider error type=%s message=%s", name, safe_message
            )
            return self._error_result(
                status="UNKNOWN_ERROR",
                started=started,
                message=str(exc) or "Unexpected error.",
                exception_type=name,
            )

    async def check_connection(self) -> LlmTextResult:
        return await self.generate_text("Reply with exactly: GEMINI_CONNECTION_OK")
