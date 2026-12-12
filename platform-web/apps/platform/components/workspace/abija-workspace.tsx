"use client"

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react"
import Link from "next/link"
import { signOut, useSession } from "next-auth/react"
import { useSearchParams } from "next/navigation"
import {
  ApiError,
  approvalsApi,
  billingApi,
  businessesApi,
  conceptsApi,
  websitesApi,
  type Business,
  type ApprovalItem,
  type BusinessConceptStatus,
} from "@cre8ive/api-client"
import { useAbijaChat } from "../../hooks/use-abija-chat"
import { ChatWindow } from "../chat/chat-window"
import { BrandPreviewPane, type StudioDeckTab } from "../chat/brand-preview-pane"
import { TopUpModal } from "../billing/topup-modal"
import { WorkspaceOnboarding } from "./workspace-onboarding"
import { WorkspaceDetailsRail } from "./workspace-details-rail"
import { WorkspaceHome, type WorkspaceHomeStatus } from "./workspace-home"

interface AbijaWorkspaceProps {
  initialIdea?: string
  businessId?: string
}

export function AbijaWorkspace({
  businessId: explicitBusinessId,
  initialIdea: initialIdeaProp,
}: AbijaWorkspaceProps) {
  const { data: session, status: sessionStatus } = useSession()
  const searchParams = useSearchParams()
  const initialIdea =
    (searchParams?.get("idea")?.trim() ?? initialIdeaProp?.trim() ?? "") || undefined

  const sessionBusinessId =
    session?.accessToken
      ? ((session as unknown as Record<string, unknown>).business_id as string | undefined | null)
      : undefined
  const derivedBusinessId = explicitBusinessId || sessionBusinessId || null
  const [selectedBusinessId, setSelectedBusinessId] = useState<string | null>(null)
  const businessId = selectedBusinessId ?? derivedBusinessId
  const sessionUser = session?.user as Record<string, unknown> | undefined

  // ---- workspace-local UI state ----
  const [mobileTab, setMobileTab] = useState<"chat" | "home" | "build" | "vault">("chat")
  const [workspaceView, setWorkspaceView] = useState<"home" | "build">("home")
  const [studioTab, setStudioTab] = useState<StudioDeckTab>("website")
  const [isLaunching, setIsLaunching] = useState(false)
  const [isTopUpOpen, setIsTopUpOpen] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [isSubmittingOnboarding, setIsSubmittingOnboarding] = useState(false)
  const [onboardingError, setOnboardingError] = useState<string | null>(null)
  const switcherButtonRef = useRef<HTMLButtonElement>(null)
  const chatInputRef = useRef<HTMLTextAreaElement>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [stateReloadKey, setStateReloadKey] = useState(0)
  const [approvalAction, setApprovalAction] = useState<{
    id: string
    decision: "approved" | "rejected"
  } | null>(null)
  const [approvalErrors, setApprovalErrors] = useState<Record<string, string>>({})
  // A state flag is not enough to stop a double click in the same tick, so the
  // in-flight decision is also tracked in a ref.
  const approvalInFlightRef = useRef<string | null>(null)

  // Business switcher
  const [myBusinesses, setMyBusinesses] = useState<Business[]>([])
  const [isBusinessMenuOpen, setIsBusinessMenuOpen] = useState(false)
  const [isBusinessFormOpen, setIsBusinessFormOpen] = useState(false)
  const [newBusinessName, setNewBusinessName] = useState("")
  const [newBusinessIndustry, setNewBusinessIndustry] = useState("")
  const [businessFormError, setBusinessFormError] = useState<string | null>(null)
  const [isCreatingBusiness, setIsCreatingBusiness] = useState(false)

  // Website deployment tracking
  const [deployedUrl, setDeployedUrl] = useState<string | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  // null until a real status arrives; "Drafting in Chat" is a claim, not a default.
  const [websiteStatus, setWebsiteStatus] = useState<string | null>(null)
  const [websiteError, setWebsiteError] = useState<string | null>(null)
  const [websiteAttempts, setWebsiteAttempts] = useState(0)
  const [websiteLastAttempt, setWebsiteLastAttempt] = useState<string | null>(null)
  const [conceptStatus, setConceptStatus] = useState<BusinessConceptStatus | null>(null)
  const [conceptFeedback, setConceptFeedback] = useState("")
  const [conceptActionError, setConceptActionError] = useState<string | null>(null)
  const [isConceptActionPending, setIsConceptActionPending] = useState(false)

  // ---- ordered load: /state → /chat/resume ----
  const {
    state,
    conversation,
    pendingApprovals,
    recentApprovals,
    messages,
    streamingContent,
    context,
    isThinking,
    isConnected,
    error: chatError,
    retry,
    sendMessage,
    startConversation,
  } = useAbijaChat({
    businessId: businessId ?? "",
    initialIdea: initialIdea || null,
    deferResume: true,
    reloadToken: stateReloadKey,
  })

  const credits = state?.business?.credit_balance
  const currentBusiness = myBusinesses.find((b) => b.id === businessId)
  const businessName =
    state?.business?.name ??
    (sessionUser?.business_name as string | undefined) ??
    undefined

  // Sync live credit balance
  useEffect(() => {
    if (!businessId) return
    let cancelled = false
    billingApi
      .credits(businessId)
      .then(() => {
        // state.business.credit_balance is authoritative
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError("We couldn’t load your credit balance. Check your connection and try again.")
        }
      })
    return () => {
      cancelled = true
    }
  }, [businessId, reloadKey])

  // Website deployment status polling
  useEffect(() => {
    if (!businessId) return
    let cancelled = false
    const tick = () => {
      if (cancelled) return
      websitesApi
        .getStatus(businessId)
        .then((res) => {
          if (cancelled) return
          setWebsiteAttempts(res.attempt_count ?? 0)
          setWebsiteLastAttempt(res.last_attempt_at ?? null)
          if (res?.deployment_url && res.status === "deployed") {
            setDeployedUrl(res.deployment_url)
            setPreviewUrl(null)
            setWebsiteStatus("Website Deployed & Live")
            setWebsiteError(null)
          } else if (res?.status === "failed") {
            setDeployedUrl(null)
            setWebsiteStatus("Website generation failed")
            setWebsiteError(
              res.last_error ?? "Website generation failed. Retry the job or contact support."
            )
          } else if (res?.status) {
            setDeployedUrl(null)
            setWebsiteStatus(`Website ${res.status}`)
            setWebsiteError(res.last_error ?? null)
          }
        })
        .catch(() => {
          if (!cancelled) setWebsiteError("Couldn’t check website status. We’ll keep trying.")
        })
    }
    tick()
    const timer = window.setInterval(tick, 2500)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [businessId])

  useEffect(() => {
    if (!businessId) {
      setConceptStatus(null)
      return
    }
    let cancelled = false
    const refresh = () => {
      conceptsApi.getStatus(businessId).then((result) => {
        if (!cancelled) setConceptStatus(result)
      }).catch(() => undefined)
    }
    refresh()
    const timer = window.setInterval(refresh, 4000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [businessId, reloadKey])

  const handleConceptDecision = useCallback(async (decision: "approved" | "revise") => {
    const concept = conceptStatus?.concept
    if (!businessId || !concept) return
    setIsConceptActionPending(true)
    setConceptActionError(null)
    try {
      await conceptsApi.decide(businessId, concept.id, decision, conceptFeedback.trim() || undefined)
      setConceptFeedback("")
      setConceptStatus(await conceptsApi.getStatus(businessId))
    } catch (error) {
      setConceptActionError(error instanceof Error ? error.message : "Could not update this concept.")
    } finally {
      setIsConceptActionPending(false)
    }
  }, [businessId, conceptFeedback, conceptStatus])

  // Sync website status from state projection
  useEffect(() => {
    const build = state?.latest_site_build
    const website = state?.website
    if (website?.deployment_url) {
      setDeployedUrl(website.deployment_url)
    } else {
      setDeployedUrl(null)
    }
    setPreviewUrl(build?.preview_url ?? null)
    if (build) {
      if (build.build_status === "published" && (build.published_url || website?.deployment_url)) {
        setDeployedUrl(build.published_url ?? website?.deployment_url ?? null)
        setWebsiteStatus("Website Deployed & Live")
      } else if (build.build_status === "published") {
        setWebsiteStatus("Website deployed; URL unavailable")
      } else {
        setWebsiteStatus(`Website ${build.build_status}`)
      }
      setWebsiteError(build.build_error ?? null)
    } else if (website) {
      setWebsiteStatus(`Website ${website.status}`)
    }
  }, [state?.latest_site_build, state?.website])

  const refreshBusinesses = useCallback(() => {
    if (sessionStatus === "authenticated" && session?.user) {
      businessesApi
        .list()
        .then((list) => {
          if (Array.isArray(list)) setMyBusinesses(list)
        })
        .catch(() =>
          setLoadError("We couldn’t load your businesses. Check your connection and try again.")
        )
    }
  }, [session, sessionStatus])

  useEffect(() => {
    refreshBusinesses()
  }, [refreshBusinesses, businessId, reloadKey])

  // ---- approval labels ----
  function approvalLabel(item: ApprovalItem): string {
    if (item.decision === null) return "Needs Your OK"
    if (item.decision === "approved" && item.executed_at === null) return "Approved — Executing"
    if (
      item.decision === "approved" &&
      item.executed_at != null &&
      item.execution_status === "succeeded"
    )
      return "Completed"
    if (item.decision === "approved" && item.execution_status === "failed") return "Execution Failed"
    if (item.decision === "rejected") return "Rejected"
    if (item.decision === "expired") return "Expired"
    return "Unknown"
  }

  function isActionable(item: ApprovalItem): boolean {
    return item.decision === null || (item.decision === "approved" && item.execution_status === "failed")
  }

  // ---- mutators ----
  const handleLaunch = useCallback(async () => {
    if (!businessId) {
      setWebsiteStatus("Business context missing")
      return
    }
    setIsLaunching(true)
    setWebsiteError(null)
    setWebsiteStatus("Website queued")
    setStudioTab("website")
    sendMessage("Yes, launch my brand and deploy my website!")
    try {
      const isRetry = websiteStatus === "Website generation failed"
      const res = isRetry
        ? await websitesApi.retry(businessId)
        : await websitesApi.generateAndDeploy(businessId)
      setWebsiteStatus(
        res?.status === "queued"
          ? "Website queued"
          : `Website ${res?.status ?? "status unavailable"}`
      )
    } catch (err) {
      console.error("Website launch error:", err)
      setWebsiteStatus("Website launch failed")
      setWebsiteError("Could not start website generation. Please try again.")
    } finally {
      setIsLaunching(false)
    }
  }, [businessId, sendMessage, websiteStatus])

  const handleNewConversation = useCallback(() => {
    setDeployedUrl(null)
    setPreviewUrl(null)
    setWebsiteStatus(null)
    setWebsiteError(null)
    setWebsiteAttempts(0)
    setWebsiteLastAttempt(null)
    setReloadKey((k) => k + 1)
  }, [])

  const handleSelectBusiness = useCallback((nextBusinessId: string) => {
    setSelectedBusinessId(nextBusinessId)
    setIsBusinessMenuOpen(false)
    setIsBusinessFormOpen(false)
    setBusinessFormError(null)
    setDeployedUrl(null)
    setPreviewUrl(null)
    setWebsiteStatus(null)
    setWebsiteError(null)
    setWebsiteAttempts(0)
    setWebsiteLastAttempt(null)
    setReloadKey((k) => k + 1)
  }, [])

  const handleCreateBusiness = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      const name = newBusinessName.trim()
      if (!name) return
      setIsCreatingBusiness(true)
      setBusinessFormError(null)
      try {
        const business = await businessesApi.create({
          name,
          industry: newBusinessIndustry.trim() || undefined,
        })
        setMyBusinesses((current) => [
          business,
          ...current.filter((item) => item.id !== business.id),
        ])
        setSelectedBusinessId(business.id)
        setIsBusinessMenuOpen(false)
        setIsBusinessFormOpen(false)
        setNewBusinessName("")
        setNewBusinessIndustry("")
        setDeployedUrl(null)
        setPreviewUrl(null)
        setWebsiteStatus(null)
        setWebsiteError(null)
        setWebsiteAttempts(0)
        setWebsiteLastAttempt(null)
        setReloadKey((k) => k + 1)
      } catch (err) {
        // A thrown error can name a DB column or a failing endpoint; log that
        // and keep the form copy stable.
        console.error("[workspace] creating a workspace failed", err)
        setBusinessFormError(
          err instanceof TypeError
            ? "We couldn’t reach the server. Check your connection and try again."
            : "We couldn’t create this workspace. Try again in a moment."
        )
      } finally {
        setIsCreatingBusiness(false)
      }
    },
    [newBusinessName, newBusinessIndustry]
  )

  const handleOnboardingSubmit = useCallback(
    async (idea: string) => {
      if (!businessId) {
        setOnboardingError("Your business workspace isn’t ready yet. Please refresh and try again.")
        return
      }

      setIsSubmittingOnboarding(true)
      setOnboardingError(null)
      try {
        const response = await startConversation(idea, businessId)
        if (!response) {
          setOnboardingError("We couldn’t start your workspace. Please try submitting again.")
        }
      } catch (error) {
        console.error("Workspace onboarding failed:", error)
        setOnboardingError("We couldn’t save your details. Please try again.")
      } finally {
        setIsSubmittingOnboarding(false)
      }
    },
    [businessId, startConversation]
  )

  // Approve/Reject POST the decision, then re-read /state so the item moves
  // from "Needs Your OK" to "Recent Decisions" with the server's verdict.
  const handleApprovalDecision = useCallback(
    async (item: ApprovalItem, decision: "approved" | "rejected") => {
      const projectId = state?.project_id
      if (!projectId) {
        setApprovalErrors((prev) => ({
          ...prev,
          [item.id]: "This workspace isn’t linked to a project yet, so this item can’t be decided here.",
        }))
        return
      }
      if (approvalInFlightRef.current) return
      approvalInFlightRef.current = item.id

      setApprovalAction({ id: item.id, decision })
      setApprovalErrors((prev) => {
        const next = { ...prev }
        delete next[item.id]
        return next
      })

      try {
        await approvalsApi.decide(projectId, item.id, decision)
        setStateReloadKey((k) => k + 1)
      } catch (err) {
        // A thrown error can name an endpoint or a status line; log that and
        // keep the card copy stable.
        console.error("[workspace] deciding an approval failed", err)
        const status = err instanceof ApiError ? err.status : 0
        if (status === 404 || status === 409) {
          setApprovalErrors((prev) => ({
            ...prev,
            [item.id]: "This item was already decided or no longer exists. Refreshing your approvals.",
          }))
          setStateReloadKey((k) => k + 1)
        } else {
          setApprovalErrors((prev) => ({
            ...prev,
            [item.id]:
              decision === "approved"
                ? "We couldn’t approve this item. Check your connection and try again."
                : "We couldn’t reject this item. Check your connection and try again.",
          }))
        }
      } finally {
        approvalInFlightRef.current = null
        setApprovalAction(null)
      }
    },
    [state?.project_id]
  )

  // Re-runs every workspace read: /state → /chat/resume, the business list and
  // the credit balance. Distinct from `retry`, which retries one approval.
  const handleRetryWorkspace = useCallback(() => {
    setLoadError(null)
    setStateReloadKey((k) => k + 1)
    setReloadKey((k) => k + 1)
  }, [])

  const openBusinessForm = useCallback(() => {
    setIsBusinessMenuOpen(true)
    setIsBusinessFormOpen(true)
    setBusinessFormError(null)
  }, [])

  const showOnboarding =
    !!businessId &&
    state?.business.id === businessId &&
    !state.active_conversation &&
    !conversation

  const mergedContext = {
    ...context,
    business_name: context.business_name || businessName,
    industry: context.industry || currentBusiness?.industry || undefined,
    ready_to_generate: Boolean(context.ready_to_generate || state?.latest_brand_kit),
  }
  const workflow = [
    { label: "Understand your business", done: Boolean(state?.business.description || context.description) },
    { label: "Create your brand", done: Boolean(state?.latest_brand_kit) },
    { label: "Build your website", done: Boolean(deployedUrl) },
  ]
  const currentWorkflowStep = workflow.findIndex((step) => !step.done)
  const currentFocus =
    pendingApprovals.length > 0
      ? "Review an item that needs your OK"
      : currentWorkflowStep === 0
        ? "Get to know your business"
        : currentWorkflowStep === 1
          ? "Shape your brand identity"
          : currentWorkflowStep === 2
            ? "Create your business website"
            : "Your website is live"
  const openWorkspaceView = (view: "home" | "build") => {
    setWorkspaceView(view)
    setMobileTab(view)
  }
  // "No business", "still loading" and "the load failed" must not all read as
  // an error, so the pane is told which one it is.
  const workspaceStatus: WorkspaceHomeStatus = !businessId
    ? "no-business"
    : state
      ? "ready"
      : loadError || chatError
        ? "error"
        : "loading"

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-[#101114]">
      {/* Top Studio Bar */}
      <header className="flex min-h-[60px] shrink-0 flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#151619] px-4 py-2 text-white sm:px-6 lg:h-[60px] lg:flex-nowrap lg:py-0">
        {/* Left: Wordmark + Workspace Switcher */}
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href="/"
            className="shrink-0 text-base sm:text-lg font-extrabold tracking-[-0.07em] text-white"
          >
            Cre<span className="text-orange">8</span>ive District
          </Link>

          <span className="hidden sm:inline text-zinc-600" aria-hidden="true">
            /
          </span>

          {/* Business Workspace Switcher */}
          <div className="relative min-w-0">
            <button
              ref={switcherButtonRef}
              type="button"
              onClick={() => setIsBusinessMenuOpen((v) => !v)}
              className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-zinc-100 transition hover:border-white/20 hover:bg-white/10 cursor-pointer max-w-[180px] sm:max-w-[230px]"
              title="Switch business workspace"
              aria-haspopup="true"
              aria-expanded={isBusinessMenuOpen}
              aria-controls="business-switcher-menu"
              onKeyDown={(event) => {
                if (event.key === "Escape" && isBusinessMenuOpen) {
                  event.stopPropagation()
                  setIsBusinessMenuOpen(false)
                }
              }}
            >
              <span className="size-2 shrink-0 rounded-full bg-orange" aria-hidden="true" />
              <span className="truncate">
                {currentBusiness?.name ?? businessName ?? "My Workspace"}
              </span>
              <svg
                className="size-3.5 shrink-0 text-zinc-400"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                aria-hidden="true"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>

            {isBusinessMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  aria-hidden="true"
                  onClick={() => setIsBusinessMenuOpen(false)}
                />
                <div
                  id="business-switcher-menu"
                  className="absolute left-0 z-50 mt-2 w-72 rounded-2xl border border-grey-200 bg-white p-2 shadow-[0_20px_50px_rgba(38,31,20,0.14)]"
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      event.stopPropagation()
                      setIsBusinessMenuOpen(false)
                      switcherButtonRef.current?.focus()
                    }
                  }}
                >
                  <div className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-grey-400">
                    Your Businesses
                  </div>
                  <div className="max-h-56 space-y-0.5 overflow-y-auto">
                    {myBusinesses.length === 0 ? (
                      <div className="px-2.5 py-2 text-xs text-grey-600">No businesses yet</div>
                    ) : (
                      myBusinesses.map((biz) => {
                        const isCurrent = biz.id === businessId
                        return (
                          <button
                            key={biz.id}
                            type="button"
                            onClick={() => handleSelectBusiness(biz.id)}
                            className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                              isCurrent
                                ? "bg-orange-light font-bold text-orange-hover"
                                : "text-charcoal hover:bg-cream/60"
                            }`}
                          >
                            <div className="min-w-0 flex-1 pr-2">
                              <div className="truncate font-semibold">{biz.name}</div>
                              <div className="text-[10px] text-grey-500">
                                {biz.industry || "General"} · {biz.credit_balance ?? credits ?? 0} credits
                              </div>
                            </div>
                            {isCurrent && (
                              <svg className="size-4 shrink-0 text-orange" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                                <path
                                  fillRule="evenodd"
                                  d="M16.704 5.29a1 1 0 010 1.42l-7.5 7.5a1 1 0 01-1.414 0l-3.5-3.5a1 1 0 111.414-1.42L8.5 12.086l6.793-6.796a1 1 0 011.411 0z"
                                  clipRule="evenodd"
                                />
                              </svg>
                            )}
                          </button>
                        )
                      })
                    )}
                  </div>

                  <div className="mt-1.5 border-t border-grey-100 pt-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setIsBusinessFormOpen((v) => !v)
                        setBusinessFormError(null)
                      }}
                      className="flex w-full items-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-bold text-orange-hover transition-colors hover:bg-orange-light cursor-pointer"
                    >
                      <span>+</span> {isBusinessFormOpen ? "Cancel setup" : "New business workspace"}
                    </button>

                    {isBusinessFormOpen && (
                      <form onSubmit={handleCreateBusiness} className="space-y-2.5 px-2.5 pb-2 pt-1.5">
                        <label className="block text-[11px] font-semibold text-grey-600">
                          Business name
                          <input
                            autoFocus
                            required
                            maxLength={200}
                            value={newBusinessName}
                            onChange={(e) => setNewBusinessName(e.target.value)}
                            placeholder="e.g. Lagos Threads"
                            className="mt-1 w-full rounded-lg border border-grey-200 px-2.5 py-1.5 text-xs text-charcoal outline-none focus:border-orange"
                          />
                        </label>
                        <label className="block text-[11px] font-semibold text-grey-600">
                          Industry <span className="font-normal text-grey-400">(optional)</span>
                          <input
                            maxLength={80}
                            value={newBusinessIndustry}
                            onChange={(e) => setNewBusinessIndustry(e.target.value)}
                            placeholder="e.g. Fashion"
                            className="mt-1 w-full rounded-lg border border-grey-200 px-2.5 py-1.5 text-xs text-charcoal outline-none focus:border-orange"
                          />
                        </label>
                        {businessFormError && (
                          <p role="alert" className="text-[11px] text-error">
                            {businessFormError}
                          </p>
                        )}
                        <button
                          type="submit"
                          disabled={isCreatingBusiness || !newBusinessName.trim()}
                          className="w-full rounded-lg bg-orange px-3 py-2 text-xs font-bold text-white transition hover:bg-orange-hover disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                        >
                          {isCreatingBusiness ? "Creating…" : "Create workspace"}
                        </button>
                      </form>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        <nav aria-label="Workspace navigation" className="hidden items-center gap-1 lg:flex">
          <button
            type="button"
            onClick={() => openWorkspaceView("home")}
            aria-current={workspaceView === "home" ? "page" : undefined}
            className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
              workspaceView === "home" ? "bg-white/10 text-white" : "text-zinc-400 hover:text-white"
            }`}
          >
            Home
          </button>
          <button
            type="button"
            onClick={() => openWorkspaceView("build")}
            aria-current={workspaceView === "build" ? "page" : undefined}
            className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
              workspaceView === "build" ? "bg-white/10 text-white" : "text-zinc-400 hover:text-white"
            }`}
          >
            Build
          </button>
        </nav>

        {/* Mobile workspace tabs */}
        <nav
          aria-label="Workspace panels"
          className="order-3 flex basis-full justify-center rounded-xl border border-white/10 bg-white/5 p-0.5 text-[11px] font-semibold lg:order-none lg:hidden lg:basis-auto"
        >
          <button
            type="button"
            onClick={() => setMobileTab("chat")}
            aria-current={mobileTab === "chat" ? "page" : undefined}
            className={`rounded-lg px-3 py-1 transition-all cursor-pointer ${
              mobileTab === "chat" ? "bg-zinc-700 text-white shadow-2xs" : "text-zinc-400"
            }`}
          >
            Abija
          </button>
          <button
            type="button"
            onClick={() => openWorkspaceView("home")}
            aria-current={mobileTab === "home" ? "page" : undefined}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1 transition-all cursor-pointer ${
              mobileTab === "home" ? "bg-zinc-700 text-white shadow-2xs" : "text-zinc-400"
            }`}
          >
            Home
          </button>
          <button
            type="button"
            onClick={() => openWorkspaceView("build")}
            aria-current={mobileTab === "build" ? "page" : undefined}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1 transition-all cursor-pointer ${
              mobileTab === "build" ? "bg-zinc-700 text-white shadow-2xs" : "text-zinc-400"
            }`}
          >
            Build
          </button>
          <button
            type="button"
            onClick={() => setMobileTab("vault")}
            aria-current={mobileTab === "vault" ? "page" : undefined}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1 transition-all cursor-pointer ${
              mobileTab === "vault" ? "bg-zinc-700 text-white shadow-2xs" : "text-zinc-400"
            }`}
          >
            Vault
            {pendingApprovals.length > 0 && (
              <span className="size-1.5 rounded-full bg-orange" aria-label="Pending approvals" />
            )}
          </button>
        </nav>

        {/* Right Actions */}
        <div className="ml-auto flex items-center gap-2 sm:gap-2.5">
          {pendingApprovals.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setStudioTab("approvals")
                openWorkspaceView("build")
              }}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-orange/30 bg-orange/10 px-3 py-1.5 text-xs font-bold text-orange transition hover:bg-orange/15 cursor-pointer"
            >
              <span className="size-1.5 rounded-full bg-orange animate-pulse" />
              {pendingApprovals.length} needs OK
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsTopUpOpen(true)}
            disabled={!businessId}
            className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white transition hover:border-orange hover:bg-white/10 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
            title="View plans & top up credits"
          >
            <span className="font-bold text-orange">
              {credits !== null && credits !== undefined ? credits : "—"}
            </span>
            <span className="hidden sm:inline text-grey-600">credits</span>
            <span className="text-[11px] font-bold text-orange-hover">+</span>
          </button>

          <button
            type="button"
            onClick={handleNewConversation}
            className="hidden sm:inline-flex items-center rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-zinc-100 transition hover:bg-white/10 cursor-pointer"
          >
            + New Brand
          </button>

          {session?.user && (
            <button
              type="button"
              onClick={() => signOut({ callbackUrl: "/sign-in" })}
              className="flex size-8 items-center justify-center rounded-full bg-zinc-700 text-xs font-bold text-white transition hover:ring-2 hover:ring-orange/40 cursor-pointer"
              title={`Signed in as ${session.user.email ?? "Founder"} · Click to sign out`}
              aria-label="Sign out"
            >
              {(session.user.name ?? session.user.email ?? "U").charAt(0).toUpperCase()}
            </button>
          )}
        </div>
      </header>

      {/* Connection / Load Error Banner */}
      {loadError && (
        <div
          role="alert"
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-error/20 bg-error/5 px-4 py-2 text-xs text-charcoal sm:px-6"
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => {
              setLoadError(null)
              setReloadKey((k) => k + 1)
            }}
            className="rounded-lg border border-grey-200 bg-white px-2.5 py-1 text-xs font-semibold text-charcoal hover:bg-grey-100 cursor-pointer"
          >
            Try again
          </button>
        </div>
      )}

      {/* Three-part project workspace: Abija, project canvas, and business resources. */}
      <div className="flex min-h-0 flex-1 overflow-hidden bg-[#101114]">
        <aside
          aria-label="Abija assistant and workflow"
          className={`min-h-0 min-w-0 flex-col border-r border-white/10 lg:flex lg:w-[380px] lg:shrink-0 xl:w-[420px] ${
            mobileTab === "chat" ? "flex w-full" : "hidden"
          }`}
        >
          <div className="shrink-0 border-b border-white/10 bg-[#151619] p-4 text-white">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="flex size-8 items-center justify-center rounded-full bg-orange/15 text-xs font-bold text-orange">
                  A
                </span>
                <div>
                  <p className="text-xs font-semibold">Abija <span className="font-normal text-zinc-400">· AI Agent</span></p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-[10px] text-zinc-400">
                    <span className={`size-1.5 rounded-full ${isConnected ? "bg-emerald-400" : "bg-amber-400"}`} />
                    {isConnected ? "Connected" : "Connecting"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleNewConversation}
                className="rounded-lg border border-white/10 px-2.5 py-1.5 text-[10px] font-medium text-zinc-300 transition hover:bg-white/5"
              >
                New brief
              </button>
            </div>

            <div className="mt-4 rounded-xl border border-white/10 bg-[#1B1C20] p-3">
              <p className="text-[10px] font-medium text-zinc-400">Current focus</p>
              <p className="mt-1 text-xs font-semibold text-zinc-100">{currentFocus}</p>
            </div>

            <div className="mt-4">
              <div className="flex items-center justify-between">
                <h2 className="text-[11px] font-semibold text-zinc-200">Task workflow</h2>
                <span className="text-[10px] text-zinc-500">Build</span>
              </div>
              <ol className="mt-2 space-y-1">
                {workflow.map((step, index) => {
                  const isCurrent = !step.done && index === currentWorkflowStep
                  return (
                    <li
                      key={step.label}
                      className={`flex items-center gap-2.5 rounded-lg px-2 py-2 text-[11px] ${
                        isCurrent ? "bg-white/5 text-white" : step.done ? "text-zinc-300" : "text-zinc-500"
                      }`}
                    >
                      <span
                        className={`flex size-4 shrink-0 items-center justify-center rounded-full border text-[9px] ${
                          step.done
                            ? "border-emerald-400 bg-emerald-400 text-zinc-950"
                            : isCurrent
                              ? "border-orange text-orange"
                              : "border-zinc-600 text-zinc-500"
                        }`}
                        aria-hidden="true"
                      >
                        {step.done ? "✓" : index + 1}
                      </span>
                      <span className="flex-1">{step.label}</span>
                      {isCurrent && <span className="text-[9px] uppercase tracking-wide text-orange">Now</span>}
                    </li>
                  )
                })}
              </ol>
            </div>
          </div>

          <div className="min-h-0 flex-1">
            <ChatWindow
              messages={messages}
              streamingContent={streamingContent}
              context={mergedContext}
              isThinking={isThinking}
              isConnected={isConnected}
              error={chatError}
              onSendMessage={sendMessage}
              onRestartChat={handleNewConversation}
              onInputRef={(input) => {
                chatInputRef.current = input
              }}
            />
          </div>
        </aside>

        <main
          aria-label="Workspace home"
          className={`min-h-0 min-w-0 flex-col ${
            mobileTab === "home" ? "flex w-full" : "hidden"
          } ${workspaceView === "home" ? "lg:flex lg:flex-1" : "lg:hidden"}`}
        >
          <WorkspaceHome
            state={state}
            conceptStatus={conceptStatus}
            conceptFeedback={conceptFeedback}
            conceptActionError={conceptActionError}
            conceptActionPending={isConceptActionPending}
            onConceptFeedbackChange={setConceptFeedback}
            onApproveConcept={() => void handleConceptDecision("approved")}
            onReviseConcept={() => void handleConceptDecision("revise")}
            status={workspaceStatus}
            websiteStatus={websiteStatus}
            deployedUrl={deployedUrl}
            previewUrl={previewUrl}
            pendingApprovalCount={pendingApprovals.length}
            activeRunCount={state?.active_runs.length ?? 0}
            isConnected={isConnected}
            errorMessage={loadError ?? chatError}
            onRetry={handleRetryWorkspace}
            onCreateBusiness={openBusinessForm}
            onOpenBuild={(tab) => {
              setStudioTab(tab)
              openWorkspaceView("build")
            }}
            onOpenChat={() => {
              setMobileTab("chat")
              window.setTimeout(() => chatInputRef.current?.focus(), 0)
            }}
          />
        </main>

        <main
          aria-label="Project canvas"
          className={`min-h-0 min-w-0 flex-col ${
            mobileTab === "build" ? "flex w-full" : "hidden"
          } ${workspaceView === "build" ? "lg:flex lg:flex-1" : "lg:hidden"}`}
        >
          <BrandPreviewPane
            context={mergedContext}
            onLaunch={handleLaunch}
            isLaunching={isLaunching}
            deployedUrl={deployedUrl}
            previewUrl={previewUrl}
            websiteStatus={websiteStatus}
            websiteError={websiteError}
            websiteAttempts={websiteAttempts}
            websiteLastAttempt={websiteLastAttempt}
            state={state}
            pendingApprovals={pendingApprovals}
            recentApprovals={recentApprovals}
            approvalLabel={approvalLabel}
            isActionable={isActionable}
            onApprove={(item) => void handleApprovalDecision(item, "approved")}
            onReject={(item) => void handleApprovalDecision(item, "rejected")}
            approvalAction={approvalAction}
            approvalErrors={approvalErrors}
            onRetry={retry}
            activeTab={studioTab}
            onTabChange={setStudioTab}
          />
        </main>

        <div className={`min-h-0 min-w-0 lg:flex lg:w-[250px] lg:shrink-0 xl:w-[280px] ${
          mobileTab === "vault" ? "flex w-full" : "hidden"
        }`}>
          <WorkspaceDetailsRail
            state={state}
            status={workspaceStatus}
            websiteStatus={websiteStatus}
            deployedUrl={deployedUrl}
            pendingApprovalCount={pendingApprovals.length}
            activeRunCount={state?.active_runs.length ?? 0}
          />
        </div>
      </div>

      {/* Credit Top-Up Modal */}
      <TopUpModal
        isOpen={isTopUpOpen}
        onClose={() => setIsTopUpOpen(false)}
        businessId={businessId ?? undefined}
        userEmail={session?.user?.email || "founder@cre8ivedistrict.com"}
        currentBalance={credits ?? 0}
      />

      {/* Brand-Matched Onboarding Modal */}
      {showOnboarding && (
        <WorkspaceOnboarding
          initialIdea={initialIdea}
          isSubmitting={isSubmittingOnboarding}
          error={onboardingError}
          onSubmit={handleOnboardingSubmit}
        />
      )}
    </div>
  )
}
