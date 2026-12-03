"""FastAPI entrypoint for the WhatsThat backend."""

from collections import deque
import hmac
import logging
from pathlib import Path
import re
import sys

# Ensure backend/ is on sys.path so imports work when deployed from repo root (e.g. Vercel).
_BACKEND_DIR = str(Path(__file__).resolve().parent.parent)
if _BACKEND_DIR not in sys.path:
    sys.path.insert(0, _BACKEND_DIR)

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

# Bounded in-memory storage for thumbs up/down user feedback (prevents memory growth).
feedback_records: deque[dict] = deque(maxlen=200)

# Only the extension service worker should call this backend, plus local testing tools.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "X-WhatsThat-Code"],
)

rate_limiter = InMemoryRateLimiter(
    max_requests=settings.rate_limit_requests,
    window_seconds=settings.rate_limit_window_seconds,
)


def verify_access_code(request: Request) -> None:
    """Require a matching X-WhatsThat-Code header when ACCESS_CODE is configured."""
    expected = settings.access_code.strip()
    if not expected:
        return
    provided = request.headers.get("x-whatsthat-code", "").strip()
    if not provided or not hmac.compare_digest(provided, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=(
                "Access code is missing or incorrect. "
                "Open WhatsThat Side Panel -> Preferences and enter your access code."
            ),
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
        status_code=422,
        content={"detail": friendly_msg},
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    """Catch unexpected server errors safely without leaking stack traces."""
    logger.exception("Unhandled backend error on %s", request.url.path)
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={"detail": "An unexpected server error occurred. Please try again shortly."},
    )


@app.get("/")
async def root() -> dict[str, str]:
    """Friendly root endpoint confirming the API is online."""
    return {
        "app": settings.app_name,
        "status": "ok",
        "health": "/health",
    }


@app.get("/health", response_model=HealthResponse)
async def health_check() -> HealthResponse:
    """Confirm the server is healthy and report whether GEMINI_API_KEY is configured."""
    return HealthResponse(
        status="ok",
        app=settings.app_name,
        version=settings.app_version,
        model=settings.ai_model_name,
        api_key_configured=bool(settings.gemini_api_key.strip()),
        access_code_required=bool(settings.access_code.strip()),
    )


@app.post(
    "/explain",
    response_model=None,
    responses={200: {"model": ExplainResponse}},
)
async def explain_text(payload: ExplainRequest, request: Request) -> Response | ExplainResponse:
    """Validate access code, enforce per-IP rate limits, and stream or return an AI explanation."""
    verify_access_code(request)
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


def _sanitize_log_text(value: str, limit: int = 60) -> str:
    """Strip newlines and control characters to prevent terminal log injection."""
    return re.sub(r"[\r\n\x00-\x1f\x7f]", " ", value)[:limit]


@app.post("/feedback", response_model=FeedbackResponse)
async def submit_feedback(payload: FeedbackRequest, request: Request) -> FeedbackResponse:
    """Record user thumbs up/down feedback on an explanation (access-checked & rate-limited)."""
    verify_access_code(request)
    enforce_rate_limit(request, rate_limiter)

    record = payload.model_dump()
    feedback_records.append(record)

    rating_icon = "👍 Thumbs UP" if payload.rating == "up" else "👎 Thumbs DOWN"
    preview = _sanitize_log_text(payload.selected_text or payload.explanation or "")
    safe_mode = _sanitize_log_text(payload.mode, limit=25)
    safe_url = _sanitize_log_text(payload.page_url, limit=120)
    print(
        f'[WhatsThat Feedback] {rating_icon} | Mode: {safe_mode} | Text: "{preview}" | URL: {safe_url}',
        flush=True,
    )

    return FeedbackResponse(
        status="ok",
        message="Thank you for your feedback!",
    )
