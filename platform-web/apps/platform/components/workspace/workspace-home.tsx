"use client"

import { useEffect, useState } from "react"
import type { WorkspaceState } from "@cre8ive/api-client"
import type { BusinessConceptStatus } from "@cre8ive/api-client"
import type { StudioDeckTab } from "../chat/brand-preview-pane"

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
  previewUrl: string | null
  pendingApprovalCount: number
  activeRunCount: number
  isConnected: boolean
  errorMessage?: string | null
  onRetry: () => void
  onCreateBusiness: () => void
  onOpenBuild: (tab: StudioDeckTab) => void
  onOpenChat: () => void
}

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
  previewUrl,
  pendingApprovalCount,
  activeRunCount,
  isConnected,
  errorMessage,
  onRetry,
  onCreateBusiness,
  onOpenBuild,
  onOpenChat,
}: WorkspaceHomeProps) {
  // `ApiClient` aborts a stalled request after 30 s, but that is still a long
  // time to stare at "Loading…", so offer an escape hatch sooner.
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
  const badge =
    status === "ready"
      ? deployedUrl
        ? "Website live"
        : websiteLabel
      : status === "loading"
        ? "Loading workspace"
        : status === "no-business"
          ? "No workspace yet"
          : "Status unavailable"
  const badgeIsPositive = isReady && Boolean(deployedUrl)
  const websiteFailed = Boolean(websiteStatus && /fail/i.test(websiteStatus))
  const nextStep = !isReady
    ? null
    : pendingApprovalCount > 0
      ? {
          title: "Review an approval",
          detail: `${pendingApprovalCount} item${pendingApprovalCount === 1 ? "" : "s"} need your OK.`,
          action: "Review approvals",
          onClick: () => onOpenBuild("approvals"),
        }
      : !brandKit
        ? {
            title: "Shape your brand",
            detail: "Share your brief with Abija to start creating brand resources.",
            action: "Continue with Abija",
            onClick: onOpenChat,
          }
        : !deployedUrl
          ? {
              title: "Build your website",
              detail: "Review your current website status and continue the build.",
              action: "Open Build",
              onClick: () => onOpenBuild("website"),
            }
          : {
              title: "Review your website",
              detail: "Your website has a deployment URL. Open it or review the build.",
              action: "Review website",
              onClick: () => onOpenBuild("website"),
            }

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#101114] text-white">
      <header className="shrink-0 border-b border-white/10 bg-[#151619] px-4 py-4 sm:px-6">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
          Workspace / Home
        </p>
        <div className="mt-1 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold">{state?.business.name ?? "Your workspace"}</h1>
            <p className="mt-1 text-xs text-zinc-400">
              {isReady
                ? state.business.industry || state.business.description || "Your business at a glance"
                : "Your business at a glance"}
            </p>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] text-zinc-300">
            <span
              className={`size-1.5 rounded-full ${badgeIsPositive ? "bg-emerald-400" : "bg-zinc-500"}`}
              aria-hidden="true"
            />
            {badge}
          </span>
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
        {conceptStatus?.research_run && !conceptStatus.concept && (
          <section className="rounded-2xl border border-orange/25 bg-orange/5 p-4" aria-live="polite">
            <h2 className="text-sm font-semibold">Business concept research</h2>
            <p className="mt-1 text-xs capitalize leading-5 text-zinc-300">
              {conceptStatus.research_run.status.replaceAll("_", " ")}
              {conceptStatus.research_run.error ? ` · ${conceptStatus.research_run.error}` : " · Abija is reviewing the market and preparing a sourced concept."}
            </p>
          </section>
        )}

        {conceptStatus?.concept && (
          <section className="rounded-2xl border border-white/10 bg-[#151619] p-4 sm:p-5" aria-label="Business concept review">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-orange">Business concept · v{conceptStatus.concept.version}</p>
                <h2 className="mt-1 text-base font-semibold">{String(conceptDraft?.title ?? "Concept draft")}</h2>
              </div>
              <span className="rounded-full border border-white/10 px-2.5 py-1 text-[10px] capitalize text-zinc-300">{conceptStatus.concept.status.replaceAll("_", " ")}</span>
            </div>
            <p className="mt-3 text-sm leading-6 text-zinc-200">{String(conceptDraft?.one_line_summary ?? "")}</p>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {(["customer_problem", "target_customer", "proposed_offer", "revenue_model_hypothesis"] as const).map((key) => (
                <div key={key} className="rounded-xl border border-white/10 bg-[#101114] p-3">
                  <h3 className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">{key.replaceAll("_", " ")}</h3>
                  <p className="mt-1 text-xs leading-5 text-zinc-200">{String(conceptDraft?.[key] ?? "")}</p>
                </div>
              ))}
            </div>
            {conceptSources.length > 0 && (
              <div className="mt-4">
                <h3 className="text-xs font-semibold text-zinc-200">Research sources</h3>
                <ul className="mt-2 space-y-1.5">
                  {conceptSources.slice(0, 8).map((source, index) => (
                    <li key={String(source.url ?? index)} className="text-xs">
                      <a href={String(source.url ?? "#")} target="_blank" rel="noreferrer" className="text-orange underline underline-offset-2">
                        {String(source.title ?? source.url ?? "Source")}
                      </a>
                      {Boolean(source.snippet) && <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-zinc-400">{String(source.snippet)}</p>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {Array.isArray(conceptDraft?.assumptions) && conceptDraft.assumptions.length > 0 && (
              <div className="mt-4 rounded-xl border border-amber-300/15 bg-amber-300/5 p-3">
                <h3 className="text-xs font-semibold text-amber-200">Assumptions to validate</h3>
                <ul className="mt-1 list-disc space-y-1 pl-4 text-xs leading-5 text-zinc-300">
                  {(conceptDraft.assumptions as { statement?: string; reason?: string }[]).map((item, index) => <li key={index}>{item.statement}{item.reason ? ` ${item.reason}` : ""}</li>)}
                </ul>
              </div>
            )}
            {conceptStatus.concept.status === "draft" && (
              <div className="mt-4 border-t border-white/10 pt-4">
                <label className="text-xs font-medium text-zinc-300" htmlFor="concept-revision">Want to change something? Tell Abija what to revise.</label>
                <textarea id="concept-revision" value={conceptFeedback} onChange={(event) => onConceptFeedbackChange?.(event.target.value)} rows={2} className="mt-2 w-full resize-y rounded-xl border border-white/10 bg-[#101114] p-3 text-sm text-white placeholder:text-zinc-500 focus:border-orange focus:outline-none" placeholder="For example: focus on home-based businesses in Ikeja" />
                {conceptActionError && <p role="alert" className="mt-2 text-xs text-red-300">{conceptActionError}</p>}
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" disabled={conceptActionPending} onClick={onApproveConcept} className="rounded-lg bg-orange px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Approve concept and start branding</button>
                  <button type="button" disabled={conceptActionPending || !conceptFeedback.trim()} onClick={onReviseConcept} className="rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-zinc-200 disabled:opacity-50">Request revision</button>
                </div>
              </div>
            )}
          </section>
        )}

        {status === "loading" ? (
          <div
            role="status"
            className="rounded-2xl border border-white/10 bg-[#151619] p-5 text-sm text-zinc-300"
          >
            Loading your workspace…
            {isSlowLoad && (
              <>
                <p className="mt-2 text-xs leading-5 text-zinc-400">
                  This is taking longer than usual. The connection may have stalled.
                </p>
                <button
                  type="button"
                  onClick={onRetry}
                  className="mt-3 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-zinc-100 transition hover:bg-white/10"
                >
                  Try again
                </button>
              </>
            )}
          </div>
        ) : status === "no-business" ? (
          <div className="rounded-2xl border border-dashed border-white/15 bg-[#151619] p-5">
            <h2 className="text-sm font-semibold">Create your first workspace</h2>
            <p className="mt-1 text-xs leading-5 text-zinc-400">
              Add a business so Abija can start on your brand, website and growth.
            </p>
            <button
              type="button"
              onClick={onCreateBusiness}
              className="mt-3 rounded-lg bg-orange px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-orange-hover"
            >
              Create a workspace
            </button>
          </div>
        ) : !isReady ? (
          <div
            role="alert"
            className="rounded-2xl border border-dashed border-white/15 bg-[#151619] p-5"
          >
            <h2 className="text-sm font-semibold">Workspace details aren’t available</h2>
            <p className="mt-1 text-xs leading-5 text-zinc-400">
              {errorMessage ?? "We couldn’t load your business state."}
            </p>
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-zinc-100 transition hover:bg-white/10"
            >
              Try again
            </button>
          </div>
        ) : (
          <>
            <section
              aria-label="Abija at work"
              className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(250px,0.6fr)]"
            >
              <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#151619]">
                <div className="flex items-center justify-between border-b border-white/10 px-4 py-3 sm:px-5">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                      Abija at work
                    </p>
                    <p className="mt-1 text-xs text-zinc-300">
                      {activeRunCount > 0
                        ? `${activeRunCount} active task${activeRunCount === 1 ? "" : "s"}`
                        : "Your AI business partner"}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#101114] px-2.5 py-1 text-[10px] text-zinc-300">
                    <span
                      className={`size-1.5 rounded-full ${
                        !isConnected
                          ? "bg-amber-400"
                          : activeRunCount > 0
                            ? "bg-orange"
                            : "bg-zinc-500"
                      }`}
                      aria-hidden="true"
                    />
                    {!isConnected ? "Offline" : activeRunCount > 0 ? "Working" : "Ready"}
                  </span>
                </div>
                <div className="min-h-44 bg-[radial-gradient(ellipse_at_top,_rgba(243,107,53,0.12),_transparent_60%)] p-4 sm:p-5">
                  {state.active_runs.length > 0 ? (
                    <ul className="space-y-3">
                      {state.active_runs.slice(0, 3).map((run) => (
                        <li
                          key={run.id}
                          className="flex items-start gap-3 rounded-xl border border-white/10 bg-[#101114]/80 p-3"
                        >
                          <span className="mt-1 size-2 shrink-0 animate-pulse rounded-full bg-orange" aria-hidden="true" />
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-zinc-100">{run.goal}</p>
                            <p className="mt-1 text-[10px] capitalize text-zinc-400">
                              {run.status.replaceAll("_", " ")}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="flex h-full min-h-36 flex-col items-center justify-center text-center">
                      <span className="flex size-10 items-center justify-center rounded-full border border-orange/25 bg-orange/10 text-sm font-bold text-orange">
                        A
                      </span>
                      <p className="mt-3 text-sm font-semibold text-zinc-100">
                        {isConnected ? "Abija is ready to help" : "Abija is reconnecting"}
                      </p>
                      <p className="mt-1 max-w-sm text-xs leading-5 text-zinc-400">
                        {isConnected
                          ? `Ask a question or choose the next step for ${state.business.name}.`
                          : "Messaging returns as soon as the connection is back."}
                      </p>
                      <button
                        type="button"
                        onClick={onOpenChat}
                        className="mt-3 rounded-lg border border-white/10 px-3 py-1.5 text-[11px] font-semibold text-zinc-200 transition hover:bg-white/5"
                      >
                        Message Abija
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-col rounded-2xl border border-white/10 bg-[#151619] p-4 sm:p-5">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                    Suggested next step
                  </p>
                  <h2 className="mt-2 text-base font-semibold">{nextStep?.title}</h2>
                  <p className="mt-1 text-xs leading-5 text-zinc-400">{nextStep?.detail}</p>
                </div>
                <button
                  type="button"
                  onClick={nextStep?.onClick}
                  className="mt-auto self-start rounded-xl bg-orange px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-orange-hover"
                >
                  {nextStep?.action}
                </button>
              </div>
            </section>

            <section aria-label="Business progress" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <StatusCard label="Brand kit" value={brandKit ? `Version ${brandKit.version}` : "Not created"} />
              <StatusCard
                label="Website"
                value={websiteLabel}
                tone={websiteFailed ? "attention" : "neutral"}
              />
              <StatusCard
                label="Approvals"
                value={pendingApprovalCount > 0 ? `${pendingApprovalCount} to review` : "Nothing pending"}
              />
              <StatusCard
                label="Active tasks"
                value={activeRunCount > 0 ? `${activeRunCount} running` : "None running"}
              />
            </section>

            <section className="rounded-2xl border border-white/10 bg-[#151619] p-5 sm:p-6">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                    Made
                  </p>
                  <h2 className="mt-1 text-sm font-semibold">Your latest resources</h2>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenBuild("brand")}
                  className="text-xs font-semibold text-orange hover:text-orange-hover"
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
                  onClick={() => onOpenBuild("brand")}
                />
                <ResourceCard
                  title="Website"
                  detail={
                    siteBuild
                      ? `Build v${siteBuild.version} · ${deployedUrl ? "Live" : previewUrl ? "Preview" : siteBuild.build_status}`
                      : null
                  }
                  empty="No website build is available yet."
                  onClick={() => onOpenBuild("website")}
                />
              </div>
            </section>
          </>
        )}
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
    <div className="rounded-2xl border border-white/10 bg-[#151619] p-4">
      <p className="text-[11px] text-zinc-400">{label}</p>
      {/* Wrapping rather than truncating: a clipped "Website generation
          failed" reads as an ordinary status. */}
      <p
        className={`mt-2 break-words text-sm font-semibold leading-5 ${
          tone === "attention" ? "text-amber-300" : "text-zinc-100"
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
      className="min-w-0 rounded-xl border border-white/10 bg-[#101114] p-4 text-left transition hover:border-white/20"
    >
      <span className="text-xs font-semibold text-zinc-200">{title}</span>
      <span className="mt-2 block text-[11px] leading-5 text-zinc-400">{detail ?? empty}</span>
    </button>
  )
}
