from __future__ import annotations

from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

FundamentalSentiment = Literal["POSITIVE", "NEGATIVE", "NEUTRAL"]
FundamentalGoldImpact = Literal["BULLISH", "BEARISH", "NEUTRAL"]
FundamentalImpactLevel = Literal["LOW", "MEDIUM", "HIGH"]
KeyFactorDirection = Literal["BULLISH", "BEARISH", "NEUTRAL", "MIXED"]


MAX_DESCRIPTION_CHARS = 10000
MAX_SUMMARY_CHARS = 10000


def normalize_bounded_text(value: Any, max_length: int) -> Optional[str]:
    if value is None:
        return None
    if not isinstance(value, str):
        return value
    stripped = value.strip()
    if not stripped:
        return None
    if len(stripped) <= max_length:
        return stripped
    # Deterministic truncation at schema boundary; preserves prefix and keeps payload valid.
    return stripped[:max_length]


class FundamentalAnalysisRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    article_id: str = Field(..., min_length=1, max_length=128)
    title: str = Field(..., min_length=1, max_length=1000)
    description: Optional[str] = Field(default=None, max_length=MAX_DESCRIPTION_CHARS)
    summary: Optional[str] = Field(default=None, max_length=MAX_SUMMARY_CHARS)
    source_name: Optional[str] = Field(default=None, max_length=255)
    published_at: Optional[str] = Field(default=None, max_length=64)
    category: Optional[str] = Field(default=None, max_length=64)

    @field_validator("article_id", "title", mode="before")
    @classmethod
    def _strip_required(cls, value: Any) -> Any:
        if isinstance(value, str):
            return value.strip()
        return value

    @field_validator("description", mode="before")
    @classmethod
    def _normalize_description(cls, value: Any) -> Any:
        return normalize_bounded_text(value, MAX_DESCRIPTION_CHARS)

    @field_validator("summary", mode="before")
    @classmethod
    def _normalize_summary(cls, value: Any) -> Any:
        return normalize_bounded_text(value, MAX_SUMMARY_CHARS)

    @field_validator("source_name", "published_at", "category", mode="before")
    @classmethod
    def _normalize_optional(cls, value: Any) -> Any:
        if value is None:
            return None
        if isinstance(value, str):
            stripped = value.strip()
            return stripped or None
        return value

    @field_validator("title")
    @classmethod
    def _title_not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("title must not be empty")
        return value


class KeyFactor(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., min_length=1, max_length=120)
    direction: KeyFactorDirection
    explanation: str = Field(..., min_length=1, max_length=1000)

    @field_validator("name", "explanation", mode="before")
    @classmethod
    def _strip_text(cls, value: Any) -> Any:
        if isinstance(value, str):
            return value.strip()
        return value


class FundamentalAnalysisData(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sentiment: FundamentalSentiment
    gold_impact: FundamentalGoldImpact
    impact_level: FundamentalImpactLevel
    confidence: int = Field(..., ge=0, le=100, strict=True)
    confidence_explanation: str = Field(..., min_length=1, max_length=2000)
    economic_explanation: str = Field(..., min_length=1, max_length=4000)
    uncertainty: str = Field(..., min_length=1, max_length=2000)
    key_factors: list[KeyFactor] = Field(default_factory=list, max_length=8)

    @field_validator("confidence_explanation", "economic_explanation", "uncertainty", mode="before")
    @classmethod
    def _strip_text(cls, value: Any) -> Any:
        if isinstance(value, str):
            return value.strip()
        return value


class FundamentalAnalysisResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    article_id: str
    provider: str
    model: str
    prompt_version: str
    latency_ms: Optional[int] = None
    usage: Optional[dict[str, Any]] = None
    analysis: FundamentalAnalysisData


class FundamentalAnalysisErrorResponse(BaseModel):
    detail: str
    status: str
    error_code: Optional[str] = None
    provider: str = "gemini"
    model: Optional[str] = None
