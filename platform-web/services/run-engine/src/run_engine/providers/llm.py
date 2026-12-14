from __future__ import annotations

import json
import logging
from typing import Protocol

from run_engine.config import Settings
from run_engine.domain.run import TaskType

logger = logging.getLogger(__name__)


class PlannerLLM(Protocol):
    async def complete(self, messages: list[dict]) -> str: ...


class StubPlanner:
    """Deterministic stub planner for tests or offline local environments."""

    def __init__(self) -> None:
        self.call_count = 0

    async def complete(self, messages: list[dict]) -> str:
        self.call_count += 1
        user_msg = messages[-1]["content"] if messages else ""

        # If brief request
        if "executive brief" in user_msg.lower():
            return (
                "Hello! Here is your latest executive brief from Abija.\n\n"
                "We made solid progress on your business foundations today. "
                "The core tasks scheduled were evaluated, and our key channels are moving forward smoothly.\n\n"
                "Next up, we will sharpen your outreach and website presentation to attract more buyers.\n\n"
                "— Abija, Cre8ive District"
            )

        # Task planning response
        tasks = [
            {
                "task_type": TaskType.BRAND_IMPROVEMENT.value,
                "title": "Sharpen Brand Positioning & Voice",
                "description": "Refine the brand tone of voice and core messaging for target customers.",
                "reasoning": "A sharp positioning makes every subsequent post, page, and email perform better.",
                "priority": 1,
                "channel": None,
                "input_data": {"focus": "value_proposition"},
            },
            {
                "task_type": TaskType.WEBSITE_IMPROVEMENT.value,
                "title": "Optimize Homepage Conversion Headline",
                "description": "Update hero headline and call-to-action copy for higher engagement.",
                "reasoning": "Clear, benefit-driven headlines directly boost conversion rates.",
                "priority": 2,
                "channel": "website",
                "input_data": {"section": "hero", "cta": "Get Started"},
            },
            {
                "task_type": TaskType.SOCIAL_POST.value,
                "title": "Create Instagram Announcement Post",
                "description": "Draft an engaging launch post with visual creative direction.",
                "reasoning": "Establishes immediate social proof and visibility for followers.",
                "priority": 3,
                "channel": "social_instagram",
                "input_data": {"platform": "instagram", "format": "carousel"},
            },
        ]
        return json.dumps(tasks)


class LiteLLMPlanner:
    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    async def complete(self, messages: list[dict]) -> str:
        import litellm

        last_error: Exception | None = None
        for model in self._settings.nvidia_nim_models:
            try:
                response = await litellm.acompletion(
                    model=f"nvidia_nim/{model}",
                    messages=messages,
                    temperature=self._settings.PLANNER_TEMPERATURE,
                    max_tokens=self._settings.PLANNER_MAX_TOKENS,
                    api_key=self._settings.NVIDIA_NIM_API_KEY,
                    api_base=self._settings.NVIDIA_NIM_API_BASE,
                    timeout=self._settings.NVIDIA_NIM_TIMEOUT_SECONDS,
                )
                return response.choices[0].message.content or ""
            except Exception as exc:
                if not _is_retryable_model_failure(exc):
                    raise
                last_error = exc
                logger.warning(
                    "nvidia_nim_planner_model_unavailable",
                    extra={"model": model, "error_type": type(exc).__name__},
                )

        if last_error is None:
            raise RuntimeError("No NVIDIA NIM planner models are configured.")
        raise RuntimeError("All configured NVIDIA NIM planner models failed.") from last_error


def create_planner_llm(settings: Settings) -> PlannerLLM:
    if settings.AI_STUB or not settings.NVIDIA_NIM_API_KEY:
        return StubPlanner()
    if not settings.nvidia_nim_models:
        raise RuntimeError("NVIDIA_NIM_MODELS must contain at least one model.")
    return LiteLLMPlanner(settings)


def _is_retryable_model_failure(exc: Exception) -> bool:
    status_code = getattr(exc, "status_code", None)
    if status_code in {404, 408, 429} or (isinstance(status_code, int) and status_code >= 500):
        return True

    import httpx
    from litellm.exceptions import (
        APIConnectionError,
        InternalServerError,
        NotFoundError,
        RateLimitError,
        ServiceUnavailableError,
        Timeout,
    )

    return isinstance(
        exc,
        (
            APIConnectionError,
            InternalServerError,
            NotFoundError,
            RateLimitError,
            ServiceUnavailableError,
            Timeout,
            httpx.TransportError,
        ),
    )
