"""FastAPI application factory exposing Husky Help Desk core & Copilot seams.

Run locally:
    python3 -m uvicorn api.app:create_app --factory --reload
"""
import os
from collections.abc import Callable
from functools import partial

import ollama
from fastapi import APIRouter, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from httpx import TransportError

import main as core_pipeline
from api.db import make_session_factory
from api.repository import HelpDeskRepository, compute_email_key, compute_fingerprint
from api.schemas import (
    AnalyzeEmailRequest,
    AnalyzeEmailResponse,
    BatchAnalyzeResponse,
    DecisionLiteral,
    DraftVerifyRequest,
    DraftVerifyResponse,
    EmailDetailResponse,
    EmailInput,
    EmailListResponse,
    EmailRecordResponse,
    FollowupRequest,
    FollowupResponse,
    HealthResponse,
    HistoryExportItem,
    HistorySummaryResponse,
    OfficeLiteral,
    PolicyCreate,
    PolicyGapsResponse,
    PolicyResponse,
    PolicyUpdate,
    ReviewStatusLiteral,
    ReviewUpdateRequest,
    ShadowReplayRequest,
    ShadowReplayResponse,
)
from llm.copilot import (
    answer_followup,
    build_escalation_brief,
    refused_followup,
    summarize_native_language,
    verify_staff_draft,
)
from llm.history_summary import HistoryGroup, HistorySummaryUnavailable, read_batch_history_summary
from llm.insights import compute_policy_gaps, run_shadow_replay
from llm.intake import summarize_intake
from llm.provider import provider_status
from llm.request_safety import is_private_request
from llm.utils import load_data

_LLM_ERRORS = (ValueError, ConnectionError, ollama.ResponseError, TransportError)
PipelineFn = Callable[[str, list[dict]], tuple[dict, dict]]
FollowupFn = Callable[[str, str, list[dict]], dict]


def _default_pipeline(question: str, policies: list[dict], *, interactive: bool = False) -> tuple[dict, dict]:
    return core_pipeline.analyze_question(question, policies=policies, interactive=interactive)


def _cors_settings() -> tuple[list[str], str | None]:
    raw_origins = os.environ.get("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
    origins = [origin.strip() for origin in raw_origins.split(",") if origin.strip()]
    origin_regex = (os.environ.get("CORS_ORIGIN_REGEX", "") or "").strip() or None
    return origins, origin_regex


def _safe_native_summary(reply_text: str, language: str) -> dict | None:
    if not reply_text:
        return None
    try:
        return summarize_native_language(reply_text, language)
    except _LLM_ERRORS:
        return None


def _fill_staff_intake(repo: HelpDeskRepository, record: dict) -> None:
    if record["intake"] is not None or not record["redacted_text"].strip():
        return
    try:
        intake = summarize_intake(record["body"], record["redacted_text"], record["private_data"],
                                  subject=record["subject"])
    except _LLM_ERRORS:
        return
    record["intake"] = repo.attach_intake(record, intake)


def _analyze_email(
    repo: HelpDeskRepository,
    run_pipeline: PipelineFn,
    email_dict: dict,
    official_policies: list[dict],
    *,
    force_refresh: bool = False,
    include_native_summary: bool = False,
) -> tuple[dict, bool]:
    version = repo.get_policy_version()
    email_key = compute_email_key(email_dict)
    fp = compute_fingerprint(email_dict, version, official_policies)

    if not force_refresh:
        cached = repo.find_by_fingerprint(fp)
        if cached is not None:
            if include_native_summary and cached.get("native_summary") is None:
                summary = _safe_native_summary(cached["reply"], cached.get("language", "English"))
                if summary is not None:
                    cached = repo.update_native_summary(cached["id"], summary) or cached
            cached["sender_history_count"] = repo.count_sender_history(
                cached["email_id"], exclude_id=cached["id"]
            )
            cached["cached"] = True
            _fill_staff_intake(repo, cached)
            return cached, True

    question = f"Subject: {email_dict['subject']}\n{email_dict['body']}"
    try:
        result, context = run_pipeline(question, official_policies)
    except _LLM_ERRORS:
        result = core_pipeline.fallback_result(
            core_pipeline.empty_result(),
            "analysis",
            private_request=is_private_request(question),
        )
        context = {"redacted_text": "", "urgency": "normal", "selected_policies": []}

    selected_policies = context.get("selected_policies", [])
    urgency = context.get("urgency", "normal")
    redacted_text = context.get("redacted_text", "")
    # Use English redacted_text so missing-info rules work for non-English incoming emails.
    english_question = redacted_text or question
    brief = build_escalation_brief(english_question, result, selected_policies, urgency=urgency)

    native_summary = (
        _safe_native_summary(result.get("reply", ""), result.get("language", "English"))
        if include_native_summary
        else None
    )
    saved = repo.save_email_record(
        email_dict,
        email_key=email_key,
        fingerprint=fp,
        policy_version=version,
        result=result,
        redacted_text=redacted_text,
        escalation_brief=brief,
        native_summary=native_summary,
    )
    saved["sender_history_count"] = repo.count_sender_history(
        saved["email_id"], exclude_id=saved["id"]
    )
    saved["cached"] = False
    _fill_staff_intake(repo, saved)
    return saved, False


def _build_email_router(
    repo: HelpDeskRepository, run_pipeline: PipelineFn, draft_pipeline: PipelineFn,
    official_policies: list[dict],
) -> APIRouter:
    router = APIRouter(prefix="/api", tags=["emails"])

    @router.post("/emails/analyze", response_model=AnalyzeEmailResponse)
    def analyze_email(req: AnalyzeEmailRequest) -> dict:
        email_dict = {
            "time": req.time,
            "email_id": req.email_id,
            "subject": req.subject,
            "body": req.body,
        }
        record, _ = _analyze_email(
            repo,
            draft_pipeline,
            email_dict,
            official_policies,
            force_refresh=req.force_refresh,
            include_native_summary=req.include_native_summary,
        )
        return record

    @router.post("/emails/batch", response_model=BatchAnalyzeResponse)
    def analyze_batch(emails: list[EmailInput]) -> dict:
        processed = 0
        cached_count = 0
        records = []
        for item in emails:
            rec, was_cached = _analyze_email(repo, run_pipeline, item.model_dump(), official_policies)
            if was_cached:
                cached_count += 1
            else:
                processed += 1
            records.append(rec)
        return {"processed": processed, "cached": cached_count, "records": records}

    @router.get("/emails", response_model=EmailListResponse)
    def list_emails(
        decision: DecisionLiteral | None = None,
        office: OfficeLiteral | None = None,
        email_id: str | None = None,
        review_status: ReviewStatusLiteral | None = None,
        cross_office: bool | None = None,
        limit: int = Query(default=50, ge=1, le=200),
        offset: int = Query(default=0, ge=0),
    ) -> dict:
        return repo.list_emails(
            decision=decision,
            office=office,
            email_id=email_id,
            review_status=review_status,
            cross_office=cross_office,
            limit=limit,
            offset=offset,
        )

    @router.get("/emails/{record_id}", response_model=EmailDetailResponse)
    def get_email(record_id: int) -> dict:
        detail = repo.get_email_detail(record_id)
        if detail is None:
            raise HTTPException(status_code=404, detail="Email record not found.")
        _fill_staff_intake(repo, detail)
        return detail

    @router.patch("/emails/{record_id}/review", response_model=EmailRecordResponse)
    def review_email(record_id: int, req: ReviewUpdateRequest) -> dict:
        updated = repo.add_review_action(record_id, req.model_dump(exclude_unset=True))
        if updated is None:
            raise HTTPException(status_code=404, detail="Email record not found.")
        return updated

    @router.get(
        "/export/history",
        response_model=list[HistoryExportItem],
        response_model_exclude_unset=True,
    )
    def export_history() -> list[dict]:
        return repo.export_history()

    @router.get("/history/summary", response_model=HistorySummaryResponse)
    def history_summary(group_by: HistoryGroup = "office") -> dict:
        try:
            return read_batch_history_summary(group_by, official_policies)
        except HistorySummaryUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc

    return router


def _build_copilot_router(
    repo: HelpDeskRepository, run_followup: FollowupFn, official_policies: list[dict],
) -> APIRouter:
    router = APIRouter(prefix="/api", tags=["copilot"])
    official_by_id = {policy["id"]: policy for policy in official_policies}

    @router.post("/drafts/verify", response_model=DraftVerifyResponse)
    def verify_draft(req: DraftVerifyRequest) -> dict:
        if not req.draft_text.strip():
            raise HTTPException(status_code=400, detail="draft_text must not be blank.")
        if req.policy_ids is not None:
            catalog_only = [pid for pid in req.policy_ids if pid not in official_by_id]
            _, missing = repo.get_policies_by_ids(catalog_only)
            if missing:
                raise HTTPException(status_code=404, detail=f"Unknown policy IDs: {missing}")
            policies = [official_by_id[pid] for pid in req.policy_ids if pid in official_by_id]
        else:
            policies = official_policies
        try:
            return verify_staff_draft(req.draft_text, policies, question=req.question)
        except _LLM_ERRORS as exc:
            raise HTTPException(status_code=503, detail=f"Verification failed: {exc}") from exc

    @router.post("/emails/{record_id}/followup", response_model=FollowupResponse)
    def email_followup(record_id: int, req: FollowupRequest) -> dict:
        record = repo.get_email(record_id)
        if record is None:
            raise HTTPException(status_code=404, detail="Email record not found.")
        if is_private_request(req.question):
            return refused_followup()
        try:
            return run_followup(req.question, record["redacted_text"], official_policies)
        except _LLM_ERRORS as exc:
            raise HTTPException(status_code=503, detail=f"Follow-up failed: {exc}") from exc

    return router


def _build_policy_router(repo: HelpDeskRepository, run_pipeline: PipelineFn) -> APIRouter:
    router = APIRouter(prefix="/api", tags=["policies"])

    @router.get("/policies", response_model=list[PolicyResponse])
    def list_policies() -> list[dict]:
        return repo.list_policies()

    @router.post("/policies", response_model=PolicyResponse, status_code=201)
    def create_policy(req: PolicyCreate) -> dict:
        created = repo.create_policy(req.model_dump())
        if created is None:
            raise HTTPException(status_code=409, detail=f"Policy {req.id!r} already exists.")
        return created

    @router.post("/policies/shadow-replay", response_model=ShadowReplayResponse)
    def shadow_replay(req: ShadowReplayRequest) -> dict:
        if req.email_record_ids is not None:
            records, missing = repo.get_emails_by_ids(req.email_record_ids)
            if missing:
                raise HTTPException(status_code=404, detail=f"Unknown email record IDs: {missing}")
        else:
            records = repo.list_all_emails()
            if req.decision_filter is not None:
                records = [
                    rec for rec in records
                    if (rec.get("override_decision") or rec.get("decision")) == req.decision_filter
                ]
        base_policies = repo.list_policies()
        return run_shadow_replay(
            records,
            base_policies,
            req.proposed_policy.model_dump(),
            run_pipeline,
            max_emails=req.max_emails,
        )

    @router.put("/policies/{policy_id}", response_model=PolicyResponse)
    def update_policy(policy_id: str, req: PolicyUpdate) -> dict:
        updated = repo.update_policy(policy_id, req.model_dump())
        if updated is None:
            raise HTTPException(status_code=404, detail=f"Policy {policy_id!r} not found.")
        return updated

    @router.get("/insights/gaps", response_model=PolicyGapsResponse)
    def policy_gaps() -> dict:
        return compute_policy_gaps(repo.list_all_emails())

    return router


def create_app(
    *,
    database_url: str | None = None,
    seed_policies: list[dict] | None = None,
    pipeline_fn: PipelineFn | None = None,
    followup_fn: FollowupFn | None = None,
) -> FastAPI:
    session_factory = make_session_factory(database_url)
    repo = HelpDeskRepository(session_factory)
    initial_policies = load_data("policies.json") if seed_policies is None else seed_policies
    repo.seed_policies_if_empty(initial_policies)

    origins, origin_regex = _cors_settings()
    app = FastAPI(title="Husky Help Desk API", version="0.1.0")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_origin_regex=origin_regex,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/api/health", response_model=HealthResponse)
    def health() -> dict:
        try:
            status = provider_status()
        except ValueError as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc
        return {"status": "ok", **status, "policy_count": repo.policy_count()}

    active_pipeline = pipeline_fn or _default_pipeline
    draft_pipeline = pipeline_fn or partial(_default_pipeline, interactive=True)
    app.include_router(_build_email_router(repo, active_pipeline, draft_pipeline, initial_policies))
    app.include_router(_build_copilot_router(repo, followup_fn or answer_followup, initial_policies))
    app.include_router(_build_policy_router(repo, active_pipeline))
    return app


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(create_app(), host="127.0.0.1", port=8000)
