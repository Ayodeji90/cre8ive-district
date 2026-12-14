from functools import lru_cache
from pathlib import Path

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def _find_env_file() -> Path:
    """Find the repo-root .env without assuming a fixed directory depth.

    Works for both the source tree and an installed package inside a
    container, where no .env exists and settings come from the environment.
    """
    for parent in Path(__file__).resolve().parents:
        candidate = parent / ".env"
        if candidate.exists():
            return candidate
    return Path.cwd() / ".env"


ENV_FILE = _find_env_file()


class Settings(BaseSettings):
    ANTHROPIC_API_KEY: str = ""
    ANTHROPIC_MODEL: str = "claude-sonnet-5-5"
    OPENAI_API_KEY: str = ""
    OPENAI_MODEL: str = "gpt-4o"
    GROQ_API_KEY: str = ""
    GROQ_MODEL: str = ""
    NVIDIA_NIM_API_KEY: str = ""
    NVIDIA_NIM_MODEL: str = ""
    NVIDIA_NIM_MODELS: str = ""
    NVIDIA_NIM_API_BASE: str = "https://integrate.api.nvidia.com/v1"
    OPENROUTER_API_KEY: str = ""
    OPENROUTER_MODEL: str = ""
    OPENROUTER_API_BASE: str = ""
    IDEOGRAM_API_KEY: str = ""
    LLM_PROVIDER: str = ""
    # Founder-approved MVP provider decision (#6 in MVP_BUILD_PROMPT.md):
    # use model-specific NVIDIA NIM routes unless an alternative is explicitly configured.
    LLM_ROUTING_ORDER: str = "nvidia_nim"
    LLM_PROVIDER_TIMEOUT_SECONDS: float = Field(default=20, gt=0, le=120)
    IMAGE_PROVIDER: str = "ideogram"
    AI_STUB: bool = False
    SERVICE_API_KEY: str = ""

    R2_ENDPOINT: str = ""
    R2_ACCESS_KEY: str = ""
    R2_SECRET_KEY: str = ""
    R2_BUCKET: str = "cre8ive-assets"
    R2_PUBLIC_URL: str = ""
    ENV: str = "development"

    @model_validator(mode="after")
    def validate_production_guards(self) -> "Settings":
        if self.ENV == "production":
            if self.AI_STUB:
                raise ValueError("AI_STUB must be False in production.")
            if not self.SERVICE_API_KEY:
                raise ValueError("SERVICE_API_KEY is required in production.")
            has_llm_key = any(
                [
                    self.OPENROUTER_API_KEY,
                    self.ANTHROPIC_API_KEY,
                    self.OPENAI_API_KEY,
                    self.GROQ_API_KEY,
                    self.NVIDIA_NIM_API_KEY,
                ]
            )
            if not has_llm_key:
                raise ValueError("At least one LLM API key is required in production.")
            if self.IMAGE_PROVIDER.strip().lower() not in {"ideogram", "dalle"}:
                raise ValueError("IMAGE_PROVIDER must be 'ideogram' or 'dalle' in production.")
            if self.IMAGE_PROVIDER.strip().lower() == "ideogram" and not self.IDEOGRAM_API_KEY:
                raise ValueError("IDEOGRAM_API_KEY is required when IMAGE_PROVIDER=ideogram.")
            if self.IMAGE_PROVIDER.strip().lower() == "dalle" and not self.OPENAI_API_KEY:
                raise ValueError("OPENAI_API_KEY is required when IMAGE_PROVIDER=dalle.")
        return self

    model_config = SettingsConfigDict(env_file=ENV_FILE, extra="ignore")


@lru_cache
def get_settings() -> Settings:
    return Settings()
