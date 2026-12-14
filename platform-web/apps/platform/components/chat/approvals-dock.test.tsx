import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import type { ApprovalItem } from "@cre8ive/api-client"
import { ApprovalsDock } from "./approvals-dock"

const approval: ApprovalItem = {
  id: "approval-1",
  agent_run_id: null,
  action_type: "publish_social",
  summary: "Original campaign copy",
  decision: null,
  decided_at: null,
  execution_status: "not_started",
  executed_at: null,
  execution_outcome: null,
}

describe("ApprovalsDock edits", () => {
  it("sends the edited summary when the approval is approved", () => {
    const onApprove = vi.fn()
    render(
      <ApprovalsDock
        pendingApprovals={[approval]}
        onApprove={onApprove}
        variant="review"
      />,
    )

    fireEvent.click(screen.getByRole("button", { name: "Edit" }))
    fireEvent.change(screen.getByLabelText("Edit before approving"), {
      target: { value: "Revised campaign copy" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Use this version" }))

    expect(screen.getByText("Revised campaign copy")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Approve" }))
    expect(onApprove).toHaveBeenCalledWith({ ...approval, summary: "Revised campaign copy" })
  })
})
