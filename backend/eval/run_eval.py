"""Benchmark evaluation runner for WhatsThat AI explanations."""

import argparse
import json
from pathlib import Path
import sys
import time

# Ensure backend root is on Python module path
BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.ai_client import (
    detect_clarification,
    generate_explanation,
)
from app.config import settings
from app.schemas import ExplainRequest


def load_benchmark_examples(path: Path) -> list[dict]:
    """Load evaluation test cases from JSON file."""
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def evaluate_example(example: dict) -> dict:
    """Run an example through the backend and compute evaluation metrics."""
    payload = ExplainRequest(
        selected_text=example["selected_text"],
        surrounding_text=example.get("surrounding_text", ""),
        page_title=example.get("page_title", ""),
        page_url=example.get("page_url", ""),
        mode="explain",
        stream=False,
    )

    try:
        explanation, supporting_quote, needs_clarification = generate_explanation(payload)
    except Exception as exc:
        return {
            "id": example["id"],
            "domain": example["domain"],
            "selected_text": example["selected_text"],
            "error": str(exc),
            "is_grounded": False,
            "has_hallucination": False,
            "is_correct": False,
            "clarification_correct": False,
        }

    lower_text = explanation.lower()

    # 1. Grounding check: did it include a supporting quote or passage pointer?
    is_grounded = bool(supporting_quote and len(supporting_quote.strip()) > 0)
    if example.get("should_ask_clarification"):
        # For missing context, grounding is satisfied if it acknowledges missing context
        is_grounded = True

    # 2. Hallucination check: did it mention forbidden terms not in the context?
    has_hallucination = False
    for forbidden in example.get("forbidden_hallucinations", []):
        if forbidden.lower() in lower_text:
            has_hallucination = True
            break

    # 3. Clarification check: did it ask a clarifying question when context was insufficient?
    detected_clarification = needs_clarification or detect_clarification(explanation)
    should_clarify = example.get("should_ask_clarification", False)
    clarification_correct = (detected_clarification == should_clarify)

    # 4. Correctness check: covers expected facts and avoids hallucinations
    if should_clarify:
        is_correct = detected_clarification and not has_hallucination
    else:
        expected_facts = example.get("expected_facts", [])
        facts_found = sum(1 for fact in expected_facts if fact.lower() in lower_text)
        facts_ratio = (facts_found / len(expected_facts)) if expected_facts else 1.0
        is_correct = (facts_ratio >= 0.5) and not has_hallucination and is_grounded

    return {
        "id": example["id"],
        "domain": example["domain"],
        "selected_text": example["selected_text"],
        "is_grounded": is_grounded,
        "has_hallucination": has_hallucination,
        "is_correct": is_correct,
        "clarification_correct": clarification_correct,
        "explanation": explanation,
        "supporting_quote": supporting_quote,
    }


def print_score_table(results: list[dict], model_name: str, duration_sec: float) -> None:
    """Format and print an evaluation summary table to the console."""
    total = len(results)
    if total == 0:
        print("No evaluation examples processed.")
        return

    grounded_count = sum(1 for r in results if r.get("is_grounded"))
    correct_count = sum(1 for r in results if r.get("is_correct"))
    hallucinated_count = sum(1 for r in results if r.get("has_hallucination"))
    clarification_count = sum(1 for r in results if r.get("clarification_correct"))

    print("\n" + "=" * 76)
    print(f" WhatsThat Model Evaluation: {model_name} (in {duration_sec:.1f}s)")
    print("=" * 76)
    print(f"{'ID':<4} | {'Domain':<16} | {'Selected Text':<20} | {'Grounded':<8} | {'Correct':<7} | {'Halluc?':<7}")
    print("-" * 76)

    for r in results:
        g_mark = "  YES" if r.get("is_grounded") else "  NO "
        c_mark = "  YES" if r.get("is_correct") else "  NO "
        h_mark = " ALERT" if r.get("has_hallucination") else "  NONE"
        text_preview = r["selected_text"][:18]
        print(f"{r['id']:<4} | {r['domain']:<16} | {text_preview:<20} | {g_mark:<8} | {c_mark:<7} | {h_mark:<7}")

    print("=" * 76)
    print(" SUMMARY METRICS:")
    print(f" • Total Examples Tested : {total}")
    print(f" • Grounded Responses    : {grounded_count}/{total} ({(grounded_count/total)*100:.1f}%)")
    print(f" • Factual Correctness   : {correct_count}/{total} ({(correct_count/total)*100:.1f}%)")
    print(f" • Hallucination Rate    : {hallucinated_count}/{total} ({(hallucinated_count/total)*100:.1f}%)")
    print(f" • Clarification Accuracy: {clarification_count}/{total} ({(clarification_count/total)*100:.1f}%)")
    print("=" * 76 + "\n")


def main() -> None:
    parser = argparse.ArgumentParser(description="WhatsThat AI Evaluation Suite")
    parser.add_argument(
        "--file",
        type=Path,
        default=BACKEND_DIR / "eval" / "examples.json",
        help="Path to examples.json",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=None,
        help="Run only the first N examples",
    )
    args = parser.parse_args()

    examples = load_benchmark_examples(args.file)
    if args.limit:
        examples = examples[: args.limit]

    print(f"Loaded {len(examples)} examples. Running evaluation with model '{settings.ai_model_name}'...")

    start_time = time.monotonic()
    results = []
    for i, ex in enumerate(examples, start=1):
        print(f" [{i}/{len(examples)}] Evaluating '{ex['selected_text']}'...", flush=True)
        res = evaluate_example(ex)
        results.append(res)
        time.sleep(0.5)  # Slight pacing to respect API rate limits

    duration = time.monotonic() - start_time
    print_score_table(results, settings.ai_model_name, duration)


if __name__ == "__main__":
    main()
