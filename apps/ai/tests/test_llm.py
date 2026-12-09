from __future__ import annotations

import asyncio
import json
import os
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

# Make tests deterministic regardless of local .env values.
os.environ.setdefault("GEMINI_API_KEY", "")
os.environ.setdefault("GEMINI_MODEL", "")
os.environ.setdefault("GEMINI_TIMEOUT_SECONDS", "30")
os.environ.setdefault("GEMINI_MAX_RETRIES", "2")

import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from google.genai import errors as genai_errors

from app.core.config import Settings
from app.main import build_llm_service
from app.schemas.llm import LlmProviderStatus, LlmTextResult, LlmUsage
from app.services.llm.gemini_provider import GeminiProvider
from app.services.llm.llm_service import LlmService


class ReadTimeout(Exception):
    """Mimics httpx/httpx2 ReadTimeout by class name (transport-agnostic)."""


class ConnectError(Exception):
    """Mimics httpx/httpx2 ConnectError by class name (transport-agnostic)."""


class FakeLlmProvider:
    name = "fake"

    def __init__(self) -> None:
        self.closed = False

    def get_status(self):
        return LlmProviderStatus(provider=self.name, configured=True, status="READY", model="fake-model", message="ok")

    async def generate_text(self, prompt: str) -> LlmTextResult:
        return LlmTextResult(provider=self.name, model="fake-model", response_text=f"echo:{prompt}", request_status="CONNECTED", latency_ms=1)

    async def check_connection(self) -> LlmTextResult:
        return await self.generate_text("ping")

    async def aclose(self) -> None:
        self.closed = True


class GeminiProviderTests(unittest.IsolatedAsyncioTestCase):
    def _mock_client(self, response=None, side_effect=None):
        client = Mock()
        client.aio.models.generate_content = AsyncMock(return_value=response, side_effect=side_effect)
        client.close = Mock()
        return client

    def test_missing_api_key_reports_not_configured(self):
        provider = GeminiProvider(api_key="", model="gemini-2.0-flash", timeout_seconds=30, max_retries=2, client=Mock())
        status = provider.get_status()
        self.assertFalse(status.configured)
        self.assertEqual(status.status, "NOT_CONFIGURED")
        self.assertIn("GEMINI_API_KEY", status.message)

    def test_missing_model_reports_not_configured(self):
        provider = GeminiProvider(api_key="gkey-test", model="", timeout_seconds=30, max_retries=2, client=Mock())
        status = provider.get_status()
        self.assertFalse(status.configured)
        self.assertEqual(status.status, "NOT_CONFIGURED")
        self.assertIn("GEMINI_MODEL", status.message)

    def test_valid_configuration_reports_ready(self):
        provider = GeminiProvider(api_key="gkey-test", model="gemini-2.0-flash", timeout_seconds=15, max_retries=1, client=Mock())
        status = provider.get_status()
        self.assertTrue(status.configured)
        self.assertEqual(status.status, "READY")
        self.assertEqual(status.model, "gemini-2.0-flash")
        self.assertEqual(status.timeout_seconds, 15)
        self.assertEqual(status.max_retries, 1)

    async def test_generate_text_missing_key_does_not_call_api(self):
        client = self._mock_client()
        provider = GeminiProvider(api_key="", model="gemini-2.0-flash", timeout_seconds=30, max_retries=2, client=client)

        result = await provider.generate_text("hello")

        self.assertEqual(result.request_status, "NOT_CONFIGURED")
        client.aio.models.generate_content.assert_not_called()

    async def test_successful_response_is_normalized(self):
        response = SimpleNamespace(
            text="GEMINI_CONNECTION_OK",
            usage_metadata=SimpleNamespace(prompt_token_count=3, candidates_token_count=2, total_token_count=5),
        )
        client = self._mock_client(response=response)
        provider = GeminiProvider(api_key="gkey-test", model="gemini-2.0-flash", timeout_seconds=30, max_retries=2, client=client)

        result = await provider.generate_text("Reply with exactly: GEMINI_CONNECTION_OK")

        self.assertEqual(result.request_status, "CONNECTED")
        self.assertEqual(result.provider, "gemini")
        self.assertEqual(result.model, "gemini-2.0-flash")
        self.assertEqual(result.response_text, "GEMINI_CONNECTION_OK")
        self.assertEqual(result.usage.total_tokens, 5)
        self.assertIsNotNone(result.latency_ms)
        client.aio.models.generate_content.assert_awaited_once()

    async def test_authentication_failure_is_mapped(self):
        client = self._mock_client(side_effect=genai_errors.APIError(401, {"error": {"message": "bad key", "status": "UNAUTHENTICATED"}}))
        provider = GeminiProvider(api_key="gkey-test", model="gemini-2.0-flash", timeout_seconds=30, max_retries=2, client=client)

        result = await provider.generate_text("hello")

        self.assertEqual(result.request_status, "AUTH_ERROR")
        self.assertEqual(result.error_code, "UNAUTHENTICATED")
        self.assertIn("http_status=401", result.error_message)

    async def test_forbidden_failure_is_mapped(self):
        client = self._mock_client(side_effect=genai_errors.APIError(403, {"error": {"message": "denied", "status": "PERMISSION_DENIED"}}))
        provider = GeminiProvider(api_key="gkey-test", model="gemini-2.0-flash", timeout_seconds=30, max_retries=2, client=client)
        result = await provider.generate_text("hello")
        self.assertEqual(result.request_status, "AUTH_ERROR")
        self.assertIn("PERMISSION_DENIED", result.error_code)

    async def test_bad_request_is_mapped(self):
        client = self._mock_client(side_effect=genai_errors.APIError(400, {"error": {"message": "invalid arg", "status": "INVALID_ARGUMENT"}}))
        provider = GeminiProvider(api_key="gkey-test", model="gemini-2.0-flash", timeout_seconds=30, max_retries=2, client=client)
        result = await provider.generate_text("hello")
        self.assertEqual(result.request_status, "INVALID_REQUEST")
        self.assertIn("http_status=400", result.error_message)

    async def test_not_found_is_mapped(self):
        client = self._mock_client(side_effect=genai_errors.APIError(404, {"error": {"message": "model not found", "status": "NOT_FOUND"}}))
        provider = GeminiProvider(api_key="gkey-test", model="gemini-3.8-flash", timeout_seconds=30, max_retries=2, client=client)
        result = await provider.generate_text("hello")
        self.assertEqual(result.request_status, "MODEL_NOT_FOUND")
        self.assertIn("NOT_FOUND", result.error_code)

    async def test_rate_limit_is_mapped(self):
        client = self._mock_client(side_effect=genai_errors.APIError(429, {"error": {"message": "quota exceeded", "status": "RESOURCE_EXHAUSTED"}}))
        provider = GeminiProvider(api_key="gkey-test", model="gemini-2.0-flash", timeout_seconds=30, max_retries=2, client=client)

        result = await provider.generate_text("hello")
        self.assertEqual(result.request_status, "RATE_LIMITED")
        self.assertIn("RESOURCE_EXHAUSTED", result.error_code)

    async def test_timeout_is_mapped(self):
        client = self._mock_client(side_effect=asyncio.TimeoutError("deadline"))
        provider = GeminiProvider(api_key="gkey-test", model="gemini-2.0-flash", timeout_seconds=30, max_retries=2, client=client)

        result = await provider.generate_text("hello")
        self.assertEqual(result.request_status, "TIMEOUT")
        self.assertIn("TimeoutError", result.error_message)

    async def test_server_error_is_mapped(self):
        client = self._mock_client(side_effect=genai_errors.APIError(500, {"error": {"message": "internal", "status": "INTERNAL"}}))
        provider = GeminiProvider(api_key="gkey-test", model="gemini-2.0-flash", timeout_seconds=30, max_retries=2, client=client)

        result = await provider.generate_text("hello")
        self.assertEqual(result.request_status, "PROVIDER_ERROR")
        self.assertIn("http_status=500", result.error_message)

    async def test_service_unavailable_is_mapped(self):
        client = self._mock_client(side_effect=genai_errors.APIError(503, {"error": {"message": "unavailable", "status": "UNAVAILABLE"}}))
        provider = GeminiProvider(api_key="gkey-test", model="gemini-2.0-flash", timeout_seconds=30, max_retries=2, client=client)
        result = await provider.generate_text("hello")
        self.assertEqual(result.request_status, "PROVIDER_ERROR")
        self.assertIn("http_status=503", result.error_message)

    async def test_network_error_is_mapped(self):
        client = self._mock_client(side_effect=ConnectionError("network down"))
        provider = GeminiProvider(api_key="gkey-test", model="gemini-2.0-flash", timeout_seconds=30, max_retries=2, client=client)

        result = await provider.generate_text("hello")
        self.assertEqual(result.request_status, "NETWORK_ERROR")
        self.assertIn("ConnectionError", result.error_message)

    async def test_empty_response_is_reported(self):
        response = SimpleNamespace(text="   ", usage_metadata=None, candidates=[])
        client = self._mock_client(response=response)
        provider = GeminiProvider(api_key="gkey-test", model="gemini-2.0-flash", timeout_seconds=30, max_retries=2, client=client)

        result = await provider.generate_text("hello")
        self.assertEqual(result.request_status, "EMPTY_RESPONSE")

    async def test_text_extracted_from_candidates_when_text_missing(self):
        part = SimpleNamespace(text="GEMINI_CONNECTION_OK")
        content = SimpleNamespace(parts=[part])
        candidate = SimpleNamespace(content=content)
        response = SimpleNamespace(text=None, candidates=[candidate], usage_metadata=None)
        client = self._mock_client(response=response)
        provider = GeminiProvider(api_key="gkey-test", model="gemini-2.0-flash", timeout_seconds=30, max_retries=2, client=client)

        result = await provider.generate_text("hello")
        self.assertEqual(result.request_status, "CONNECTED")
        self.assertEqual(result.response_text, "GEMINI_CONNECTION_OK")

    async def test_api_key_like_text_is_redacted_from_error_message(self):
        secret = "AIzaSyDUMMY_SECRET_KEY_1234567890"
        client = self._mock_client(side_effect=genai_errors.APIError(500, {"error": {"message": f"failure for key={secret}", "status": "INTERNAL"}}))
        provider = GeminiProvider(api_key="gkey-test", model="gemini-2.0-flash", timeout_seconds=30, max_retries=2, client=client)
        result = await provider.generate_text("hello")
        self.assertNotIn(secret, result.error_message or "")
        self.assertIn("[REDACTED", result.error_message or "")

    async def test_client_close_is_called_for_owned_client(self):
        client = Mock()
        client.close = Mock()
        provider = GeminiProvider(api_key="gkey-test", model="gemini-2.0-flash", timeout_seconds=30, max_retries=2)
        provider._client = client
        provider._client_owned = True

        await provider.aclose()
        client.close.assert_called_once()

    async def test_httpx_style_read_timeout_is_mapped_to_timeout(self):
        client = self._mock_client(side_effect=ReadTimeout("read timed out"))
        provider = GeminiProvider(api_key="gkey-test", model="gemini-3.8-flash", timeout_seconds=30, max_retries=2, client=client)

        result = await provider.generate_text("hello")

        self.assertEqual(result.request_status, "TIMEOUT")
        self.assertEqual(result.exception_type, "ReadTimeout")
        self.assertIn("type=ReadTimeout", result.error_message)
        self.assertIsNone(result.response_text)

    async def test_httpx_style_connect_error_is_mapped_to_network_error(self):
        client = self._mock_client(side_effect=ConnectError("connection refused"))
        provider = GeminiProvider(api_key="gkey-test", model="gemini-3.8-flash", timeout_seconds=30, max_retries=2, client=client)

        result = await provider.generate_text("hello")

        self.assertEqual(result.request_status, "NETWORK_ERROR")
        self.assertEqual(result.exception_type, "ConnectError")
        self.assertIn("type=ConnectError", result.error_message)

    async def test_invalid_api_key_400_is_mapped_to_auth_error(self):
        error = genai_errors.APIError(400, {
            "error": {
                "message": "API key not valid. Please pass a valid API key.",
                "status": "INVALID_ARGUMENT",
                "details": [{"reason": "API_KEY_INVALID"}],
            }
        })
        client = self._mock_client(side_effect=error)
        provider = GeminiProvider(api_key="gkey-test", model="gemini-3.8-flash", timeout_seconds=30, max_retries=2, client=client)

        result = await provider.generate_text("hello")

        self.assertEqual(result.request_status, "AUTH_ERROR")
        self.assertEqual(result.http_status, 400)
        self.assertIn("http_status=400", result.error_message)

    async def test_model_not_found_404_is_mapped_without_text_hint(self):
        client = self._mock_client(side_effect=genai_errors.APIError(404, {"error": {"message": "unsupported", "status": "NOT_FOUND"}}))
        provider = GeminiProvider(api_key="gkey-test", model="gemini-3.8-flash", timeout_seconds=30, max_retries=2, client=client)

        result = await provider.generate_text("hello")

        self.assertEqual(result.request_status, "MODEL_NOT_FOUND")
        self.assertEqual(result.http_status, 404)
        self.assertEqual(result.provider_status, "NOT_FOUND")

    async def test_api_error_exposes_http_and_provider_status(self):
        client = self._mock_client(side_effect=genai_errors.ServerError(503, {"error": {"message": "upstream unavailable", "status": "UNAVAILABLE"}}))
        provider = GeminiProvider(api_key="gkey-test", model="gemini-3.8-flash", timeout_seconds=30, max_retries=2, client=client)

        result = await provider.generate_text("hello")

        self.assertEqual(result.request_status, "PROVIDER_ERROR")
        self.assertEqual(result.http_status, 503)
        self.assertEqual(result.provider_status, "UNAVAILABLE")
        self.assertEqual(result.exception_type, "ServerError")
        self.assertIn("http_status=503", result.error_message)
        self.assertIn("code=UNAVAILABLE", result.error_message)

    async def test_unknown_exception_is_reported_not_masqueraded(self):
        client = self._mock_client(side_effect=RuntimeError("boom"))
        provider = GeminiProvider(api_key="gkey-test", model="gemini-3.8-flash", timeout_seconds=30, max_retries=2, client=client)

        result = await provider.generate_text("hello")

        self.assertEqual(result.request_status, "UNKNOWN_ERROR")
        self.assertEqual(result.exception_type, "RuntimeError")
        self.assertIsNone(result.response_text)
        self.assertIn("RuntimeError", result.error_message)

    async def test_redacts_key_query_header_bearer_and_token(self):
        secret = "sk-secret-value-123"
        message = (
            f"failure ?key={secret} x-goog-api-key: {secret} "
            f"Authorization: Bearer {secret} token={secret}"
        )
        client = self._mock_client(side_effect=genai_errors.APIError(500, {"error": {"message": message, "status": "INTERNAL"}}))
        provider = GeminiProvider(api_key="gkey-test", model="gemini-3.8-flash", timeout_seconds=30, max_retries=2, client=client)

        result = await provider.generate_text("hello")

        self.assertNotIn(secret, result.error_message or "")
        self.assertIn("[REDACTED", result.error_message or "")


class LlmServiceTests(unittest.IsolatedAsyncioTestCase):
    async def test_service_delegates_to_provider(self):
        provider = FakeLlmProvider()
        service = LlmService(provider)

        status = service.get_provider_status()
        result = await service.generate_text("hello")
        conn = await service.check_connection()
        await service.aclose()

        self.assertEqual(status.provider, "fake")
        self.assertEqual(result.response_text, "echo:hello")
        self.assertEqual(conn.request_status, "CONNECTED")
        self.assertTrue(provider.closed)


class ConfigTests(unittest.TestCase):
    def test_settings_defaults_and_trimming(self):
        with patch.dict(os.environ, {"GEMINI_API_KEY": "  gkey-test  ", "GEMINI_MODEL": "  gemini-2.0-flash  ", "GEMINI_TIMEOUT_SECONDS": "45", "GEMINI_MAX_RETRIES": "3"}, clear=False):
            settings = Settings.from_env()
        self.assertEqual(settings.gemini_api_key, "gkey-test")
        self.assertEqual(settings.gemini_model, "gemini-2.0-flash")
        self.assertEqual(settings.gemini_timeout_seconds, 45)
        self.assertEqual(settings.gemini_max_retries, 3)
        self.assertTrue(settings.gemini_configured)

    def test_invalid_timeout_raises(self):
        with patch.dict(os.environ, {"GEMINI_TIMEOUT_SECONDS": "oops"}, clear=False):
            with self.assertRaises(ValueError):
                Settings.from_env()


class BuildServiceTests(unittest.TestCase):
    def test_build_llm_service_uses_settings(self):
        with patch("app.main.settings") as mock_settings:
            mock_settings.gemini_api_key = "gkey-test"
            mock_settings.gemini_model = "gemini-2.0-flash"
            mock_settings.gemini_timeout_seconds = 30
            mock_settings.gemini_max_retries = 2
            service = build_llm_service()
        status = service.get_provider_status()
        self.assertEqual(status.provider, "gemini")
        self.assertTrue(status.configured)


if __name__ == "__main__":
    unittest.main()
