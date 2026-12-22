"""Central configuration for the WhatsThat backend."""

from dataclasses import dataclass
import os
from pathlib import Path

from dotenv import load_dotenv

# Load backend/.env if present (never committed to Git).
BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


@dataclass(frozen=True)
class Settings:
    """Application settings loaded from environment variables with safe defaults."""

    app_name: str = "WhatsThat"
    app_version: str = "0.3.0"

    # Single place for AI model name and API URL so free-tier updates are one-line changes.
    ai_model_name: str = os.getenv("AI_MODEL_NAME", "gemini-3.8-flash")
    ai_api_url: str = os.getenv("AI_API_URL", "https://generativelanguage.googleapis.com")
    gemini_api_key: str = os.getenv("GEMINI_API_KEY", "")

    # Optional access passcode to protect a deployed backend from unauthorized public use.
    access_code: str = os.getenv("ACCESS_CODE", "")

    # Input limits to protect the free quota and user privacy.
    max_input_chars: int = 1500
    max_context_chars: int = 4000

    # Per-IP rate limits and global UTC daily cap for the shared free-tier key.
    # Note: In-memory limits reset on serverless cold starts and are per instance.
    rate_limit_requests: int = int(os.getenv("RATE_LIMIT_REQUESTS", "15"))
    rate_limit_window_seconds: int = int(os.getenv("RATE_LIMIT_WINDOW_SECONDS", "60"))
    daily_request_cap: int = int(os.getenv("DAILY_REQUEST_CAP", "500"))


settings = Settings()
