from __future__ import annotations

import asyncio
import json
import os
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

# Make tests deterministic regardless of local .env values.
os.environ.setdefault("GEMINI_API_KEY", "")
os.environ.setdefault("GEMINI_MODEL", "")
os.environ.setdefault("GEMINI_TIMEOUT_SECONDS", "30")
os.environ.setdefault("GEMINI_MAX_RETRIES", "2")

import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.main import app
from app.schemas.llm import LlmProviderStatus, LlmTextResult, LlmUsage


class ApiTests(unittest.TestCase):
    def test_health_reports_llm_status_without_external_call(self):
        with patch("app.main.llm_service.get_provider_status") as status_mock:
            status_mock.return_value = LlmProviderStatus(
                provider="gemini",
                configured=False,
                status="NOT_CONFIGURED",
                model=None,
                message="GEMINI_API_KEY and GEMINI_MODEL are not configured.",
            )
            client = TestClient(app)
            response = client.get("/health")

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["llm"]["status"], "NOT_CONFIGURED")
        self.assertFalse(body["llm"]["configured"])
        status_mock.assert_called_once_with()

    def test_llm_status_endpoint_returns_safe_payload(self):
        with patch("app.main.llm_service.get_provider_status") as status_mock:
            status_mock.return_value = LlmProviderStatus(
                provider="gemini",
                configured=True,
                status="READY",
                model="gemini-2.0-flash",
                message="Gemini is configured.",
                timeout_seconds=30,
                max_retries=2,
            )
            client = TestClient(app)
            response = client.get("/api/v1/llm/status")

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["provider"], "gemini")
        self.assertTrue(body["configured"])
        self.assertEqual(body["model"], "gemini-2.0-flash")
        self.assertNotIn("api_key", json.dumps(body).lower())
        self.assertNotIn("gkey", json.dumps(body).lower())


class CheckScriptTests(unittest.TestCase):
    def test_check_script_not_configured_does_not_call_provider(self):
        with patch("app.scripts.check_gemini.settings") as settings_mock, patch(
            "app.scripts.check_gemini.GeminiProvider"
        ) as provider_cls:
            settings_mock.gemini_api_key = ""
            settings_mock.gemini_model = ""
            settings_mock.gemini_timeout_seconds = 30
            settings_mock.gemini_max_retries = 2
            provider = provider_cls.return_value
            provider.get_status.return_value = LlmProviderStatus(
                provider="gemini", configured=False, status="NOT_CONFIGURED", model=None, message="missing"
            )
            provider.check_connection = AsyncMock()
            provider.aclose = AsyncMock()

            from app.scripts.check_gemini import _run

            code = asyncio.run(_run())

        self.assertEqual(code, 2)
        provider.check_connection.assert_not_called()
        provider.aclose.assert_awaited_once()

    def test_check_script_success_path(self):
        with patch("app.scripts.check_gemini.settings") as settings_mock, patch(
            "app.scripts.check_gemini.GeminiProvider"
        ) as provider_cls:
            settings_mock.gemini_api_key = "gkey-test"
            settings_mock.gemini_model = "gemini-2.0-flash"
            settings_mock.gemini_timeout_seconds = 30
            settings_mock.gemini_max_retries = 2
            provider = provider_cls.return_value
            provider.get_status.return_value = LlmProviderStatus(
                provider="gemini", configured=True, status="READY", model="gemini-2.0-flash", message="ok"
            )
            provider.check_connection = AsyncMock(return_value=LlmTextResult(
                provider="gemini",
                model="gemini-2.0-flash",
                response_text="GEMINI_CONNECTION_OK",
                request_status="CONNECTED",
                latency_ms=123,
                usage=LlmUsage(input_tokens=1, output_tokens=1, total_tokens=2),
            ))
            provider.aclose = AsyncMock()

            from app.scripts.check_gemini import _run

            code = asyncio.run(_run())

        self.assertEqual(code, 0)
        provider.check_connection.assert_awaited_once()
        provider.aclose.assert_awaited_once()


if __name__ == "__main__":
    unittest.main()
