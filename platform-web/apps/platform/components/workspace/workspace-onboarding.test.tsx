import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { WorkspaceOnboarding } from "./workspace-onboarding"

describe("WorkspaceOnboarding", () => {
  it("offers three ways to start when no idea was carried through authentication", () => {
    render(
      <WorkspaceOnboarding isSubmitting={false} error={null} onSubmit={vi.fn()} />,
    )

    expect(screen.getByText("How would you like to start?")).toBeTruthy()
    expect(screen.getByRole("button", { name: /I have an idea/ })).toBeTruthy()
    expect(screen.getByRole("button", { name: /I have a website/ })).toBeTruthy()
    expect(screen.getByRole("button", { name: /Surprise me/ })).toBeTruthy()
    expect(screen.getByLabelText("Step 1 of 3")).toBeTruthy()
  })

  it("walks idea → look → submit, carrying the idea and look into Abija's first message", () => {
    const onSubmit = vi.fn()
    render(
      <WorkspaceOnboarding isSubmitting={false} error={null} onSubmit={onSubmit} />,
    )

    fireEvent.click(screen.getByRole("button", { name: /I have an idea/ }))
    expect(screen.getByText("What does your business do?")).toBeTruthy()

    fireEvent.change(
      screen.getByPlaceholderText(/Describe your business/),
      { target: { value: "A Lagos coffee shop for young professionals" } },
    )
    fireEvent.click(screen.getByRole("button", { name: "Continue" }))

    expect(screen.getByText("Warm or clean?")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: /Clean & minimal/ }))
    fireEvent.click(screen.getByRole("button", { name: "Start with Abija" }))

    expect(onSubmit).toHaveBeenCalledOnce()
    const message = onSubmit.mock.calls[0][0] as string
    expect(message).toContain("Business idea: A Lagos coffee shop for young professionals")
    expect(message).toContain("Preferred look: Clean & minimal")
  })

  it("skips straight to the idea step when an idea was carried through authentication", () => {
    const onSubmit = vi.fn()
    render(
      <WorkspaceOnboarding
        initialIdea="A Lagos coffee shop"
        isSubmitting={false}
        error={null}
        onSubmit={onSubmit}
      />,
    )

    // No three-choice screen — the carried idea is already step 2.
    expect(screen.queryByText("How would you like to start?")).toBeNull()
    expect(screen.getByText("Tell Abija your idea")).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "Continue" }))
    expect(screen.getByText("Warm or clean?")).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "Start with Abija" }))
    expect(onSubmit).toHaveBeenCalledOnce()
    expect(onSubmit.mock.calls[0][0]).toContain("Business idea: A Lagos coffee shop")
    expect(onSubmit.mock.calls[0][0]).toContain("Preferred look: Warm & bold")
  })

  it("lets Abija choose the business with Surprise me", () => {
    const onSubmit = vi.fn()
    render(
      <WorkspaceOnboarding isSubmitting={false} error={null} onSubmit={onSubmit} />,
    )

    fireEvent.click(screen.getByRole("button", { name: /Surprise me/ }))
    expect(screen.getByText("Warm or clean?")).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "Start with Abija" }))
    expect(onSubmit.mock.calls[0][0]).toContain("Surprise me")
  })

  it("asks for the existing website address on the I-have-a-website path", () => {
    const onSubmit = vi.fn()
    render(
      <WorkspaceOnboarding isSubmitting={false} error={null} onSubmit={onSubmit} />,
    )

    fireEvent.click(screen.getByRole("button", { name: /I have a website/ }))
    expect(screen.getByText("Your website address")).toBeTruthy()

    fireEvent.change(screen.getByPlaceholderText("e.g. lagoscoffee.ng"), {
      target: { value: "lagoscoffee.ng" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Continue" }))
    fireEvent.click(screen.getByRole("button", { name: "Start with Abija" }))

    expect(onSubmit.mock.calls[0][0]).toContain("Existing website to build on: lagoscoffee.ng")
  })
})
