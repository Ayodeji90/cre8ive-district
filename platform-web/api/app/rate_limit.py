"""Small fixed-window rate limiter for API and chat traffic.

Redis is used when available so limits are shared across API replicas; an
in-process fallback keeps local development and tests safe without Redis.
"""

from __future__ import annotations

import asyncio
import time
from collections import defaultdict
from typing import Any

_FALLBACK: dict[str, list[float]] = defaultdict(list)
_FALLBACK_LOCK = asyncio.Lock()


async def _fallback_check(key: str, limit: int, window: int) -> tuple[bool, int]:
    now = time.monotonic()
    async with _FALLBACK_LOCK:
        hits = [hit for hit in _FALLBACK[key] if now - hit < window]
        if len(hits) >= limit:
            retry_after = max(1, int(window - (now - hits[0])))
            _FALLBACK[key] = hits
            return False, retry_after
        hits.append(now)
        _FALLBACK[key] = hits
        return True, 0


async def check_rate_limit(
    redis: Any | None, key: str, *, limit: int, window_seconds: int
) -> tuple[bool, int]:
    """Return ``(allowed, retry_after_seconds)`` for one fixed window."""
    if redis is not None:
        try:
            bucket = f"ratelimit:{key}:{int(time.time() // window_seconds)}"
            count = await redis.incr(bucket)
            if count == 1:
                await redis.expire(bucket, window_seconds)
            if count > limit:
                ttl = await redis.ttl(bucket)
                return False, max(1, int(ttl or window_seconds))
            return True, 0
        except Exception:
            # A Redis outage must not take the API down; fall back locally.
            pass
    return await _fallback_check(key, limit, window_seconds)
