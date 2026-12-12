# Branding Agent

Independently deployable service for turning an approved brand brief into a
versioned brand package. The package can include identity strategy, logos,
guidelines, marketing flyers, and social media assets.

The service provides authenticated chat, separate brand-generation operations,
asset rendering, and a v1 brief intake/normalization endpoint. End-to-end brand
package orchestration, marketing collateral formats, and the complete generated
package contract remain to be implemented. The current intake contract supports
structured JSON, unstructured text, and conversation history; uploaded-file
parsing is not included.

## Local development

Run these commands from the repository root:

```bash
cd platform-web/services/branding-agent
python3 -m venv .venv
.venv/bin/python -m pip install -e ".[dev]"
AI_STUB=true SERVICE_API_KEY=local-development-key .venv/bin/python -m uvicorn \
  branding_agent.api.app:app --reload --port 8001
```

In another terminal, run the tests from the repository root:

```bash
cd platform-web/services/branding-agent
.venv/bin/python -m pytest
```

The platform calls `/v1/chat/*` and `/v1/brand/*` using the `X-Agent-Key`
header. Configure model/image provider and R2 settings in this service only.
`POST /v1/intake/analyze` uses the same service authentication and returns a
normalized brief, verified user-provided evidence, marked inferences, or focused
clarification questions. The shared v1 JSON Schemas live in
`../../contracts/schemas/v1/`.

## LLM provider routing

Copy `.env.example` to `.env`, leave `AI_STUB=true` until inference is ready,
then set `NVIDIA_NIM_API_KEY` and one or more `NVIDIA_NIM_MODELS`. List model
IDs in preference order, separated by commas; the next model is tried when a
model is unavailable. `NVIDIA_NIM_MODEL` remains supported for a single-model
configuration. The default `LLM_ROUTING_ORDER=nvidia_nim` prevents requests
from silently falling back to another provider. `NVIDIA_NIM_API_BASE` defaults
to `https://integrate.api.nvidia.com/v1`.

You can deliberately add other providers to `LLM_ROUTING_ORDER`; each must have
both its API key and model configured. Every fallback is a new provider request
and may use that provider's quota or incur charges.

The router retries the same request context on the next configured provider only
for model-not-found, rate-limit, connection, server, and timeout errors. Other
errors are returned immediately. `LLM_PROVIDER_TIMEOUT_SECONDS` sets the
per-provider timeout. For streaming, failover is allowed only before the first
content chunk, so an interrupted partial response is returned as an error rather
than being silently restarted.

The platform API remains responsible for users, businesses, payments, job
status, and human review. Keep those responsibilities out of this service.
