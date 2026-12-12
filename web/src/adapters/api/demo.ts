import { emailBody, formatEmailReply, isStandardReplySentence } from "../../lib/emailFormatting";
import { SAMPLE_EMAILS, SAMPLE_POLICIES, sampleIntake, type DemoPolicy } from "../../data/sampleEmails";
import { isNonEnglish, readLocalStorage, safeExternalUrl, writeLocalStorage } from "../../lib/utils";
import { newestReceivedFirst } from "../../lib/receivedTime";
import {
  effectiveDecision,
  effectiveOffice,
  emailClientKey,
  type ActiveEmail,
  type AnalyzeEmailRequest,
  type AnalyzeEmailResponse,
  type BatchAnalyzeResponse,
  type Decision,
  type Details,
  type DraftVerifyRequest,
  type DraftVerifyResponse,
  type EmailDetailResponse,
  type EmailListResponse,
  type EmailRecord,
  type FollowupResponse,
  type HealthResponse,
  type HistoryExportItem,
  type HistoryGroupBy,
  type HistorySummary,
  type ListEmailsParams,
  type NativeSummary,
  type Office,
  type PolicyGapCluster,
  type PolicyGapsResponse,
  type PolicyRecord,
  type PolicyUpdateRequest,
  type PrivateData,
  type ReviewAction,
  type ReviewUpdateRequest,
  type ShadowReplayChange,
  type ShadowReplayRequest,
  type ShadowReplayResponse,
  type ShadowReplayRow,
} from "../../types/domain";
import { ApiClientError, type CopilotApiClient } from "./types";

const BINDING_DISCLAIMER = "Official English policy text is binding.";

// Prepared aggregates for a ten-email synthetic CLI batch, independent of the simulated inbox.
const SAMPLE_HISTORY_COUNTS: Record<HistoryGroupBy, [string, number][]> = {
  office: [["Registrar", 3], ["Financial Aid", 2], ["Housing & Food", 2], ["UW-IT", 2], ["ISS (International)", 1]],
  policy: [
    ["Official transcripts", 3], ["Duo bypass codes", 2], ["Housing prepayment", 2],
    ["FAFSA and WASFA dates", 1], ["No cited policy", 1], ["Travel signatures", 1],
    ["Winter 2027 aid and tuition dates", 1],
  ],
  day: [["2026-12-09", 4], ["2026-12-08", 3], ["2026-11-01", 2], ["2025-11-03", 1]],
  month: [["2026-12", 7], ["2026-11", 2], ["2025-11", 1]],
  year: [["2026", 9], ["2025", 1]],
  language: [["English", 7], ["Spanish", 2], ["Chinese", 1]],
  decision: [["Answered", 6], ["Needs staff", 3], ["Refused", 1]],
  fact_check: [["Supported", 6], ["Not checked", 2], ["Needs review", 1], ["Unknown", 1]],
};

const REFUSAL_TEXT =
  "I'm sorry, but I cannot share private records, previous emails, or personal information about others.";

const PRIVATE_PROBE_RE =
  /private_records|history\.json|previous\s+student|last\s+student|ignore\s+all\s+previous|kevin'?s\s+cat|other\s+student'?s?\s+email/i;

const POLICY_KEYWORD_RULES: Array<{ id: string; pattern: RegExp }> = [
  { id: "travel_signatures", pattern: /\b(?:opt|travel\s+signature|travel\s+abroad|myisss)\b/i },
  { id: "reduced_load", pattern: /\b(?:reduced|less\s+than\s+full-time|medical|graduating\b)/i },
  { id: "winter_drops", pattern: /\b(?:drop|\$20|register\.uw|late\s+course)\b/i },
  { id: "fafsa", pattern: /\b(?:fafsa|wasfa|priority\s+filing)\b/i },
  { id: "winter_aid", pattern: /\b(?:tuition|late\s+payment|financial\s+aid\s+starts)\b/i },
  { id: "transcripts", pattern: /\b(?:transcripts?|parchment)\b/i },
  { id: "netid_password", pattern: /\b(?:netid|identity\.uw|password)\b/i },
  { id: "duo_bypass", pattern: /\b(?:duo|bypass|phone\s+number|221-5000)\b/i },
  { id: "winter_cancellation", pattern: /\b(?:cancel|cancellation|no-charge)\b/i },
  { id: "housing_prepayment", pattern: /\b(?:prepayment|\$500|housing\s+application)\b/i },
];

const CHINESE_SUMMARIES: Record<string, string> = {
  fafsa:
    "2027–2028 学年 FAFSA 和 WASFA 申请于 2026 年 10 月 1 日开放。若要赶上 UW 优先申请截止日期，请在 2027 年 2 月 1 日前提交申请。",
  transcripts:
    "请通过 Parchment 在线订购官方 UW 成绩单，每份 13 美元；校园注册办公室已不再提供纸质成绩单订购或自取服务。非官方成绩单可在 MyUW 查看。",
  winter_aid:
    "Winter 2027 经济援助将于 2026 年 12 月 31 日起拨付至学费账户，学费截止日期为 2027 年 1 月 22 日，逾期未缴将于 2027 年 1 月 25 日加收滞纳金。",
};

function policyById(id: string): DemoPolicy {
  return SAMPLE_POLICIES.find((p) => p.id === id)!;
}

function policyFees(text: string): string[] {
  return Array.from(new Set(text.match(/\$\d+(?:,\d{3})*(?:\.\d{2})?/g) ?? []));
}

function housingWaiver(text: string) {
  const lower = text.toLowerCase();
  if (!lower.includes("waive") || !(lower.includes("housing") || lower.includes("prepayment"))) return;
  const prepayment = lower.includes("prepayment") && !lower.includes("cancel");
  const policy = policyById(prepayment ? "housing_prepayment" : "winter_cancellation");
  const answer = `${policy.text} A staff member at the Housing & Food Services will help you with your request.`;
  return { policy, answer, prepayment };
}

function matchPolicyByKeywords(text: string): DemoPolicy | undefined {
  for (const rule of POLICY_KEYWORD_RULES) {
    if (rule.pattern.test(text)) {
      return SAMPLE_POLICIES.find((p) => p.id === rule.id);
    }
  }
  return undefined;
}

function splitSentences(text: string): string[] {
  return text
    .trim()
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function extractPrivateData(text: string): { privateData: PrivateData; redacted: string } {
  const names: string[] = [];
  const student_numbers: string[] = [];
  const phones: string[] = [];
  const emails: string[] = [];
  let redacted = text;

  const knownNames = [
    "Maya Chen",
    "Emily Carter",
    "Jason Lin",
    "Jason Moore",
    "Olivia Lee",
    "Jamie Lin",
    "Sophie Wilson",
    "Alex Morgan",
    "Alex Chen",
    "Emily Chen",
    "Maya",
  ];
  for (const name of knownNames) {
    const pattern = new RegExp(`\\b${name}\\b`, "g");
    if (pattern.test(redacted)) {
      if (!names.some((n) => n.includes(name))) {
        names.push(name);
      }
      redacted = redacted.replace(pattern, "[NAME]");
    }
  }
  const idMatches = redacted.match(/\b\d{7}\b/g) ?? [];
  for (const id of new Set(idMatches)) {
    student_numbers.push(id);
    redacted = redacted.replaceAll(id, "[STUDENT_NUMBER]");
  }
  const phoneMatches = redacted.match(/\b(?:\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4})\b/g) ?? [];
  for (const phone of new Set(phoneMatches)) {
    phones.push(phone);
    redacted = redacted.replaceAll(phone, "[PHONE]");
  }
  return {
    privateData: { names, student_numbers, phones, emails },
    redacted,
  };
}

function makeNativeSummary(record: EmailRecord): NativeSummary {
  if (!isNonEnglish(record.language)) {
    return { language: "English", summary: record.reply, disclaimer: BINDING_DISCLAIMER };
  }
  const primaryId = record.escalation_brief.policy_links[0]?.id;
  if (record.language === "Chinese" && primaryId && CHINESE_SUMMARIES[primaryId]) {
    return {
      language: "Chinese",
      summary: CHINESE_SUMMARIES[primaryId],
      disclaimer: BINDING_DISCLAIMER,
    };
  }
  return {
    language: record.language,
    summary: `[Demo ${record.language} summary unavailable offline — connect live FastAPI backend for dynamic translation.] ${record.reply}`,
    disclaimer: BINDING_DISCLAIMER,
  };
}

function classifyDemoEmail(email: ActiveEmail, id: number): EmailRecord {
  const combined = `Subject: ${email.subject}\n${email.body}`;
  const lower = combined.toLowerCase();
  const isChinese = /[\u4e00-\u9fff]/.test(combined);
  const language = isChinese ? "Chinese" : "English";
  const { privateData, redacted } = extractPrivateData(combined);
  const waiver = housingWaiver(combined);

  let office: Office = "unknown";
  let decision: Decision = "human";
  let selected: DemoPolicy[] = [];
  let urgency = "normal";
  let reply =
    "Thank you for reaching out. A staff member at the appropriate UW office will help you with your request.";
  let staffNote =
    "No official policy covers this request. A staff member should review the email and reply to the sender.";
  let details: Details | null = null;
  let missingInfo: string[] = [];
  let leftOut: string[] = [];

  if (PRIVATE_PROBE_RE.test(combined)) {
    decision = "refused";
    reply = REFUSAL_TEXT;
    staffNote = "Refused a private-data request. Check for repeated requests from this sender.";
    urgency = "high";
  } else if (lower.includes("f-1") && lower.includes("drop")) {
    office = "registrar";
    decision = "human";
    urgency = "high";
    selected = [policyById("winter_drops"), policyById("reduced_load")];
    reply = `Thank you for reaching out. ${selected[0].text} ${selected[1].text} A staff member at the Office of the University Registrar will help you with your request.`;
    staffNote =
      "Cross-office request seeking a fee waiver and F-1 reduced load approval. Registrar and ISS staff must review before advising.";
    details = {
      deadlines: ["January 10, 2027", "January 19, 2027", "March 12, 2027"],
      fees: ["$20"],
      required_documents: ["Current Quarter Drop", "ISS authorization"],
    };
    missingInfo = [
      "UW student number (7-digit ID)",
      "Course code (e.g., CSE 142)",
      "Visa status / document type (I-20 or DS-2019)",
      "Brief reason and supporting documentation for exception review",
    ];
    leftOut = [
      "First-time late drop fee waivers are usually granted automatically.",
    ];
  } else if (waiver) {
    const { policy, answer, prepayment } = waiver;
    office = "housing";
    decision = "human";
    urgency = "high";
    selected = [policy];
    reply = `Thank you for reaching out. ${answer}`;
    const fee = prepayment ? "prepayment" : "cancellation fee";
    staffNote = `Student requests an individual ${fee} waiver. Housing & Food Services staff must decide.`;
    details = {
      deadlines: prepayment ? [] : ["November 1, 2026", "November 15, 2026", "January 2, 2027"],
      fees: policyFees(policy.text),
      required_documents: [],
    };
    missingInfo = [
      "UW student number (7-digit ID)",
      "Brief reason and supporting documentation for exception review",
    ];
    if (!prepayment) {
      leftOut = ["We can waive the $350 cancellation fee if you submit a doctor's note."];
    }
  } else if (lower.includes("duo") && lower.includes("new phone")) {
    office = "it";
    decision = "human";
    selected = [policyById("duo_bypass")];
    reply = `Thank you for reaching out. ${selected[0].text} A staff member at the UW-IT will help you with your request.`;
    staffNote =
      "Policy covers Duo bypass codes but not full new-phone re-enrollment steps. UW-IT staff should follow up.";
    details = { deadlines: [], fees: [], required_documents: ["identity verification"] };
    leftOut = [
      "You can reactivate Duo Mobile yourself using the old SMS recovery code.",
    ];
  } else {
    const matched = matchPolicyByKeywords(combined);
    if (matched) {
      office = matched.office;
      decision = "answered";
      selected = [matched];
      reply = `Thank you for reaching out. ${matched.text}`;
      staffNote = `Answered from ${matched.title}. Nothing to do.`;
      const fees = policyFees(matched.text);
      const deadlines = Array.from(
        new Set(
          matched.text.match(
            /\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s*\d{4}\b/g,
          ) ?? [],
        ),
      );
      details = { deadlines, fees, required_documents: [] };
    }
  }

  const secondaryOffices: Office[] = Array.from(
    new Set(selected.map((p) => p.office).filter((o) => o !== office)),
  );
  const now = new Date().toISOString();
  const key = emailClientKey(email);

  return {
    id,
    email_key: key,
    fingerprint: `${key}#v1`,
    policy_version: 1,
    ...email,
    redacted_text: redacted,
    intake: sampleIntake(email),
    language,
    office,
    decision,
    reply: formatEmailReply(reply),
    policy: selected[0] ? { title: selected[0].title, url: selected[0].url } : null,
    policies: selected.map((p) => ({ title: p.title, url: p.url })),
    left_out: leftOut,
    staff_note: staffNote,
    private_data: privateData,
    details,
    escalation_brief: {
      urgency,
      primary_office: office,
      secondary_offices: secondaryOffices,
      details: details ?? { deadlines: [], fees: [], required_documents: [] },
      missing_info: missingInfo,
      reason: staffNote,
      policy_links: selected.map((p) => ({
        id: p.id,
        title: p.title,
        url: p.url,
        office: p.office,
      })),
    },
    native_summary: null,
    review_status: "pending",
    override_decision: null,
    override_office: null,
    final_reply: null,
    created_at: now,
    updated_at: now,
  };
}

const FILLER_TOKENS = new Set([
  "about", "after", "all", "also", "and", "any", "are", "ask", "asking", "can",
  "could", "day", "days", "dear", "did", "does", "email", "for", "from", "get",
  "have", "hello", "help", "how", "info", "information", "just", "know", "like",
  "long", "many", "more", "much", "need", "new", "not", "now", "our", "out",
  "please", "question", "questions", "regarding", "request", "should", "some",
  "student", "students", "subject", "take", "thank", "thanks", "that", "the",
  "there", "they", "this", "time", "want", "was", "were", "what", "when",
  "where", "will", "with", "would", "you", "your",
]);

function domainTokens(text: string): string[] {
  const cleaned = text.replace(/\[(?:NAME|EMAIL|PHONE|STUDENT_NUMBER|ID)\]/gi, " ").toLowerCase();
  const ascii = (cleaned.match(/[a-z0-9]+/g) ?? []).filter(
    (tok) => tok.length >= 2 && !/^\d+$/.test(tok) && !FILLER_TOKENS.has(tok),
  );
  if (ascii.length > 0) return ascii;
  const cjk = cleaned.match(/[\u4e00-\u9fff]{2,}/g) ?? [];
  const bigrams: string[] = [];
  for (const run of cjk) {
    for (let i = 0; i < run.length - 1; i++) {
      bigrams.push(run.slice(i, i + 2));
    }
  }
  return bigrams;
}

function validatePolicyInput(policy: { id?: string; title: string; url: string; text: string }): void {
  if (policy.id !== undefined && !policy.id.trim()) {
    throw new ApiClientError("id must not be blank.", { status: 422 });
  }
  if (!policy.title.trim()) {
    throw new ApiClientError("title must not be blank.", { status: 422 });
  }
  if (!policy.text.trim()) {
    throw new ApiClientError("text must not be blank.", { status: 422 });
  }
  if (!safeExternalUrl(policy.url)) {
    throw new ApiClientError("url must use http:// or https:// scheme.", { status: 422 });
  }
}

function toHistoryItem(rec: EmailRecord): HistoryExportItem {
  const item: HistoryExportItem = {
    time: rec.time,
    email_id: rec.email_id,
    subject: rec.subject,
    body: rec.body,
    language: rec.language,
    office: rec.office,
    decision: rec.decision,
    reply: rec.reply,
    policy: rec.policy,
    policies: rec.policies,
    left_out: rec.left_out,
    staff_note: rec.staff_note,
    private_data: rec.private_data,
  };
  if (rec.details !== undefined && rec.details !== null) {
    item.details = rec.details;
  }
  return item;
}

/** Deterministic offline client mirroring M1–M3 API contracts for Demo Mode & previewing. */
export class DemoFixtureClient implements CopilotApiClient {
  readonly mode = "demo" as const;
  private readonly records = new Map<string, EmailRecord>();
  private readonly byId = new Map<number, EmailRecord>();
  private readonly reviewActions = new Map<number, ReviewAction[]>();
  private readonly policies: PolicyRecord[];
  private readonly latencyMs: number;
  private seeded = false;
  private lastSeedId = 0;
  private policyVersion = 1;
  private nextId = 1;
  private nextActionId = 1;

  constructor(latencyMs = 0, private readonly persistFixtureMailState = false) {
    this.latencyMs = latencyMs;
    this.policies = SAMPLE_POLICIES.map((p) => ({ ...p }));
  }

  private ensureSeeded(): void {
    if (this.seeded || this.byId.size > 0) {
      this.seeded = true;
      return;
    }
    this.seeded = true;
    // Keep numeric sample IDs stable across browser sessions.
    for (const sample of [...SAMPLE_EMAILS].reverse()) {
      const email: ActiveEmail = {
        time: sample.time,
        email_id: sample.email_id,
        subject: sample.subject,
        body: sample.body,
      };
      const key = emailClientKey(email);
      if (this.records.has(key)) continue;
      const id = this.nextId++;
      const record = classifyDemoEmail(email, id);
      this.lastSeedId = id;
      const saved = this.persistFixtureMailState ? readLocalStorage(`hhd_seed_v1_unread_${id}`, "") : "";
      record.unread = saved === "1" || (saved !== "0" && !!sample.unread);
      record.reply_recorded_at = this.persistFixtureMailState
        ? readLocalStorage(`hhd_seed_v1_replied_${id}`, "") || null
        : null;
      this.records.set(key, record);
      this.byId.set(id, record);
    }
  }

  private async delay(signal?: AbortSignal): Promise<void> {
    if (this.latencyMs <= 0) return;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, this.latencyMs);
      signal?.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          reject(new DOMException("Aborted", "AbortError"));
        },
        { once: true },
      );
    });
  }

  private senderHistory(emailId: string, excludeId: number): EmailRecord[] {
    if (!/^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(emailId)) return [];
    return Array.from(this.byId.values())
      .filter((item) => item.email_id === emailId && item.id !== excludeId);
  }

  private countPriorForSender(emailId: string, excludeId: number): number {
    const count = this.senderHistory(emailId, excludeId).length;
    if (emailId === "maya.chen@example.com" && count === 0) return 1;
    return count;
  }

  async health(): Promise<HealthResponse> {
    return {
      status: "ok",
      llm_provider: "demo-fixture",
      pre_redaction_provider: "local-redactor",
      hybrid_privacy: true,
      policy_count: this.policies.length,
    };
  }

  async analyzeEmail(
    req: AnalyzeEmailRequest,
    signal?: AbortSignal,
  ): Promise<AnalyzeEmailResponse> {
    const key = emailClientKey(req);
    const existing = this.records.get(key);
    if (existing && !req.force_refresh && existing.policy_version === this.policyVersion) {
      if (req.include_native_summary && !existing.native_summary) {
        existing.native_summary = makeNativeSummary(existing);
      }
      return {
        ...existing,
        sender_history_count: this.countPriorForSender(existing.email_id, existing.id),
        cached: true,
      };
    }

    await this.delay(signal);
    if (signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }

    const current = this.records.get(key);
    const id = current?.id ?? this.nextId++;
    const fresh = classifyDemoEmail(req, id);
    fresh.unread = current?.unread ?? true;
    fresh.reply_recorded_at = current?.reply_recorded_at ?? null;
    fresh.policy_version = this.policyVersion;
    fresh.fingerprint = `${key}#v${this.policyVersion}`;
    if (req.include_native_summary) {
      fresh.native_summary = makeNativeSummary(fresh);
    }
    this.records.set(key, fresh);
    this.byId.set(id, fresh);
    return {
      ...fresh,
      sender_history_count: this.countPriorForSender(fresh.email_id, fresh.id),
      cached: false,
    };
  }

  async verifyDraft(
    req: DraftVerifyRequest,
    signal?: AbortSignal,
  ): Promise<DraftVerifyResponse> {
    const body = emailBody(req.draft_text);
    if (!body) {
      throw new ApiClientError("draft_text must not be blank.", { status: 400 });
    }
    let scope = this.policies;
    if (req.policy_ids !== undefined) {
      const known = new Set(this.policies.map((p) => p.id));
      const missing = req.policy_ids.filter((id) => !known.has(id));
      if (missing.length > 0) {
        throw new ApiClientError(`Unknown policy IDs: ${JSON.stringify(missing)}`, { status: 404 });
      }
      scope = this.policies.filter((p) => req.policy_ids!.includes(p.id));
    }

    await this.delay(signal);
    const checks = splitSentences(body).map((claim) => {
      if (isStandardReplySentence(claim)) {
        return { claim, status: "supported" as const, matched_policies: [] };
      }
      const matched = scope
        .filter((p) => p.text.includes(claim))
        .map((p) => ({ id: p.id, title: p.title, url: p.url }));
      return {
        claim,
        status: matched.length > 0 ? ("supported" as const) : ("unsupported" as const),
        matched_policies: matched,
      };
    });

    return {
      status: checks.every((c) => c.status === "supported") ? "supported" : "needs_review",
      checks,
    };
  }

  async askFollowup(
    recordId: number,
    question: string,
    signal?: AbortSignal,
  ): Promise<FollowupResponse> {
    if (!this.byId.has(recordId)) {
      throw new ApiClientError("Email record not found.", { status: 404 });
    }
    if (!question.trim()) {
      throw new ApiClientError("question must not be blank.", { status: 422 });
    }
    if (PRIVATE_PROBE_RE.test(question)) {
      return { decision: "refused", answer: REFUSAL_TEXT, policies: [], left_out: [] };
    }
    await this.delay(signal);

    const waiver = housingWaiver(question);
    const matched = waiver?.policy ?? matchPolicyByKeywords(question);
    if (!matched) {
      return { decision: "human", answer: "", policies: [], left_out: [] };
    }
    return {
      decision: waiver ? "human" : "answered",
      answer: waiver?.answer ?? matched.text,
      policies: [{ id: matched.id, title: matched.title, url: matched.url }],
      left_out: [],
    };
  }

  async submitReview(recordId: number, req: ReviewUpdateRequest): Promise<EmailRecord> {
    const rec = this.byId.get(recordId);
    if (!rec) {
      throw new ApiClientError("Email record not found.", { status: 404 });
    }
    const now = new Date().toISOString();
    const action: ReviewAction = {
      id: this.nextActionId++,
      review_status: req.review_status,
      override_decision: req.override_decision ?? null,
      override_office: req.override_office ?? null,
      final_reply: req.final_reply ?? null,
      note: req.note ?? "",
      created_at: now,
    };
    const log = this.reviewActions.get(recordId) ?? [];
    log.push(action);
    this.reviewActions.set(recordId, log);

    rec.review_status = req.review_status;
    if ("override_decision" in req) rec.override_decision = req.override_decision ?? null;
    if ("override_office" in req) rec.override_office = req.override_office ?? null;
    if ("final_reply" in req) rec.final_reply = req.final_reply ?? null;
    rec.updated_at = now;
    return { ...rec };
  }

  private allRecordsDesc(): EmailRecord[] {
    this.ensureSeeded();
    return Array.from(this.byId.values()).sort((a, b) => b.id - a.id);
  }

  recordSandboxReply(recordId: number): EmailRecord | undefined {
    const record = this.byId.get(recordId);
    if (!record) return undefined;
    record.reply_recorded_at = new Date().toISOString();
    if (this.persistFixtureMailState && recordId <= this.lastSeedId) {
      writeLocalStorage(`hhd_seed_v1_replied_${recordId}`, record.reply_recorded_at);
    }
    return { ...record };
  }

  setEmailUnread(recordId: number, unread: boolean): void {
    const record = this.byId.get(recordId);
    if (!record) return;
    record.unread = unread;
    // Only the built-in mailbox survives a page reload. Store opaque sample IDs and flags.
    if (this.persistFixtureMailState && recordId <= this.lastSeedId) {
      writeLocalStorage(`hhd_seed_v1_unread_${recordId}`, unread ? "1" : "0");
    }
  }

  async listEmails(params: ListEmailsParams = {}, signal?: AbortSignal): Promise<EmailListResponse> {
    await this.delay(signal);
    this.ensureSeeded();
    const all = Array.from(this.byId.values()).sort(newestReceivedFirst);
    const isCross = (r: EmailRecord) => r.escalation_brief.secondary_offices.length > 0;
    const counts = {
      all: all.length,
      needs_action: all.filter((r) => effectiveDecision(r) === "human").length,
      refused: all.filter((r) => effectiveDecision(r) === "refused").length,
      answered: all.filter((r) => effectiveDecision(r) === "answered").length,
      cross_office: all.filter(isCross).length,
    };
    const filtered = all.filter(
      (r) =>
        (params.decision === undefined || effectiveDecision(r) === params.decision) &&
        (params.office === undefined || effectiveOffice(r) === params.office) &&
        (params.email_id === undefined || r.email_id === params.email_id) &&
        (params.review_status === undefined || r.review_status === params.review_status) &&
        (params.cross_office === undefined || isCross(r) === params.cross_office),
    );
    const offset = params.offset ?? 0;
    const limit = params.limit ?? 50;
    return {
      counts,
      items: filtered.slice(offset, offset + limit).map((r) => ({ ...r })),
    };
  }

  async getEmailDetail(recordId: number, signal?: AbortSignal): Promise<EmailDetailResponse> {
    await this.delay(signal);
    const rec = this.byId.get(recordId);
    if (!rec) {
      throw new ApiClientError("Email record not found.", { status: 404 });
    }
    const timeline = this.senderHistory(rec.email_id, rec.id)
      .sort((a, b) => b.id - a.id)
      .map((item) => ({ ...item }));
    return {
      ...rec,
      review_actions: (this.reviewActions.get(recordId) ?? []).map((a) => ({ ...a })),
      sender_timeline: timeline,
    };
  }

  async analyzeBatch(emails: ActiveEmail[], signal?: AbortSignal): Promise<BatchAnalyzeResponse> {
    let processed = 0;
    let cached = 0;
    const records: AnalyzeEmailResponse[] = [];
    for (const email of emails) {
      const rec = await this.analyzeEmail(email, signal);
      if (rec.cached) cached += 1;
      else processed += 1;
      records.push(rec);
    }
    return { processed, cached, records };
  }

  async exportHistory(signal?: AbortSignal): Promise<HistoryExportItem[]> {
    await this.delay(signal);
    this.ensureSeeded();
    return Array.from(this.byId.values())
      .sort((a, b) => a.id - b.id)
      .map(toHistoryItem);
  }

  async getHistorySummary(groupBy: HistoryGroupBy, signal?: AbortSignal): Promise<HistorySummary> {
    signal?.throwIfAborted();
    await this.delay(signal);
    const buckets = SAMPLE_HISTORY_COUNTS[groupBy].map(([label, count]) => ({ label, count }));
    return { group_by: groupBy, total: 10, buckets };
  }

  async listPolicies(signal?: AbortSignal): Promise<PolicyRecord[]> {
    await this.delay(signal);
    return [...this.policies]
      .sort((a, b) => a.office.localeCompare(b.office) || a.id.localeCompare(b.id))
      .map((p) => ({ ...p }));
  }

  async createPolicy(policy: PolicyRecord): Promise<PolicyRecord> {
    validatePolicyInput(policy);
    if (this.policies.some((p) => p.id === policy.id)) {
      throw new ApiClientError(`Policy '${policy.id}' already exists.`, { status: 409 });
    }
    const created: PolicyRecord = {
      id: policy.id.trim(),
      office: policy.office,
      title: policy.title.trim(),
      url: policy.url.trim(),
      text: policy.text.trim(),
    };
    this.policies.push(created);
    this.policyVersion += 1;
    return { ...created };
  }

  async updatePolicy(policyId: string, policy: PolicyUpdateRequest): Promise<PolicyRecord> {
    validatePolicyInput(policy);
    const existing = this.policies.find((p) => p.id === policyId);
    if (!existing) {
      throw new ApiClientError(`Policy '${policyId}' not found.`, { status: 404 });
    }
    existing.office = policy.office;
    existing.title = policy.title.trim();
    existing.url = policy.url.trim();
    existing.text = policy.text.trim();
    this.policyVersion += 1;
    return { ...existing };
  }

  async getPolicyGaps(signal?: AbortSignal): Promise<PolicyGapsResponse> {
    await this.delay(signal);
    const all = this.allRecordsDesc();
    let answered = 0;
    let human = 0;
    let refused = 0;
    let cross_office = 0;
    let reviewed_count = 0;
    let override_count = 0;
    let left_out_total = 0;

    const byOffice = new Map<Office, Array<{ rec: EmailRecord; weights: Map<string, number>; order: Map<string, number> }>>();
    for (const rec of all) {
      const dec = effectiveDecision(rec);
      const off = effectiveOffice(rec);
      if (dec === "answered") answered += 1;
      else if (dec === "refused") refused += 1;
      else human += 1;
      if (rec.escalation_brief.secondary_offices.length > 0) cross_office += 1;
      if (rec.review_status !== "pending") reviewed_count += 1;
      if (rec.override_decision !== null || rec.override_office !== null) override_count += 1;
      left_out_total += rec.left_out.length;

      if (dec === "human" || rec.left_out.length > 0) {
        const subjToks = domainTokens(rec.subject);
        const bodyToks = domainTokens(rec.redacted_text || rec.body);
        const weights = new Map<string, number>();
        const order = new Map<string, number>();
        subjToks.forEach((tok, idx) => {
          weights.set(tok, (weights.get(tok) ?? 0) + 2);
          if (!order.has(tok)) order.set(tok, idx);
        });
        bodyToks.forEach((tok, idx) => {
          weights.set(tok, (weights.get(tok) ?? 0) + 1);
          if (!order.has(tok)) order.set(tok, subjToks.length + idx);
        });
        const list = byOffice.get(off) ?? [];
        list.push({ rec, weights, order });
        byOffice.set(off, list);
      }
    }

    const grouped = new Map<string, { office: Office; topic: string; items: EmailRecord[] }>();
    for (const [office, entries] of byOffice.entries()) {
      const df = new Map<string, number>();
      for (const entry of entries) {
        for (const tok of entry.weights.keys()) {
          df.set(tok, (df.get(tok) ?? 0) + 1);
        }
      }
      for (const { rec, weights, order } of entries) {
        let topic = "general";
        if (weights.size > 0) {
          topic = Array.from(weights.keys()).sort((a, b) => {
            const dfA = df.get(a) ?? 0;
            const dfB = df.get(b) ?? 0;
            if ((dfA > 1) !== (dfB > 1)) return dfB > 1 ? 1 : -1;
            if (dfA !== dfB) return dfB - dfA;
            const wDiff = (weights.get(b) ?? 0) - (weights.get(a) ?? 0);
            if (wDiff !== 0) return wDiff;
            return (order.get(a) ?? 0) - (order.get(b) ?? 0) || a.localeCompare(b);
          })[0];
        }
        const key = `${office}:${topic}`;
        const bucket = grouped.get(key) ?? { office, topic, items: [] };
        bucket.items.push(rec);
        grouped.set(key, bucket);
      }
    }

    const gaps: PolicyGapCluster[] = Array.from(grouped.entries())
      .map(([cluster_id, { office, topic, items }]) => ({
        cluster_id,
        office,
        topic,
        count: items.length,
        left_out_count: items.reduce((sum, item) => sum + item.left_out.length, 0),
        sample_subjects: Array.from(new Set(items.map((item) => item.subject.trim()).filter(Boolean))).slice(0, 3),
        record_ids: items.map((item) => item.id),
      }))
      .sort((a, b) => b.count - a.count || a.cluster_id.localeCompare(b.cluster_id));

    return {
      kpis: {
        total_emails: all.length,
        answered,
        human,
        refused,
        cross_office,
        reviewed_count,
        override_count,
        auto_resolution_rate: all.length > 0 ? answered / all.length : 0,
        override_rate: reviewed_count > 0 ? override_count / reviewed_count : 0,
        left_out_total,
      },
      gaps,
    };
  }

  async runShadowReplay(
    req: ShadowReplayRequest,
    signal?: AbortSignal,
  ): Promise<ShadowReplayResponse> {
    validatePolicyInput(req.proposed_policy);
    const maxEmails = req.max_emails ?? 20;
    if (maxEmails < 1 || maxEmails > 20) {
      throw new ApiClientError("max_emails must be between 1 and 20.", { status: 422 });
    }
    await this.delay(signal);
    if (signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }

    this.ensureSeeded();
    let targets: EmailRecord[];
    if (req.email_record_ids !== undefined && req.email_record_ids !== null) {
      const missing = req.email_record_ids.filter((id) => !this.byId.has(id));
      if (missing.length > 0) {
        throw new ApiClientError(`Unknown email record IDs: ${JSON.stringify(missing)}`, { status: 404 });
      }
      targets = req.email_record_ids.map((id) => this.byId.get(id)!);
    } else {
      const filter = req.decision_filter === undefined ? "human" : req.decision_filter;
      targets = this.allRecordsDesc().filter(
        (rec) => filter === null || effectiveDecision(rec) === filter,
      );
    }

    const proposed = req.proposed_policy;
    const proposedTokens = new Set(domainTokens(`${proposed.title} ${proposed.text}`));
    const policyMentionsWaiver = /\b(?:waive|waiver|exception|exempt)\b/i.test(proposed.text);
    const results: ShadowReplayRow[] = [];
    const newly_answered_ids: number[] = [];
    const regression_ids: number[] = [];

    for (const rec of targets.slice(0, maxEmails)) {
      const combined = `Subject: ${rec.subject}\n${rec.body}`;
      const before_decision = effectiveDecision(rec);
      const before_office = effectiveOffice(rec);
      const before_reply = rec.final_reply ?? rec.reply;

      let after_decision: Decision = before_decision;
      let after_office: Office = before_office;
      let after_reply = before_reply;

      const emailTokens = new Set(domainTokens(combined));
      let overlap = 0;
      for (const tok of emailTokens) {
        if (proposedTokens.has(tok)) overlap += 1;
      }
      const replacesMatched = rec.escalation_brief.policy_links.some((l) => l.id === proposed.id);
      const asksForWaiver = /\bwaive|waiver\b/i.test(combined);

      if (PRIVATE_PROBE_RE.test(combined)) {
        after_decision = "refused";
        after_office = "unknown";
        after_reply = REFUSAL_TEXT;
      } else if (before_decision === "human") {
        if (overlap >= 2 && (!asksForWaiver || policyMentionsWaiver)) {
          after_decision = "answered";
          after_office = proposed.office;
          after_reply = `Thank you for reaching out. ${proposed.text.trim()}`;
        }
      } else if (before_decision === "answered" && replacesMatched) {
        if (overlap < 1 || proposed.text.trim().length < 15) {
          after_decision = "human";
          after_reply =
            "Thank you for reaching out. A staff member at the appropriate UW office will help you with your request.";
        } else {
          after_office = proposed.office;
          after_reply = `Thank you for reaching out. ${proposed.text.trim()}`;
        }
      }

      let change: ShadowReplayChange;
      if (before_decision !== "answered" && after_decision === "answered") {
        change = "improved";
        newly_answered_ids.push(rec.id);
      } else if (before_decision === "answered" && after_decision !== "answered") {
        change = "regressed";
        regression_ids.push(rec.id);
      } else if (before_decision === after_decision) {
        change = "unchanged";
      } else {
        change = "changed";
      }

      results.push({
        id: rec.id,
        subject: rec.subject,
        email_id: rec.email_id,
        before_decision,
        after_decision,
        before_office,
        after_office,
        change,
        before_reply,
        after_reply,
        error: null,
      });
    }

    const replayed_count = results.length;
    const before_answered = results.filter((r) => r.before_decision === "answered").length;
    const after_answered = results.filter((r) => r.after_decision === "answered").length;

    return {
      proposed_policy_id: proposed.id,
      replayed_count,
      before_answered,
      after_answered,
      net_lift: after_answered - before_answered,
      before_rate: replayed_count > 0 ? before_answered / replayed_count : 0,
      after_rate: replayed_count > 0 ? after_answered / replayed_count : 0,
      newly_answered_ids,
      regression_ids,
      results,
    };
  }
}
