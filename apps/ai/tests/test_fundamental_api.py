from __future__ import annotations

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
os.environ.setdefault("AI_INTERNAL_TOKEN", "test-internal-token")

import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.main import app
from app.schemas.fundamental_analysis import (
    FundamentalAnalysisData,
    FundamentalAnalysisResult,
    KeyFactor,
)
from app.schemas.llm import LlmProviderStatus
from app.services.fundamental_analysis_service import FundamentalAnalysisServiceError


VALID_ARTICLE = {
    "article_id": "article-1",
    "title": "Fed signals possible rate cut as inflation cools",
    "description": "Officials noted softer inflation and a weaker dollar.",
    "summary": "Markets expect easier policy.",
    "source_name": "Reuters",
    "published_at": "2026-12-08T10:00:00Z",
    "category": "FED",
}


def _analysis_result() -> FundamentalAnalysisResult:
    return FundamentalAnalysisResult(
        article_id="article-1",
        provider="gemini",
        model="gemini-3.5-flash-lite",
        prompt_version="fundamental-v1",
        latency_ms=420,
        usage={"input_tokens": 100, "output_tokens": 60, "total_tokens": 160},
        analysis=FundamentalAnalysisData(
            sentiment="NEGATIVE",
            gold_impact="BULLISH",
            impact_level="MEDIUM",
            confidence=68,
            confidence_explanation="The article gives a clear policy direction but limited quantitative detail.",
            economic_explanation="Softer inflation and potential rate cuts can lower real yields and weaken the USD, which may support XAUUSD.",
            uncertainty="The article does not confirm the timing or size of any rate cut.",
            key_factors=[
                KeyFactor(name="Rate expectations", direction="BULLISH", explanation="Lower rates reduce the opportunity cost of holding gold."),
                KeyFactor(name="US dollar", direction="BULLISH", explanation="A weaker USD is typically supportive for XAUUSD."),
            ],
        ),
    )


class FundamentalApiTests(unittest.TestCase):
    def test_fundamental_analysis_rejects_missing_internal_token(self):
        with patch("app.main.settings") as settings_mock, patch("app.main.fundamental_analysis_service.analyze", new_callable=AsyncMock) as analyze_mock:
            settings_mock.ai_internal_token = "secret-token"
            settings_mock.internal_auth_configured = True
            client = TestClient(app)
            response = client.post("/api/v1/analyses/fundamental", json=VALID_ARTICLE)

        self.assertEqual(response.status_code, 401)
        analyze_mock.assert_not_awaited()

    def test_fundamental_analysis_rejects_invalid_internal_token(self):
        with patch("app.main.settings") as settings_mock, patch("app.main.fundamental_analysis_service.analyze", new_callable=AsyncMock) as analyze_mock:
            settings_mock.ai_internal_token = "secret-token"
            settings_mock.internal_auth_configured = True
            client = TestClient(app)
            response = client.post(
                "/api/v1/analyses/fundamental",
                json=VALID_ARTICLE,
                headers={"X-Internal-Token": "wrong"},
            )

        self.assertEqual(response.status_code, 401)
        analyze_mock.assert_not_awaited()

    def test_fundamental_analysis_returns_503_when_auth_not_configured(self):
        with patch("app.main.settings") as settings_mock, patch("app.main.fundamental_analysis_service.analyze", new_callable=AsyncMock) as analyze_mock:
            settings_mock.ai_internal_token = ""
            settings_mock.internal_auth_configured = False
            client = TestClient(app)
            response = client.post(
                "/api/v1/analyses/fundamental",
                json=VALID_ARTICLE,
                headers={"X-Internal-Token": "anything"},
            )

        self.assertEqual(response.status_code, 503)
        analyze_mock.assert_not_awaited()

    def test_fundamental_analysis_success(self):
        with patch("app.main.settings") as settings_mock, patch("app.main.fundamental_analysis_service.analyze", new_callable=AsyncMock) as analyze_mock:
            settings_mock.ai_internal_token = "secret-token"
            settings_mock.internal_auth_configured = True
            analyze_mock.return_value = _analysis_result()
            client = TestClient(app)
            response = client.post(
                "/api/v1/analyses/fundamental",
                json=VALID_ARTICLE,
                headers={"X-Internal-Token": "secret-token"},
            )

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["article_id"], "article-1")
        self.assertEqual(body["provider"], "gemini")
        self.assertEqual(body["model"], "gemini-3.5-flash-lite")
        self.assertEqual(body["analysis"]["gold_impact"], "BULLISH")
        self.assertEqual(body["analysis"]["confidence"], 68)
        self.assertIsInstance(body["analysis"]["key_factors"], list)
        analyze_mock.assert_awaited_once()

    def test_fundamental_analysis_empty_title_rejected(self):
        with patch("app.main.settings") as settings_mock:
            settings_mock.ai_internal_token = "secret-token"
            settings_mock.internal_auth_configured = True
            client = TestClient(app)
            response = client.post(
                "/api/v1/analyses/fundamental",
                json={**VALID_ARTICLE, "title": "   "},
                headers={"X-Internal-Token": "secret-token"},
            )

        self.assertEqual(response.status_code, 422)

    def test_fundamental_analysis_long_description_is_truncated_not_rejected(self):
        with patch("app.main.settings") as settings_mock, patch(
            "app.main.fundamental_analysis_service.analyze", new_callable=AsyncMock
        ) as analyze_mock:
            settings_mock.ai_internal_token = "secret-token"
            settings_mock.internal_auth_configured = True
            analyze_mock.return_value = _analysis_result()
            client = TestClient(app)
            response = client.post(
                "/api/v1/analyses/fundamental",
                json={**VALID_ARTICLE, "description": "d" * 12470, "summary": "s" * 12000},
                headers={"X-Internal-Token": "secret-token"},
            )

        self.assertEqual(response.status_code, 200)
        called_request = analyze_mock.await_args.args[0]
        self.assertEqual(len(called_request.description), 10000)
        self.assertEqual(len(called_request.summary), 10000)

    def test_fundamental_analysis_service_error_is_structured(self):
        with patch("app.main.settings") as settings_mock, patch(
            "app.main.fundamental_analysis_service.analyze",
            new_callable=AsyncMock,
        ) as analyze_mock, patch("app.main.llm_service.get_provider_status") as status_mock:
            settings_mock.ai_internal_token = "secret-token"
            settings_mock.internal_auth_configured = True
            analyze_mock.side_effect = FundamentalAnalysisServiceError(
                status="RATE_LIMITED",
                message="Gemini quota or rate limit reached.",
                error_code="RESOURCE_EXHAUSTED",
            )
            status_mock.return_value = LlmProviderStatus(
                provider="gemini", configured=True, status="READY", model="gemini-3.5-flash-lite", message="ok"
            )
            client = TestClient(app)
            response = client.post(
                "/api/v1/analyses/fundamental",
                json=VALID_ARTICLE,
                headers={"X-Internal-Token": "secret-token"},
            )

        self.assertEqual(response.status_code, 429)
        body = response.json()
        self.assertEqual(body["status"], "RATE_LIMITED")
        self.assertEqual(body["error_code"], "RESOURCE_EXHAUSTED")
        self.assertEqual(body["provider"], "gemini")
        self.assertNotIn("api_key", json.dumps(body).lower())

    def test_unexpected_service_error_returns_safe_structured_500(self):
        with patch("app.main.settings") as settings_mock, patch(
            "app.main.fundamental_analysis_service.analyze",
            new_callable=AsyncMock,
        ) as analyze_mock, patch("app.main.llm_service.get_provider_status") as status_mock:
            settings_mock.ai_internal_token = "secret-token"
            settings_mock.internal_auth_configured = True
            analyze_mock.side_effect = RuntimeError("boom secret")
            status_mock.return_value = LlmProviderStatus(
                provider="gemini", configured=True, status="READY", model="gemini-3.5-flash-lite", message="ok"
            )
            client = TestClient(app)
            response = client.post(
                "/api/v1/analyses/fundamental",
                json=VALID_ARTICLE,
                headers={"X-Internal-Token": "secret-token"},
            )

        self.assertEqual(response.status_code, 500)
        body = response.json()
        self.assertEqual(body["status"], "INTERNAL_ERROR")
        self.assertNotIn("boom", json.dumps(body).lower())
        self.assertNotIn("secret", json.dumps(body).lower())
