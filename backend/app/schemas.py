"""Pydantic request and response models for the WhatsThat API."""

from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.config import settings


class ChatTurn(BaseModel):
    """One turn in the WhatsThat conversation history."""

    role: Literal["user", "assistant"]
    content: str = Field(..., min_length=1, max_length=4000)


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
    history: list[ChatTurn] = Field(default_factory=list, max_length=20)
    stream: bool = True

    @field_validator("selected_text")
    @classmethod
    def validate_selected_text(cls, value: str) -> str:
        """Trim whitespace and enforce the 1,500-character limit with friendly errors."""
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Please highlight a word or phrase before asking WhatsThat.")
        if len(cleaned) > settings.max_input_chars:
            raise ValueError(
                f"Selected text is too long ({len(cleaned)} characters). "
                f"The maximum is {settings.max_input_chars} characters."
            )
        return cleaned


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


class FeedbackRequest(BaseModel):
    """Payload for submitting user thumbs up/down rating on an explanation."""

    rating: Literal["up", "down"]
    selected_text: str = Field(default="", max_length=1500)
    explanation: str = Field(default="", max_length=4000)
    page_url: str = Field(default="", max_length=2000)
    mode: str = Field(default="explain", max_length=50)


class FeedbackResponse(BaseModel):
    """Confirmation response for received feedback."""

    status: str = "ok"
    message: str = "Thank you for your feedback!"
