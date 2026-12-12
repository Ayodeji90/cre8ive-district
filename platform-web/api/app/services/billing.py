"""Paystack billing: order creation, initialization, webhooks, verification.

Fulfilment is one durable transaction: the verified payment, its credit grant,
and the outbox row for any included work are committed together. Dispatch is
retried separately, so a paid customer cannot lose credits or generation work
because a later queue call failed.
"""

import uuid
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings
from app.logging import get_logger
from app.models import Business, Order
from app.schemas.billing import BillingInitializeRequest
from app.services import credits as credits_service
from app.services import outbox as outbox_service
from app.services.paystack import (
    PAID_ORDER_STATUSES,
    PLAN_AMOUNTS,
    PLAN_CREDITS,
    PLAN_ENTITLEMENTS,
    PLAN_UPGRADES,
    PaystackClient,
    PaystackError,
)
from app.services.storage import Storage

log = get_logger(__name__)

PAID_STATUSES = PAID_ORDER_STATUSES


class BillingError(RuntimeError):
    pass


def callback_url(settings: Settings) -> str:
    origin = settings.cors_origins[0] if settings.cors_origins else "http://localhost:3000"
    return f"{origin}/account?payment=success"


async def initialize_payment(
    db: AsyncSession,
    paystack: PaystackClient,
    settings: Settings,
    payload: BillingInitializeRequest,
) -> tuple[Order, dict]:
    if payload.plan not in PLAN_AMOUNTS:
        raise BillingError(f"Unknown plan: {payload.plan}")

    business = await db.get(Business, payload.business_id)
    if business is None:
        raise BillingError("Business not found")

    amount = PLAN_AMOUNTS[payload.plan]
    order = Order(
        business_id=business.id,
        plan=payload.plan,
        amount=amount,
        currency="NGN",
        status="pending",
        entitlements=list(PLAN_ENTITLEMENTS.get(payload.plan, [])),
        deliverables={},
    )
    db.add(order)
    await db.commit()
    await db.refresh(order)

    try:
        data = await paystack.initialize_transaction(
            email=payload.email,
            amount_naira=amount,
            reference=str(order.id),
            callback_url=callback_url(settings),
            metadata={
                "order_id": str(order.id),
                "plan": order.plan,
                "business_id": str(business.id),
            },
        )
    except PaystackError:
        order.status = "failed"
        await db.commit()
        raise

    order.paystack_ref = data.get("reference") or str(order.id)
    await db.commit()
    await db.refresh(order)
    return order, data


def _verify_amount_and_currency(
    order: Order, amount_kobo: int | None, currency: str | None
) -> None:
    """Reject a provider response that does not match the stored order."""
    if amount_kobo is not None:
        expected_kobo = int(round(float(order.amount) * 100))
        if int(amount_kobo) != expected_kobo:
            raise PaystackError("Verified payment amount does not match the order")
    if currency is not None and str(currency).upper() != order.currency.upper():
        raise PaystackError("Verified payment currency does not match the order")


async def _grant_order_credits(db: AsyncSession, order: Order) -> None:
    credits_to_grant = PLAN_CREDITS.get(order.plan, 0)
    if credits_to_grant <= 0:
        return
    await credits_service.add_credits(
        db,
        order.business_id,
        credits_to_grant,
        transaction_type="topup" if order.plan.startswith("credits_") else "plan_grant",
        description=f"Payment for {order.plan}: +{credits_to_grant} credits",
        reference_id=f"order:{order.id}",
        commit=False,
    )


async def _queue_entitled_work(db: AsyncSession, order: Order) -> None:
    entitlements = set(order.entitlements or PLAN_ENTITLEMENTS.get(order.plan, []))
    if "brand" in entitlements:
        await outbox_service.add_outbox(
            db,
            kind="brand_generation",
            payload={"business_id": str(order.business_id), "order_id": str(order.id)},
            idempotency_key=f"order:{order.id}:brand_generation",
        )


async def _fulfill_order(db: AsyncSession, order: Order) -> None:
    """Idempotently apply every effect of a successful payment."""
    await _grant_order_credits(db, order)
    await _queue_entitled_work(db, order)
    if order.plan in PLAN_UPGRADES:
        business = await db.get(Business, order.business_id)
        if business is not None:
            business.plan = PLAN_UPGRADES[order.plan]
            if business.status == "onboarding":
                business.status = "active"
            db.add(business)


async def apply_charge_success(
    db: AsyncSession,
    reference: str,
    *,
    storage: Storage | None = None,
    amount_kobo: int | None = None,
    currency: str | None = None,
) -> Order | None:
    """Idempotently mark an order paid and durably queue its entitlements."""
    order = await _resolve_order(db, reference, lock=True)
    if order is None:
        log.warning("charge_for_unknown_order", reference=reference)
        return None

    _verify_amount_and_currency(order, amount_kobo, currency)

    first_fulfillment = order.status not in PAID_STATUSES
    if first_fulfillment:
        order.status = "paid"
        order.paid_at = order.paid_at or datetime.now(UTC)
    order.paystack_ref = order.paystack_ref or reference

    # Re-running fulfilment on an already-paid order repairs a prior partial
    # failure: credit grants and outbox rows are both idempotent.
    await _fulfill_order(db, order)
    await db.commit()
    await db.refresh(order)

    if first_fulfillment:
        log.info("order_paid", order_id=str(order.id), plan=order.plan)

    try:
        await outbox_service.dispatch_for_order(db, order.id)
    except Exception:  # dispatch is durable; a failure must not fail the webhook ack
        log.warning("post_payment_dispatch_failed", order_id=str(order.id), exc_info=True)
    return order


async def refresh_business_plan(db: AsyncSession, business_id: uuid.UUID) -> None:
    """Compatibility shim: plan changes are driven by PLAN_UPGRADES only."""
    business = await db.get(Business, business_id)
    if business is None:
        return
    await db.commit()


async def verify_payment(
    db: AsyncSession, paystack: PaystackClient, reference: str
) -> tuple[str, Order | None]:
    try:
        data = await paystack.verify_transaction(reference)
    except PaystackError:
        raise

    paystack_status = data.get("status", "failed")
    order: Order | None = None
    if paystack_status == "success":
        verified_reference = data.get("reference") or reference
        if verified_reference != reference:
            raise PaystackError("Paystack returned a mismatched payment reference")
        amount_kobo = data.get("amount")
        order = await apply_charge_success(
            db,
            verified_reference,
            amount_kobo=int(amount_kobo) if amount_kobo is not None else None,
            currency=data.get("currency"),
        )
    else:
        order = await _resolve_order(db, reference)
    return paystack_status, order


async def apply_refund(
    db: AsyncSession, reference: str, *, refund_ref: str | None = None
) -> Order | None:
    """Mark an order refunded and reverse the credits it granted, once."""
    order = await _resolve_order(db, reference, lock=True)
    if order is None:
        log.warning("refund_for_unknown_order", reference=reference)
        return None

    order.status = "refunded"
    order.refunded_at = order.refunded_at or datetime.now(UTC)
    order.refund_ref = order.refund_ref or refund_ref

    granted = await credits_service.granted_amount_for_reference(
        db, order.business_id, f"order:{order.id}"
    )
    if granted == 0:
        granted = PLAN_CREDITS.get(order.plan, 0)
    if granted > 0:
        await credits_service.reverse_credits(
            db,
            order.business_id,
            granted,
            description=f"Refund for {order.plan}: reversed {granted} credits",
            reference_id=f"refund:{order.id}",
            commit=False,
        )
    await db.commit()
    await db.refresh(order)

    # A refund must not leave a queued brand job running against refunded work.
    from app.models.outbox import PENDING, RUNNING, OutboxJob

    pending = list(
        (
            await db.execute(
                select(OutboxJob).where(
                    OutboxJob.idempotency_key == f"order:{order.id}:brand_generation",
                    OutboxJob.status.in_((PENDING, RUNNING)),
                )
            )
        )
        .scalars()
        .all()
    )
    for job in pending:
        job.status = "failed"
        job.last_error = "Order refunded before generation ran"
    if pending:
        await db.commit()

    log.info("order_refunded", order_id=str(order.id), credits_reversed=granted)
    return order


async def _resolve_order(
    db: AsyncSession, reference: str, *, lock: bool = False
) -> Order | None:
    order_id = _as_uuid(reference)
    order = await db.get(Order, order_id, with_for_update=lock) if order_id else None
    if order is None:
        stmt = select(Order).where(Order.paystack_ref == reference)
        if lock:
            stmt = stmt.with_for_update()
        order = (await db.execute(stmt)).scalar_one_or_none()
    return order


def _as_uuid(value: str) -> uuid.UUID | None:
    try:
        return uuid.UUID(value)
    except (ValueError, TypeError):
        return None
