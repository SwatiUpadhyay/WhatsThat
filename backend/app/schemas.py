"""Pydantic request and response models for the WhatsThat API."""

import re
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.config import settings

AllowedLanguage = Literal[
    "English",
    "Spanish",
    "French",
    "German",
    "Hindi",
    "Japanese",
    "Chinese (Simplified)",
    "Portuguese",
    "Arabic",
]

_CONTROL_CHAR_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def _strip_control_chars(value: str) -> str:
    """Remove invisible control bytes (preserving tabs and newlines)."""
    return _CONTROL_CHAR_RE.sub("", value)


class ChatTurn(BaseModel):
    """One turn in the WhatsThat conversation history."""

    role: Literal["user", "assistant"]
    content: str = Field(..., min_length=1, max_length=3000)

    @field_validator("content")
    @classmethod
    def sanitize_content(cls, value: str) -> str:
        """Strip control bytes and ensure turn content is non-empty."""
        cleaned = _strip_control_chars(value).strip()
        if not cleaned:
            raise ValueError("Conversation turn cannot be empty.")
        return cleaned


class ExplainRequest(BaseModel):
    """Validated payload sent from the WhatsThat extension to /explain."""

    selected_text: str = Field(..., description="The highlighted word or phrase (1 to 1,500 chars).")
    surrounding_text: str = Field(
        default="",
        max_length=settings.max_context_chars,
        description="About one paragraph of nearby text from the page.",
    )
    page_title: str = Field(default="", max_length=300)
    page_url: str = Field(default="", max_length=2000)
    mode: Literal["explain", "simplify", "followup", "summarize"] = "explain"
    depth: Literal["beginner", "professional"] = "beginner"
    target_language: AllowedLanguage = "English"
    niche_mode: Literal["general", "finance_regulatory"] = "general"
    history: list[ChatTurn] = Field(default_factory=list, max_length=12)
    stream: bool = True

    @field_validator("selected_text")
    @classmethod
    def validate_selected_text(cls, value: str) -> str:
        """Trim whitespace, strip control bytes, and enforce the 1,500-character limit."""
        cleaned = _strip_control_chars(value).strip()
        if not cleaned:
            raise ValueError("Please highlight a word or phrase before asking WhatsThat.")
        if len(cleaned) > settings.max_input_chars:
            raise ValueError(
                f"Selected text is too long ({len(cleaned)} characters). "
                f"The maximum is {settings.max_input_chars} characters."
            )
        return cleaned

    @field_validator("surrounding_text", "page_title", "page_url")
    @classmethod
    def sanitize_optional_strings(cls, value: str) -> str:
        """Strip control bytes from optional page metadata fields."""
        return _strip_control_chars(value)


class ExplainResponse(BaseModel):
    """Structured explanation response from WhatsThat."""

    app: str = settings.app_name
    status: str
    explanation: str
    supporting_quote: str | None = None
    needs_clarification: bool = False
    model: str
    cached: bool = False


class HealthResponse(BaseModel):
    """Health check response confirming backend status without exposing secrets."""

    status: str
    app: str
    version: str
    model: str
    api_key_configured: bool
    access_code_required: bool = False


class FeedbackRequest(BaseModel):
    """Payload for submitting user thumbs up/down rating on an explanation."""

    rating: Literal["up", "down"]
    selected_text: str = Field(default="", max_length=1500)
    explanation: str = Field(default="", max_length=4000)
    page_url: str = Field(default="", max_length=2000)
    mode: str = Field(default="explain", max_length=50)

    @field_validator("selected_text", "explanation", "page_url", "mode")
    @classmethod
    def sanitize_feedback_fields(cls, value: str) -> str:
        """Strip control characters from feedback strings."""
        return _strip_control_chars(value)


class FeedbackResponse(BaseModel):
    """Confirmation response for received feedback."""

    status: str = "ok"
    message: str = "Thank you for your feedback!"
