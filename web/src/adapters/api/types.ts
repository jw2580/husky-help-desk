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

export interface CopilotApiClient {
  readonly mode: "http" | "demo";
  health(signal?: AbortSignal): Promise<HealthResponse>;
  analyzeEmail(req: AnalyzeEmailRequest, signal?: AbortSignal): Promise<AnalyzeEmailResponse>;
  verifyDraft(req: DraftVerifyRequest, signal?: AbortSignal): Promise<DraftVerifyResponse>;
  askFollowup(recordId: number, question: string, signal?: AbortSignal): Promise<FollowupResponse>;
  submitReview(recordId: number, req: ReviewUpdateRequest): Promise<EmailRecord>;
  listEmails(params?: ListEmailsParams, signal?: AbortSignal): Promise<EmailListResponse>;
  recordSandboxReply?(recordId: number): EmailRecord | undefined;
  setEmailUnread?(recordId: number, unread: boolean): void;
  getEmailDetail(recordId: number, signal?: AbortSignal): Promise<EmailDetailResponse>;
  analyzeBatch(emails: ActiveEmail[], signal?: AbortSignal): Promise<BatchAnalyzeResponse>;
  exportHistory(signal?: AbortSignal): Promise<HistoryExportItem[]>;
  getHistorySummary(groupBy: HistoryGroupBy, signal?: AbortSignal): Promise<HistorySummary>;
  listPolicies(signal?: AbortSignal): Promise<PolicyRecord[]>;
  createPolicy(policy: PolicyRecord): Promise<PolicyRecord>;
  updatePolicy(policyId: string, policy: PolicyUpdateRequest): Promise<PolicyRecord>;
  getPolicyGaps(signal?: AbortSignal): Promise<PolicyGapsResponse>;
  runShadowReplay(req: ShadowReplayRequest, signal?: AbortSignal): Promise<ShadowReplayResponse>;
}

export class ApiClientError extends Error {
  readonly status: number | null;
  readonly isNetworkError: boolean;

  constructor(message: string, opts: { status?: number | null; isNetworkError?: boolean } = {}) {
    super(message);
    this.name = "ApiClientError";
    this.status = opts.status ?? null;
    this.isNetworkError = opts.isNetworkError ?? false;
  }
}
