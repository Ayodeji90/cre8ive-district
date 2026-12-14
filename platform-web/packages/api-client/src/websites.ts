import { apiClient } from "./client";

export interface GenerateWebsiteResponse {
  site_id?: string | null;
  website_id?: string;
  business_id: string;
  status: string;
  preview_url?: string | null;
  deployment_url?: string | null;
  live_url?: string | null;
  approval_id?: string | null;
  published_at?: string | null;
  pages?: string[];
  quality?: Record<string, unknown> | null;
  queue_pending?: boolean;
  publication_requires_approval?: boolean;
  deprecated_route?: boolean;
}

export interface WebsiteStatusResponse {
  business_id: string;
  status: string;
  preview_url: string | null;
  deployment_url: string | null;
  custom_domain: string | null;
  pages: { slug: string }[];
  lighthouse: Record<string, unknown> | null;
  approval_id: string | null;
  published_at: string | null;
  attempt_count: number;
  last_attempt_at: string | null;
  last_error: string | null;
  updated_at: string;
  publish_enabled: boolean;
}

// Generation kicks off real work before it answers, so it needs a wider ceiling
// than the client default for reads.
const GENERATION_TIMEOUT_MS = 180_000;

export const websitesApi = {
  generateAndDeploy: (businessId: string) =>
    apiClient.request<GenerateWebsiteResponse>(
      "/api/websites/generate-and-deploy",
      {
        method: "POST",
        body: JSON.stringify({ business_id: businessId }),
      },
      { timeoutMs: GENERATION_TIMEOUT_MS },
    ),

  retry: (businessId: string) =>
    apiClient.request<GenerateWebsiteResponse>(
      `/api/websites/${encodeURIComponent(businessId)}/retry`,
      { method: "POST" },
      { timeoutMs: GENERATION_TIMEOUT_MS },
    ),

  publish: (businessId: string) =>
    apiClient.request<GenerateWebsiteResponse>(
      `/api/websites/${encodeURIComponent(businessId)}/publish`,
      { method: "POST" },
      { timeoutMs: GENERATION_TIMEOUT_MS },
    ),

  getStatus: (businessId: string) =>
    apiClient.request<WebsiteStatusResponse>(`/api/websites/${encodeURIComponent(businessId)}/status`),
};
