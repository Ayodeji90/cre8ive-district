"""Server-side entitlement rules shared by routes, jobs, and chat.

Entitlements come from a paid/fulfilled order's stored SKU entitlements or from
an active paid workspace plan. They are intentionally independent of an
order's transient status: once a customer has paid, a later ``fulfilled`` (or
``refunded``) transition must not erase what they bought.
"""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Business, Order
from app.services.paystack import PAID_ORDER_STATUSES, PLAN_ENTITLEMENTS

BRAND = "brand"
WEBSITE_PREVIEW = "website_preview"
WEBSITE_PUBLISH = "website_publish"
DESIGNER_REVIEW = "designer_review"

# A free workspace can still spend its starter credits on a draft preview; it
# cannot obtain a paid brand package without an order.
PREVIEW_CREDIT_COST = 25


class EntitlementError(RuntimeError):
    pass


def order_entitlements(order: Order) -> set[str]:
    stored = order.entitlements or []
    if stored:
        return set(stored)
    return set(PLAN_ENTITLEMENTS.get(order.plan, []))


async def paid_order_entitlements(
    db: AsyncSession, business_id: uuid.UUID
) -> set[str]:
    result = await db.execute(
        select(Order).where(
            Order.business_id == business_id,
            Order.status.in_(PAID_ORDER_STATUSES),
        )
    )
    entitlements: set[str] = set()
    for order in result.scalars().all():
        entitlements |= order_entitlements(order)
    return entitlements


async def effective_entitlements(db: AsyncSession, business: Business) -> set[str]:
    entitlements = await paid_order_entitlements(db, business.id)
    if business.plan != "free":
        entitlements |= {BRAND, WEBSITE_PREVIEW, WEBSITE_PUBLISH}
    return entitlements


async def has_entitlement(
    db: AsyncSession, business: Business, kind: str
) -> bool:
    entitlements = await effective_entitlements(db, business)
    if kind in entitlements:
        return True
    if kind == WEBSITE_PREVIEW and business.credit_balance >= PREVIEW_CREDIT_COST:
        return True
    return False


async def require_entitlement(
    db: AsyncSession, business: Business, kind: str
) -> None:
    if not await has_entitlement(db, business, kind):
        raise EntitlementError(
            f"This workspace is not entitled to {kind.replace('_', ' ')}. "
            "Purchase the relevant package or top up credits."
        )
