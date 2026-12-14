from branding_agent.prompts import load_business_requirements, render_prompt


def test_abija_system_prompt_supports_legacy_context_without_business_discovery():
    rendered = render_prompt(
        "abija_system",
        stage="greeting",
        extracted={"business_name": "Campus Kicks"},
        business_requirements=load_business_requirements(),
    )

    assert "Business discovery reference" in rendered
    assert "Persisted discovery state:\n{}" in rendered
    assert "Business name: Campus Kicks" in rendered


def test_abija_system_prompt_keeps_persisted_business_discovery():
    discovery = {"schema_version": "1.1.0", "fields": []}
    rendered = render_prompt(
        "abija_system",
        stage="concept_discovery",
        extracted={"business_discovery": discovery},
        business_requirements=load_business_requirements(),
    )

    assert '"schema_version": "1.1.0"' in rendered
