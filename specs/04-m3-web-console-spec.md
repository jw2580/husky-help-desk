# [SPEC-004] M3 — Web Console & Policy Flywheel

| Field | Value |
|---|---|
| **ID** | `SPEC-004` |
| **Type** | Feature Spec (Milestone 3) |
| **Status** | `Partially implemented` — core console and replay implemented, AC-M3-10 through AC-M3-13 pending |
| **Branch** | `testing-spec` |
| **Last Updated** | `2026-12-09` |

## 1. Goal & Scope

- **Problem**: M2 (`SPEC-003`) solves fast single-email triage inside Outlook Web's ~400px side panel, but office leads and front-line teams still lack wide-screen tools to batch pre-triage peak-quarter email drops, inspect a student's full **Sender Timeline**, identify recurring **Policy Gaps**, and quantify the impact of a **Policy** edit before publishing it live.
- **In Scope**:
  1. **Backend pure domain module (`llm/insights.py`)**:
     - `compute_policy_gaps(records)` returns KPI metrics and **Policy Gap** clusters grouped by effective office and topic across escalations and records with `left_out` claims.
     - `run_shadow_replay(records, base_policies, proposed_policy, pipeline_fn, *, max_emails=20)` — strictly side-effect-free in-memory replay evaluating historical emails against `base_policies` overlaid with `proposed_policy`, returning `Before → After` diffs, `net_lift`, `newly_answered_ids`, and `regression_ids`.
  2. **Backend FastAPI endpoints (`api/app.py` + `api/schemas.py`)**:
     - `GET /api/insights/gaps` → KPI metrics + ordered **Policy Gap** clusters.
     - `POST /api/policies/shadow-replay` → runs `run_shadow_replay` against persisted historical rows (capped at `max_emails <= 20`) **without modifying `policies`, `email_records`, or `data/private_records.json`**.
  3. **Unified Outlook-First `web/` App (Fluent 2 × UW Husky Indigo, zero new npm dependencies; `dist-ext/` remains sidepanel-only)**:
     - **`AppShell`** provides search, command palette, theme and Demo/Live controls. Its views are **Mail** (also opened by `?view=console` or `?view=sandbox`), **Policy Impact** (`?view=gaps`) and **Policies** (`?view=policies`).
     - **`CommandPalette` (`⌘K` / `Ctrl+K`)**: Lightweight accessible palette (`↑↓`, `Enter`, `Esc`, fuzzy filter) for instant view switching, queue filtering, batch import, simulating mail, theme toggle, and Demo/Live mode toggle.
     - **`OutlookInboxView`** combines queues and office filters, a reading pane with **Privacy X-Ray**, a Reply composer, and a docked Copilot. Staff open **Context** in the Copilot for **Sender Timeline**, **Review History** and relevant **Policy Gaps**. The **Draft** tab shows policy sources, inline grounding checks and missing information.
     - **`GapsReplayView` (Policy Impact)** displays KPI metrics, recurring **Policy Gaps**, and a **Shadow Replay** editor with before/after results, a changed-only filter and a regression warning. **Publish Policy** and **Update Policy** save the current policy to the SQL authoring catalog. Student-facing answers and verification use the official text loaded from `data/policies.json` at startup. [Official-source safeguard in AC-M1-15](02-m1-core-api-spec.md)
     - **`PoliciesView`**: Fluent 2 3-pane Policy library (office rail, uniform `64px` list, in-place reader/editor with `http(s)://` validation) and 1-click **Test in Shadow Replay**.
  4. **PostgreSQL container configuration for the pilot**:
     - Minimal `Dockerfile` + `docker-compose.yml` (`api` + `postgres:16-alpine` wired via `DATABASE_URL`), plus `.env.example`. Local dev and CI remain zero-config SQLite by default.
- **Non-Goals**:
  - Multi-user authentication, RBAC, or M365 SSO.
  - Background job queues (Celery/Redis) or WebSocket streaming.
  - Heavy external charting/clustering libraries or extra npm packages.
  - Modifying protected files `score.py` or `llm/utils.py`.
  - Dedicated visual redesign (scheduled as a live polish pass immediately after M3 lands).

## 2. Domain Terms

Aligned with [GLOSSARY.md](../GLOSSARY.md): **Email**, **Question**, **Private Data**, **Private Record**, **Office**, **Policy**, **Decision**, **Claim**, **Left Out**, **Reply**, **Details**, **Staff Note**, **History Record**, **Copilot**, **Escalation Brief**, **Pre-Send Check**, **Sender Timeline**, **Policy Gap**, **Shadow Replay**.

## 3. Interfaces & Seams

### 3.1 `llm/insights.py` (Pure Python, Zero Disk I/O)
```python
def compute_policy_gaps(records: list[dict]) -> dict: ...
def run_shadow_replay(
    records: list[dict],
    base_policies: list[dict],
    proposed_policy: dict,
    pipeline_fn: Callable[[str, list[dict]], tuple[dict, dict]],
    *,
    max_emails: int = 20,
) -> dict: ...
```
- `compute_policy_gaps` returns:
  - `kpis`: `{total_emails, answered, human, refused, cross_office, reviewed_count, override_count, auto_resolution_rate, override_rate, left_out_total}`
  - `gaps`: `[{cluster_id, office, topic, count, left_out_count, sample_subjects, record_ids}]` sorted by `count` descending, `cluster_id` ascending.
  - Decision totals and gap clusters use the effective `decision` (`override_decision or decision`) and effective `office` (`override_office or office`). AC-M3-11 defines the approval-based Auto-Resolution Rate. The current implementation reports effective answered records divided by total records.
  - Only escalations (`effective_decision == "human"`) or records with non-empty `left_out` enter `gaps`.
- `run_shadow_replay`:
  - Clones `base_policies`, replaces an existing entry with matching `id` or appends `proposed_policy`.
  - Evaluates at most `min(max_emails, 20)` records.
  - Wraps each `pipeline_fn` call in `(ValueError, ConnectionError, ollama.ResponseError, TransportError)` so a single transient model error degrades to `"human"` (or `"refused"` if `is_private_request`) without aborting the replay.
  - Classifies each item's `change`:
    - `before != "answered"` and `after == "answered"` → `"improved"` (added to `newly_answered_ids`)
    - `before == "answered"` and `after != "answered"` → `"regressed"` (added to `regression_ids`)
    - `before == after` → `"unchanged"`
    - otherwise → `"changed"`
  - Computes `net_lift = after_answered - before_answered`, `before_rate`, and `after_rate`.

### 3.2 New FastAPI Routes (`api/app.py` + `api/schemas.py`)
- `GET /api/insights/gaps` → `PolicyGapsResponse`
- `POST /api/policies/shadow-replay` — body:
  ```json
  {
    "proposed_policy": {"id": "str", "office": "OfficeLiteral", "title": "str", "url": "https://...", "text": "str"},
    "email_record_ids": [1, 2],       // optional; omit to use decision_filter
    "decision_filter": "human",       // optional ("answered"|"human"|"refused"|null); default "human" when email_record_ids omitted
    "max_emails": 20                  // optional int 1..20, default 20
  }
  ```
  - Validates `proposed_policy.url` uses `http://` or `https://` (`422` otherwise).
  - Returns `404` if explicit `email_record_ids` contain unknown IDs.
  - Strictly read-only with respect to DB (`policy_version`, `policies`, `email_records`) and `data/private_records.json`.

### 3.3 Extended `CopilotApiClient` Seam (`web/src/adapters/api/types.ts`)
Adds wide-screen console methods alongside existing M2 single-email methods (implemented by both `HttpCopilotClient` and `DemoFixtureClient`):
- `listEmails(params?, signal?) -> Promise<EmailListResponse>`
- `getEmailDetail(recordId, signal?) -> Promise<EmailDetailResponse>`
- `analyzeBatch(emails, signal?) -> Promise<BatchAnalyzeResponse>`
- `exportHistory(signal?) -> Promise<HistoryExportItem[]>`
- `listPolicies(signal?) -> Promise<PolicyRecord[]>`
- `createPolicy(policy) -> Promise<PolicyRecord>`
- `updatePolicy(policyId, policy) -> Promise<PolicyRecord>`
- `getPolicyGaps(signal?) -> Promise<PolicyGapsResponse>`
- `runShadowReplay(req, signal?) -> Promise<ShadowReplayResponse>`

**Demo Mode** seeds its inbox from `SAMPLE_EMAILS` when staff first open the list or gaps. Its replay uses token overlap between each email and the proposed policy’s title and text to simulate changes. Live replay runs the policy pipeline against historical records.

### 3.4 Frontend Layout Additions (`web/src/components/console/`)
```text
web/src/components/console/
├── AppShell.tsx          # Mail, Policy Impact, Policies and command palette
├── CommandPalette.tsx    # Zero-dependency ⌘K / Ctrl+K palette (↑↓, Enter, Esc)
├── OutlookInboxView.tsx  # Unified Outlook-first Mail workspace (folders, list, reading pane + docked CopilotPanel)
├── PrivacyXrayBody.tsx   # Inline local Privacy X-Ray highlight & frosted [TOKEN] scrubber
├── OutlookModals.tsx     # Batch JSON import & simulate incoming student email modals
├── GapsReplayView.tsx    # Calm metric strip, Policy Gap list, narrative Shadow Replay Studio + Publish CTA
└── PoliciesView.tsx      # Fluent 2 3-pane Policy catalog + in-place editor + "Test in Shadow Replay"
```
- `vite.ext.config.ts` continues building **only** `sidepanel.html` (`src/entries/sidepanel.tsx`), keeping Chrome extension bundle isolated from console components.

## 4. Acceptance Criteria

- **AC-M3-01 (Policy Gap counts and clustering).** Given records across `answered`, `human` and `refused`, including a staff override and `left_out` claims, `GET /api/insights/gaps` counts decisions by effective value and clusters effective `human` records and records with non-empty `left_out` by effective office and topic, ordered by descending count.
- **AC-M3-02 (Shadow Replay Purity)**: Calling `POST /api/policies/shadow-replay` overlays `proposed_policy` in memory, reports accurate `before_answered`, `after_answered`, `net_lift`, `newly_answered_ids`, and `regression_ids`, and leaves `policies`, `policy_version`, `email_records`, and `data/private_records.json` completely unchanged.
- **AC-M3-03 (Shadow Replay Validation & Bounds)**: Invalid `proposed_policy.url` (e.g., `javascript:`) or `max_emails > 20` returns HTTP `422`; unknown explicit `email_record_ids` returns HTTP `404`; a model `httpx.ReadTimeout` on one replayed email degrades that row to `"human"` (or `"refused"` on private probe) without failing the request.
- **AC-M3-04 (Extended ApiClient Parity)**: Both `HttpCopilotClient` and `DemoFixtureClient` support `listEmails`, `getEmailDetail`, `analyzeBatch`, `exportHistory`, policy CRUD, `getPolicyGaps`, and `runShadowReplay` with matching response types.
- **AC-M3-05 (Mail queues, shortcuts and batch import).** `OutlookInboxView` shows counts and switches among **Needs Action**, **Security Refused**, **Auto-Handled** and **Cross-Office**. Staff can navigate with `J`/`K`, approve the selected email with `E`, inspect its Sender Timeline and Review History under **Context**, and import a JSON batch through **More mail actions**.
- **AC-M3-06 (Gaps → Shadow Replay → Publish Flywheel)**: Clicking a **Policy Gap** card pre-fills the **Shadow Replay** editor; clicking **Run Shadow Replay** displays `Before → After` counts, `net_lift`, regressions warning when present, and per-email diff rows; clicking **Publish Policy** invokes `createPolicy` (new ID) or `updatePolicy` (existing ID).
- **AC-M3-07 (Command Palette `⌘K`)**: Pressing `⌘K` / `Ctrl+K` opens `CommandPalette`, filters commands by text input, navigates with arrow keys, executes the chosen command on `Enter`, and closes on `Escape`.
- **AC-M3-08 (Console navigation, redacted reading pane, and isolated MV3 build).** `AppShell` switches between **Mail** (docked Copilot and **Privacy X-Ray**), **Policy Impact** and **Policies**. In **Redacted view**, compare the locally masked original body with the backend’s `redacted_text`. If they differ, show the backend’s redacted body. For example, translation may omit an identifier that remains in the original message. When the backend supplies no redacted text, show a redaction-unavailable state. In both cases keep the raw body out of the redacted reading pane. Test with a multilingual email and with empty backend text. The saved theme and `?view=sandbox|console` aliases work. Both builds pass and `dist-ext/` contains only extension code and assets.
- **AC-M3-09 (Docker PostgreSQL Config)**: `Dockerfile`, `docker-compose.yml`, and `.env.example` exist with valid syntax wiring FastAPI to `postgres:16-alpine` via `DATABASE_URL`, while offline unit tests continue running on SQLite with zero Docker requirement.

### Pending acceptance criteria

- **AC-M3-10 (Replay results match the current inputs).** After a completed replay, edit any proposed policy field or change the cohort (decision filter, selected record IDs or email limit). The UI clears the report or labels its counts, lift, warning and rows as stale. Repeat the change while the request is in flight and verify its late response cannot appear current. Replaying the current inputs restores current results. Staff may publish a valid edit with or without a replay. A successful save of new wording alone cannot substantiate a student-facing claim. [M1 AC-M1-15](02-m1-core-api-spec.md)
- **AC-M3-11 (Auto-Resolution Rate).** Divide the number of analyzed emails with original `decision == "answered"`, empty `left_out`, `review_status == "approved"` and `override_decision == null` by all analyzed emails. An empty mailbox returns zero. In a five-email fixture, only one approved, complete, unoverridden answer qualifies. The other four are pending review, contain a left-out claim, were overridden from human to answered, or were overridden from answered to human. Live and Demo report 20%. [Product KPI](01-product-roadmap.md)
- **AC-M3-12 (Queue and office membership after an override).** Override a Registrar email from **Needs Action** to an answered decision and a different office. In both Live and Demo, the email moves to **Auto-Handled** and the new office. The source queue count falls by one, the destination count rises by one, and the inbox total stays constant. Office and decision filters use their respective effective values. [M1 AC-M1-14](02-m1-core-api-spec.md)
- **AC-M3-13 (Reach and search the complete queue).** Seed 101 matching emails with a unique search term in the oldest and a matching term on an email outside the selected queue or office. In both modes, staff can page to and open the oldest email. Searching from the first page returns that email and respects the active filters. Clearing search restores access to all 101 matching emails without duplicates.

- **AC-M3-14 (Understand a selected incoming email).** Opening an analyzed email shows its English summary above the original body and marks each returned student request inline. For a message with background, two requests and a signature, verify both requests are marked in reading order and that the original text and line breaks are preserved. A translated message keeps its source-language highlights. The redacted view retains the safe summary and renders only the redacted body. An informational email can show its summary without any marks. An unavailable summary or unmatched quote leaves the email readable. Demo provides prepared intake for the supplied messages. [Staff intake contract](02-m1-core-api-spec.md#4-acceptance-criteria)

## 5. Verification Plan (Vertical TDD Slices)

1. **Slice 1 — `llm/insights.py`**: `tests/test_insights.py` (`AC-M3-01`, `AC-M3-02` pure replay + regression & error degradation).
2. **Slice 2 — FastAPI insights & shadow-replay routes**: `tests/test_api.py` (`AC-M3-01`, `AC-M3-02`, `AC-M3-03`).
3. **Slice 3 — Extended `HttpCopilotClient` & `DemoFixtureClient`**: `web/src/adapters/api/http.test.ts` (`AC-M3-04`).
4. **Slice 4 — Web Console UI (`AppShell`, `CommandPalette`, `OutlookInboxView`, `GapsReplayView`, `PoliciesView`)**: `web/src/components/console/ConsoleApp.test.tsx` (`AC-M3-05`, `AC-M3-06`, `AC-M3-07`, `AC-M3-08`).
5. **Slice 5 — `Dockerfile`, `docker-compose.yml`, `.env.example` & Dual Build**: `python3 -m unittest discover`, `npm --prefix web run test`, `npm --prefix web run build`, `npm --prefix web run build:ext`, and manifest checks (`AC-M3-08`, `AC-M3-09`).
6. **Pending tests.** Exercise replay freshness and cross-page selection in `web/src/components/console/ConsoleApp.test.tsx`. Use the same expected KPI, queue and search results in `tests/test_insights.py`, `tests/test_api.py` and the Demo adapter tests where each operation is exposed.
