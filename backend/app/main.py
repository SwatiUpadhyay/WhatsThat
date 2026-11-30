"""FastAPI entrypoint for the WhatsThat backend."""

import logging
from fastapi import FastAPI, HTTPException, Request, Response, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse

from app.ai_client import (
    format_friendly_ai_error,
    generate_explanation,
    stream_explanation,
)
from app.config import settings
from app.rate_limit import InMemoryRateLimiter, enforce_rate_limit
from app.schemas import (
    ExplainRequest,
    ExplainResponse,
    FeedbackRequest,
    FeedbackResponse,
    HealthResponse,
)

logger = logging.getLogger("whatsthat.api")

app = FastAPI(
    title=f"{settings.app_name} API",
    version=settings.app_version,
    description="Backend API for the WhatsThat browser extension.",
)

# In-memory storage for thumbs up/down user feedback
feedback_records: list[dict] = []

# Only the extension service worker should call this backend, plus local testing tools.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type"],
)

rate_limiter = InMemoryRateLimiter(
    max_requests=settings.rate_limit_requests,
    window_seconds=settings.rate_limit_window_seconds,
)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    """Return a friendly, plain-English error message when input validation fails."""
    errors = exc.errors()
    first_msg = errors[0].get("msg", "Invalid request input.") if errors else "Invalid request input."
    # Strip Pydantic's default 'Value error, ' prefix when present.
    friendly_msg = first_msg.replace("Value error, ", "")
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        content={"detail": friendly_msg},
    )


@app.get("/health", response_model=HealthResponse)
async def health_check() -> HealthResponse:
    """Confirm the server is healthy and report whether GEMINI_API_KEY is configured."""
    return HealthResponse(
        status="ok",
        app=settings.app_name,
        version=settings.app_version,
        model=settings.ai_model_name,
        api_key_configured=bool(settings.gemini_api_key.strip()),
    )


@app.post(
    "/explain",
    response_model=None,
    responses={200: {"model": ExplainResponse}},
)
async def explain_text(payload: ExplainRequest, request: Request) -> Response | ExplainResponse:
    """Validate input, enforce per-IP rate limits, and stream or return an AI explanation."""
    enforce_rate_limit(request, rate_limiter)

    if payload.stream:
        return StreamingResponse(
            stream_explanation(payload),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "X-Accel-Buffering": "no",
            },
        )

    try:
        explanation, supporting_quote, needs_clarification = generate_explanation(payload)
    except Exception as exc:  # noqa: BLE001 - map cleanly to HTTP status
        friendly_message = format_friendly_ai_error(exc)
        status_code = (
            status.HTTP_429_TOO_MANY_REQUESTS
            if "quota" in friendly_message.lower()
            else status.HTTP_503_SERVICE_UNAVAILABLE
        )
        raise HTTPException(status_code=status_code, detail=friendly_message) from exc

    return ExplainResponse(
        status="ok",
        explanation=explanation,
        supporting_quote=supporting_quote,
        needs_clarification=needs_clarification,
        model=settings.ai_model_name,
        cached=False,
    )


@app.post("/feedback", response_model=FeedbackResponse)
async def submit_feedback(payload: FeedbackRequest) -> FeedbackResponse:
    """Record user thumbs up/down feedback on an explanation."""
    record = payload.model_dump()
    feedback_records.append(record)

    # Clearly print the feedback to the backend terminal
    rating_icon = "👍 Thumbs UP" if payload.rating == "up" else "👎 Thumbs DOWN"
    preview = (payload.selected_text or payload.explanation or "").replace("\n", " ")[:60]
    print(
        f"[WhatsThat Feedback] {rating_icon} | Mode: {payload.mode} | Text: \"{preview}\" | URL: {payload.page_url}",
        flush=True,
    )

    return FeedbackResponse(
        status="ok",
        message="Thank you for your feedback!",
    )
