"""Pydantic request and response contracts for the Husky Help Desk HTTP API."""
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from llm.history_summary import HistoryGroup

OfficeLiteral = Literal[
    "registrar",
    "international_student",
    "financial_aid",
    "it",
    "housing",
    "unknown",
]
DecisionLiteral = Literal["answered", "human", "refused"]
ReviewStatusLiteral = Literal["pending", "approved", "edited", "flagged"]


class EmailInput(BaseModel):
    time: str
    email_id: str
    subject: str
    body: str


class AnalyzeEmailRequest(EmailInput):
    force_refresh: bool = False
    include_native_summary: bool = False


class ReviewUpdateRequest(BaseModel):
    review_status: ReviewStatusLiteral
    override_decision: DecisionLiteral | None = None
    override_office: OfficeLiteral | None = None
    final_reply: str | None = None
    note: str = ""


class DraftVerifyRequest(BaseModel):
    draft_text: str
    policy_ids: list[str] | None = None
    question: str | None = None


class FollowupRequest(BaseModel):
    question: str

    @field_validator("question")
    @classmethod
    def must_not_be_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("question must not be blank.")
        return value


class PolicyBase(BaseModel):
    office: OfficeLiteral
    title: str = Field(min_length=1, max_length=256)
    url: str = Field(min_length=1, max_length=512)
    text: str = Field(min_length=1)

    @field_validator("url")
    @classmethod
    def must_be_http_url(cls, value: str) -> str:
        trimmed = value.strip()
        if not (trimmed.startswith("https://") or trimmed.startswith("http://")):
            raise ValueError("url must use http:// or https:// scheme.")
        return trimmed


class PolicyCreate(PolicyBase):
    id: str = Field(min_length=1, max_length=128)


class PolicyUpdate(PolicyBase):
    pass


class PolicyResponse(PolicyCreate):
    pass


class HealthResponse(BaseModel):
    status: Literal["ok"]
    llm_provider: str
    pre_redaction_provider: str
    hybrid_privacy: bool
    policy_count: int


class PolicySummary(BaseModel):
    title: str
    url: str


class PolicyRef(PolicySummary):
    id: str = ""


class PolicyLink(PolicyRef):
    office: str = ""


class PrivateDataModel(BaseModel):
    names: list[str] = Field(default_factory=list)
    student_numbers: list[str] = Field(default_factory=list)
    phones: list[str] = Field(default_factory=list)
    emails: list[str] = Field(default_factory=list)


class DetailsModel(BaseModel):
    deadlines: list[str] = Field(default_factory=list)
    fees: list[str] = Field(default_factory=list)
    required_documents: list[str] = Field(default_factory=list)


class EscalationBriefModel(BaseModel):
    urgency: str = "normal"
    primary_office: str = "unknown"
    secondary_offices: list[str] = Field(default_factory=list)
    details: DetailsModel = Field(default_factory=DetailsModel)
    missing_info: list[str] = Field(default_factory=list)
    reason: str = ""
    policy_links: list[PolicyLink] = Field(default_factory=list)


class NativeSummaryModel(BaseModel):
    language: str
    summary: str
    disclaimer: str


class EmailIntakeModel(BaseModel):
    summary: str
    request_highlights: list[str]


class ReviewActionResponse(BaseModel):
    id: int
    review_status: ReviewStatusLiteral
    override_decision: DecisionLiteral | None = None
    override_office: OfficeLiteral | None = None
    final_reply: str | None = None
    note: str
    created_at: str | None = None


class HistoryExportItem(EmailInput):
    language: str
    office: OfficeLiteral
    decision: DecisionLiteral
    reply: str
    policy: PolicySummary | None = None
    policies: list[PolicySummary] = Field(default_factory=list)
    left_out: list[str] = Field(default_factory=list)
    staff_note: str
    private_data: PrivateDataModel
    details: DetailsModel | None = None


class HistorySummaryBucket(BaseModel):
    label: str
    count: int


class HistorySummaryResponse(BaseModel):
    group_by: HistoryGroup
    total: int
    buckets: list[HistorySummaryBucket]


class EmailRecordResponse(HistoryExportItem):
    id: int
    email_key: str
    fingerprint: str
    policy_version: int
    redacted_text: str
    escalation_brief: EscalationBriefModel
    native_summary: NativeSummaryModel | None = None
    intake: EmailIntakeModel | None = None
    review_status: ReviewStatusLiteral
    override_decision: DecisionLiteral | None = None
    override_office: OfficeLiteral | None = None
    final_reply: str | None = None
    created_at: str | None = None
    updated_at: str | None = None


class AnalyzeEmailResponse(EmailRecordResponse):
    sender_history_count: int
    cached: bool


class EmailDetailResponse(EmailRecordResponse):
    review_actions: list[ReviewActionResponse] = Field(default_factory=list)
    sender_timeline: list[EmailRecordResponse] = Field(default_factory=list)


class EmailListCounts(BaseModel):
    all: int
    needs_action: int
    refused: int
    answered: int
    cross_office: int


class EmailListResponse(BaseModel):
    counts: EmailListCounts
    items: list[EmailRecordResponse]


class BatchAnalyzeResponse(BaseModel):
    processed: int
    cached: int
    records: list[AnalyzeEmailResponse]


class DraftCheckItem(BaseModel):
    claim: str
    status: Literal["supported", "unsupported"]
    matched_policies: list[PolicyRef] = Field(default_factory=list)


class DraftVerifyResponse(BaseModel):
    status: Literal["supported", "needs_review"]
    checks: list[DraftCheckItem]


class FollowupResponse(BaseModel):
    decision: DecisionLiteral
    answer: str
    policies: list[PolicyRef] = Field(default_factory=list)
    left_out: list[str] = Field(default_factory=list)


class PolicyGapKpis(BaseModel):
    total_emails: int
    answered: int
    human: int
    refused: int
    cross_office: int
    reviewed_count: int
    override_count: int
    auto_resolution_rate: float
    override_rate: float
    left_out_total: int


class PolicyGapCluster(BaseModel):
    cluster_id: str
    office: OfficeLiteral
    topic: str
    count: int
    left_out_count: int
    sample_subjects: list[str] = Field(default_factory=list)
    record_ids: list[int] = Field(default_factory=list)


class PolicyGapsResponse(BaseModel):
    kpis: PolicyGapKpis
    gaps: list[PolicyGapCluster] = Field(default_factory=list)


class ShadowReplayRequest(BaseModel):
    proposed_policy: PolicyCreate
    email_record_ids: list[int] | None = None
    decision_filter: DecisionLiteral | None = "human"
    max_emails: int = Field(default=20, ge=1, le=20)


class ShadowReplayRow(BaseModel):
    id: int
    subject: str
    email_id: str
    before_decision: DecisionLiteral
    after_decision: DecisionLiteral
    before_office: OfficeLiteral
    after_office: OfficeLiteral
    change: Literal["improved", "regressed", "unchanged", "changed"]
    before_reply: str
    after_reply: str
    error: str | None = None


class ShadowReplayResponse(BaseModel):
    proposed_policy_id: str
    replayed_count: int
    before_answered: int
    after_answered: int
    net_lift: int
    before_rate: float
    after_rate: float
    newly_answered_ids: list[int] = Field(default_factory=list)
    regression_ids: list[int] = Field(default_factory=list)
    results: list[ShadowReplayRow] = Field(default_factory=list)
