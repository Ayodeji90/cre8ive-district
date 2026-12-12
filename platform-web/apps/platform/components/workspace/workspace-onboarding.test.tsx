import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { WorkspaceOnboarding } from "./workspace-onboarding"

describe("WorkspaceOnboarding", () => {
  it("submits the business idea together with optional customer and channel details", () => {
    const onSubmit = vi.fn()
    render(
      <WorkspaceOnboarding
        initialIdea="A Lagos coffee shop"
        isSubmitting={false}
        error={null}
        onSubmit={onSubmit}
      />,
    )

    expect(
      screen.getByText("Target customers, channels, or brand preferences"),
    ).toBeTruthy()

    fireEvent.change(
      screen.getByPlaceholderText(
        "e.g. Lagos young professionals, WhatsApp & Instagram, warm earthy tones",
      ),
      {
        target: { value: "HubSpot, WhatsApp and email" },
      },
    )
    fireEvent.click(screen.getByRole("button", { name: "Start with Abija" }))

    expect(onSubmit).toHaveBeenCalledWith(
      "Business idea: A Lagos coffee shop\n\nAdditional details: HubSpot, WhatsApp and email",
    )
  })

  it("starts at step one when no initial idea was carried through authentication", () => {
    render(
      <WorkspaceOnboarding
        isSubmitting={false}
        error={null}
        onSubmit={vi.fn()}
      />,
    )

    expect(screen.getByText("What does your business do?")).toBeTruthy()
    expect(screen.getByLabelText("Step 1 of 2")).toBeTruthy()

    fireEvent.change(
      screen.getByPlaceholderText("Describe your business, what you offer, and who you serve."),
      { target: { value: "A neighborhood bakery" } },
    )
    fireEvent.click(screen.getByRole("button", { name: "Continue" }))

    expect(screen.getByLabelText("Step 2 of 2")).toBeTruthy()
  })
})
