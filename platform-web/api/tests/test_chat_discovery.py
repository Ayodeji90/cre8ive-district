from app.services.chat import _merge_business_discovery


def _field(field_id: str, value: str) -> dict:
    return {
        "field_id": field_id,
        "value": value,
        "status": "confirmed",
        "provenance": "founder",
        "evidence": f"I said {value}",
        "rationale": None,
    }


def test_ready_discovery_discards_optional_follow_up_question():
    fields = [
        _field("core_offering", "Affordable footwear"),
        _field("target_customer", "Campus students"),
        _field("customer_problem", "Affordable same-day footwear"),
        _field("market_or_geography", "All campuses in Lagos"),
        _field("delivery_model", "Online and in person"),
        _field("revenue_model", "Sell each pair"),
    ]

    discovery = _merge_business_discovery(
        None,
        {
            "fields": fields,
            "next_question": {
                "field_id": "differentiation",
                "question": "What makes you unique?",
            },
        },
    )

    assert discovery is not None
    assert discovery["research_ready"] is True
    assert discovery["missing_required_fields"] == []
    assert discovery["next_question"] is None


def test_unanswered_extraction_does_not_erase_a_confirmed_answer():
    previous = {
        "fields": [_field("target_customer", "Campus students")],
    }

    discovery = _merge_business_discovery(
        previous,
        {
            "fields": [
                {
                    "field_id": "target_customer",
                    "value": None,
                    "status": "unknown",
                    "provenance": "unknown",
                    "evidence": None,
                    "rationale": None,
                }
            ],
            "next_question": {
                "field_id": "target_customer",
                "question": "Who will you serve?",
            },
        },
    )

    assert discovery is not None
    assert discovery["fields"][0]["value"] == "Campus students"
    assert discovery["fields"][0]["status"] == "confirmed"
    assert "target_customer" not in discovery["missing_required_fields"]
