from __future__ import annotations

import hmac
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.responses import JSONResponse

from app.core.config import settings
from app.schemas.fundamental_analysis import (
    FundamentalAnalysisErrorResponse,
    FundamentalAnalysisRequest,
    FundamentalAnalysisResult,
)
from app.services.fundamental_analysis_service import (
    FundamentalAnalysisService,
    FundamentalAnalysisServiceError,
)
from app.services.llm.gemini_provider import GeminiProvider
from app.services.llm.llm_service import LlmService


def build_llm_service() -> LlmService:
    provider = GeminiProvider(
        api_key=settings.gemini_api_key,
        model=settings.gemini_model,
        timeout_seconds=settings.gemini_timeout_seconds,
        max_retries=settings.gemini_max_retries,
    )
    return LlmService(provider)


llm_service = build_llm_service()
fundamental_analysis_service = FundamentalAnalysisService(llm_service)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Configuration is validated during settings/provider construction.
    # Missing credentials place the provider in NOT_CONFIGURED state without blocking startup.
    try:
        yield
    finally:
        await llm_service.aclose()


app = FastAPI(
    title="MarketSense AI",
    description="Service IA pour l'analyse fondamentale XAUUSD.",
    version="0.1.0",
    lifespan=lifespan,
)


def require_internal_token(x_internal_token: Optional[str] = Header(default=None, alias="X-Internal-Token")) -> None:
    configured = settings.internal_auth_configured
    if not configured:
        raise HTTPException(
            status_code=503,
            detail="Internal AI authentication is not configured.",
        )
    provided = (x_internal_token or "").encode("utf-8")
    expected = settings.ai_internal_token.encode("utf-8")
    if not provided or not hmac.compare_digest(provided, expected):
        raise HTTPException(status_code=401, detail="Unauthorized internal request.")


def _error_status_code(status: str) -> int:
    mapping = {
        "NOT_CONFIGURED": 503,
        "AUTH_ERROR": 502,
        "RATE_LIMITED": 429,
        "TIMEOUT": 504,
        "NETWORK_ERROR": 502,
        "INVALID_REQUEST": 422,
        "MODEL_NOT_FOUND": 502,
        "PROVIDER_ERROR": 502,
        "UNKNOWN_ERROR": 502,
        "EMPTY_RESPONSE": 502,
        "INVALID_MODEL_OUTPUT": 502,
        "INTERNAL_ERROR": 500,
    }
    return mapping.get(status, 502)


@app.get("/health")
def health():
    llm_status = llm_service.get_provider_status()
    return {
        "service": "marketsense-ai",
        "status": "ok",
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "llm": {
            "provider": llm_status.provider,
            "configured": llm_status.configured,
            "status": llm_status.status,
            "model": llm_status.model,
        },
    }


@app.get("/api/v1/llm/status")
def llm_status():
    """Reports LLM configuration/connectivity readiness without making external API calls."""
    return llm_service.get_provider_status().model_dump()


@app.get("/api/v1/predictions/sessions")
def prediction_sessions():
    """Contrat initial: aucune prédiction n'est exposée sans modèle validé."""
    return {
        "status": "not_configured",
        "message": "Aucun modèle validé n'est encore configuré.",
        "sessions": ["ASIAN", "LONDON", "NEW_YORK"],
        "predictions": [],
    }


@app.post(
    "/api/v1/analyses/fundamental",
    response_model=FundamentalAnalysisResult,
    responses={
        401: {"model": FundamentalAnalysisErrorResponse},
        429: {"model": FundamentalAnalysisErrorResponse},
        502: {"model": FundamentalAnalysisErrorResponse},
        503: {"model": FundamentalAnalysisErrorResponse},
        504: {"model": FundamentalAnalysisErrorResponse},
    },
)
async def analyze_fundamental(
    payload: FundamentalAnalysisRequest,
    _: None = Depends(require_internal_token),
) -> Any:
    try:
        result = await fundamental_analysis_service.analyze(payload)
        return result.model_dump()
    except FundamentalAnalysisServiceError as exc:
        body = FundamentalAnalysisErrorResponse(
            detail=exc.message,
            status=exc.status,
            error_code=exc.error_code,
            provider=llm_service.get_provider_status().provider,
            model=llm_service.get_provider_status().model,
        )
        return JSONResponse(status_code=_error_status_code(exc.status), content=body.model_dump())
    except Exception:
        body = FundamentalAnalysisErrorResponse(
            detail="Unexpected internal error.",
            status="INTERNAL_ERROR",
            error_code="INTERNAL_ERROR",
            provider=llm_service.get_provider_status().provider,
            model=llm_service.get_provider_status().model,
        )
        return JSONResponse(status_code=500, content=body.model_dump())
