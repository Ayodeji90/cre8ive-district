import type { ApprovalItem } from './businesses'
import { apiClient } from './client'

export type ApprovalDecision = 'approved' | 'rejected'

/**
 * Project-scoped approval queue.
 *
 * The queue lives behind the transitional `/api/projects` router, which requires
 * the `X-Project-API: 1` header. The same rows back
 * `WorkspaceState.pending_approvals`, so an id from that list is valid here.
 */
export const approvalsApi = {
  /** POST /api/projects/{project_id}/approvals/{approval_id}/decide */
  decide: (
    projectId: string,
    approvalId: string,
    decision: ApprovalDecision,
    editedSummary?: string,
  ) =>
    apiClient.request<ApprovalItem>(
      `/api/projects/${encodeURIComponent(projectId)}/approvals/${encodeURIComponent(approvalId)}/decide`,
      {
        method: 'POST',
        headers: { 'X-Project-API': '1' },
        body: JSON.stringify({ decision, edited_summary: editedSummary }),
      }
    ),
}
