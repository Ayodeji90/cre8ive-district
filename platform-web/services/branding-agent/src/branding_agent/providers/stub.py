"""Deterministic AI stand-in for local development and tests.

This is infrastructure glue, not product intelligence: it exists so the API can
be exercised end-to-end before the AI engineer's providers are wired in. Real
generation lives behind the same `AIService` interface.
"""

import re
from collections.abc import AsyncIterator

from branding_agent.domain.ai_models import (
    BrandCopy,
    BrandStrategy,
    ColorPalette,
    FontPair,
    FontSpec,
    PaletteResult,
    ValidationResult,
)
from branding_agent.domain.brief import BriefExtraction
from branding_agent.domain.concept import BusinessConceptDraft
from branding_agent.logging import get_logger

log = get_logger(__name__)

GREETING = (
    "Hey! I'm Abija, your brand partner at Cre8ive District. "
    "What business or idea are you working on?"
)

_CITY_PATTERN = re.compile(
    r"\b(?:in|around|near|serving)\s+(Lagos|Abuja|Kano|Ibadan|Port Harcourt|Enugu|Benin City|Ilorin|Jos|Owerri|Accra|Nairobi|Kampala|Dakar|Abidjan)\b",
    re.IGNORECASE,
)
_GENERIC_START_PATTERN = re.compile(
    r"^(?:yes[, ]*)?(?:please\s+)?(?:create|build|make|start)\s+(?:my|the)\s+(?:brand|website|business)(?:\s+and\s+(?:my\s+)?(?:brand|website))?(?:\s+now)?[.! ]*$",
    re.IGNORECASE,
)


def _conversation_facts(message_history: list[dict]) -> dict[str, str | None]:
    user_messages = [
        str(message.get("content") or "").strip()
        for message in message_history
        if message.get("role") in ("user", "customer") and str(message.get("content") or "").strip()
    ]
    joined = " ".join(user_messages)
    city_match = _CITY_PATTERN.search(joined)
    location = city_match.group(1) if city_match else None
    if location is None:
        for index, message in enumerate(message_history):
            if message.get("role") != "assistant" or index + 1 >= len(message_history):
                continue
            question = str(message.get("content") or "").casefold()
            if "city" not in question and "where will the business operate" not in question:
                continue
            answer = message_history[index + 1]
            if answer.get("role") not in ("user", "customer"):
                continue
            candidate = str(answer.get("content") or "").strip()
            if candidate and not re.search(
                r"\b(i just told you|already told you|i don't know)\b", candidate, re.IGNORECASE
            ):
                location = candidate[:120]
                break

    operating_environment = None
    if re.search(r"\b(campus|campuses|university|universities|college)\b", joined, re.IGNORECASE):
        operating_environment = "university campus environment"
    elif re.search(r"\bonline\b", joined, re.IGNORECASE):
        operating_environment = "online"

    audience = None
    for index, message in enumerate(message_history):
        if message.get("role") != "assistant" or index + 1 >= len(message_history):
            continue
        question = str(message.get("content") or "").casefold()
        if not any(
            term in question
            for term in ("ideal customer", "who do you want", "who will this business serve")
        ):
            continue
        answer = message_history[index + 1]
        if answer.get("role") not in ("user", "customer"):
            continue
        text = str(answer.get("content") or "").strip()
        # Keep the audience clause when the founder answers audience and setting together.
        text = re.split(
            r"\b(?:and\s+)?(?:i['’]?m|i am|we['’]?re|we are)\s+(?:operating|based|located)\b|\boperating\s+in\b",
            text,
            maxsplit=1,
            flags=re.IGNORECASE,
        )[0].strip(" ,.;")
        if text and not re.search(
            r"\b(i just told you|already told you|where i operate)\b", text, re.IGNORECASE
        ):
            audience = text[:500]
            break

    if audience is None:
        explicit_audience = re.search(
            r"\b(?:for|serving|serve|serves)\s+([^.;!?]{3,120})",
            joined,
            re.IGNORECASE,
        )
        if explicit_audience:
            audience = explicit_audience.group(1).strip(" ,.;")[:500]
        elif re.search(r"\b(campus|university|college)\s+students\b", joined, re.IGNORECASE):
            audience = "university and campus students"

    description = next(
        (
            text
            for text in user_messages
            if not _GENERIC_START_PATTERN.fullmatch(text)
            and not re.search(
                r"\b(ideal customer|campus students|university students|college students|i just told you)\b",
                text,
                re.IGNORECASE,
            )
        ),
        None,
    )
    return {
        "description": description,
        "target_audience": audience,
        "location": location,
        "operating_environment": operating_environment,
    }


class StubAIService:
    async def synthesize_business_concept(
        self,
        idea: str,
        location: str,
        sources: list[dict],
        feedback: str | None = None,
        business_context: dict | None = None,
    ) -> BusinessConceptDraft:
        context = business_context or {}
        return BusinessConceptDraft(
            title="Local business concept",
            one_line_summary=idea,
            customer_problem=str(
                context.get("customer_problem") or f"Customer need hypothesis to validate: {idea}"
            ),
            target_customer=str(
                context.get("target_customer")
                or "To be confirmed through founder input and local interviews."
            ),
            location=location,
            proposed_offer=idea,
            value_proposition=str(
                context.get("value_proposition")
                or "A provisional value proposition to validate with target customers."
            ),
            delivery_model=str(
                context.get("delivery_model")
                or "Choose and test a practical way to reach and serve the first customers."
            ),
            revenue_model_hypothesis="Test pricing with prospective customers and compare verified local alternatives.",
            pricing_hypothesis=str(
                context.get("pricing_hypothesis")
                or "Pricing is unvalidated; compare local alternatives and test willingness to pay."
            ),
            operating_requirements=[
                str(item) for item in (context.get("operating_requirements") or [])[:20]
            ],
            customer_acquisition_strategy=[str(context.get("customer_acquisition"))]
            if context.get("customer_acquisition")
            else ["Interview prospective customers and run a small pilot."],
            competitors_and_alternatives=[
                {
                    "name": item.get("title", "Local alternative"),
                    "url": item.get("url"),
                    "evidence": item.get("snippet", ""),
                }
                for item in sources[:6]
            ],
            demand_signals=[
                {"summary": item.get("snippet", ""), "source_url": item.get("url")}
                for item in sources[:6]
            ],
            differentiation_hypotheses=[
                "Validate a focused local customer segment before scaling the offer."
            ],
            risks_and_unknowns=[
                "Search results may miss offline providers and do not measure willingness to pay."
            ],
            validation_plan=[
                "Interview 5–10 target customers.",
                "Compare prices and offers with cited alternatives.",
                "Run a small pilot and track paid conversions.",
            ],
            assumptions=[
                {
                    "statement": str(item),
                    "reason": "Treat this as provisional until the founder or direct customer evidence confirms it.",
                }
                for item in (context.get("business_assumptions") or [])[:11]
            ]
            + [
                {
                    "statement": "Pricing and willingness to pay remain hypotheses.",
                    "reason": "They need direct local validation.",
                }
            ],
            sources=[str(item.get("url")) for item in sources if item.get("url")][:12],
        )

    async def extract_brand_brief(
        self,
        raw_brief: str | None,
        structured_brief: dict | None,
        conversation_history: list[dict],
    ) -> BriefExtraction:
        return BriefExtraction.empty()

    async def respond(
        self, conversation_context: dict, message_history: list[dict], new_message: str
    ) -> AsyncIterator[str]:
        if not new_message:
            yield GREETING
            return
        stage = conversation_context.get("conversation_stage", "greeting")
        facts = _conversation_facts([*message_history, {"role": "user", "content": new_message}])
        audience = conversation_context.get("target_audience") or facts.get("target_audience")
        location = conversation_context.get("location") or facts.get("location")
        setting = conversation_context.get("operating_environment") or facts.get(
            "operating_environment"
        )
        if stage in ("concept_discovery", "business_description", "target_audience", "greeting"):
            if not audience:
                yield "What kind of customer do you want this business to serve?"
            elif not location:
                if setting:
                    yield (
                        f"Thanks, I’ve got the audience as {audience} and the setting as {setting}. "
                        "Which city and country are the campuses in? I need that to research the local market."
                    )
                else:
                    yield (
                        f"Got it—you want to serve {audience}. Which city and country will the business operate in? "
                        "That will let me research the right local market."
                    )
            else:
                yield "Thanks, I have the audience and location. I’m researching the local market now and will bring you a sourced concept to review."
            return
        if stage == "greeting":
            yield f"I love that concept! {new_message[:40]}... has huge potential. Who is your ideal customer for this?"
        elif stage == "researching":
            yield "Thanks, I have the idea, customer, and location. I’m researching local alternatives and demand signals now; then I’ll bring you a concept draft to review."
        elif stage == "concept_review":
            yield "I’ve prepared a concept draft with the research and assumptions separated. Please review it in your workspace and tell me what you’d like to change."
        elif stage == "concept_approved":
            yield "Great, the business concept is approved. I’m handing it to the Branding Agent to develop the brand direction."
        elif stage in ("concept_discovery", "business_description", "target_audience"):
            yield "Got it. Who do you want this business to serve, and where will you operate?"
        else:
            yield (
                "I love where this is going. Tell me a bit more about who your ideal customer is."
            )

    async def extract_context(self, message_history: list[dict]) -> dict:
        facts = _conversation_facts(message_history)
        turns = sum(message.get("role") in ("user", "customer") for message in message_history)
        concept_ready = bool(
            facts["description"] and facts["target_audience"] and facts["location"]
        )
        return {
            **facts,
            "conversation_stage": "researching"
            if concept_ready
            else "concept_discovery"
            if turns
            else "greeting",
            "ready_to_generate": False,
        }

    async def generate_strategy(
        self, description: str, industry: str, preferences: dict
    ) -> BrandStrategy:
        name = preferences.get("business_name") or "Your Brand"
        context = preferences.get("target_audience") or "customers seeking a thoughtful experience"
        market = preferences.get("market_or_geography") or "urban Nigeria"
        return BrandStrategy(
            primary_name=name,
            name_alternatives=[f"{name} Co.", f"{name} Collective"],
            positioning=(
                f"A {industry or 'modern'} brand that turns {description[:60]} "
                "into a more personal customer experience."
            ),
            tagline="Made for what's next",
            voice_attributes=["warm", "confident", "distinctive"],
            brand_story=(
                f"{name} began with a simple observation: people deserve more than the usual "
                f"way of experiencing {description[:100]}. Built for {context}, it brings "
                f"care and character to every interaction."
            ),
            elevator_pitch=(
                f"{name} brings {description[:100]} to {context} across {market}. "
                "By pairing a distinctive point of view with a human, dependable experience, "
                "the brand gives customers a compelling reason to choose it and return."
            ),
            target_description=(
                f"{context} in {market}, looking for a more personal and dependable option."
            ),
            industry_keywords=[
                industry or "brand",
                "Nigeria",
                "African market",
                "customer experience",
                "local business",
                "brand strategy",
                "modern services",
                "community",
            ],
        )

    async def generate_logos(
        self, strategy: BrandStrategy, industry: str, style_keywords: list[str] | None = None
    ) -> list[str]:
        return [
            f"https://placeholder.cre8ivedistrict.com/logos/{strategy.primary_name}-{i}.png"
            for i in range(1, 4)
        ]

    async def derive_palette(self, strategy: BrandStrategy, industry: str) -> PaletteResult:
        palette = ColorPalette(
            primary="#F36B35",
            secondary="#2D2D2D",
            accent="#F4B942",
            neutral="#2D2D2D",
            background="#F5F5EE",
        )
        return PaletteResult(
            palette=palette,
            contrast_scores={"primary_on_bg": 3.1, "neutral_on_bg": 12.6},
            passes_wcag_aa=True,
        )

    async def select_fonts(self, strategy: BrandStrategy) -> FontPair:
        return FontPair(
            heading=FontSpec(family="Plus Jakarta Sans", weight=800),
            body=FontSpec(family="Plus Jakarta Sans", weight=400),
        )

    async def generate_copy(self, strategy: BrandStrategy) -> BrandCopy:
        return BrandCopy(
            tagline_variants=[strategy.tagline],
            instagram_bio=f"{strategy.primary_name} — {strategy.tagline}",
            linkedin_summary=strategy.positioning,
            whatsapp_status=strategy.tagline,
            elevator_pitch=strategy.elevator_pitch,
            one_liner=strategy.positioning,
            social_hashtags=["#brand", "#nigeria"],
        )

    async def validate_output(
        self,
        strategy: BrandStrategy,
        palette: PaletteResult,
        fonts: FontPair,
        logo_urls: list[str],
        copy: BrandCopy | None = None,
    ) -> ValidationResult:
        failures: list[str] = []
        if len(strategy.tagline.split()) > 10:
            failures.append("Tagline is longer than 10 words")
        if len(logo_urls) < 3:
            failures.append("Expected 3 logo concepts")
        if copy is not None:
            if any(len(tagline.split()) > 8 for tagline in copy.tagline_variants):
                failures.append("Tagline variant exceeds 8 words")
            if len(copy.instagram_bio) > 150:
                failures.append("Instagram bio exceeds 150 characters")
            if len(copy.whatsapp_status) > 139:
                failures.append("WhatsApp status exceeds 139 characters")
        return ValidationResult(passed=not failures, failures=failures)
