"use client"

import { useEffect, useState } from "react"
import type { WorkspaceState, BusinessConceptStatus, ApprovalItem } from "@cre8ive/api-client"
import { AbijaCard } from "./abija-card"
import { ApprovalsDock } from "../chat/approvals-dock"

/**
 * Why the workspace pane is not showing data. An explicit union keeps "we have
 * not loaded yet", "this account has no business" and "the load failed" from
 * collapsing into a single null state that can only be read one way.
 */
export type WorkspaceHomeStatus = "loading" | "no-business" | "error" | "ready"

interface WorkspaceHomeProps {
  state: WorkspaceState | null
  conceptStatus?: BusinessConceptStatus | null
  conceptFeedback?: string
  conceptActionError?: string | null
  conceptActionPending?: boolean
  onConceptFeedbackChange?: (value: string) => void
  onApproveConcept?: () => void
  onReviseConcept?: () => void
  status: WorkspaceHomeStatus
  websiteStatus: string | null
  deployedUrl: string | null
  publishEnabled?: boolean
  previewUrl: string | null
  pendingApprovalCount: number
  activeRunCount: number
  isConnected: boolean
  isThinking?: boolean
  credits?: number | null
  pendingApprovals?: ApprovalItem[]
  recentApprovals?: ApprovalItem[]
  approvalLabel?: (item: ApprovalItem) => string
  isActionable?: (item: ApprovalItem) => boolean
  onApproveApproval?: (item: ApprovalItem) => void
  onRejectApproval?: (item: ApprovalItem) => void
  approvalAction?: { id: string; decision: "approved" | "rejected" } | null
  approvalErrors?: Record<string, string>
  onRetryApproval?: (approvalId: string) => void
  errorMessage?: string | null
  onRetry: () => void
  onCreateBusiness: () => void
  onOpenBuild: () => void
  onOpenChat: () => void
  onTopUp?: () => void
}

/**
 * Home — Foundable's pattern, Cre8ive's content:
 * Abija's card (status, activity, credits) → the approvals dock →
 * the concept to approve → Build/Sales-style resource cards.
 * Light theme throughout (cream/white/orange tokens); the old dark pane is gone.
 */
export function WorkspaceHome({
  state,
  conceptStatus,
  conceptFeedback = "",
  conceptActionError,
  conceptActionPending = false,
  onConceptFeedbackChange,
  onApproveConcept,
  onReviseConcept,
  status,
  websiteStatus,
  deployedUrl,
  publishEnabled = false,
  previewUrl,
  pendingApprovalCount,
  activeRunCount,
  isConnected,
  isThinking = false,
  credits,
  pendingApprovals = [],
  recentApprovals = [],
  approvalLabel,
  isActionable,
  onApproveApproval,
  onRejectApproval,
  approvalAction = null,
  approvalErrors = {},
  onRetryApproval,
  errorMessage,
  onRetry,
  onCreateBusiness,
  onOpenBuild,
  onOpenChat,
  onTopUp,
}: WorkspaceHomeProps) {
  const [isSlowLoad, setIsSlowLoad] = useState(false)
  useEffect(() => {
    setIsSlowLoad(false)
    if (status !== "loading") return
    const timer = setTimeout(() => setIsSlowLoad(true), 8000)
    return () => clearTimeout(timer)
  }, [status])

  const isReady = status === "ready" && state !== null
  const conceptDraft = conceptStatus?.concept?.concept
  const conceptSources = Array.isArray(conceptDraft?.sources)
    ? (conceptDraft.sources as Record<string, unknown>[])
    : []
  const brandKit = isReady ? state.latest_brand_kit : null
  const siteBuild = isReady ? state.latest_site_build : null
  const websiteLabel = deployedUrl
    ? "Live"
    : previewUrl
      ? "Preview available"
      : websiteStatus ?? "Not started"
  const websiteFailed = Boolean(websiteStatus && /fail/i.test(websiteStatus))

  const nextStep = !isReady
    ? null
    : pendingApprovalCount > 0
      ? {
          title: "Review what waits for your OK",
          detail: `${pendingApprovalCount} item${pendingApprovalCount === 1 ? "" : "s"} need${pendingApprovalCount === 1 ? "s" : ""} your approval before the next step.`,
          action: "Review approvals",
          onClick: onOpenChat,
        }
      : !brandKit
        ? {
            title: "Tell Abija your idea",
            detail: "One sentence is plenty. Abija turns it into a concept, then a brand and website you review.",
            action: "Continue with Abija",
            onClick: onOpenChat,
          }
        : !deployedUrl
          ? {
              title: "Build your website",
              detail: "Review your current website status and continue the build in Build.",
              action: "Open Build",
              onClick: onOpenBuild,
            }
          : {
              title: "Your website is ready",
              detail: "Open it, or head to Build to review your website and make changes.",
              action: "Review website",
              onClick: onOpenBuild,
            }

  return (
    <div className="flex h-full min-h-0 flex-col bg-cream/40 text-charcoal">
      <header className="shrink-0 border-b border-grey-200 bg-white px-4 py-4 sm:px-6">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-grey-400">Home</p>
        <div className="mt-1 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-lg font-extrabold tracking-tight">{state?.business.name ?? "Your workspace"}</h1>
            <p className="mt-0.5 text-xs text-grey-500">
              {isReady
                ? state.business.industry || state.business.description || "Your business at a glance"
                : "Your business at a glance"}
            </p>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full border border-grey-200 bg-cream/60 px-3 py-1.5 text-[11px] font-semibold text-grey-600">
            <span
              className={`size-1.5 rounded-full ${deployedUrl ? "bg-emerald-500" : "bg-grey-400"}`}
              aria-hidden="true"
            />
            {status === "loading"
              ? "Loading workspace"
              : status === "no-business"
                ? "No workspace yet"
                : status === "error"
                  ? "Status unavailable"
                  : websiteLabel}
          </span>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="mx-auto max-w-3xl space-y-4">
          {conceptStatus?.research_run && !conceptStatus.concept && (
            <section className="rounded-2xl border border-orange/25 bg-orange-light/50 p-4" aria-live="polite">
              <h2 className="text-sm font-bold">Business concept research</h2>
              <p className="mt-1 text-xs capitalize leading-5 text-grey-600">
                {conceptStatus.research_run.status.replaceAll("_", " ")}
                {conceptStatus.research_run.error
                  ? ` · ${conceptStatus.research_run.error}`
                  : " · Abija is reviewing the market and preparing a sourced concept."}
              </p>
            </section>
          )}

          {conceptStatus?.concept && (
            <section
              className="rounded-3xl border border-grey-200 bg-white p-4 shadow-[0_6px_24px_rgba(38,31,20,0.05)] sm:p-5"
              aria-label="Business concept review"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-orange-hover">
                    Business concept · v{conceptStatus.concept.version}
                  </p>
                  <h2 className="mt-1 text-base font-extrabold tracking-tight">
                    {String(conceptDraft?.title ?? "Concept draft")}
                  </h2>
                </div>
                <span className="rounded-full border border-grey-200 px-2.5 py-1 text-[10px] capitalize text-grey-600">
                  {conceptStatus.concept.status.replaceAll("_", " ")}
                </span>
              </div>
              <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-grey-600">
                {String(conceptDraft?.one_line_summary ?? "")}
              </p>
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                {(["customer_problem", "target_customer", "proposed_offer", "revenue_model_hypothesis"] as const).map(
                  (key) => (
                    <div key={key} className="rounded-xl border border-grey-200 bg-cream/40 p-3">
                      <h3 className="text-[10px] font-semibold uppercase tracking-wide text-grey-400">
                        {key.replaceAll("_", " ")}
                      </h3>
                      <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-charcoal">
                        {String(conceptDraft?.[key] ?? "")}
                      </p>
                    </div>
                  ),
                )}
              </div>
              {conceptSources.length > 0 && (
                <div className="mt-4">
                  <h3 className="text-xs font-semibold text-charcoal">Research sources</h3>
                  <ul className="mt-2 space-y-1.5">
                    {conceptSources.slice(0, 8).map((source, index) => (
                      <li key={String(source.url ?? index)} className="text-xs">
                        <a
                          href={String(source.url ?? "#")}
                          target="_blank"
                          rel="noreferrer"
                          className="font-medium text-orange-hover underline underline-offset-2"
                        >
                          {String(source.title ?? source.url ?? "Source")}
                        </a>
                        {Boolean(source.snippet) && (
                          <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-grey-500">
                            {String(source.snippet)}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {Array.isArray(conceptDraft?.assumptions) && conceptDraft.assumptions.length > 0 && (
                <div className="mt-4 rounded-xl border border-amber-300/40 bg-amber-50 p-3">
                  <h3 className="text-xs font-semibold text-amber-800">Assumptions to validate</h3>
                  <ul className="mt-1 list-disc space-y-1 pl-4 text-xs leading-5 text-grey-600">
                    {(conceptDraft.assumptions as { statement?: string; reason?: string }[]).map((item, index) => (
                      <li key={index}>
                        {item.statement}
                        {item.reason ? ` ${item.reason}` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {conceptStatus.concept.status === "draft" && (
                <div className="mt-4 border-t border-grey-100 pt-4">
                  <label className="text-xs font-medium text-grey-600" htmlFor="concept-revision">
                    Want to change something? Tell Abija what to revise.
                  </label>
                  <textarea
                    id="concept-revision"
                    value={conceptFeedback}
                    onChange={(event) => onConceptFeedbackChange?.(event.target.value)}
                    rows={2}
                    className="mt-2 w-full resize-y rounded-xl border border-grey-200 bg-cream/40 p-3 text-sm text-charcoal placeholder:text-grey-400 focus:border-orange focus:outline-none focus:ring-2 focus:ring-orange/20"
                    placeholder="For example: focus on home-based businesses in Ikeja"
                  />
                  {conceptActionError && (
                    <p role="alert" className="mt-2 text-xs text-error">
                      {conceptActionError}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={conceptActionPending}
                      onClick={onApproveConcept}
                      className="rounded-lg bg-orange px-3 py-2 text-xs font-semibold text-white transition hover:bg-orange-hover disabled:opacity-50 cursor-pointer"
                    >
                      Approve concept and start branding
                    </button>
                    <button
                      type="button"
                      disabled={conceptActionPending || !conceptFeedback.trim()}
                      onClick={onReviseConcept}
                      className="rounded-lg border border-grey-200 bg-white px-3 py-2 text-xs font-semibold text-charcoal transition hover:bg-grey-100 disabled:opacity-50 cursor-pointer"
                    >
                      Request revision
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}

          {status === "loading" ? (
            <div role="status" className="rounded-2xl border border-grey-200 bg-white p-5 text-sm text-grey-600">
              Loading your workspace…
              {isSlowLoad && (
                <>
                  <p className="mt-2 text-xs leading-5 text-grey-500">
                    This is taking longer than usual. The connection may have stalled.
                  </p>
                  <button
                    type="button"
                    onClick={onRetry}
                    className="mt-3 rounded-lg border border-grey-200 bg-cream/60 px-3 py-1.5 text-[11px] font-semibold text-charcoal transition hover:bg-grey-100 cursor-pointer"
                  >
                    Try again
                  </button>
                </>
              )}
            </div>
          ) : status === "no-business" ? (
            <div className="rounded-2xl border border-dashed border-grey-200 bg-white p-5">
              <h2 className="text-sm font-bold">Create your first workspace</h2>
              <p className="mt-1 text-xs leading-5 text-grey-500">
                Add a business so Abija can start on your brand, website and growth.
              </p>
              <button
                type="button"
                onClick={onCreateBusiness}
                className="mt-3 rounded-lg bg-orange px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-orange-hover cursor-pointer"
              >
                Create a workspace
              </button>
            </div>
          ) : !isReady ? (
            <div role="alert" className="rounded-2xl border border-dashed border-grey-200 bg-white p-5">
              <h2 className="text-sm font-bold">Workspace details aren’t available</h2>
              <p className="mt-1 text-xs leading-5 text-grey-500">
                {errorMessage ?? "We couldn’t load your business state."}
              </p>
              <button
                type="button"
                onClick={onRetry}
                className="mt-3 rounded-lg border border-grey-200 bg-cream/60 px-3 py-1.5 text-[11px] font-semibold text-charcoal transition hover:bg-grey-100 cursor-pointer"
              >
                Try again
              </button>
            </div>
          ) : (
            <>
              <AbijaCard
                businessName={state.business.name}
                isConnected={isConnected}
                isThinking={isThinking}
                activeRuns={state.active_runs}
                credits={credits}
                onMessageAbija={onOpenChat}
                onTopUp={onTopUp}
              />

              <ApprovalsDock
                pendingApprovals={pendingApprovals}
                recentApprovals={recentApprovals}
                approvalLabel={approvalLabel}
                isActionable={isActionable}
                onApprove={onApproveApproval}
                onReject={onRejectApproval}
                approvalAction={approvalAction}
                approvalErrors={approvalErrors}
                onRetry={onRetryApproval}
                variant="dock"
              />

              {nextStep && (
                <section className="flex flex-col gap-3 rounded-3xl border border-grey-200 bg-white p-4 shadow-[0_6px_24px_rgba(38,31,20,0.05)] sm:flex-row sm:items-center sm:p-5">
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-grey-400">
                      Suggested next step
                    </p>
                    <h2 className="mt-1 text-base font-extrabold tracking-tight">{nextStep.title}</h2>
                    <p className="mt-0.5 text-xs leading-5 text-grey-500">{nextStep.detail}</p>
                  </div>
                  <button
                    type="button"
                    onClick={nextStep.onClick}
                    className="shrink-0 self-start rounded-xl bg-orange px-4 py-2.5 text-xs font-bold text-white transition hover:bg-orange-hover cursor-pointer sm:self-center"
                  >
                    {nextStep.action}
                  </button>
                </section>
              )}

              <section aria-label="Business progress" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <StatusCard label="Brand kit" value={brandKit ? `Version ${brandKit.version}` : "Not created"} />
                <StatusCard label="Website" value={websiteLabel} tone={websiteFailed ? "attention" : "neutral"} />
                <StatusCard
                  label="Approvals"
                  value={pendingApprovalCount > 0 ? `${pendingApprovalCount} to review` : "Nothing pending"}
                />
                <StatusCard
                  label="Active tasks"
                  value={activeRunCount > 0 ? `${activeRunCount} running` : "None running"}
                />
              </section>

              <section className="rounded-3xl border border-grey-200 bg-white p-5 shadow-[0_6px_24px_rgba(38,31,20,0.05)] sm:p-6">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-grey-400">Made</p>
                    <h2 className="mt-1 text-sm font-bold">Your latest resources</h2>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenBuild}
                    className="text-xs font-semibold text-orange-hover hover:underline cursor-pointer"
                  >
                    Open Build
                  </button>
                </div>
                <div className="mt-4 grid gap-3 md:grid-cols-2">
                  <ResourceCard
                    title="Brand kit"
                    detail={
                      brandKit
                        ? `${brandKit.brand_name || state.business.name} · v${brandKit.version} · ${brandKit.status}`
                        : null
                    }
                    empty="No brand kit has been created yet."
                    onClick={onOpenBuild}
                  />
                  <ResourceCard
                    title="Website"
                    detail={
                      siteBuild
                        ? `Build v${siteBuild.version} · ${deployedUrl && publishEnabled ? "Live" : previewUrl ? "Preview" : (!publishEnabled && siteBuild.build_status === "published") ? "Private preview" : siteBuild.build_status}`
                        : null
                    }
                    empty="No website build is available yet."
                    onClick={onOpenBuild}
                  />
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function StatusCard({
  label,
  value,
  tone = "neutral",
}: {
  label: string
  value: string
  tone?: "neutral" | "attention"
}) {
  return (
    <div className="rounded-2xl border border-grey-200 bg-white p-4">
      <p className="text-[11px] text-grey-500">{label}</p>
      <p
        className={`mt-2 break-words text-sm font-semibold leading-5 ${
          tone === "attention" ? "text-amber-700" : "text-charcoal"
        }`}
      >
        {value}
      </p>
    </div>
  )
}

function ResourceCard({
  title,
  detail,
  empty,
  onClick,
}: {
  title: string
  detail: string | null
  empty: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-w-0 rounded-xl border border-grey-200 bg-cream/40 p-4 text-left transition hover:border-orange cursor-pointer"
    >
      <span className="text-xs font-semibold text-charcoal">{title}</span>
      <span className="mt-2 block text-[11px] leading-5 text-grey-500">{detail ?? empty}</span>
    </button>
  )
}
