from functools import lru_cache

from pydantic import model_validator
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    SERVICE_NAME: str = "website-agent"
    AGENT_KEY: str = ""
    SERVICE_API_KEY: str = ""
    CORS_ORIGINS: str = "http://localhost:3000,http://localhost:3001"
    ENV: str = "development"
    DATABASE_URL: str = "sqlite+aiosqlite:///./website_agent.db"
    USE_IN_MEMORY_REPO: bool = True

    # LLM Settings
    NVIDIA_NIM_API_KEY: str = ""
    NVIDIA_NIM_MODELS: str = ""
    NVIDIA_NIM_MODEL: str = ""
    NVIDIA_NIM_API_BASE: str = "https://integrate.api.nvidia.com/v1"
    AI_STUB: bool = True

    # Vercel Deployment Settings
    VERCEL_TOKEN: str = ""
    VERCEL_TEAM_ID: str | None = None
    VERCEL_SCOPE: str | None = None
    PRIMARY_DOMAIN_SUFFIX: str = "cre8ivedistrict.app"  # e.g., slug.cre8ivedistrict.app
    DEPLOY_STUB: bool = True  # True: return mock Vercel deployment URL
    WEBSITE_PUBLISH_ENABLED: bool = False

    @model_validator(mode="after")
    def validate_production_guards(self) -> "Settings":
        if self.ENV == "production":
            if self.AI_STUB:
                raise ValueError("AI_STUB must be False in production.")
            if self.WEBSITE_PUBLISH_ENABLED:
                if self.DEPLOY_STUB:
                    raise ValueError("DEPLOY_STUB must be False when publishing is enabled.")
                if not self.VERCEL_TOKEN:
                    raise ValueError("VERCEL_TOKEN is required when publishing is enabled.")
            if self.USE_IN_MEMORY_REPO:
                raise ValueError(
                    "USE_IN_MEMORY_REPO must be False in production (PostgreSQL required)."
                )
            if not self.SERVICE_API_KEY:
                raise ValueError("SERVICE_API_KEY is required in production.")
            if not self.DATABASE_URL.startswith(("postgresql://", "postgresql+asyncpg://")):
                raise ValueError("DATABASE_URL must point to PostgreSQL in production.")
            if not self.NVIDIA_NIM_API_KEY:
                raise ValueError("NVIDIA_NIM_API_KEY is required in production.")
            if not self.nvidia_nim_models:
                raise ValueError("NVIDIA_NIM_MODELS must contain at least one model.")
        return self

    @property
    def nvidia_nim_models(self) -> list[str]:
        models = [model.strip() for model in self.NVIDIA_NIM_MODELS.split(",") if model.strip()]
        if models:
            return models
        return [self.NVIDIA_NIM_MODEL.strip()] if self.NVIDIA_NIM_MODEL.strip() else []

    model_config = {
        "env_file": "../../../.env",
        "extra": "ignore",
    }


@lru_cache
def get_settings() -> Settings:
    return Settings()
