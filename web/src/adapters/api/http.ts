import { isAbortError } from "../../lib/utils";
import type {
  ActiveEmail,
  AnalyzeEmailRequest,
  AnalyzeEmailResponse,
  BatchAnalyzeResponse,
  DraftVerifyRequest,
  DraftVerifyResponse,
  EmailDetailResponse,
  EmailListResponse,
  EmailRecord,
  FollowupResponse,
  HealthResponse,
  HistoryExportItem,
  HistoryGroupBy,
  HistorySummary,
  ListEmailsParams,
  PolicyGapsResponse,
  PolicyRecord,
  PolicyUpdateRequest,
  ReviewUpdateRequest,
  ShadowReplayRequest,
  ShadowReplayResponse,
} from "../../types/domain";
import { ApiClientError, type CopilotApiClient } from "./types";

export const DEFAULT_API_BASE_URL = "http://127.0.0.1:8000";

function formatErrorDetail(detail: unknown, fallback: string): string {
  if (typeof detail === "string" && detail.trim()) {
    return detail;
  }
  if (Array.isArray(detail)) {
    const messages = detail
      .map((entry) => {
        if (typeof entry === "string") return entry;
        if (entry && typeof entry === "object" && "msg" in entry && typeof entry.msg === "string") {
          return entry.msg;
        }
        return "";
      })
      .filter(Boolean);
    if (messages.length > 0) return messages.join("; ");
  }
  return fallback;
}

export class HttpCopilotClient implements CopilotApiClient {
  readonly mode = "http" as const;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(baseUrl: string = DEFAULT_API_BASE_URL, fetchFn?: typeof fetch) {
    this.baseUrl = (baseUrl || DEFAULT_API_BASE_URL).trim().replace(/\/+$/, "");
    this.fetchFn = fetchFn ?? globalThis.fetch.bind(globalThis);
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchFn(`${this.baseUrl}${path}`, {
        ...init,
        headers: {
          "Content-Type": "application/json",
          ...(init.headers ?? {}),
        },
      });
    } catch (err) {
      if (isAbortError(err)) {
        throw err;
      }
      throw new ApiClientError(
        `Unable to reach Husky Help Desk API at ${this.baseUrl}.`,
        { status: null, isNetworkError: true },
      );
    }

    if (!response.ok) {
      const fallback = `Request failed with HTTP ${response.status}.`;
      let detail = fallback;
      try {
        const body = (await response.json()) as { detail?: unknown };
        detail = formatErrorDetail(body?.detail, fallback);
      } catch {
        // Keep generic HTTP error message when body is not JSON.
      }
      throw new ApiClientError(detail, {
        status: response.status,
        isNetworkError: false,
      });
    }

    return (await response.json()) as T;
  }

  health(signal?: AbortSignal): Promise<HealthResponse> {
    return this.request<HealthResponse>("/api/health", { method: "GET", signal });
  }

  analyzeEmail(
    req: AnalyzeEmailRequest,
    signal?: AbortSignal,
  ): Promise<AnalyzeEmailResponse> {
    return this.request<AnalyzeEmailResponse>("/api/emails/analyze", {
      method: "POST",
      body: JSON.stringify(req),
      signal,
    });
  }

  verifyDraft(
    req: DraftVerifyRequest,
    signal?: AbortSignal,
  ): Promise<DraftVerifyResponse> {
    return this.request<DraftVerifyResponse>("/api/drafts/verify", {
      method: "POST",
      body: JSON.stringify(req),
      signal,
    });
  }

  askFollowup(
    recordId: number,
    question: string,
    signal?: AbortSignal,
  ): Promise<FollowupResponse> {
    return this.request<FollowupResponse>(`/api/emails/${recordId}/followup`, {
      method: "POST",
      body: JSON.stringify({ question }),
      signal,
    });
  }

  submitReview(recordId: number, req: ReviewUpdateRequest): Promise<EmailRecord> {
    return this.request<EmailRecord>(`/api/emails/${recordId}/review`, {
      method: "PATCH",
      body: JSON.stringify(req),
    });
  }

  listEmails(params: ListEmailsParams = {}, signal?: AbortSignal): Promise<EmailListResponse> {
    const query = new URLSearchParams();
    if (params.decision !== undefined) query.set("decision", params.decision);
    if (params.office !== undefined) query.set("office", params.office);
    if (params.email_id !== undefined) query.set("email_id", params.email_id);
    if (params.review_status !== undefined) query.set("review_status", params.review_status);
    if (params.cross_office !== undefined) query.set("cross_office", String(params.cross_office));
    if (params.limit !== undefined) query.set("limit", String(params.limit));
    if (params.offset !== undefined) query.set("offset", String(params.offset));
    const qs = query.toString();
    return this.request<EmailListResponse>(`/api/emails${qs ? `?${qs}` : ""}`, {
      method: "GET",
      signal,
    });
  }

  getEmailDetail(recordId: number, signal?: AbortSignal): Promise<EmailDetailResponse> {
    return this.request<EmailDetailResponse>(`/api/emails/${recordId}`, {
      method: "GET",
      signal,
    });
  }

  analyzeBatch(emails: ActiveEmail[], signal?: AbortSignal): Promise<BatchAnalyzeResponse> {
    return this.request<BatchAnalyzeResponse>("/api/emails/batch", {
      method: "POST",
      body: JSON.stringify(emails),
      signal,
    });
  }

  exportHistory(signal?: AbortSignal): Promise<HistoryExportItem[]> {
    return this.request<HistoryExportItem[]>("/api/export/history", {
      method: "GET",
      signal,
    });
  }

  getHistorySummary(groupBy: HistoryGroupBy, signal?: AbortSignal): Promise<HistorySummary> {
    return this.request<HistorySummary>(`/api/history/summary?group_by=${groupBy}`, {
      method: "GET",
      signal,
    });
  }

  listPolicies(signal?: AbortSignal): Promise<PolicyRecord[]> {
    return this.request<PolicyRecord[]>("/api/policies", { method: "GET", signal });
  }

  createPolicy(policy: PolicyRecord): Promise<PolicyRecord> {
    return this.request<PolicyRecord>("/api/policies", {
      method: "POST",
      body: JSON.stringify(policy),
    });
  }

  updatePolicy(policyId: string, policy: PolicyUpdateRequest): Promise<PolicyRecord> {
    return this.request<PolicyRecord>(`/api/policies/${encodeURIComponent(policyId)}`, {
      method: "PUT",
      body: JSON.stringify(policy),
    });
  }

  getPolicyGaps(signal?: AbortSignal): Promise<PolicyGapsResponse> {
    return this.request<PolicyGapsResponse>("/api/insights/gaps", {
      method: "GET",
      signal,
    });
  }

  runShadowReplay(
    req: ShadowReplayRequest,
    signal?: AbortSignal,
  ): Promise<ShadowReplayResponse> {
    return this.request<ShadowReplayResponse>("/api/policies/shadow-replay", {
      method: "POST",
      body: JSON.stringify(req),
      signal,
    });
  }
}
