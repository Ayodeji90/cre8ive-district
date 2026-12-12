import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import type { WorkspaceState } from "@cre8ive/api-client"
import { WorkspaceDetailsRail } from "./workspace-details-rail"

const baseState: WorkspaceState = {
  business: {
    id: "business-1",
    name: "Lagos Coffee",
    slug: "lagos-coffee",
    description: null,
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

describe("WorkspaceDetailsRail", () => {
  it("shows a truthful empty brand state when the workspace has no resources yet", () => {
    render(
      <WorkspaceDetailsRail
        state={baseState}
        status="ready"
        websiteStatus={null}
        deployedUrl={null}
        pendingApprovalCount={0}
        activeRunCount={0}
      />,
    )

    expect(screen.getByText("Your brand resources will appear here")).toBeTruthy()
    expect(screen.getByText("Operations")).toBeTruthy()
    expect(screen.getByText("Not Started")).toBeTruthy()
    expect(screen.getByText("Nothing pending")).toBeTruthy()
    expect(screen.queryByText("CRM")).toBeNull()
    expect(screen.queryByText("WhatsApp")).toBeNull()
    expect(screen.queryByText("Email campaigns")).toBeNull()
  })

  it("does not claim an empty workspace while details are still loading", () => {
    render(
      <WorkspaceDetailsRail
        state={null}
        status="loading"
        websiteStatus={null}
        deployedUrl={null}
        pendingApprovalCount={0}
        activeRunCount={0}
      />,
    )

    expect(screen.getAllByText("Loading workspace details…").length).toBeGreaterThan(0)
    expect(screen.queryByText("Nothing pending")).toBeNull()
    expect(screen.queryByText("No tasks running")).toBeNull()
    expect(screen.queryByText("Your brand resources will appear here")).toBeNull()
    expect(screen.queryByText("Not Started")).toBeNull()
  })

  it("does not claim an empty workspace when the load failed", () => {
    render(
      <WorkspaceDetailsRail
        state={null}
        status="error"
        websiteStatus={null}
        deployedUrl={null}
        pendingApprovalCount={0}
        activeRunCount={0}
      />,
    )

    expect(screen.getAllByText("Workspace details didn’t load.").length).toBeGreaterThan(0)
    expect(screen.queryByText("Nothing pending")).toBeNull()
    expect(screen.queryByText("No tasks running")).toBeNull()
  })

  it("shows generated brand tokens and only marks a website live when a deployment URL exists", () => {
    render(
      <WorkspaceDetailsRail
        state={{
          ...baseState,
          latest_brand_kit: {
            id: "brand-1",
            project_id: "project-1",
            version: 2,
            brand_name: "Lagos Coffee",
            tagline: null,
            palette_json: { primary: "#492613", accent: "#F36B35" },
            typography_json: { heading: "Fraunces", body: "Inter" },
            logo_svg: "<svg />",
            logo_urls: [],
            strategy: {},
            copy: {},
            offer_tiers_json: {},
            guidelines_pdf: null,
            kit_zip_url: null,
            status: "approved",
            created_at: "2026-12-01T10:00:00Z",
            updated_at: "2026-12-01T10:00:00Z",
          },
        }}
        status="ready"
        websiteStatus="Website preview ready"
        deployedUrl={null}
        pendingApprovalCount={0}
        activeRunCount={0}
      />,
    )

    expect(screen.getByText("v2")).toBeTruthy()
    expect(screen.getByText("Fraunces")).toBeTruthy()
    expect(screen.getByLabelText("primary color #492613")).toBeTruthy()
    expect(screen.getByText("Preview Ready")).toBeTruthy()
    expect(screen.queryByText("Live")).toBeNull()
  })
})
