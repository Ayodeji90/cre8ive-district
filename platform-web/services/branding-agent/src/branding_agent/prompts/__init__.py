from pathlib import Path
import json

from jinja2 import Environment, FileSystemLoader

_env = Environment(
    loader=FileSystemLoader(Path(__file__).parent),
    trim_blocks=True,
    lstrip_blocks=True,
)

_BUSINESS_REQUIREMENTS_PATH = Path(__file__).with_name("business_requirements.v1.json")


def load_business_requirements() -> dict[str, object]:
    """Load the versioned discovery reference used by Abija's prompts."""
    return json.loads(_BUSINESS_REQUIREMENTS_PATH.read_text(encoding="utf-8"))


def render_prompt(template_name: str, **variables: object) -> str:
    template = _env.get_template(f"{template_name}.j2")
    return template.render(**variables)
