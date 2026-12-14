"""Keep tests independent from the developer's configured provider credentials."""

import os

os.environ["AI_STUB"] = "true"

for _name in (
    "LLM_PROVIDER",
    "ANTHROPIC_API_KEY",
    "OPENAI_API_KEY",
    "GROQ_API_KEY",
    "NVIDIA_NIM_API_KEY",
    "NVIDIA_NIM_MODELS",
    "OPENROUTER_API_KEY",
    "IDEOGRAM_API_KEY",
    "R2_ENDPOINT",
    "R2_ACCESS_KEY",
    "R2_SECRET_KEY",
    "R2_PUBLIC_URL",
):
    # Empty process values override matching entries in the developer's root
    # .env while remaining lower priority than explicit Settings(...) args.
    os.environ[_name] = ""
