import { apiClient } from "./client";

export interface BusinessConcept {
  id: string;
  business_id: string;
  research_run_id: string | null;
  version: number;
  status: string;
  concept: Record<string, unknown>;
  approved_at: string | null;
  created_at: string;
}

export interface MarketResearchRun {
  id: string;
  business_id: string;
  conversation_id: string | null;
  status: string;
  location: string;
  queries: string[];
  sources: Record<string, unknown>[];
  findings: Record<string, unknown>[];
  error: string | null;
  started_at: string | null;
  completed_at: string | null;
}

export interface BusinessConceptStatus {
  concept: BusinessConcept | null;
  research_run: MarketResearchRun | null;
}

export const conceptsApi = {
  getStatus: (businessId: string) =>
    apiClient.request<BusinessConceptStatus>(
      `/api/businesses/${encodeURIComponent(businessId)}/concepts/status`,
    ),
  research: (businessId: string, idea: string, location: string, conversationId?: string | null) =>
    apiClient.request<MarketResearchRun>(
      `/api/businesses/${encodeURIComponent(businessId)}/concepts/research`,
      {
        method: "POST",
        body: JSON.stringify({ idea, location, conversation_id: conversationId ?? null }),
      },
    ),
  decide: (businessId: string, conceptId: string, decision: "approved" | "revise", feedback?: string) =>
    apiClient.request<Record<string, unknown>>(
      `/api/businesses/${encodeURIComponent(businessId)}/concepts/${encodeURIComponent(conceptId)}/decision`,
      { method: "POST", body: JSON.stringify({ decision, feedback }) },
    ),
};
