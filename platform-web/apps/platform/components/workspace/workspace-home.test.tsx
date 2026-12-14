import { act, fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import type { WorkspaceState } from "@cre8ive/api-client"
import { WorkspaceHome } from "./workspace-home"

const state: WorkspaceState = {
  business: {
    id: "business-1",
    name: "Lagos Coffee",
    slug: "lagos-coffee",
    description: "Neighborhood coffee shop",
    industry: "Food",
    location: null,
    contact_phone: null,
    contact_email: null,
    plan: "free",
    credit_balance: 50,
    status: "onboarding",
    preferences: {},
  },
  project_id: null,
  latest_brand_kit: null,
  latest_site_build: null,
  active_runs: [],
  brand: null,
  website: null,
  active_conversation: null,
  pending_approvals: [],
  pending_approval_count: 0,
  recent_approvals: [],
}

const baseProps = {
  deployedUrl: null,
  previewUrl: null,
  pendingApprovalCount: 0,
  activeRunCount: 0,
  isConnected: true,
  onRetry: vi.fn(),
  onCreateBusiness: vi.fn(),
  onOpenBuild: vi.fn(),
}

describe("WorkspaceHome", () => {
  it("leads with Abija's card, the approvals dock, and a grounded next step", () => {
    const onOpenChat = vi.fn()
    render(
      <WorkspaceHome
        {...baseProps}
        state={state}
        status="ready"
        websiteStatus="Drafting in Chat"
        onOpenChat={onOpenChat}
      />,
    )

    expect(screen.getByRole("heading", { name: "Lagos Coffee" })).toBeTruthy()
    // Abija card
    expect(screen.getByText("Your brand partner")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Message Abija" })).toBeTruthy()
    // Approvals dock — honest empty state
    expect(screen.getByText("Nothing waiting for your OK")).toBeTruthy()
    // Resources — honest empty states
    expect(screen.getByText("No brand kit has been created yet.")).toBeTruthy()
    expect(screen.getByText("No website build is available yet.")).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "Continue with Abija" }))
    expect(onOpenChat).toHaveBeenCalled()
  })

  it("distinguishes preview availability from a live deployment and surfaces the approvals dock", () => {
    render(
      <WorkspaceHome
        {...baseProps}
        state={{
          ...state,
          latest_site_build: {
            id: "build-1",
            project_id: "project-1",
            brand_kit_id: null,
            version: 3,
            sandbox_id: null,
            preview_url: "https://preview.example.test",
            published_url: null,
            published_r2_path: null,
            pages: [],
            lighthouse: null,
            build_status: "preview",
            build_error: null,
            created_at: "2026-12-01T10:00:00Z",
            updated_at: "2026-12-01T10:00:00Z",
          },
        }}
        status="ready"
        websiteStatus="Website preview"
        previewUrl="https://preview.example.test"
        pendingApprovalCount={1}
        pendingApprovals={[
          {
            id: "approval-1",
            agent_run_id: null,
            action_type: "Publish website",
            summary: "Publish the latest website version.",
            decision: null,
            decided_at: null,
            execution_status: "not_started",
            executed_at: null,
            execution_outcome: null,
          },
        ]}
        onOpenChat={vi.fn()}
      />,
    )

    expect(screen.getAllByText("Preview available").length).toBeGreaterThan(0)
    expect(screen.queryByText("Website live")).toBeNull()
    expect(screen.getByText("1 waiting for your OK")).toBeTruthy()
  })

  it("shows loading state before rendering workspace data", () => {
    render(
      <WorkspaceHome {...baseProps} state={null} status="loading" websiteStatus={null} onOpenChat={vi.fn()} />,
    )

    expect(screen.getByRole("status").textContent).toContain("Loading your workspace")
  })

  it("escalates a stalled load with an escape hatch instead of loading forever", () => {
    vi.useFakeTimers()
    try {
      const onRetry = vi.fn()
      render(
        <WorkspaceHome
          {...baseProps}
          state={null}
          status="loading"
          websiteStatus={null}
          onRetry={onRetry}
          onOpenChat={vi.fn()}
        />,
      )

      expect(screen.queryByText(/taking longer than usual/)).toBeNull()
      act(() => {
        vi.advanceTimersByTime(8000)
      })
      expect(screen.getByText(/taking longer than usual/)).toBeTruthy()
      fireEvent.click(screen.getByRole("button", { name: "Try again" }))
      expect(onRetry).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  it("asks for a first workspace instead of reporting a load failure when there is no business", () => {
    const onCreateBusiness = vi.fn()
    render(
      <WorkspaceHome
        {...baseProps}
        state={null}
        status="no-business"
        websiteStatus={null}
        onCreateBusiness={onCreateBusiness}
        onOpenChat={vi.fn()}
      />,
    )

    expect(screen.getByRole("heading", { name: "Create your first workspace" })).toBeTruthy()
    expect(screen.queryByText("Workspace details aren’t available")).toBeNull()
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Create a workspace" }))
    expect(onCreateBusiness).toHaveBeenCalledOnce()
  })

  it("offers a retry when the load failed", () => {
    const onRetry = vi.fn()
    render(
      <WorkspaceHome
        {...baseProps}
        state={null}
        status="error"
        websiteStatus={null}
        errorMessage="We couldn’t load your businesses."
        onRetry={onRetry}
        onOpenChat={vi.fn()}
      />,
    )

    expect(screen.getByRole("alert").textContent).toContain("We couldn’t load your businesses.")
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it("does not claim Abija is ready while the socket is disconnected", () => {
    render(
      <WorkspaceHome
        {...baseProps}
        state={state}
        status="ready"
        websiteStatus={null}
        isConnected={false}
        onOpenChat={vi.fn()}
      />,
    )

    expect(screen.getAllByText("Reconnecting").length).toBeGreaterThan(0)
    expect(screen.queryByText("Ready when you are")).toBeNull()
  })

  it("does not claim a website is being drafted before a status arrives", () => {
    render(
      <WorkspaceHome {...baseProps} state={state} status="ready" websiteStatus={null} onOpenChat={vi.fn()} />,
    )

    expect(screen.queryByText("Drafting in Chat")).toBeNull()
    expect(screen.getAllByText("Not started").length).toBeGreaterThan(0)
  })
})
