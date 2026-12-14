import sys
from types import SimpleNamespace

import pytest

from run_engine.config import Settings
from run_engine.providers.llm import LiteLLMPlanner, StubPlanner, create_planner_llm


class ModelNotFoundError(Exception):
    status_code = 404


@pytest.mark.asyncio
async def test_planner_falls_back_to_next_configured_nvidia_model(monkeypatch):
    calls = []
    outcomes = [ModelNotFoundError("unavailable"), "planned tasks"]

    async def acompletion(**kwargs):
        calls.append(kwargs)
        outcome = outcomes.pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=outcome))])

    monkeypatch.setitem(sys.modules, "litellm", SimpleNamespace(acompletion=acompletion))
    settings = Settings(
        _env_file=None,
        AI_STUB=False,
        NVIDIA_NIM_API_KEY="nim-key",
        NVIDIA_NIM_MODELS="org/model-a,org/model-b",
    )

    result = await LiteLLMPlanner(settings).complete([{"role": "user", "content": "plan"}])

    assert result == "planned tasks"
    assert [call["model"] for call in calls] == [
        "nvidia_nim/org/model-a",
        "nvidia_nim/org/model-b",
    ]
    assert all(call["api_key"] == "nim-key" for call in calls)
    assert all(call["api_base"] == settings.NVIDIA_NIM_API_BASE for call in calls)


def test_planner_uses_stub_when_local_ai_stub_mode_is_enabled():
    settings = Settings(_env_file=None, AI_STUB=True)

    assert isinstance(create_planner_llm(settings), StubPlanner)


def test_planner_requires_a_model_when_nvidia_key_is_configured(monkeypatch):
    # Settings reads process environment even when dotenv loading is disabled.
    # Keep this case deterministic if a developer has NVIDIA_NIM_MODELS set.
    monkeypatch.delenv("NVIDIA_NIM_MODELS", raising=False)
    settings = Settings(_env_file=None, AI_STUB=False, NVIDIA_NIM_API_KEY="nim-key")

    with pytest.raises(RuntimeError, match="NVIDIA_NIM_MODELS"):
        create_planner_llm(settings)
