# [PRD-001] Product Roadmap & Positioning

| Field | Value |
|---|---|
| **ID** | `PRD-001` |
| **Type** | Product Roadmap / PRD |
| **Status** | `Approved` |
| **Last Updated** | `2026-12-09` |

## 1. Product Thesis & Positioning

Husky Help Desk is a local, single-operator pilot for UW office staff who answer student email in Outlook Web. The Copilot drafts from official UW **Policies**, refers uncovered questions to staff, and leaves the decision to insert and send a **Reply** with the operator. The web console provides the shared inbox and policy catalog. Office leads can use the API to examine recurring escalations and estimate the effect of a proposed policy change. Shared deployment, authentication, and tenant integration are outside M1–M3.

| Design references | What this pilot emphasizes |
|---|---|
| Email writing assistants such as MailMaestro, Ellie, Mailcopilot, and Email Assist | A polite **Reply** with official sources and a staff referral when those sources cannot answer the question. |
| Microsoft 365 Copilot | A staff-edited draft in the Outlook reading pane with claim-by-claim policy verification. |
| Shared inbox products such as Hiver and Gmelius | Office queues, sender history, and a way to test whether a proposed policy addresses recurring escalations. |

Student-facing policy facts must be supported by `data/policies.json`. The API uses a snapshot of that file for live answers and verification. Staff can author proposed text in SQL and evaluate its effect through **Shadow Replay**. [Baseline invariants](00-baseline-system.md) · [M1 policy API](02-m1-core-api-spec.md)

## 2. Target Users & Real Pain Points

- **Front-line Office Staff & Student Workers** (Registrar, ISS, Financial Aid, Housing, UW-IT):
  - **Reading long or multilingual mail.** Staff need to see each distinct request quickly and check it against the student's original wording. The incoming email summary and request highlights support both steps. [Reading pane](04-m3-web-console-spec.md#4-acceptance-criteria)
  - **Deadline surges**: High-urgency visa/drop emails get buried under repetitive peak-quarter traffic.
  - **Cross-office triangulation**: One student email touches multiple **Offices** (e.g., late drop + F-1 full-time status + aid).
  - **Compliance anxiety**: High-turnover student workers fear quoting wrong dates, dropping exception clauses, or making unauthorized promises.
  - **Back-and-forth escalations**: Generic "staff will follow up" handoffs waste days because required student details are missing.
  - **Language equity**: Non-English students receive walls of formal English policy prose without plain-language summaries.
- **Office Leads / Supervisors**:
  - **Invisible Policy Gaps**: Staff need to see why **Emails** repeatedly escalate to `human` or produce `left_out` claims.
  - **Risky policy edits**: No way to test how a revised FAQ/policy changes auto-resolution before publishing.
  - **Repeat senders & probing**: Need a **Sender Timeline** to spot anxious repeat emails or repeated private-data probing.

## 3. Product KPIs & Guardrails

| Metric | Measurement | Current evidence |
|---|---|---|
| Staff-accepted Auto-Resolution Rate | Count distinct analyzed **Emails** with original `decision == "answered"`, empty `left_out`, explicit `review_status == "approved"`, and `override_decision == null`. Divide by all distinct analyzed **Emails** in the cohort. Pending records count only in the denominator. | Product target. The current `GET /api/insights/gaps` field `auto_resolution_rate` counts effective `answered` decisions divided by all records, including pending and overridden answers. [Calculation](../llm/insights.py) |
| Pre-Send Catch Rate | Among distinct staff-edited draft revisions with a completed **Pre-Send Check**, divide revisions flagged with at least one unsupported **Claim** by revisions checked. Count a repeat check of the same revision once. | Proposed pilot measure. The API returns per-draft checks. Aggregate revision counts are uninstrumented. |
| Time-to-First-Draft | With auto-analysis enabled, time from selecting an **Email** to the first editable, nonempty draft rendered for that selection. Report medians for cache hits and cold analyses separately, with sample sizes and selections that never produced a draft. | Proposed pilot measure. The original cache-hit goal is under 200 ms. Auto-analysis currently waits 600 ms before starting the request, so a debounced selection cannot meet that end-to-end goal. Selection-to-render and request-to-render timings are uninstrumented. [Controller](../web/src/hooks/useCopilot.ts) |
| Shadow Replay lift | For the same replayed records, subtract the number previously counted as `answered` from the number the proposed policy would answer. | The API returns `net_lift` for a bounded historical sample. This estimates changes in **Decisions** before staff review. [Replay contract](04-m3-web-console-spec.md) |
| Privacy and refusal | Require zero unredacted **Private Data** in downstream model calls or in off-device hybrid payloads, and a refusal for every explicit sensitive-data probe in the evaluation set. | Tests exercise incoming **Email** redaction and refusal. A route test checks the edited draft and optional question for unredacted values in hybrid outbound payloads. [Provider decision](../docs/adr/0003-pluggable-llm-provider-with-local-privacy-firewall.md) |

The **Draft ready** queue groups emails with an `answered` Decision. Sending a reply and approving it are separate staff actions. Live inbox counts use the original **Decision**, while Demo Mode uses the effective **Decision** after overrides. Demo Mode uses fixtures and a token-overlap replay heuristic. Use live records and actual review outcomes to evaluate the product KPI. [Live inbox](../api/repository.py) · [Demo adapter](../web/src/adapters/api/demo.ts)

## 4. Product Surfaces

1. **CLI (`main.py`)** — Type a policy question for a local Ollama chat answer, or process an email batch with `python3 main.py data/testing.json`.
2. **Chrome MV3 Side Panel** — The extension under `web/src/extension/` and the side panel under `web/src/entries/sidepanel.tsx` support single-email triage beside Outlook Web through a `MailPageAdapter`.
   - One triage line for the decision and responsible offices, plus access to the privacy preview and sender history. The standalone side panel shows the incoming email summary and request excerpts.
   - Verified draft with clickable **Policy** source cards + 1-click insert into Outlook reply box (**never auto-sends**)
   - **Dual-Language Reply** toggle (authoritative English + student native-language summary)
   - **Pre-Send Check** button to verify staff-edited reply text against official **Policies**
   - Context-bound follow-up **Copilot** Q&A (still enforced through **Policy** retrieval + fact checking)
   - Staff review, decision override, and flagging an incorrect classification
3. **Lightweight Web Console (`web/`)** — Shares the Copilot panel with the extension and supports office workflows across a multi-pane desktop inbox and responsive narrow views.
   - Chronological inbox with queues for **Needs action**, **Draft ready**, **Security refused** and **Cross-office**. Opening a message brings up its reader and assistant. Staff can resume an unfinished reply after visiting another email or checking a policy in the same tab.
   - Batch JSON import with sequential analysis and reuse of cached results
   - **Sender Timeline** (prior records for the same `email_id`)
   - **Policies** catalog with office filtering, text search, catalog editing and a reader with direct access to each official website. Office leads can query **Policy Gap** clusters and **Shadow Replay** through FastAPI.

## 5. Visual & Interaction Principles

- Keep the sender, subject and received time easy to scan. Show read state, recorded replies and triage decisions independently. Group mailbox-wide actions in the toolbar and actions on one message in its context menu. Keep a keyboard and touch entry point for the same actions.
- Use motion and undo where they clarify a staff action. Reuse analysis on a cache hit for the current policy version.

## 6. Architecture & Tech Stack

- **Backend (`api/` + existing `llm/`)**: Python 3.11+, FastAPI, SQLAlchemy (`Repository` seam: SQLite default for zero-config local setup, PostgreSQL via `DATABASE_URL` + `docker-compose.yml`), `history.json` export compatibility.
- **Model seam.** Interactive policy replies use local `ollama.chat()` on verified passages. Internal stages use `llm.provider.generate_json`, which defaults to Ollama and also supports an OpenAI-compatible HTTP provider. [Provider routing and limitations](../docs/adr/0003-pluggable-llm-provider-with-local-privacy-firewall.md)
- **Frontend.** Both web and extension builds use `web/`, React 19, Vite, TypeScript, Tailwind v4, Motion, and Phosphor icons. The command palette is implemented in React. [Package manifest](../web/package.json) · [Command palette](../web/src/components/console/CommandPalette.tsx)
- **Future enterprise integration.** A native `Office.js` Outlook add-in and Microsoft Graph webhooks are deferred beyond this local pilot. [Side Panel decision](../docs/adr/0002-chrome-side-panel-pilot-over-outlook-addin.md)

## 7. Vertical Milestones

| Milestone | Scope | Spec |
|---|---|---|
| **M1 — Core Seams & Backend API** | Stage-based model routing, BM25 `retrieve_policies`, **Pre-Send Check**, follow-up **Copilot** helper, **Escalation Brief**, FastAPI + SQLAlchemy storage, fingerprint cache | [02-m1-core-api-spec.md](02-m1-core-api-spec.md) |
| **M2 — Outlook Chrome Side Panel** | Chrome MV3 Side Panel, `MailPageAdapter` (Outlook Web + local mock inbox), draft insert, **Pre-Send Check** highlights, follow-up Q&A, **Dual-Language Reply** toggle | [03-m2-outlook-copilot-spec.md](03-m2-outlook-copilot-spec.md) |
| **M3 — Web Console & Policy Flywheel** | Mail queues, incoming email summaries and request highlights, batch triage, sender history, policy catalog, analysis APIs for gaps and replay, PostgreSQL deployment | [04-m3-web-console-spec.md](04-m3-web-console-spec.md) |
