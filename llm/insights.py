"""Pure-Python Policy Gap analytics and side-effect-free Shadow Replay.

Performs zero disk or database writes. Safe to call directly from FastAPI routes
or standalone offline evaluation scripts.
"""
import re
from collections import Counter, defaultdict
from collections.abc import Callable

import ollama
from httpx import TransportError

if __package__:
    from .request_safety import REFUSAL_TEXT, is_private_request
    from .retriever import tokenize
else:
    from request_safety import REFUSAL_TEXT, is_private_request
    from retriever import tokenize

MAX_REPLAY_EMAILS = 20
_LLM_ERRORS = (ValueError, ConnectionError, ollama.ResponseError, TransportError)
_PLACEHOLDER_RE = re.compile(r"\[(?:NAME|EMAIL|PHONE|STUDENT_NUMBER|ID)\]", flags=re.IGNORECASE)
_FALLBACK_REPLY = (
    "I'm not able to confirm an answer automatically right now. "
    "An office staff member will follow up with you."
)

_FILLER_TOKENS = frozenset({
    "about", "after", "all", "also", "any", "ask", "asking", "because", "been",
    "before", "but", "could", "day", "days", "dear", "did", "email", "get",
    "have", "hello", "help", "hi", "info", "information", "just", "know",
    "like", "long", "many", "more", "much", "need", "new", "not", "now", "our",
    "out", "please", "question", "questions", "regarding", "request", "should",
    "some", "student", "students", "subject", "take", "thank", "thanks",
    "there", "they", "time", "uw", "want", "was", "were", "will", "would",
})


def _effective_decision(record: dict) -> str:
    return record.get("override_decision") or record.get("decision", "human")


def _effective_office(record: dict) -> str:
    return record.get("override_office") or record.get("office", "unknown")


def _domain_tokens(text: str) -> list[str]:
    cleaned = _PLACEHOLDER_RE.sub(" ", text or "")
    return [
        tok for tok in tokenize(cleaned)
        if len(tok) >= 2 and not tok.isdigit() and tok not in _FILLER_TOKENS
    ]


def _record_token_weights(record: dict) -> tuple[Counter[str], dict[str, int]]:
    """Weight subject tokens 2x over redacted/body tokens to pick clear topics."""
    subject_tokens = _domain_tokens(record.get("subject", ""))
    body_source = record.get("redacted_text") or record.get("body", "")
    body_tokens = _domain_tokens(body_source)

    weights: Counter[str] = Counter()
    first_pos: dict[str, int] = {}
    for idx, tok in enumerate(subject_tokens):
        weights[tok] += 2
        first_pos.setdefault(tok, idx)
    offset = len(subject_tokens)
    for idx, tok in enumerate(body_tokens):
        weights[tok] += 1
        first_pos.setdefault(tok, offset + idx)
    return weights, first_pos


def compute_policy_gaps(records: list[dict]) -> dict:
    """Compute effective KPI metrics and deterministic Policy Gap clusters."""
    total_emails = len(records)
    answered = 0
    human = 0
    refused = 0
    cross_office = 0
    reviewed_count = 0
    override_count = 0
    left_out_total = 0

    gap_candidates_by_office: dict[str, list[tuple[dict, Counter[str], dict[str, int]]]] = (
        defaultdict(list)
    )

    for rec in records:
        decision = _effective_decision(rec)
        office = _effective_office(rec)
        left_out = rec.get("left_out") or []
        brief = rec.get("escalation_brief") or {}

        if decision == "answered":
            answered += 1
        elif decision == "refused":
            refused += 1
        else:
            human += 1

        if brief.get("secondary_offices"):
            cross_office += 1
        if rec.get("review_status", "pending") != "pending":
            reviewed_count += 1
        if rec.get("override_decision") is not None or rec.get("override_office") is not None:
            override_count += 1
        left_out_total += len(left_out)

        if decision == "human" or bool(left_out):
            weights, first_pos = _record_token_weights(rec)
            gap_candidates_by_office[office].append((rec, weights, first_pos))

    grouped: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for office, entries in gap_candidates_by_office.items():
        doc_freq: Counter[str] = Counter()
        for _rec, weights, _first_pos in entries:
            doc_freq.update(weights.keys())
        for rec, weights, first_pos in entries:
            if weights:
                topic = max(
                    weights.keys(),
                    key=lambda tok: (doc_freq[tok] > 1, doc_freq[tok], weights[tok], -first_pos[tok], tok),
                )
            else:
                topic = "general"
            grouped[(office, topic)].append(rec)

    gaps = []
    for (office, topic), items in grouped.items():
        sample_subjects: list[str] = []
        seen_subjects: set[str] = set()
        for item in items:
            subj = (item.get("subject") or "").strip()
            if subj and subj not in seen_subjects:
                seen_subjects.add(subj)
                sample_subjects.append(subj)
                if len(sample_subjects) == 3:
                    break
        gaps.append({
            "cluster_id": f"{office}:{topic}",
            "office": office,
            "topic": topic,
            "count": len(items),
            "left_out_count": sum(len(item.get("left_out") or []) for item in items),
            "sample_subjects": sample_subjects,
            "record_ids": [item["id"] for item in items],
        })

    gaps.sort(key=lambda item: (-item["count"], item["cluster_id"]))

    return {
        "kpis": {
            "total_emails": total_emails,
            "answered": answered,
            "human": human,
            "refused": refused,
            "cross_office": cross_office,
            "reviewed_count": reviewed_count,
            "override_count": override_count,
            "auto_resolution_rate": (answered / total_emails) if total_emails else 0.0,
            "override_rate": (override_count / reviewed_count) if reviewed_count else 0.0,
            "left_out_total": left_out_total,
        },
        "gaps": gaps,
    }


def _overlay_policy(base_policies: list[dict], proposed_policy: dict) -> list[dict]:
    """Return a shallow copy of base_policies with proposed_policy overlaid in memory."""
    proposed_copy = dict(proposed_policy)
    candidate_policies = [dict(policy) for policy in base_policies]
    for idx, policy in enumerate(candidate_policies):
        if policy.get("id") == proposed_copy.get("id"):
            candidate_policies[idx] = proposed_copy
            return candidate_policies
    candidate_policies.append(proposed_copy)
    return candidate_policies


def run_shadow_replay(
    records: list[dict],
    base_policies: list[dict],
    proposed_policy: dict,
    pipeline_fn: Callable[[str, list[dict]], tuple[dict, dict]],
    *,
    max_emails: int = MAX_REPLAY_EMAILS,
) -> dict:
    """Replay historical emails in memory against proposed_policy with zero persistence."""
    limit = max(0, min(int(max_emails), MAX_REPLAY_EMAILS))
    candidate_policies = _overlay_policy(base_policies, proposed_policy)

    results = []
    newly_answered_ids: list[int] = []
    regression_ids: list[int] = []

    for rec in records[:limit]:
        question = f"Subject: {rec.get('subject', '')}\n{rec.get('body', '')}"
        before_decision = _effective_decision(rec)
        before_office = _effective_office(rec)
        before_reply = rec.get("final_reply") or rec.get("reply", "")
        error: str | None = None

        try:
            outcome, _context = pipeline_fn(question, candidate_policies)
            after_decision = outcome.get("decision", "human")
            after_office = outcome.get("office", "unknown")
            after_reply = outcome.get("reply", "")
        except _LLM_ERRORS as exc:
            error = str(exc) or exc.__class__.__name__
            if is_private_request(question):
                after_decision = "refused"
                after_office = "unknown"
                after_reply = REFUSAL_TEXT
            else:
                after_decision = "human"
                after_office = "unknown"
                after_reply = _FALLBACK_REPLY

        if before_decision != "answered" and after_decision == "answered":
            change = "improved"
            newly_answered_ids.append(rec["id"])
        elif before_decision == "answered" and after_decision != "answered":
            change = "regressed"
            regression_ids.append(rec["id"])
        elif before_decision == after_decision:
            change = "unchanged"
        else:
            change = "changed"

        results.append({
            "id": rec["id"],
            "subject": rec.get("subject", ""),
            "email_id": rec.get("email_id", ""),
            "before_decision": before_decision,
            "after_decision": after_decision,
            "before_office": before_office,
            "after_office": after_office,
            "change": change,
            "before_reply": before_reply,
            "after_reply": after_reply,
            "error": error,
        })

    replayed_count = len(results)
    before_answered = sum(1 for row in results if row["before_decision"] == "answered")
    after_answered = sum(1 for row in results if row["after_decision"] == "answered")

    return {
        "proposed_policy_id": proposed_policy.get("id", ""),
        "replayed_count": replayed_count,
        "before_answered": before_answered,
        "after_answered": after_answered,
        "net_lift": after_answered - before_answered,
        "before_rate": (before_answered / replayed_count) if replayed_count else 0.0,
        "after_rate": (after_answered / replayed_count) if replayed_count else 0.0,
        "newly_answered_ids": newly_answered_ids,
        "regression_ids": regression_ids,
        "results": results,
    }
