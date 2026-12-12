# [SPEC-002] M1 — Core Seams & Backend API

| Field | Value |
|---|---|
| **ID** | `SPEC-002` |
| **Type** | Feature Spec (Milestone 1) |
| **Status** | `Partially implemented` — AC-M1-09 has partial coverage. AC-M1-14 is pending. |
| **Last Updated** | `2026-12-12` |

## 1. Goal & Scope

- **Problem**: The existing `llm/` pipeline works only as a blocking CLI script locked directly to `ollama.generate("llama3.2")`, loads all 10 policies inline into prompts, saves output only to flat `data/history.json`, and exposes no HTTP API for the upcoming Outlook Side Panel (**M2**) or Web Console (**M3**).
- **In Scope**:
  1. **`llm/provider.py` (`LLMProvider` seam)**: Unified structured-JSON generation interface with `OllamaProvider` (default, delegates to `ollama.generate`) and `OpenAICompatibleProvider` (OpenAI / Codex-family / compatible endpoints), enforcing local-only pre-redaction routing in hybrid mode.
  2. **`llm/retriever.py` (`PolicyRetriever` seam)**: Lightweight, dependency-free local hybrid retriever (BM25/TF keyword scoring + office boost) so policy lookup scales beyond 10 policies without a vector database.
  3. **`llm/copilot.py` (Staff Copilot domain module)**: Pure functions for **Pre-Send Check** (`verify_staff_draft`), policy-grounded follow-up Q&A (`answer_followup`), **Escalation Brief** construction (`build_escalation_brief`), and optional **Dual-Language Reply** summary (`summarize_native_language`).
  4. **`api/` (FastAPI + SQLAlchemy backend)**: Persistent storage behind a `Repository` seam (SQLite default, PostgreSQL via `DATABASE_URL`), email fingerprint caching (avoids slow duplicate inference), batch pre-triage endpoint, staff review/override tracking, **Sender Timeline** query, policy CRUD seeded from `data/policies.json`, and `history.json` export.
- **Non-Goals**:
  - Chrome extension / Outlook DOM scraping (**M2**) and React Web UI (**M3**).
  - M3 owns the **Policy Gap** and **Shadow Replay** analysis endpoints. They use the `left_out`, `decision`, and override fields stored by M1.
  - Auto-sending emails over SMTP/Microsoft Graph.
  - Authentication / M365 SSO (local single-tenant pilot; CORS restricted by config).
  - Modifying protected files `score.py` or `llm/utils.py`.
  - Adding LangChain, LiteLLM, or external vector DB services.

## 2. Domain Terms

All names follow [GLOSSARY.md](../docs/GLOSSARY.md): **Email**, **Question**, **Private Data**, **Private Record**, **Office**, **Policy**, **Decision**, **Claim**, **Left Out**, **Reply**, **Details**, **Staff Note**, **History Record**, **Copilot**, **Escalation Brief**, **Pre-Send Check**, **Dual-Language Reply**, **Sender Timeline**.

## 3. Interfaces & Seams

### 3.1 Model Seam — `llm/provider.py`

The signature below covers internal structured tasks. Direct user interaction uses the separate local `chat_json` adapter and `grounded_chat_answer` contract for interactive replies (`AC-M1-17`).

```python
def generate_json(
    prompt: str,
    *,
    stage: str,                     # "language" | "privacy" | "sorter" | "reply" | "fact_check" | "details" | "followup" | "dual_language" | "intake"
    system: str | None = None,
    schema: dict | None = None,     # JSON schema dict when structured schema required; else generic JSON object
    max_tokens: int = 500,
    temperature: float = 0,
    seed: int | None = None,
) -> str:
```
- **Stage routing.** The `intake` stage always uses local Ollama. Language and Privacy use `PRE_REDACTION_LLM_PROVIDER`. Other internal stages use `LLM_PROVIDER`. Both settings default to `ollama`. Unknown stages raise `ValueError`.
- **Environment variables**:
  - `LLM_PROVIDER`: `"ollama"` (default) | `"openai"`
  - `PRE_REDACTION_LLM_PROVIDER`: `"ollama"` (default) | `"openai"`
  - `OLLAMA_MODEL`: `"llama3.2"` (default)
  - `OPENAI_BASE_URL`: `"https://api.openai.com/v1"` (default)
  - `OPENAI_API_KEY`: required only when an active provider is `"openai"`
  - `OPENAI_MODEL`: e.g. `"gpt-4o-mini"` / Codex-family model name
- **Compatibility**: `OllamaProvider` calls `ollama.generate(...)` directly and normalizes both `response.response` and `response["response"]` to `str`, preserving all existing `patch("ollama.generate", ...)` unit tests.
- **Failure modes.** A missing API key raises `ValueError` before any HTTP call. An upstream HTTP error status raises `ConnectionError`. A transport failure propagates as `httpx.TransportError`. Language and Details retry invalid model content up to three total attempts and propagate provider failures immediately. Analyze applies the stage fallback in `AC-PIPE-05/06`.

### 3.2 Retrieval Seam — `llm/retriever.py`
```python
def retrieve_policies(
    question: str,
    policies: list[dict],
    *,
    primary_office: str | None = "unknown",
    top_k: int = 10,
) -> list[dict]:
```
- Returns `[]` if `policies` is empty, `primary_office == "unknown"`, or `top_k <= 0`. Pass `primary_office=None` to search across all offices without an office boost.
- When `len(policies) <= top_k`, returns all policies ordered with `primary_office` first (preserving exact baseline behavior for the 10 starter policies).
- When `len(policies) > top_k`, scores policies using pure-Python BM25 over `title + text + office` tokens with a modest boost for `primary_office` applied only to matched policies (`bm25 > 0`, so zero-match rows never outrank a matched cross-office policy), and returns the top `top_k` candidates.
- Designed behind one function signature so dense/hybrid embeddings can swap in later without changing callers.

### 3.3 Staff Copilot Seam — `llm/copilot.py`
- `verify_staff_draft(draft_text: str, policies: list[dict], question: str | None = None) -> dict`
  - Empty/whitespace `draft_text` raises `ValueError`.
  - Checks draft claims against the selected policy text using the optional question for applicability. For HTTP fact checking, run the privacy stage on both inputs before inference. Map results to the original editor sentences. Local redaction failure in hybrid mode returns HTTP `503` (`AC-M1-13`).
  - Returns `{"status": "supported" | "needs_review", "checks": [{"claim": str, "status": "supported" | "unsupported", "matched_policies": [{"id": str, "title": str, "url": str}]}]}`.
- `build_escalation_brief(question: str, result: dict, selected_policies: list[dict], urgency: str = "normal") -> dict`
  - Pure deterministic builder returning:
    `{"urgency": str, "primary_office": str, "secondary_offices": list[str], "details": dict, "missing_info": list[str], "reason": str, "policy_links": list[dict]}`.
  - `secondary_offices` extracts distinct offices from `selected_policies` excluding `primary_office`.
  - `missing_info` flags concrete missing items for `human` escalations (e.g., course code/quarter for drop requests, student ID if not present in `private_data`, immigration form mention for ISS exception requests).
- `answer_followup(followup_question: str, redacted_email: str, policies: list[dict]) -> dict`
  - Rejects private-data probes (`is_private_request`) with `decision: "refused"`.
  - Redacts `followup_question` before calling `draft_policy_answer` + `fact_check.check_answer` against `policies` (never invents unsupported policy text).
  - Returns `{"decision": "answered" | "human" | "refused", "answer": str, "policies": list[dict], "left_out": list[str]}`.
- `summarize_native_language(english_policy_text: str, target_language: str) -> dict`
  - Returns `{"language": str, "summary": str, "disclaimer": "Official English policy text is binding."}`.
  - Raises `ValueError` on invalid model output; if `target_language` is English, returns `english_policy_text` without an LLM call.

### 3.4 Persistence & HTTP API Seam — `api/`
Layout (kept minimal):
```text
api/
├── __init__.py
├── db.py           # SQLAlchemy engine/session (DATABASE_URL -> default sqlite:///data/hhd.db)
├── models.py       # Email records, staff intake, reviews, policies and metadata
├── repository.py   # Storage adapter seam (CRUD, fingerprint lookup, sender timeline, counts, history export)
├── schemas.py      # Pydantic request/response contracts
└── app.py          # FastAPI routes + dependency-injected pipeline & repository
```
SQLAlchemy selects SQLite or PostgreSQL through `DATABASE_URL`. [SPEC-004](04-m3-web-console-spec.md) covers the PostgreSQL Compose setup.

**Endpoints**:
- `GET /api/health` → `{"status": "ok", "llm_provider": str, "pre_redaction_provider": str, "hybrid_privacy": bool, "policy_count": int}`
- `POST /api/emails/analyze` takes `time`, `email_id`, `subject`, `body`, and optional `force_refresh` and `include_native_summary`. The SHA-256 email key identifies the original email. The cache fingerprint also includes the privacy-processing version, the SQL policy version, and the official policy snapshot serialized with sorted object keys. A change to the privacy logic’s version or official source snapshot forces a fresh analysis. A cache hit reuses the saved analysis and fills any missing staff intake, plus a native reply summary if requested. A fresh analysis updates the record for the same email key, returns the escalation brief and sender count, and resets stale review labels while retaining the audit trail. [Fingerprint inputs](../api/repository.py)
- `POST /api/emails/batch` — body: `list[EmailInput]` → analyzes and caches each email sequentially, returning `{"processed": int, "cached": int, "records": list[EmailRecordResponse]}`.
- `GET /api/emails` — query: `decision?`, `office?`, `email_id?`, `review_status?` (`pending|approved|edited|flagged`), `cross_office?: bool`, `limit?`, `offset?` → returns global counts (`all`, `needs_action`, `refused`, `answered`, `cross_office`) and filtered, paginated `items`. Decision counts and decision/office filters must use staff overrides when present (`AC-M1-14`).
- `GET /api/emails/{id}` → full record, `intake`, `escalation_brief`, review history, and `sender_timeline`. The optional `email_intakes` row stores the staff summary and source highlights for that email. Opening an older record can populate it without changing its review history. The timeline and `sender_history_count` refer to the same sender's strictly earlier emails by message `time`. Compare offset-bearing timestamps as instants and interpret the fixture’s offset-free dates in Seattle time. Omit comparisons with missing or unparseable times. Order eligible records newest first, breaking ties by descending record ID (`AC-M1-09`).
- `PATCH /api/emails/{id}/review` — body: `{review_status, override_decision?, override_office?, final_reply?, note?}` → logs an immutable `review_actions` entry and updates record review status.
- `POST /api/drafts/verify` — body: `{draft_text, policy_ids?: list[str], question?: str}` → checks the matching official policies for the specified IDs, or the full official snapshot when IDs are omitted. An explicit empty list produces unsupported claims. Analysis and follow-up use ranked retrieval. Verification uses its selected scope, subject to the grounding and privacy requirements below.
- `POST /api/emails/{id}/followup` — body: `{question}` → runs `answer_followup` against the record's *redacted* context (never raw `private_data` or other emails).
- `GET /api/policies`, `POST /api/policies`, `PUT /api/policies/{policy_id}` → seed an empty database from `data/policies.json`. Publishing changes the SQL authoring catalog and bumps `policy_version`, invalidating prior analysis. Live single and batch analysis, follow-up, and verification use the official snapshot loaded at startup. Shadow Replay reads the SQL catalog and overlays a proposed edit in memory (`AC-M1-15`).
- `GET /api/export/history` → returns JSON list matching the exact `data/history.json` schema in [00-baseline-system.md](00-baseline-system.md).

**Failure modes**:
- Invalid payloads return HTTP `422`.
- Missing record/policy returns HTTP `404`.
- Upstream LLM failures during `/api/emails/analyze` degrade gracefully into a persisted `decision: "human"` record (or `"refused"` if pre-detected private request) rather than returning HTTP `500`, preserving `AC-PIPE-06`.
- `POST /api/drafts/verify` returns HTTP `400` on blank `draft_text` and HTTP `503` on provider failure or exhausted content-validation attempts.

### 3.5 Backward Compatibility with `main.py`
- `handle_question(message)` remains free of disk writes, retains its single-argument signature, and delegates to `analyze_question(message, *, policies=None, interactive=False) -> (result, context)` so `api/` avoids duplicating pipeline stages or mutating out-parameters.
- `python3 main.py data/testing.json` continues writing `data/history.json` directly with zero extra setup.
- `data/private_records.json` is never written by any CLI or API code path (`AC-INV-03`).

## 4. Acceptance Criteria

- **AC-M1-01 (Baseline Regression Safety).** The full offline Python suite passes with `python3 -m unittest discover -v`, including baseline tests that mock `ollama.generate`. Preserve the protected files `score.py` and `llm/utils.py`.
- **AC-M1-02 (Hybrid Privacy Firewall for incoming Email).** With `PRE_REDACTION_LLM_PROVIDER=ollama` and `LLM_PROVIDER=openai`, language and privacy run locally. Any downstream model call for sorting, drafting, checking, or details must omit all raw student identifiers. The incoming-email test inspects mocked HTTP payloads. Its verbatim policy sentence passes the fact check locally, so it does not exercise an outbound fact-check request. Edited-draft coverage is tracked separately by `AC-M1-13`.
- **AC-M1-03 (OpenAI-Compatible Adapter)**: Given `LLM_PROVIDER=openai` and a mocked OpenAI-compatible JSON response, `generate_json` parses and returns the content string; given a missing `OPENAI_API_KEY`, it raises `ValueError` without issuing a network request.
- **AC-M1-04 (Retriever Compatibility & Scaling).** With a known primary Office and the default limit of ten, return every candidate when the catalog fits, primary Office first. Given 25 policies and a redacted question with terms matching a cross-office policy, the top ten must include that match ahead of an unrelated primary-office entry. Follow-up uses both the redacted Email and redacted follow-up text with `primary_office=None`. Covered by `tests/test_retriever.py` and `tests/test_copilot.py`.
- **AC-M1-05 (Pre-Send Check)**: Given a staff-edited draft containing one verbatim supported policy sentence and one unsupported promise/wrong date, `POST /api/drafts/verify` returns `status: "needs_review"`, marks the first claim `"supported"` with its matched policy link, and marks the second claim `"unsupported"`.
  - For a dated cancellation charge, match the amount to one explicit, inclusive fixed-rate window in the cited Policy. With a room already assigned, November 20, 2026 falls in the $500 window. Reject $350 for that day. Ambiguous schedules, missing scope, possible no-charge exceptions and periods with daily surcharges require staff review. A hypothetical room assignment cannot rule out the exception. A published rate does not establish a student's individual liability.
- **AC-M1-06 (Escalation Brief)**: Given a `human` decision touching policies from two distinct offices (`registrar` and `international_student`), `build_escalation_brief` lists the secondary office, copies `details`, and populates non-empty `missing_info` when required student identifiers are absent.
- **AC-M1-07 (Follow-Up Guardrail)**: Given a follow-up question requesting another student's email or `private_records.json`, `POST /api/emails/{id}/followup` returns `decision: "refused"`; given a valid policy follow-up, it passes redacted text only and filters out unsupported claims via `fact_check`.
- **AC-M1-08 (Fingerprint Caching & Invalidation)**: Submitting the same email twice to `POST /api/emails/analyze` runs the LLM pipeline once (`cached: false`, then `cached: true`); updating a policy via `PUT /api/policies/{id}` (or passing `force_refresh: true`) invalidates the cache and re-runs inference. Mask previously missed sign-off names when reading old messages or answering follow-ups. Preserve existing review history and invalidate older redaction fingerprints on resubmission.
- **AC-M1-09 (Sender Timeline, partial).** Live and Demo group history by sender email address. When two emails share only a display name in `email_id`, each has an empty `sender_timeline` and a `sender_history_count` of zero. Given three same-sender emails imported newest first and one from a different sender, opening the middle email returns only the oldest. Opening the oldest returns an empty timeline. Re-analysis reports the corresponding prior count. Equal, missing, or unparseable times do not establish an earlier email. The existing test covers sender isolation and chronological insertion. The API currently includes every other same-sender row and orders by database creation time.
- **AC-M1-10 (Staff Review & Audit Trail)**: Calling `PATCH /api/emails/{id}/review` with `review_status: "edited"` and an override persists the updated status plus an immutable audit entry visible on `GET /api/emails/{id}`.
- **AC-M1-11 (History Export & Private Records Immutability)**: `GET /api/export/history` emits objects matching all required `data/history.json` keys from [00-baseline-system.md](00-baseline-system.md), and no API endpoint ever writes to `data/private_records.json`.
- **AC-M1-12 (Graceful LLM Failure)**: If an upstream LLM raises `httpx.ReadTimeout` during `POST /api/emails/analyze`, the endpoint returns HTTP `200` with a persisted `decision: "human"` fallback record (or `"refused"` if a private request was detected prior to failure).
- **AC-M1-13 (Pre-Send Check privacy).** Give an edited draft and its optional question distinct synthetic identifiers in hybrid mode. Force a fact check that requires model inference. Local redaction must precede downstream calls, and no outbound payload may contain either identifier. The checks must still identify the corresponding sentences for the editor. If redaction fails, return HTTP `503` before any downstream call. Covered by `test_verify_route_redacts_draft_and_optional_question_before_remote_fact_check` in [Copilot tests](../tests/test_copilot.py).
- **AC-M1-14 (Effective inbox queues, pending for the API).** Override an answered Registrar record to `human` and Housing. The Needs Action count increases by one, the Answered count decreases by one, and filtering by the new decision and office returns that row. Clearing the overrides restores the original counts and filters. The audit retains both actions and the total count stays constant. Demo uses the effective values. The API currently filters and counts the original fields.
- **AC-M1-15 (Official policy authority).** Publish a SQL edit containing a fee absent from the official policy file. A fresh analysis and follow-up must omit the ungrounded fee and refer the question to staff if the official sources cannot resolve it. Verifying a draft that claims the new fee must flag it as unsupported. A successful publish, matching policy ID, or source URL alone cannot satisfy the evidence check. Shadow Replay may evaluate that proposed fee for staff, with no live data changes.
- **AC-M1-16 (Provider errors, existing offline coverage).** With a missing key, expect zero HTTP requests. With an HTTP `401`, Language and Details each stop after one provider call. A timeout during analysis retains the fallback decision under `AC-M1-12`. See `tests/test_provider.py` and `tests/test_api.py`.

- **AC-M1-17 (Interactive policy replies).** For a typed CLI question, a fresh single-email draft in Live mode, or an Ask Policy follow-up with verified evidence, call local `ollama.chat()` with a redacted user message and complete verified policy passages. The assistant may reorder the passages by returning their one-based positions. Require a complete permutation and assemble each original, verified passage unchanged exactly once. Only after this check may Ask Policy display a single verified fact under AC-M1-19. Repeated or missing positions invalidate the reply. A declined, invalid, altered, incomplete or unavailable chat result requires a staff referral. Deterministic refusals and no-evidence referrals need no chat. Batch processing and Shadow Replay use the internal pipeline, and cached results can reuse a prior draft. [Chat and follow-up tests](../tests/test_copilot.py) · [CLI tests](../tests/test_workflow.py) · [API tests](../tests/test_api.py)

- **AC-M1-18 (Incoming email summary and student requests).** Single and batch email analysis produce staff-only `intake` metadata. Its `summary` is one or two English sentences describing the student's situation and what they ask for, including distinct requests. It must not offer an answer, assert eligibility, or repeat personal identifiers. `request_highlights` is a list of exact passages from the original message body in reading order, including questions and statements requesting action. A message that only gives an update can have a summary and an empty list. A request made only in the subject can be summarized without marking unrelated body text.
- Preserve hypothetical outcomes such as dropping below full-time only if a course is dropped. Omit courtesy greetings and thanks from the staff summary.
- Compute the summary from the incoming message using local Ollama. Supply redacted text for summarization and map selected source passages back to the original body for the staff reading view. Only that original view may display identifiers embedded in the selected passages. Missing or unusable intake data is represented by `intake: null`. It must not prevent a draft, referral or refusal. Reuse a saved result on cache hits. Opening a legacy record can populate the metadata without running triage again or changing an existing review. CLI history, history exports and student replies keep their existing contracts.
- Verify AC-M1-18 with a multi-request email, a non-English email, a status update and a request that appears only in the subject. For the last two cases, inspect the summary and assert that the body has zero highlights. Reopen a previously reviewed record to check that adding intake preserves its review. [Intake tests](../tests/test_intake.py) · [Storage and API tests](../tests/test_api.py)
- Attribute unverified authority, approval and eligibility claims to the sender; never present them as established facts. Summarize only the current message, excluding quoted earlier correspondence. Include conditional questions such as “If I cancel on November 20, how much will I pay?” in the exact source highlights, even when the model misses their request label. Reject malformed model output safely. Test these contracts offline and evaluate summary meaning separately with synthetic local-Ollama cases; a nonempty summary alone is not a semantic pass.

- **AC-M1-19 (Live Ask Policy).** Reuse the stored redacted email context and redact the new staff question before retrieval, drafting, verification and local `ollama.chat()` (`llama3.2` by default). If no verified policy answers the question, explicitly state that the available UW policies cannot fully answer it, including requests requiring individual staff judgment. Preserve the existing refusal and unsupported-claim guards. Demo adapters and UI remain unchanged. Test the HTTP follow-up route with mocked Ollama calls, inspect the model messages for all four identifier placeholders, and retain the existing Demo tests.
- For narrow follow-ups such as transcript cost or pickup, show the directly relevant verified sentence and its citation. Keep related conditions, exceptions and staff referrals. Use the full verified text when narrowing would lose context.

- **AC-M1-20 (Local Docker pilot).** Compose publishes the API and PostgreSQL on loopback only. The image includes only `data/policies.json` from the data directory. Exclude staff History Records, Private Records, local databases and credentials from the build context. The API reads the host's `data/history.json` through a read-only mount for batch summaries.

## 5. Verification Plan (Vertical TDD Slices)

Implement strictly one vertical slice at a time (`red → green`), confirming seams first:

1. **Slice 1 — `llm/provider.py` + wire existing `llm/*.py`**:
   - Seam: `llm.provider.generate_json` + existing module entry points
   - Tests: `tests/test_provider.py` (`AC-M1-01`, `AC-M1-02`, `AC-M1-03`) and the full offline Python suite
2. **Slice 2 — `llm/retriever.py`**:
   - Seam: `llm.retriever.retrieve_policies`
   - Tests: `tests/test_retriever.py` (`AC-M1-04`)
3. **Slice 3 — `llm/copilot.py`**:
   - Seam: `verify_staff_draft`, `build_escalation_brief`, `answer_followup`, `summarize_native_language`
   - Tests: `tests/test_copilot.py` (`AC-M1-05`, `AC-M1-06`, `AC-M1-07`)
4. **Slice 4 — `api/` Repository + Analyze/Cache/Batch/Export routes**:
   - Seam: FastAPI `TestClient` against in-memory/temp SQLite DB + stubbed pipeline
   - Tests: `tests/test_api.py` (`AC-M1-08`, `AC-M1-09`, `AC-M1-11`, `AC-M1-12`)
5. **Slice 5 — `api/` Review, Policy CRUD (cache invalidation), Draft Verify, Follow-up routes**:
   - Seam: FastAPI `TestClient`
   - Tests: `tests/test_api.py` (`AC-M1-05`, `AC-M1-07`, `AC-M1-08`, `AC-M1-10`)
6. **Live batch regression.** Run `AC-PIPE-08` in [SPEC-000](00-baseline-system.md) against the committed blind batch with isolated history. The optional ignored validator supplies additional local regression cases.

Existing offline tests exercise `AC-M1-01..12` and `AC-M1-16`, subject to the limitation on `AC-M1-09` above. Copilot tests cover `AC-M1-13` through the verification route. Preserve the official catalog boundary in `AC-M1-15` and the interactive reply behavior in `AC-M1-17`. Reverse-order imports and effective queue counts still require coverage.
