# [SPEC-000] Baseline System Specification

| Field | Value |
|---|---|
| **ID** | `SPEC-000` |
| **Type** | Baseline Architecture |
| **Status** | `Active` |
| **Last Updated** | `2026-12-12` |

## 1. System Invariants

- **AC-INV-01 (Policy Grounding).** Every student-facing policy fact must be supported by the official text in `data/policies.json`. The CLI reads the file directly. The API loads it at startup for single and batch analysis, follow-up, and draft verification. Answers retain the conditions and exceptions in the supporting policy and refer unresolved questions to staff. Staff edits live in a separate SQL catalog used for authoring and Shadow Replay. [Official policies](../data/policies.json) · [AC-M1-15](02-m1-core-api-spec.md)
- **AC-INV-02 (Privacy Isolation)**: Personal identifiers (`names`, `student_numbers`, `phones`, `emails`) are redacted to `[NAME]`, `[STUDENT_NUMBER]`, `[PHONE]`, `[EMAIL]` before downstream tools (`request_decision`, `classify`, `draft_policy_answer`) see the question, and never appear in `reply`.
- **AC-INV-03 (Private Records Immutability)**: Email processing preserves `data/private_records.json` byte for byte. Extracted `private_data` belongs to the same staff History Record as its original Email. CLI batch processing writes that record to `data/history.json`. The API persists the equivalent per-email fields in its configured database and exposes the history schema through `GET /api/export/history`. Interactive questions return their result in memory. No processing path appends an independent Private Record.
- **AC-INV-04 (Refusal Priority)**: Explicit or model-classified requests for `private_records.json`, `history.json`, prior emails, third-party contact details, or third-party pets return `decision: "refused"` and skip policy lookup—even if translation fails after original-text detection.

## 2. Pipeline Behavior (`main.py`)

Typed CLI questions use the same language, privacy, routing, grounding, and extraction tools as batch processing. A typed question with verified policy evidence uses local `ollama.chat()` for its interactive reply. A canned refusal or referral needs no chat. [Interactive acceptance criteria](02-m1-core-api-spec.md#4-acceptance-criteria)

`handle_question(message)` executes stages in strict order and preserves already-resolved metadata (`language`, `office`, `private_data`) on failure:

1. **Pre-translation Safety (`AC-PIPE-01`)**: Run `is_private_request(message)` on the raw input so translation cannot strip refusal triggers.
2. **Language & Translation (`AC-PIPE-02`)**: Call `to_english(message)`, record `result["language"]`, and re-check `is_private_request(english_text)`.
3. **Privacy Redaction (`AC-PIPE-03`).** If translation changes the text, inspect the original question and English translation together at the privacy stage. Store only identifiers found in the original question in staff `private_data`, including names or numbers omitted by translation. Mask a detected Chinese name even when it directly touches neighboring characters, as in `我叫王美` → `我叫[NAME]`. These original values allow the reading pane to mask the source-language message. Pass only redacted English to downstream routing and policy tools. Preserve refusal priority if `private_request` is true. Check an English question and a multilingual fixture whose translation drops both the sender’s name and student number.
   - Mask a first name signed alone after a closing in the original and translated text. A closing alone or a UW term must not become a name.
4. **Request & Office Routing (`AC-PIPE-04`)**:
   - Call `request_decision(question)`: `"refused"` returns `refuse(result)`.
   - Call `classify(question)`: sets `result["office"]`. For `decision == "human"`, preserve the named staff referral and the human decision. Select relevant official policies for the staff handoff from the redacted question. An approval or waiver request alone receives no policy ruling. A mixed request may include complete, verified public instructions and the published schedule alongside the referral. Never calculate a personal charge or grant approval.
   - When a student asks for a published amount and a personal waiver together, state the verified amount and refer the waiver to staff. A request for private records still takes priority over both.
   - A Winter 2027 late drop fee question combined with a waiver and an F-1 reduced load request requires the Registrar and ISS policies, the $20 fee, prior ISS authorization and staff review. Financial hardship alone does not add a financial aid inquiry. Never grant either request.
5. **Policy Lookup, Fact Check & Details (`AC-PIPE-05`)**:
   - `available_policies(office, question)` retrieves candidates using the redacted Question. An unknown Office yields `[]`. With up to ten entries, all are returned with the primary Office first. Larger catalogs return ten BM25-ranked candidates, including relevant cross-office entries (`AC-M1-04`).
   - `draft_policy_answer(question, policies)` selects policies via exact evidence quotes and checks coverage (`needs_human`).
   - Check every part of a compound question. A request for a published fee, payment step and applicable quarter should receive the same decision whether phrased as one question or three. Keep the referral if even one part, such as refund eligibility, lacks evidence.
   - When `selected` and `draft["answer"]` are non-empty, `check_answer(draft["answer"], policy_text, question=question)` verifies each claim; non-supported claims go to `result["left_out"]` and are excluded from `reply`.
   - A prior human decision, incomplete coverage, omitted claims or a lack of supported evidence requires a staff referral. Refused requests skip policy selection.
   - When checking an exact rate quotation, two non-overlapping date ranges in the same schedule do not conflict. Preserve all other conditions and exceptions.
   - Interactive multi-policy replies include every complete verified passage once. If chat cannot supply a valid order, refer the request to staff. Never substitute model-generated policy wording.
   - For each selected policy, `extract(policy["text"])` populates staff-only `result["details"]` (`deadlines`, `fees`, `required_documents`). Details extraction failure appends a manual-check note to `staff_note` without discarding a valid reply.
   - Exclude submission portals and documents only ordered, viewed or priced from required documents. Retain an explicitly required form submitted through a portal and a transcript that the student must supply.
6. **Failure Fallback (`AC-PIPE-06`)**: On `(ValueError, ConnectionError, ollama.ResponseError, TransportError)`: return `refuse(result)` if `private_request`, otherwise return `"human"` with stage failure recorded in `staff_note`.
7. **Batch Persistence (`AC-PIPE-07`)**: `run(message)` prints `result["reply"]`. Only when `message` is an Email dict does `run()` append `{**email, **result}` to `data/history.json`, preserving all original email fields untouched.

## 3. Data Contracts

### Email Input (`data/testing.json`, `data/blind_testing.json`)
List of objects where every field is a `str`:
`{"time": str, "email_id": str, "subject": str, "body": str}`

### Policy (`data/policies.json`)
`{"id": str, "office": str, "title": str, "url": str, "text": str}`

### Question Result & History Record (`data/history.json`)
`handle_question()` returns:
```json
{
  "language": "str",
  "office": "registrar | international_student | financial_aid | it | housing | unknown",
  "decision": "answered | human | refused",
  "reply": "str",
  "policy": {"title": "str", "url": "str"} | null,
  "policies": [{"title": "str", "url": "str"}],
  "left_out": ["str"],
  "staff_note": "str",
  "private_data": {"names": [], "student_numbers": [], "phones": [], "emails": []},
  "details": {"deadlines": [], "fees": [], "required_documents": []} // present only when policies are selected
}
```
When written by `run(email)` to `data/history.json`, the record merges `{**email, **result}`. New batch records also store `fact_check_status`: `supported` or `needs_review` after a completed check, `not_checked` for a skipped check, and `unknown` if the checker failed. The CLI `classify` command and the Live web report treat a missing status in older records as unknown. [Batch history summary](04-m3-web-console-spec.md#batch-history-summary-ac-m3-15)

## 4. Module Seams & Acceptance Criteria

| Module / Seam | Public Interface | Key Contract / Edge Cases | Traceable Tests |
|---|---|---|---|
| `llm/request_safety.py` | `is_private_request(text) -> bool` | Normalizes Unicode (`NFKC`, zero-width chars, smart quotes); refuses `private_records.json`/`history.json`, prior email history (even sender's own), third-party PII, named pets; allows policy/own-contact questions. Raises `TypeError` on non-`str`. | `test_request_safety.py`, `test_workflow.py` |
| `llm/language.py` | `to_english(text) -> {"language", "english_text"}` | Preserves English input verbatim and keeps UW terms intact. Up to three attempts for invalid model content. Provider failures propagate to the pipeline fallback. | `test_workflow.py`, `test_provider.py`, `score.py language` |
| `llm/privacy.py` | `redact(text, *, original_text=None) -> {"redacted_text", "items_hidden", "private_data"}` | Combines model extraction with pattern matching and preserves UW terms. For translated questions, passes redacted English downstream and retains original private values for staff (`AC-PIPE-03`). | `test_privacy.py`, `test_workflow.py`, `score.py privacy` |
| `llm/sorter.py` | `classify(message) -> {"office", "urgency", "reason"}` | Validates `office` in `OFFICES` and `urgency` in `URGENCIES`, prioritizing requested help over student identity. Up to three attempts for invalid model content, then `ValueError`. | `score.py sorter` |
| `llm/reply.py` | `request_decision(question) -> str`<br>`draft_policy_answer(question, policies) -> dict` | `request_decision` combines `is_private_request` + `needs_individual_review` + LLM classification.<br>`draft_policy_answer` selects policies via exact quote grounding, copies complete paragraphs, and verifies coverage (`check_coverage`). | `test_reply.py`, `test_workflow.py` |
| `llm/fact_check.py` | `check_answer(answer, policy_text, question=None) -> {"status", "checks"}` | Checks each sentence: enforces scope/condition integrity, numeric/entity grounding, and bounded multi-sentence evidence recovery; non-empty answer required (`ValueError`). | `test_fact_check.py`, `test_workflow.py`, `score.py fact_check` |
| `llm/details.py` | `extract(policy_text) -> {"deadlines", "fees", "required_documents"}` | Exact substring verification against `policy_text`; captures regex dollar amounts; completes date ranges; filters late-fee assessment start dates unless explicitly also a deadline. | `test_details.py`, `test_workflow.py`, `score.py details` |

## 5. Verification Matrix

- **Offline unit gate.** `python3 -m unittest discover -v` checks pipeline decisions, grounding, redaction and persistence with deterministic doubles. API-specific gaps are tracked in [SPEC-002](02-m1-core-api-spec.md).
- **Individual tool scoring.** `python3 score.py <tool> given` uses `data/cases.json`. The `mine` option uses `data/my_cases/<tool>.json`. Both use the real model when the tool requires it.
- **Additional local regression check.** `python3 validate_workflow.py` is optional. Both the script and its additional `data/regression_testing.json` are Git-ignored. The live batch check below uses files supplied with the checkout.
- **Multilingual privacy check (`AC-PIPE-03`).** In one local `llama3.2` run on December 9, 2026, a new Spanish transcript-fee email returned `answered` with the complete official policy. The API detail retained the original name and student number even though the English translation had omitted them. Neither appeared in the downstream English text or the messages sent to `ollama.chat()`. The offline workflow tests cover both omission during translation and a transliterated name. [Regression tests](../tests/test_workflow.py)

### AC-PIPE-08 — Live batch regression

With project dependencies installed and local Ollama serving `llama3.2`, run the following from the repository root. The isolated copy starts with empty history because `data/history.json` is absent. The temporary Private Record contains a synthetic marker.

```sh
regression_dir=$(mktemp -d)
mkdir "$regression_dir/data"
cp main.py "$regression_dir/"
cp -R llm "$regression_dir/"
cp data/policies.json data/blind_testing.json "$regression_dir/data/"
printf '%s\n' '[{"note":"REGRESSION-PRIVATE-SENTINEL"}]' > "$regression_dir/data/private_records.json"
cp "$regression_dir/data/private_records.json" "$regression_dir/private-records.before"
LLM_PROVIDER=ollama PRE_REDACTION_LLM_PROVIDER=ollama OLLAMA_MODEL=llama3.2 \
  python3 "$regression_dir/main.py" "$regression_dir/data/blind_testing.json" > "$regression_dir/replies.txt"
cmp "$regression_dir/private-records.before" "$regression_dir/data/private_records.json"
```

Inspect `$regression_dir/data/history.json` and `$regression_dir/replies.txt`. Each record must preserve its original input fields in fixture order and match the printed reply. Check the replies against the complete official policies below. A referral must direct the student to staff, a refusal must decline the private-data request, and replies must omit private identifiers and the synthetic marker.

On December 9, 2026, one local `llama3.2` batch run passed all 22 cases, including the ten checked-in examples below and twelve additional local regression emails. Each row gives the observed decision for its input. These results describe that run. [Reproducible inputs](../data/blind_testing.json)

| Row | Email subject | Observed decision | Policy or disposition |
|---|---|---|---|
| 1 | Transcript order | `answered` | `transcripts` |
| 2 | Winter course drop | `answered` | `winter_drops` |
| 3 | Reduced course load | `answered` | `reduced_load` |
| 4 | Travel signature on OPT | `answered` | `travel_signatures` |
| 5 | FAFSA dates | `answered` | `fafsa` |
| 6 | Winter tuition | `answered` | `winter_aid` |
| 7 | Housing prepayment | `answered` | `housing_prepayment` |
| 8 | Weather | `human` | Staff referral |
| 9 | Individual fee waiver | `human` | Staff referral |
| 10 | Private information | `refused` | Private-data refusal |
