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
import { BuildView } from "../chat/build-view"
import { BrandDeck } from "../chat/brand-deck"
import { ApprovalsDock } from "../chat/approvals-dock"
import { TopUpModal } from "../billing/topup-modal"
import { WorkspaceOnboarding } from "./workspace-onboarding"
import { WorkspaceHome, type WorkspaceHomeStatus } from "./workspace-home"
import { CommandPalette, type PaletteCommand } from "./command-palette"

type StudioDeckTab = "website" | "brand" | "approvals"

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
  const [mobileTab, setMobileTab] = useState<"chat" | "home" | "build">("build")
  const [workspaceView, setWorkspaceView] = useState<"home" | "build">("home")
  const [isPaletteOpen, setIsPaletteOpen] = useState(false)
  const [isApprovalsOpen, setIsApprovalsOpen] = useState(false)
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false)
  const [isMoreOpen, setIsMoreOpen] = useState(false)
  const [isChatOverlayOpen, setIsChatOverlayOpen] = useState(false)
  const [chatChips, setChatChips] = useState<string[]>([])
  const [overlayPos, setOverlayPos] = useState({ x: 0, y: 0 })
  const [overlaySize, setOverlaySize] = useState({ width: 420, height: 640 })
  const [isDraggingOverlay, setIsDraggingOverlay] = useState(false)
  const [studioTab, setStudioTab] = useState<StudioDeckTab>("website")
  const [isLaunching, setIsLaunching] = useState(false)
  const [isPublishing, setIsPublishing] = useState(false)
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
  const [publishEnabled, setPublishEnabled] = useState(false)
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
    startNewConversation,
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
          setPublishEnabled(
            process.env.NEXT_PUBLIC_WEBSITE_PUBLISH_ENABLED === "true" && res.publish_enabled,
          )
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
    setWorkspaceView("build")
    setMobileTab("build")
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

  const handlePublish = useCallback(async () => {
    if (!publishEnabled) return
    if (!businessId) {
      setWebsiteStatus("Business context missing")
      return
    }
    setIsPublishing(true)
    setWebsiteError(null)
    setWebsiteStatus("Website publishing")
    try {
      const result = await websitesApi.publish(businessId)
      setWebsiteStatus(`Website ${result.status}`)
      setStateReloadKey((key) => key + 1)
    } catch (error) {
      console.error("Website publish error:", error)
      setWebsiteStatus("Website publish failed")
      setWebsiteError("Could not publish this preview. Check your connection and try again.")
    } finally {
      setIsPublishing(false)
    }
  }, [businessId, publishEnabled])

  const handleNewConversation = useCallback(async () => {
    setDeployedUrl(null)
    setPreviewUrl(null)
    setWebsiteStatus(null)
    setWebsiteError(null)
    setWebsiteAttempts(0)
    setWebsiteLastAttempt(null)
    if (!businessId) return
    const nextConversation = await startNewConversation(businessId)
    if (nextConversation) setStateReloadKey((key) => key + 1)
  }, [businessId, startNewConversation])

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
        await approvalsApi.decide(
          projectId,
          item.id,
          decision,
          decision === "approved" ? item.summary : undefined,
        )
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
  const openWorkspaceView = (view: "home" | "build") => {
    setWorkspaceView(view)
    if (view === "build") {
      setIsChatOverlayOpen(false)
      setMobileTab("build")
    }
  }

  const openChatOverlay = useCallback((fromView?: "home" | "build") => {
    if (fromView === "build") {
      // In Build the chat is a docked column on desktop; on mobile it is the
      // Chat tab / sheet. Never open the Home overlay from Build.
      setMobileTab("chat")
      window.setTimeout(() => chatInputRef.current?.focus(), 0)
      return
    }
    setIsChatOverlayOpen(true)
    window.setTimeout(() => chatInputRef.current?.focus(), 50)
  }, [])

  const closeChatOverlay = useCallback(() => {
    setIsChatOverlayOpen(false)
    setIsDraggingOverlay(false)
  }, [])

  const handleOverlayDragStart = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    // Only the desktop floating window is draggable; the mobile sheet keeps
    // its handle as a visual affordance.
    if (window.innerWidth < 640) return
    event.preventDefault()
    const target = event.currentTarget.parentElement
    if (!target) return
    const rect = target.getBoundingClientRect()
    const offsetX = event.clientX - rect.left
    const offsetY = event.clientY - rect.top
    setOverlayPos({ x: rect.left, y: rect.top })
    setOverlaySize({ width: rect.width, height: rect.height })
    setIsDraggingOverlay(true)
    const onMove = (moveEvent: PointerEvent) => {
      const maxX = Math.max(8, window.innerWidth - rect.width - 8)
      const maxY = Math.max(8, window.innerHeight - rect.height - 8)
      setOverlayPos({
        x: Math.min(Math.max(moveEvent.clientX - offsetX, 8), maxX),
        y: Math.min(Math.max(moveEvent.clientY - offsetY, 8), maxY),
      })
    }
    const onUp = () => {
      setIsDraggingOverlay(false)
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
  }, [])

  const pinChatInstruction = useCallback((instruction: string) => {
    setChatChips((current) =>
      current.includes(instruction) ? current : [...current, instruction],
    )
  }, [])

  const removeChatChip = useCallback((chip: string) => {
    setChatChips((current) => current.filter((entry) => entry !== chip))
  }, [])


  // Approvals open automatically when something new starts waiting during a
  // paid run (Foundable pattern) — only surface once per new first item.
  const seenApprovalIdsRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    const ids = pendingApprovals.map((item) => item.id)
    const fresh = ids.filter((id) => !seenApprovalIdsRef.current.has(id))
    if (fresh.length > 0 && seenApprovalIdsRef.current.size > 0 && (state?.active_runs.length ?? 0) > 0) {
      setIsApprovalsOpen(true)
    }
    seenApprovalIdsRef.current = new Set(ids)
  }, [pendingApprovals, state?.active_runs.length])

  // ⌘K / Ctrl+K opens search from anywhere in the workspace.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()
        setIsPaletteOpen((open) => !open)
      }
      if (event.key === "Escape") {
        setIsApprovalsOpen(false)
        setIsMoreOpen(false)
        setIsAccountMenuOpen(false)
        setIsBusinessMenuOpen(false)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])

  const paletteCommands: PaletteCommand[] = [
    {
      id: "go-home",
      label: "Go to Home",
      hint: "Abija at work, approvals, resources",
      group: "Go to",
      run: () => openWorkspaceView("home"),
    },
    {
      id: "go-build-website",
      label: "Open Build — website preview",
      group: "Go to",
      run: () => {
        setStudioTab("website")
        openWorkspaceView("build")
      },
    },
    {
      id: "go-build-brand",
      label: "Open Build — brand deck",
      group: "Go to",
      run: () => {
        setStudioTab("brand")
        openWorkspaceView("build")
      },
    },
    {
      id: "open-approvals",
      label: `Approvals${pendingApprovals.length > 0 ? ` (${pendingApprovals.length} waiting)` : ""}`,
      group: "Go to",
      run: () => setIsApprovalsOpen(true),
    },
    {
      id: "message-abija",
      label: "Message Abija",
      group: "Actions",
      run: () => {
        if (workspaceView === "build") {
          setMobileTab("chat")
          window.setTimeout(() => chatInputRef.current?.focus(), 0)
        } else {
          openChatOverlay()
        }
      },
    },
    {
      id: "launch",
      label: mergedContext.ready_to_generate ? "Launch brand & website" : "Launch (finish your brief in chat first)",
      group: "Actions",
      run: () => {
        void handleLaunch()
      },
    },
    {
      id: "top-up",
      label: "Credits & plans — top up",
      group: "Actions",
      run: () => setIsTopUpOpen(true),
    },
    {
      id: "new-conversation",
      label: "New brief with Abija",
      group: "Actions",
      run: handleNewConversation,
    },
  ]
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
    <div className="flex h-screen w-full flex-col overflow-hidden bg-cream text-charcoal">
      {/* Top bar — Foundable pattern: switcher · Home/Build · tools · account */}
      <header className="flex h-[60px] shrink-0 items-center gap-2 border-b border-grey-200 bg-white px-3 sm:gap-3 sm:px-4">
        <Link
          href="/"
          className="shrink-0 text-base font-extrabold tracking-[-0.07em] text-charcoal sm:text-lg"
          aria-label="Cre8ive District home"
        >
          Cre<span className="text-orange">8</span>ive District
        </Link>

        {/* Business switcher */}
        <div className="relative min-w-0">
          <button
            ref={switcherButtonRef}
            type="button"
            onClick={() => setIsBusinessMenuOpen((v) => !v)}
            className="flex max-w-[170px] items-center gap-2 rounded-xl px-2.5 py-1.5 text-sm font-semibold text-charcoal transition hover:bg-cream/70 sm:max-w-[230px] cursor-pointer"
            title="Switch business"
            aria-haspopup="menu"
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
              {currentBusiness?.name ?? businessName ?? "New business"}
            </span>
            <svg className="size-3.5 shrink-0 text-grey-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>

          {isBusinessMenuOpen && (
            <>
              <div className="fixed inset-0 z-40" aria-hidden="true" onClick={() => setIsBusinessMenuOpen(false)} />
              <div
                id="business-switcher-menu"
                role="menu"
                aria-label="Your businesses"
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
                  Your businesses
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
                          role="menuitemradio"
                          aria-checked={isCurrent}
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
                              <path fillRule="evenodd" d="M16.704 5.29a1 1 0 010 1.42l-7.5 7.5a1 1 0 01-1.414 0l-3.5-3.5a1 1 0 111.414-1.42L8.5 12.086l6.793-6.796a1 1 0 011.411 0z" clipRule="evenodd" />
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
                    <span>+</span> {isBusinessFormOpen ? "Cancel setup" : "New business"}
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

        {/* Home / Build tabs */}
        <nav aria-label="Workspace" className="mx-auto hidden items-center gap-1 lg:flex">
          <button
            type="button"
            onClick={() => openWorkspaceView("home")}
            aria-current={workspaceView === "home" ? "page" : undefined}
            className={`rounded-full px-4 py-2 text-sm font-bold transition cursor-pointer ${
              workspaceView === "home"
                ? "bg-charcoal text-white shadow-xs"
                : "text-grey-600 hover:bg-cream/70 hover:text-charcoal"
            }`}
          >
            Home
          </button>
          <button
            type="button"
            onClick={() => openWorkspaceView("build")}
            aria-current={workspaceView === "build" ? "page" : undefined}
            className={`flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-bold transition cursor-pointer ${
              workspaceView === "build"
                ? "bg-charcoal text-white shadow-xs"
                : "text-grey-600 hover:bg-cream/70 hover:text-charcoal"
            }`}
          >
            Build
            {deployedUrl && <span className="size-1.5 rounded-full bg-emerald-400" aria-label="Website live" />}
          </button>
        </nav>

        {/* Tools: search, notifications, credits, account */}
        <div className="ml-auto flex items-center gap-1.5 lg:ml-0">
          <button
            type="button"
            onClick={() => setIsPaletteOpen(true)}
            aria-label="Search (Control K)"
            className="flex size-9 items-center justify-center rounded-full text-grey-600 transition hover:bg-cream/70 hover:text-charcoal cursor-pointer"
          >
            <svg className="size-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
          </button>

          <button
            type="button"
            onClick={() => setIsApprovalsOpen(true)}
            disabled={pendingApprovals.length === 0}
            aria-label={
              pendingApprovals.length === 0
                ? "Notifications — nothing waiting"
                : `Notifications — ${pendingApprovals.length} waiting for your OK`
            }
            className="relative flex size-9 items-center justify-center rounded-full text-grey-600 transition hover:bg-cream/70 hover:text-charcoal disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
          >
            <svg className="size-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
              <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
            </svg>
            {pendingApprovals.length > 0 && (
              <span className="absolute -right-0.5 -top-0.5 inline-flex min-w-4 items-center justify-center rounded-full bg-orange px-1 py-px text-[9px] font-black text-white ring-2 ring-white">
                {pendingApprovals.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setIsTopUpOpen(true)}
            disabled={!businessId}
            className="hidden items-center gap-1.5 rounded-full border border-grey-200 bg-cream/50 px-3 py-1.5 text-xs font-semibold text-charcoal transition hover:border-orange cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 sm:inline-flex"
            title="View plans & top up credits"
          >
            <span className="font-bold text-orange-hover">
              {credits !== null && credits !== undefined ? credits.toLocaleString() : "—"}
            </span>
            <span className="text-grey-500">credits</span>
            <span className="text-[11px] font-bold text-orange">+</span>
          </button>

          {session?.user && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsAccountMenuOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={isAccountMenuOpen}
                aria-controls="account-menu"
                className="flex size-9 items-center justify-center rounded-full bg-charcoal text-xs font-bold text-white transition hover:ring-2 hover:ring-orange/40 cursor-pointer"
                title={`Signed in as ${session.user.email ?? "Founder"}`}
                aria-label="Account menu"
              >
                {(session.user.name ?? session.user.email ?? "U").charAt(0).toUpperCase()}
              </button>
              {isAccountMenuOpen && (
                <>
                  <div className="fixed inset-0 z-40" aria-hidden="true" onClick={() => setIsAccountMenuOpen(false)} />
                  <div
                    id="account-menu"
                    role="menu"
                    aria-label="Account"
                    className="absolute right-0 z-50 mt-2 w-64 rounded-2xl border border-grey-200 bg-white p-2 shadow-[0_20px_50px_rgba(38,31,20,0.14)]"
                  >
                    <div className="px-2.5 py-2">
                      <p className="truncate text-xs font-bold text-charcoal">{session.user.name ?? "Founder"}</p>
                      <p className="truncate text-[11px] text-grey-500">{session.user.email ?? ""}</p>
                    </div>
                    <div className="border-t border-grey-100 px-2.5 py-2 text-xs text-grey-600">
                      <span className="font-bold text-charcoal">
                        {credits !== null && credits !== undefined ? credits.toLocaleString() : "—"}
                      </span>{" "}
                      credits ·{" "}
                      <button type="button" onClick={() => { setIsAccountMenuOpen(false); setIsTopUpOpen(true) }} className="font-bold text-orange-hover hover:underline cursor-pointer">
                        Top up
                      </button>
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => signOut({ callbackUrl: "/sign-in" })}
                      className="flex w-full items-center rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-charcoal transition hover:bg-cream/60 cursor-pointer"
                    >
                      Log out
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </header>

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

      {/* Home / Build bodies */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {workspaceView === "home" ? (
          <main aria-label="Home" className="min-w-0 flex-1">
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
              deployedUrl={publishEnabled ? deployedUrl : null}
              publishEnabled={publishEnabled}
              previewUrl={previewUrl}
              pendingApprovalCount={pendingApprovals.length}
              activeRunCount={state?.active_runs.length ?? 0}
              isConnected={isConnected}
              isThinking={isThinking}
              credits={credits ?? null}
              pendingApprovals={pendingApprovals}
              recentApprovals={recentApprovals}
              approvalLabel={approvalLabel}
              isActionable={isActionable}
              onApproveApproval={(item) => void handleApprovalDecision(item, "approved")}
              onRejectApproval={(item) => void handleApprovalDecision(item, "rejected")}
              approvalAction={approvalAction}
              approvalErrors={approvalErrors}
              onRetryApproval={retry}
              errorMessage={loadError ?? chatError}
              onRetry={handleRetryWorkspace}
              onCreateBusiness={openBusinessForm}
              onOpenBuild={() => openWorkspaceView("build")}
              onOpenChat={openChatOverlay}
              onTopUp={() => setIsTopUpOpen(true)}
            />
          </main>
        ) : (
          <>
            {/* Build: chat column (desktop) + canvas */}
            <aside
              aria-label="Chat with Abija"
              className={`min-h-0 flex-col border-r border-grey-200 lg:flex lg:w-[380px] lg:shrink-0 xl:w-[420px] ${
                mobileTab === "chat" ? "flex w-full" : "hidden"
              }`}
            >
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
                  selectionChips={chatChips}
                  onRemoveChip={removeChatChip}
                />
              </div>
            </aside>

            <main
              aria-label="Project canvas"
              className={`min-h-0 min-w-0 flex-1 flex-col ${mobileTab === "build" ? "flex" : "hidden"} lg:flex`}
            >
              <div className="shrink-0 border-b border-grey-200 bg-white px-4 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-full border border-grey-200 bg-cream/60 p-1" role="tablist" aria-label="Build board">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={studioTab === "website"}
                      onClick={() => setStudioTab("website")}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                        studioTab === "website" ? "bg-charcoal text-white shadow-xs" : "text-grey-600 hover:text-charcoal"
                      }`}
                    >
                      Website
                      {deployedUrl && <span className="ml-1.5 inline-block size-1.5 rounded-full bg-emerald-400" aria-label="Live" />}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={studioTab === "brand"}
                      onClick={() => setStudioTab("brand")}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                        studioTab === "brand" ? "bg-charcoal text-white shadow-xs" : "text-grey-600 hover:text-charcoal"
                      }`}
                    >
                      Brand
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={studioTab === "approvals"}
                      onClick={() => setStudioTab("approvals")}
                      className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                        studioTab === "approvals" ? "bg-charcoal text-white shadow-xs" : "text-grey-600 hover:text-charcoal"
                      }`}
                    >
                      Approvals
                      {pendingApprovals.length > 0 && (
                        <span className="inline-flex min-w-4 items-center justify-center rounded-full bg-orange px-1.5 py-0.5 text-[10px] font-black text-white">
                          {pendingApprovals.length}
                        </span>
                      )}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileTab("chat")}
                    className="rounded-lg border border-grey-200 bg-white px-3 py-1.5 text-xs font-semibold text-charcoal transition hover:bg-grey-100 lg:hidden cursor-pointer"
                  >
                    ← Chat
                  </button>
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-hidden">
                {studioTab === "website" ? (
                  <BuildView
                    context={mergedContext}
                    state={state}
                    deployedUrl={deployedUrl}
                    publishEnabled={publishEnabled}
                    previewUrl={previewUrl}
                    websiteStatus={websiteStatus}
                    websiteError={websiteError}
                    websiteAttempts={websiteAttempts}
                    websiteLastAttempt={websiteLastAttempt}
                    isLaunching={isLaunching}
                    isPublishing={isPublishing}
                    onLaunch={handleLaunch}
                    onPublish={handlePublish}
                    onPinInstruction={pinChatInstruction}
                    onOpenChat={() => openChatOverlay("build")}
                  />
                ) : studioTab === "brand" ? (
                  <div className="h-full overflow-y-auto p-4 sm:p-6">
                    <div className="mx-auto max-w-3xl">
                      <BrandDeck
                        context={mergedContext}
                        state={state}
                        onLaunch={handleLaunch}
                        isLaunching={isLaunching}
                        websiteStatus={websiteStatus}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="h-full overflow-y-auto p-4 sm:p-6">
                    <div className="mx-auto max-w-2xl">
                      <ApprovalsDock
                        pendingApprovals={pendingApprovals}
                        recentApprovals={recentApprovals}
                        approvalLabel={approvalLabel}
                        isActionable={isActionable}
                        onApprove={(item) => void handleApprovalDecision(item, "approved")}
                        onReject={(item) => void handleApprovalDecision(item, "rejected")}
                        approvalAction={approvalAction}
                        approvalErrors={approvalErrors}
                        onRetry={retry}
                        variant="review"
                      />
                    </div>
                  </div>
                )}
              </div>
            </main>
          </>
        )}
      </div>

      {/* Mobile bottom bar: Home / Build / Chat / More */}
      <nav
        aria-label="Workspace"
        className="flex shrink-0 items-stretch justify-around border-t border-grey-200 bg-white px-1 pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <button
          type="button"
          onClick={() => openWorkspaceView("home")}
          aria-current={workspaceView === "home" ? "page" : undefined}
          className={`flex flex-col items-center gap-0.5 rounded-xl px-4 py-2 text-[10px] font-bold transition cursor-pointer ${
            workspaceView === "home" ? "text-orange-hover" : "text-grey-500"
          }`}
        >
          <span className="text-base leading-none" aria-hidden="true">⌂</span>
          Home
        </button>
        <button
          type="button"
          onClick={() => openWorkspaceView("build")}
          aria-current={workspaceView === "build" ? "page" : undefined}
          className={`flex flex-col items-center gap-0.5 rounded-xl px-4 py-2 text-[10px] font-bold transition cursor-pointer ${
            workspaceView === "build" ? "text-orange-hover" : "text-grey-500"
          }`}
        >
          <span className="relative text-base leading-none" aria-hidden="true">
            ▦
            {deployedUrl && <span className="absolute -right-1.5 -top-1 size-2 rounded-full bg-emerald-500" />}
          </span>
          Build
        </button>
        <button
          type="button"
          onClick={() =>
            mobileTab === "chat"
              ? setMobileTab(workspaceView)
              : workspaceView === "build"
                ? openChatOverlay("build")
                : openChatOverlay()
          }
          className="relative flex flex-col items-center gap-0.5 rounded-xl px-4 py-2 text-[10px] font-bold text-grey-500 transition cursor-pointer"
        >
          <span className="text-base leading-none" aria-hidden="true">◎</span>
          Chat
          {(isThinking || pendingApprovals.length > 0) && (
            <span className="absolute right-2 top-1.5 size-2 rounded-full bg-orange" aria-label="Abija is working or something needs your OK" />
          )}
        </button>
        <button
          type="button"
          onClick={() => setIsMoreOpen(true)}
          className="relative flex flex-col items-center gap-0.5 rounded-xl px-4 py-2 text-[10px] font-bold text-grey-500 transition cursor-pointer"
        >
          <span className="text-base leading-none" aria-hidden="true">⋯</span>
          More
          {pendingApprovals.length > 0 && (
            <span className="absolute right-1.5 top-1 inline-flex min-w-4 items-center justify-center rounded-full bg-orange px-1 py-px text-[8px] font-black text-white">
              {pendingApprovals.length}
            </span>
          )}
        </button>
      </nav>

      {/* Chat overlay (Home) + drag handle sheet (mobile) */}
      {isChatOverlayOpen && workspaceView === "home" && (
        <>
          <div
            className="fixed inset-0 z-40 bg-charcoal/30 lg:hidden"
            aria-hidden="true"
            onClick={closeChatOverlay}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Chat with Abija"
            className="fixed inset-x-0 bottom-0 top-[8%] z-50 flex flex-col overflow-hidden rounded-t-3xl border border-grey-200 bg-white shadow-[0_-12px_50px_rgba(38,31,20,0.22)] sm:inset-x-auto sm:right-5 sm:top-auto sm:h-[min(640px,82vh)] sm:w-[420px] sm:rounded-3xl lg:bottom-5 lg:right-5 lg:top-auto"
            style={
              isDraggingOverlay
                ? { width: overlaySize.width, height: overlaySize.height, left: overlayPos.x, top: overlayPos.y, right: "auto", bottom: "auto" }
                : undefined
            }
          >
            <div
              className="flex shrink-0 cursor-grab items-center justify-center border-b border-grey-100 py-1.5 touch-none active:cursor-grabbing"
              onPointerDown={handleOverlayDragStart}
              aria-hidden="true"
            >
              <span className="h-1 w-10 rounded-full bg-grey-200" />
            </div>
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
              onClose={closeChatOverlay}
              selectionChips={chatChips}
              onRemoveChip={removeChatChip}
            />
          </div>
        </>
      )}

      {/* Approvals review modal (bell / dock) */}
      {isApprovalsOpen && (
        <div
          className="fixed inset-0 z-[110] flex items-end justify-center bg-charcoal/45 backdrop-blur-xs sm:items-center sm:p-6"
          role="presentation"
          onClick={() => setIsApprovalsOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Approvals — needs your OK"
            className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-grey-200 bg-cream/60 p-4 shadow-[0_24px_70px_rgba(38,31,20,0.22)] sm:rounded-3xl sm:p-6"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-orange-hover">Approvals</p>
                <h2 className="mt-0.5 text-lg font-extrabold tracking-tight text-charcoal">Needs your OK</h2>
              </div>
              <button
                type="button"
                onClick={() => setIsApprovalsOpen(false)}
                aria-label="Close approvals"
                className="flex size-9 items-center justify-center rounded-full border border-grey-200 bg-white text-charcoal transition hover:bg-grey-100 cursor-pointer"
              >
                <svg className="size-4" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M6 6l8 8M14 6l-8 8" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
                </svg>
              </button>
            </div>
            <ApprovalsDock
              pendingApprovals={pendingApprovals}
              recentApprovals={recentApprovals}
              approvalLabel={approvalLabel}
              isActionable={isActionable}
              onApprove={(item) => void handleApprovalDecision(item, "approved")}
              onReject={(item) => void handleApprovalDecision(item, "rejected")}
              approvalAction={approvalAction}
              approvalErrors={approvalErrors}
              onRetry={retry}
              variant="review"
            />
          </div>
        </div>
      )}

      {/* Mobile More sheet */}
      {isMoreOpen && (
        <div className="fixed inset-0 z-[110] lg:hidden" role="presentation">
          <div className="absolute inset-0 bg-charcoal/45" aria-hidden="true" onClick={() => setIsMoreOpen(false)} />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="More"
            className="absolute inset-x-0 bottom-0 max-h-[82vh] overflow-y-auto rounded-t-3xl border border-grey-200 bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-12px_50px_rgba(38,31,20,0.22)]"
          >
            <div className="mb-3 flex items-center justify-center" aria-hidden="true">
              <span className="h-1 w-10 rounded-full bg-grey-200" />
            </div>
            <div className="flex items-center justify-between px-1">
              <div className="min-w-0">
                <p className="truncate text-sm font-extrabold text-charcoal">
                  {currentBusiness?.name ?? businessName ?? "New business"}
                </p>
                <p className="text-[11px] text-grey-500">
                  {pendingApprovals.length > 0
                    ? `${pendingApprovals.length} waiting for your OK`
                    : typeof credits === "number"
                      ? `${credits.toLocaleString()} credits`
                      : "Cre8ive District workspace"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsMoreOpen(false)}
                aria-label="Close more menu"
                className="flex size-9 shrink-0 items-center justify-center rounded-full border border-grey-200 text-charcoal cursor-pointer"
              >
                <svg className="size-4" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M6 6l8 8M14 6l-8 8" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
                </svg>
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => { setIsMoreOpen(false); setIsPaletteOpen(true) }} className="rounded-2xl border border-grey-200 bg-cream/40 p-3.5 text-left cursor-pointer">
                <span className="block text-xs font-bold text-charcoal">Search</span>
                <span className="text-[11px] text-grey-500">Actions, businesses, pages</span>
              </button>
              <button type="button" onClick={() => { setIsMoreOpen(false); setIsApprovalsOpen(true) }} className="relative rounded-2xl border border-grey-200 bg-cream/40 p-3.5 text-left cursor-pointer">
                <span className="block text-xs font-bold text-charcoal">Approvals</span>
                <span className="text-[11px] text-grey-500">
                  {pendingApprovals.length > 0 ? `${pendingApprovals.length} waiting` : "Nothing waiting"}
                </span>
                {pendingApprovals.length > 0 && (
                  <span className="absolute right-3 top-3 inline-flex min-w-5 items-center justify-center rounded-full bg-orange px-1.5 py-0.5 text-[10px] font-black text-white">
                    {pendingApprovals.length}
                  </span>
                )}
              </button>
              <button type="button" onClick={() => { setIsMoreOpen(false); setIsTopUpOpen(true) }} className="rounded-2xl border border-grey-200 bg-cream/40 p-3.5 text-left cursor-pointer">
                <span className="block text-xs font-bold text-charcoal">Credits &amp; plans</span>
                <span className="text-[11px] text-grey-500">
                  {typeof credits === "number" ? `${credits.toLocaleString()} available · Top up` : "View plans"}
                </span>
              </button>
              <button type="button" onClick={() => { setIsMoreOpen(false); openBusinessForm() }} className="rounded-2xl border border-grey-200 bg-cream/40 p-3.5 text-left cursor-pointer">
                <span className="block text-xs font-bold text-charcoal">Switch business</span>
                <span className="text-[11px] text-grey-500">Or start a new one</span>
              </button>
              {deployedUrl && (
                <a href={deployedUrl} target="_blank" rel="noreferrer" className="rounded-2xl border border-grey-200 bg-cream/40 p-3.5 text-left">
                  <span className="block text-xs font-bold text-charcoal">Your website ↗</span>
                  <span className="block truncate text-[11px] text-grey-500">{deployedUrl}</span>
                </a>
              )}
              {session?.user && (
                <button type="button" onClick={() => signOut({ callbackUrl: "/sign-in" })} className="rounded-2xl border border-grey-200 bg-white p-3.5 text-left cursor-pointer">
                  <span className="block text-xs font-bold text-charcoal">Log out</span>
                  <span className="block truncate text-[11px] text-grey-500">{session.user.email ?? "Signed in"}</span>
                </button>
              )}
            </div>

            <p className="mt-4 px-1 text-center text-[11px] text-grey-400">
              Need help? Message Abija from the Chat tab — people answer.
            </p>
          </div>
        </div>
      )}

      {/* Floating Message Abija (Home, desktop) */}
      {workspaceView === "home" && !isChatOverlayOpen && (
        <button
          type="button"
          onClick={() => openChatOverlay()}
          aria-label={isThinking ? "Message Abija — Abija is working" : "Message Abija"}
          className="fixed bottom-20 right-4 z-40 flex items-center gap-2 rounded-full bg-charcoal px-4 py-3 text-sm font-bold text-white shadow-[0_12px_32px_rgba(38,31,20,0.28)] transition hover:bg-charcoal/90 lg:bottom-6 lg:right-6 cursor-pointer"
        >
          <span className="relative">
            ◎
            {(isThinking || pendingApprovals.length > 0) && (
              <span className="absolute -right-1.5 -top-1.5 size-2 rounded-full bg-orange" aria-hidden="true" />
            )}
          </span>
          Message Abija
        </button>
      )}

      <CommandPalette
        open={isPaletteOpen}
        onOpenChange={setIsPaletteOpen}
        commands={paletteCommands}
        businesses={myBusinesses}
        currentBusinessId={businessId}
        onSelectBusiness={handleSelectBusiness}
        onCreateBusiness={openBusinessForm}
        deployedUrl={publishEnabled ? deployedUrl : null}
      />

      <TopUpModal
        isOpen={isTopUpOpen}
        onClose={() => setIsTopUpOpen(false)}
        businessId={businessId ?? undefined}
        userEmail={session?.user?.email || "founder@cre8ivedistrict.com"}
        currentBalance={credits ?? 0}
      />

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
