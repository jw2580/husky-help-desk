export type Office =
  | "registrar"
  | "international_student"
  | "financial_aid"
  | "it"
  | "housing"
  | "unknown";

export type Decision = "answered" | "human" | "refused";
export type ReviewStatus = "pending" | "approved" | "edited" | "flagged";

export const OFFICE_LABELS: Record<Office, string> = {
  registrar: "Registrar",
  international_student: "ISS (International)",
  financial_aid: "Financial Aid",
  it: "UW-IT",
  housing: "Housing & Food",
  unknown: "General UW",
};

export interface ActiveEmail {
  time: string;
  email_id: string;
  subject: string;
  body: string;
}

export interface PolicySummary {
  title: string;
  url: string;
}

export interface PolicyRef extends PolicySummary {
  id: string;
}

export interface PolicyLink extends PolicyRef {
  office: string;
}

export interface PrivateData {
  names: string[];
  student_numbers: string[];
  phones: string[];
  emails: string[];
}

export interface Details {
  deadlines: string[];
  fees: string[];
  required_documents: string[];
}

export interface EscalationBrief {
  urgency: string;
  primary_office: Office;
  secondary_offices: Office[];
  details: Details;
  missing_info: string[];
  reason: string;
  policy_links: PolicyLink[];
}

export interface NativeSummary {
  language: string;
  summary: string;
  disclaimer: string;
}

export interface EmailIntake {
  summary: string;
  request_highlights: string[];
}

export interface EmailRecord extends ActiveEmail {
  id: number;
  unread?: boolean;
  /** A sandbox send timestamp, null for a known unsent demo email, absent for other clients. */
  reply_recorded_at?: string | null;
  email_key: string;
  fingerprint: string;
  policy_version: number;
  redacted_text: string;
  intake?: EmailIntake | null;
  language: string;
  office: Office;
  decision: Decision;
  reply: string;
  policy: PolicySummary | null;
  policies: PolicySummary[];
  left_out: string[];
  staff_note: string;
  private_data: PrivateData;
  details?: Details | null;
  escalation_brief: EscalationBrief;
  native_summary: NativeSummary | null;
  review_status: ReviewStatus;
  override_decision: Decision | null;
  override_office: Office | null;
  final_reply: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface AnalyzeEmailRequest extends ActiveEmail {
  force_refresh?: boolean;
  include_native_summary?: boolean;
}

export interface AnalyzeEmailResponse extends EmailRecord {
  sender_history_count: number;
  cached: boolean;
}

export interface HealthResponse {
  status: "ok";
  llm_provider: string;
  pre_redaction_provider: string;
  hybrid_privacy: boolean;
  policy_count: number;
}

export interface DraftVerifyRequest {
  draft_text: string;
  policy_ids?: string[];
  question?: string;
}

export interface DraftCheckItem {
  claim: string;
  status: "supported" | "unsupported";
  matched_policies: PolicyRef[];
}

export interface DraftVerifyResponse {
  status: "supported" | "needs_review";
  checks: DraftCheckItem[];
}

export interface FollowupResponse {
  decision: Decision;
  answer: string;
  policies: PolicyRef[];
  left_out: string[];
}

export interface ReviewUpdateRequest {
  review_status: ReviewStatus;
  override_decision?: Decision | null;
  override_office?: Office | null;
  final_reply?: string | null;
  note?: string;
}

export interface PolicyRecord {
  id: string;
  office: Office;
  title: string;
  url: string;
  text: string;
}

export type PolicyUpdateRequest = Omit<PolicyRecord, "id">;

export interface ReviewAction {
  id: number;
  review_status: ReviewStatus;
  override_decision: Decision | null;
  override_office: Office | null;
  final_reply: string | null;
  note: string;
  created_at: string | null;
}

export interface EmailDetailResponse extends EmailRecord {
  review_actions: ReviewAction[];
  sender_timeline: EmailRecord[];
}

export interface EmailListCounts {
  all: number;
  needs_action: number;
  refused: number;
  answered: number;
  cross_office: number;
}

export interface EmailListResponse {
  counts: EmailListCounts;
  items: EmailRecord[];
}

export interface ListEmailsParams {
  decision?: Decision;
  office?: Office;
  email_id?: string;
  review_status?: ReviewStatus;
  cross_office?: boolean;
  limit?: number;
  offset?: number;
}

export interface BatchAnalyzeResponse {
  processed: number;
  cached: number;
  records: AnalyzeEmailResponse[];
}

export interface HistoryExportItem extends ActiveEmail {
  language: string;
  office: Office;
  decision: Decision;
  reply: string;
  policy: PolicySummary | null;
  policies: PolicySummary[];
  left_out: string[];
  staff_note: string;
  private_data: PrivateData;
  details?: Details | null;
}

export type HistoryGroupBy = "office" | "policy" | "day" | "month" | "year" | "language" | "decision" | "fact_check";

export interface HistorySummary {
  group_by: HistoryGroupBy;
  total: number;
  buckets: { label: string; count: number }[];
}

export interface PolicyGapKpis {
  total_emails: number;
  answered: number;
  human: number;
  refused: number;
  cross_office: number;
  reviewed_count: number;
  override_count: number;
  auto_resolution_rate: number;
  override_rate: number;
  left_out_total: number;
}

export interface PolicyGapCluster {
  cluster_id: string;
  office: Office;
  topic: string;
  count: number;
  left_out_count: number;
  sample_subjects: string[];
  record_ids: number[];
}

export interface PolicyGapsResponse {
  kpis: PolicyGapKpis;
  gaps: PolicyGapCluster[];
}

export interface ShadowReplayRequest {
  proposed_policy: PolicyRecord;
  email_record_ids?: number[] | null;
  decision_filter?: Decision | null;
  max_emails?: number;
}

export type ShadowReplayChange = "improved" | "regressed" | "unchanged" | "changed";

export interface ShadowReplayRow {
  id: number;
  subject: string;
  email_id: string;
  before_decision: Decision;
  after_decision: Decision;
  before_office: Office;
  after_office: Office;
  change: ShadowReplayChange;
  before_reply: string;
  after_reply: string;
  error: string | null;
}

export interface ShadowReplayResponse {
  proposed_policy_id: string;
  replayed_count: number;
  before_answered: number;
  after_answered: number;
  net_lift: number;
  before_rate: number;
  after_rate: number;
  newly_answered_ids: number[];
  regression_ids: number[];
  results: ShadowReplayRow[];
}

export function effectiveDecision(record: Pick<EmailRecord, "decision" | "override_decision">): Decision {
  return record.override_decision ?? record.decision;
}

export function effectiveOffice(record: Pick<EmailRecord, "office" | "override_office">): Office {
  return record.override_office ?? record.office;
}

export function countPrivateDataItems(privateData: PrivateData): number {
  return (
    privateData.names.length +
    privateData.student_numbers.length +
    privateData.phones.length +
    privateData.emails.length
  );
}

export function emailClientKey(email: ActiveEmail): string {
  return `${email.email_id}\x1f${email.time}\x1f${email.subject}\x1f${email.body}`;
}
