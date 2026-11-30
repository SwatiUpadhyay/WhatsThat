"""Gemini AI client, grounded system prompt, and SSE streaming for WhatsThat."""

from collections.abc import Iterator
import json
import logging
import re

from google import genai
from google.genai import errors as genai_errors
from google.genai import types

from app.config import settings
from app.schemas import ExplainRequest

logger = logging.getLogger("whatsthat.ai")

# System prompt enforcing strict grounding, honesty, and source quoting for explanations.
WHATS_THAT_SYSTEM_PROMPT = """You are WhatsThat, a helpful, concise reading assistant.

Your job is to explain the user's selected word, phrase, or question using ONLY the page context provided (the selected text, the nearby paragraph, the page title, and the page URL) plus any prior conversation turns.

Strict rules:
1. Keep explanations short, clear, and easy to read (2 to 4 sentences).
2. Base your explanation strictly on the provided context. NEVER invent facts, dates, numbers, definitions, or claims that are not supported by the context.
3. If the provided page context does not contain enough information to explain the selection accurately, say so honestly in one short sentence and ask the user ONE specific clarifying question.
4. Always end your answer with a separate final line pointing to the supporting passage from the page:
   Source: "<short exact snippet copied from the nearby context>"
   If no nearby context was provided or the context was insufficient, end with:
   Source: "Not enough context on the page."
"""

# Specialized system prompt for high-quality, comprehensive page summaries.
WHATS_THAT_SUMMARIZE_PROMPT = """You are WhatsThat, an expert reading and synthesis assistant.

Your job is to provide a high-quality, insightful summary of the provided web page text.

Strict rules:
1. Provide 3 to 5 well-structured, informative bullet points highlighting the central topic, main concepts/findings, and takeaways.
2. Base your summary strictly on the provided page context. NEVER hallucinate or invent outside facts.
3. Make each bullet point substantive, engaging, and easy to understand for any reader.
4. Always end your summary with a separate final line:
   Source: "Page overview"
"""

MODE_INSTRUCTIONS = {
    "explain": "Explain what the selected text means in this page's context.",
    "simplify": (
        "Explain this again in much simpler, everyday words so a complete beginner "
        "can understand it easily, still staying strictly faithful to the page context."
    ),
    "followup": "Answer the user's follow-up question clearly using the conversation and page context.",
    "summarize": (
        "Provide a clear, high-value summary of this page in 3 to 5 informative bullet points, "
        "highlighting the central topic, main mechanisms/findings, and key takeaways."
    ),
}


def get_genai_client() -> genai.Client:
    """Create a configured Google GenAI client using settings from config.py."""
    api_key = settings.gemini_api_key.strip()
    if not api_key:
        raise RuntimeError(
            "GEMINI_API_KEY is not configured on the backend. "
            "Add your Google AI Studio key to backend/.env."
        )

    http_options = (
        types.HttpOptions(base_url=settings.ai_api_url)
        if settings.ai_api_url.strip()
        else None
    )
    return genai.Client(api_key=api_key, http_options=http_options)


def build_contents(payload: ExplainRequest) -> list[types.Content]:
    """Build Gemini Content turns from recent chat history plus the current request."""
    contents: list[types.Content] = []

    # Include recent turns so follow-ups and Simplify share one conversation.
    for turn in payload.history[-10:]:
        role = "model" if turn.role == "assistant" else "user"
        contents.append(
            types.Content(role=role, parts=[types.Part.from_text(text=turn.content)])
        )

    task_instruction = MODE_INSTRUCTIONS.get(payload.mode, MODE_INSTRUCTIONS["explain"])
    context_block = payload.surrounding_text.strip() or "(No nearby paragraph provided)"
    title_block = payload.page_title.strip() or "(Unknown title)"
    url_block = payload.page_url.strip() or "(Unknown URL)"

    user_prompt = (
        f"Task: {task_instruction}\n"
        f"Page Title: {title_block}\n"
        f"Page URL: {url_block}\n"
        f"Page Context:\n{context_block}\n\n"
        f"Selected Text / User Request:\n{payload.selected_text}"
    )

    contents.append(
        types.Content(role="user", parts=[types.Part.from_text(text=user_prompt)])
    )
    return contents


def extract_supporting_quote(text: str) -> str | None:
    """Pull out the final Source: "..." snippet if present."""
    match = re.search(r'Source:\s*"([^"]+)"\s*$', text.strip(), re.IGNORECASE)
    return match.group(1).strip() if match else None


def detect_clarification(text: str) -> bool:
    """Heuristically detect when the model asked a clarifying question due to missing context."""
    lowered = text.lower()
    markers = (
        "not enough context",
        "doesn't provide enough context",
        "does not provide enough context",
        "don't have enough context",
        "could you clarify",
        "can you share",
    )
    return "?" in text and any(marker in lowered for marker in markers)


def format_friendly_ai_error(exc: Exception) -> str:
    """Convert raw SDK or HTTP errors into a safe, plain-English message."""
    if isinstance(exc, RuntimeError):
        return str(exc)

    if isinstance(exc, genai_errors.APIError):
        status_code = getattr(exc, "code", None)
        message = str(exc)
        print(
            f"[WhatsThat AI Error] model={settings.ai_model_name} "
            f"status={status_code} detail={message}"
        )
        logger.warning(
            "Gemini APIError (model=%s, status=%s): %s",
            settings.ai_model_name,
            status_code,
            message,
        )
        if status_code == 429 or "RESOURCE_EXHAUSTED" in message or "quota" in message.lower():
            return (
                "The AI quota is temporarily busy. "
                "Please wait a moment and try again."
            )
        if status_code == 404 or "NOT_FOUND" in message:
            return (
                f"Model '{settings.ai_model_name}' was not found on the Gemini API. "
                "Update AI_MODEL_NAME in backend/.env."
            )
        if status_code in (401, 403):
            return "The backend AI key was rejected. Please check GEMINI_API_KEY in backend/.env."
        return "The AI service returned an error. Please try again in a moment."

    print(f"[WhatsThat AI Error] {type(exc).__name__}: {exc}")
    return "Something went wrong while generating the explanation. Please try again."


def _sse_event(payload: dict[str, object]) -> str:
    """Format one Server-Sent Event frame."""
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


def stream_explanation(payload: ExplainRequest) -> Iterator[str]:
    """Stream Gemini response chunks as Server-Sent Events."""
    try:
        client = get_genai_client()
        contents = build_contents(payload)
        system_instruction = (
            WHATS_THAT_SUMMARIZE_PROMPT
            if payload.mode == "summarize"
            else WHATS_THAT_SYSTEM_PROMPT
        )
        config = types.GenerateContentConfig(
            system_instruction=system_instruction,
            temperature=0.2,
        )

        full_parts: list[str] = []
        stream = client.models.generate_content_stream(
            model=settings.ai_model_name,
            contents=contents,
            config=config,
        )

        for chunk in stream:
            piece = chunk.text or ""
            if piece:
                full_parts.append(piece)
                yield _sse_event({"type": "chunk", "text": piece})

        full_text = "".join(full_parts).strip()
        if not full_text:
            yield _sse_event(
                {
                    "type": "error",
                    "message": "The AI returned an empty response. Please try again.",
                }
            )
            return

        yield _sse_event(
            {
                "type": "done",
                "model": settings.ai_model_name,
                "supporting_quote": extract_supporting_quote(full_text),
                "needs_clarification": detect_clarification(full_text),
                "cached": False,
            }
        )
    except Exception as exc:  # noqa: BLE001 - return clean SSE error to extension
        yield _sse_event({"type": "error", "message": format_friendly_ai_error(exc)})


def generate_explanation(payload: ExplainRequest) -> tuple[str, str | None, bool]:
    """Run a non-streaming Gemini call and return (text, supporting_quote, needs_clarification)."""
    client = get_genai_client()
    contents = build_contents(payload)
    system_instruction = (
        WHATS_THAT_SUMMARIZE_PROMPT
        if payload.mode == "summarize"
        else WHATS_THAT_SYSTEM_PROMPT
    )
    config = types.GenerateContentConfig(
        system_instruction=system_instruction,
        temperature=0.2,
    )

    response = client.models.generate_content(
        model=settings.ai_model_name,
        contents=contents,
        config=config,
    )
    full_text = (response.text or "").strip()
    if not full_text:
        raise RuntimeError("The AI returned an empty response. Please try again.")

    return full_text, extract_supporting_quote(full_text), detect_clarification(full_text)
