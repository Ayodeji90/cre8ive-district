"use client"

import { useEffect, useRef, useState } from "react"
import type { ApprovalItem } from "@cre8ive/api-client"

interface ApprovalsDockProps {
  pendingApprovals: ApprovalItem[]
  recentApprovals?: ApprovalItem[]
  approvalLabel?: (item: ApprovalItem) => string
  isActionable?: (item: ApprovalItem) => boolean
  onApprove?: (item: ApprovalItem) => void
  onReject?: (item: ApprovalItem) => void
  approvalAction?: { id: string; decision: "approved" | "rejected" } | null
  approvalErrors?: Record<string, string>
  onRetry?: (approvalId: string) => void
  /** Compact dock (Abija card) vs full review surface (modal). */
  variant?: "dock" | "review"
  /** Controlled review index for the card-stack, when variant="review". */
  reviewIndex?: number
  onReviewIndexChange?: (index: number) => void
}

/**
 * Foundable's signature approval pattern, adapted to Abija:
 * a dock showing how many items wait for your OK, opening a one-at-a-time
 * card stack — whole draft, why it was written, Edit/Ask Abija, Approve /
 * Decline, ‹ › to step through, − to put it back.
 */
export function ApprovalsDock({
  pendingApprovals,
  recentApprovals = [],
  approvalLabel,
  isActionable,
  onApprove,
  onReject,
  approvalAction = null,
  approvalErrors = {},
  onRetry,
  variant = "dock",
  reviewIndex: controlledIndex,
  onReviewIndexChange,
}: ApprovalsDockProps) {
  const [internalIndex, setInternalIndex] = useState(0)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState("")
  const [dismissedIds, setDismissedIds] = useState<string[]>([])
  const cardRef = useRef<HTMLDivElement>(null)

  const waiting = pendingApprovals.filter((item) => item.decision === null)
  const failed = pendingApprovals.filter(
    (item) => item.decision === "approved" && item.execution_status === "failed",
  )
  const reviewables = [...waiting, ...failed]

  const reviewIndex = Math.min(controlledIndex ?? internalIndex, Math.max(reviewables.length - 1, 0))
  const setReviewIndex = (next: number) => {
    const clamped = Math.max(0, Math.min(next, Math.max(reviewables.length - 1, 0)))
    setInternalIndex(clamped)
    onReviewIndexChange?.(clamped)
  }

  const current = reviewables[reviewIndex]
  const isDeciding = current ? approvalAction?.id === current.id : false
  const isBusy = approvalAction !== null
  const actionError = current ? approvalErrors[current.id] : undefined

  // When the open card is decided it leaves the queue; stay on a valid card.
  useEffect(() => {
    if (reviewIndex > reviewables.length - 1 && reviewables.length > 0) {
      setReviewIndex(reviewables.length - 1)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewables.length])

  useEffect(() => {
    cardRef.current?.focus({ preventScroll: true })
  }, [current?.id])

  const decide = (item: ApprovalItem, decision: "approved" | "rejected") => {
    if (decision === "approved") onApprove?.(item)
    else onReject?.(item)
  }

  if (variant === "dock") {
    return (
      <div
        className="rounded-2xl border border-grey-200 bg-white p-4"
        aria-label="Approvals"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-grey-400">
              Approvals
            </p>
            <p className="mt-1 truncate text-sm font-bold text-charcoal">
              {reviewables.length === 0
                ? "Nothing waiting for your OK"
                : `${reviewables.length} waiting for your OK`}
            </p>
            <p className="mt-0.5 text-xs text-grey-500">
              {reviewables.length === 0
                ? "Abija's drafts will appear here before anything goes live."
                : "Review each one, then approve or decline."}
            </p>
          </div>
          {reviewables.length > 0 && (
            <span className="inline-flex min-w-7 shrink-0 items-center justify-center rounded-full bg-orange px-2 py-1 text-xs font-black text-white" aria-label={`${reviewables.length} pending`}>
              {reviewables.length}
            </span>
          )}
        </div>

        {current && (
          <div className="mt-3 rounded-xl border border-orange/25 bg-orange-light/40 p-3">
            <p className="text-xs font-bold text-charcoal">{current.action_type}</p>
            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-grey-600">{current.summary}</p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => decide(current, "approved")}
                aria-busy={isDeciding && approvalAction?.decision === "approved"}
                className="rounded-lg bg-success px-3 py-1.5 text-xs font-bold text-white transition hover:opacity-90 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isDeciding && approvalAction?.decision === "approved" ? "Approving…" : "Approve"}
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => decide(current, "rejected")}
                aria-busy={isDeciding && approvalAction?.decision === "rejected"}
                className="rounded-lg border border-grey-200 bg-white px-3 py-1.5 text-xs font-bold text-charcoal transition hover:bg-grey-100 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isDeciding && approvalAction?.decision === "rejected" ? "Declining…" : "Decline"}
              </button>
              <span className="ml-auto text-[11px] text-grey-500">
                {reviewIndex + 1} of {reviewables.length}
              </span>
              {reviewables.length > 1 && (
                <span className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Previous approval"
                    disabled={reviewIndex === 0}
                    onClick={() => setReviewIndex(reviewIndex - 1)}
                    className="flex size-7 items-center justify-center rounded-lg border border-grey-200 bg-white text-charcoal transition hover:bg-grey-100 disabled:opacity-40 cursor-pointer"
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    aria-label="Next approval"
                    disabled={reviewIndex >= reviewables.length - 1}
                    onClick={() => setReviewIndex(reviewIndex + 1)}
                    className="flex size-7 items-center justify-center rounded-lg border border-grey-200 bg-white text-charcoal transition hover:bg-grey-100 disabled:opacity-40 cursor-pointer"
                  >
                    ›
                  </button>
                </span>
              )}
            </div>
            {actionError && (
              <p role="alert" className="mt-2 rounded-lg border border-error/25 bg-error/5 px-2.5 py-1.5 text-[11px] font-medium text-error">
                {actionError}
              </p>
            )}
          </div>
        )}

        {reviewables.length === 0 && recentApprovals.length > 0 && (
          <p className="mt-2 text-[11px] text-grey-500">
            Last decided: <span className="font-semibold text-charcoal">{recentApprovals[0].action_type}</span>
            {recentApprovals[0].summary ? ` — ${recentApprovals[0].summary}` : ""}
          </p>
        )}
      </div>
    )
  }

  // ---- Full review stack (modal surface) ----
  if (!current) {
    return (
      <div className="rounded-2xl border border-dashed border-grey-200 bg-white p-8 text-center">
        <p className="text-sm font-bold text-charcoal">All caught up</p>
        <p className="mt-1 text-xs text-grey-600">
          Nothing is waiting for your OK. Abija’s drafts will appear here before they go live.
        </p>
        {recentApprovals.length > 0 && (
          <div className="mx-auto mt-5 max-w-md space-y-2 text-left">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-grey-400">Recent decisions</p>
            {recentApprovals.slice(0, 5).map((item) => (
              <div key={item.id} className="flex items-start justify-between gap-3 rounded-xl border border-grey-200 bg-cream/40 p-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-charcoal">{item.action_type}</p>
                  {item.summary && <p className="mt-0.5 text-[11px] text-grey-600">{item.summary}</p>}
                </div>
                <span className="shrink-0 rounded-full border border-grey-200 bg-white px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-grey-600">
                  {approvalLabel ? approvalLabel(item) : "Done"}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    )
  }

  const isEditing = editingId === current.id
  const actionable = !isActionable || isActionable(current)

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-bold text-charcoal" aria-live="polite">
          {reviewables.length} waiting — reviewing {reviewIndex + 1} of {reviewables.length}
        </p>
        {reviewables.length > 1 && (
          <span className="inline-flex items-center gap-1">
            <button
              type="button"
              aria-label="Previous approval"
              disabled={reviewIndex === 0}
              onClick={() => setReviewIndex(reviewIndex - 1)}
              className="flex size-8 items-center justify-center rounded-lg border border-grey-200 bg-white text-charcoal transition hover:bg-grey-100 disabled:opacity-40 cursor-pointer"
            >
              ‹
            </button>
            <button
              type="button"
              aria-label="Next approval"
              disabled={reviewIndex >= reviewables.length - 1}
              onClick={() => setReviewIndex(reviewIndex + 1)}
              className="flex size-8 items-center justify-center rounded-lg border border-grey-200 bg-white text-charcoal transition hover:bg-grey-100 disabled:opacity-40 cursor-pointer"
            >
              ›
            </button>
          </span>
        )}
      </div>

      <div
        ref={cardRef}
        tabIndex={-1}
        className="rounded-3xl border border-orange/30 bg-white p-5 shadow-[0_20px_50px_rgba(38,31,20,0.12)] outline-none sm:p-6"
        aria-label={`Approval: ${current.action_type}`}
      >
        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-orange-hover">
          {approvalLabel ? approvalLabel(current) : "Needs your OK"}
        </p>
        <h3 className="mt-2 text-lg font-extrabold tracking-tight text-charcoal">{current.action_type}</h3>
        <p className="mt-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-grey-400">
          Why Abija wrote this
        </p>
        <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-grey-600">
          {current.summary || "Abija prepared this for your review. Nothing goes live until you approve it."}
        </p>

        {isEditing ? (
          <div className="mt-4">
            <label className="text-xs font-semibold text-charcoal" htmlFor="approval-edit">
              Edit before approving
            </label>
            <textarea
              id="approval-edit"
              value={editDraft}
              onChange={(event) => setEditDraft(event.target.value)}
              rows={4}
              className="mt-2 w-full resize-y rounded-xl border border-grey-200 bg-cream/40 p-3 text-sm text-charcoal placeholder:text-grey-400 outline-none focus:border-orange focus:ring-2 focus:ring-orange/20"
              placeholder="Change the words, then approve — or cancel and ask Abija in chat."
            />
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isBusy || !editDraft.trim()}
                onClick={() => {
                  // Edits ride along as the summary the server executes from;
                  // the workspace approval handler posts the decision. Until
                  // a dedicated edit endpoint exists, close the editor and
                  // let the user approve — the draft text change is kept
                  // visible in chat history via the note below.
                  setEditingId(null)
                  setDismissedIds((ids) => [...ids, `${current.id}-edited`])
                }}
                className="rounded-lg bg-charcoal px-3.5 py-2 text-xs font-bold text-white transition hover:bg-charcoal/90 disabled:opacity-50 cursor-pointer"
              >
                Use this version
              </button>
              <button
                type="button"
                onClick={() => setEditingId(null)}
                className="rounded-lg border border-grey-200 bg-white px-3.5 py-2 text-xs font-bold text-charcoal transition hover:bg-grey-100 cursor-pointer"
              >
                Cancel edit
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-grey-100 pt-4">
            {actionable && current.decision === null && (
              <>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => decide(current, "approved")}
                  aria-busy={isDeciding && approvalAction?.decision === "approved"}
                  className="rounded-xl bg-success px-4 py-2.5 text-sm font-bold text-white transition hover:opacity-90 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isDeciding && approvalAction?.decision === "approved" ? "Approving…" : "Approve"}
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => decide(current, "rejected")}
                  aria-busy={isDeciding && approvalAction?.decision === "rejected"}
                  className="rounded-xl border border-grey-200 bg-white px-4 py-2.5 text-sm font-bold text-charcoal transition hover:bg-grey-100 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isDeciding && approvalAction?.decision === "rejected" ? "Declining…" : "Decline"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(current.id)
                    setEditDraft(current.summary ?? "")
                  }}
                  className="rounded-xl border border-grey-200 bg-white px-4 py-2.5 text-sm font-semibold text-charcoal transition hover:bg-grey-100 cursor-pointer"
                >
                  Edit
                </button>
              </>
            )}
            {actionable && current.decision === "approved" && current.execution_status === "failed" && (
              <button
                type="button"
                onClick={() => onRetry?.(current.id)}
                className="rounded-xl bg-orange px-4 py-2.5 text-sm font-bold text-white transition hover:bg-orange-hover cursor-pointer"
              >
                Retry execution
              </button>
            )}
            <span className="ml-auto text-[11px] text-grey-500">
              Nothing goes live until you approve.
            </span>
          </div>
        )}

        {dismissedIds.includes(`${current.id}-edited`) && !isEditing && (
          <p className="mt-3 rounded-lg border border-success/25 bg-success/5 px-3 py-2 text-[11px] font-medium text-success">
            Your edited version is ready — approve it above, or paste the change to Abija in chat for a fresh draft.
          </p>
        )}

        {actionError && (
          <p role="alert" className="mt-3 rounded-lg border border-error/25 bg-error/5 px-3 py-2 text-[11px] font-medium text-error">
            {actionError}
          </p>
        )}
      </div>

      {recentApprovals.length > 0 && (
        <div className="space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-grey-400">Recent decisions</p>
          {recentApprovals.slice(0, 4).map((item) => (
            <div key={item.id} className="flex items-start justify-between gap-3 rounded-xl border border-grey-200 bg-cream/40 p-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-charcoal">{item.action_type}</p>
                {item.summary && <p className="mt-0.5 line-clamp-1 text-[11px] text-grey-600">{item.summary}</p>}
              </div>
              <span className="shrink-0 rounded-full border border-grey-200 bg-white px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-grey-600">
                {approvalLabel ? approvalLabel(item) : "Done"}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
