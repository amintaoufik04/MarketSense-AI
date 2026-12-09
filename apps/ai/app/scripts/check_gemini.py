from __future__ import annotations

import argparse
import asyncio
import json
from typing import Optional

from app.core.config import settings
from app.services.llm.gemini_provider import GeminiProvider
from app.services.llm.llm_service import LlmService

_HINTS = {
    "AUTH_ERROR": "GEMINI_API_KEY is missing, invalid, expired or lacks access to the Gemini API.",
    "RATE_LIMITED": "Quota or rate limit reached. Wait or review the project quota.",
    "TIMEOUT": "The request exceeded the timeout. Increase GEMINI_TIMEOUT_SECONDS or retry.",
    "NETWORK_ERROR": "Outbound network/DNS/TLS/proxy failure from the ai container to Google.",
    "MODEL_NOT_FOUND": "GEMINI_MODEL is unknown or unavailable for this SDK/API version.",
    "INVALID_REQUEST": "Gemini rejected the request (bad model name, parameter or API version).",
    "PROVIDER_ERROR": "Gemini returned a server-side (5xx) error. Retry later; check SDK version.",
    "UNKNOWN_ERROR": "Unrecognized failure. Inspect exception_type and error_message.",
    "EMPTY_RESPONSE": "Gemini replied without text content.",
}


async def _run(
    *,
    max_retries: Optional[int] = None,
    timeout_seconds: Optional[int] = None,
) -> int:
    effective_retries = settings.gemini_max_retries if max_retries is None else max_retries
    effective_timeout = (
        settings.gemini_timeout_seconds if timeout_seconds is None else timeout_seconds
    )
    provider = GeminiProvider(
        api_key=settings.gemini_api_key,
        model=settings.gemini_model,
        timeout_seconds=effective_timeout,
        max_retries=effective_retries,
    )
    service = LlmService(provider)

    try:
        status = service.get_provider_status()
        if not status.configured:
            print(json.dumps({
                "ok": False,
                "status": "NOT_CONFIGURED",
                "provider": status.provider,
                "model": status.model,
                "message": status.message,
            }, ensure_ascii=False))
            return 2

        result = await service.check_connection()
        payload = {
            "ok": result.request_status == "CONNECTED",
            "status": result.request_status,
            "provider": result.provider,
            "model": result.model,
            "latency_ms": result.latency_ms,
            "timeout_seconds": effective_timeout,
            "max_retries": effective_retries,
            "usage": result.usage.model_dump() if result.usage else None,
            "error_code": result.error_code,
            "http_status": result.http_status,
            "provider_status": result.provider_status,
            "exception_type": result.exception_type,
            "error_message": result.error_message,
        }
        if not payload["ok"]:
            payload["hint"] = _HINTS.get(
                result.request_status, "Inspect the diagnostic fields above."
            )
        print(json.dumps(payload, ensure_ascii=False))
        return 0 if payload["ok"] else 1
    finally:
        await service.aclose()


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Diagnose Gemini connectivity with a single request."
    )
    parser.add_argument(
        "--no-retry",
        action="store_true",
        help="Send exactly one request (sets max_retries=0) to save quota.",
    )
    parser.add_argument(
        "--timeout",
        type=int,
        default=None,
        help="Per-request timeout in seconds (defaults to GEMINI_TIMEOUT_SECONDS).",
    )
    args = parser.parse_args()
    retries: Optional[int] = 0 if args.no_retry else None
    try:
        raise SystemExit(
            asyncio.run(
                _run(max_retries=retries, timeout_seconds=args.timeout)
            )
        )
    except ValueError as exc:
        print(json.dumps({
            "ok": False,
            "status": "INVALID_CONFIGURATION",
            "provider": "gemini",
            "message": str(exc),
        }, ensure_ascii=False))
        raise SystemExit(2)


if __name__ == "__main__":
    main()
