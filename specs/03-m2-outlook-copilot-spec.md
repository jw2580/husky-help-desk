# [SPEC-003] M2 — Outlook Chrome Side Panel Copilot

| Field | Value |
|---|---|
| **ID** | `SPEC-003` |
| **Type** | Feature Spec (Milestone 2) |
| **Status** | `Partially implemented` — original Copilot flow implemented, AC-M2-13 and AC-M2-15 pending |
| **Last Updated** | `2026-12-11` |

## 1. Goal & Scope

- **Problem**: M1 (`SPEC-002`) exposes a verified, privacy-preserving FastAPI backend, but front-line UW staff live inside **Outlook Web** (`outlook.office.com`) and cannot run HTTP requests or leave their inbox to triage every student email.
- **In Scope**:
  1. **Single `web/` frontend workspace (`React 19 + Vite + TypeScript + Tailwind v4 + motion`)** with dual-entry build:
     - `npm run dev` opens the staff web console at `http://localhost:5173`. Its simulated mailbox shares the Copilot with the extension. See the [console spec](04-m3-web-console-spec.md) for its inbox, message reader, draft session and Demo/Live modes.
     - `npm run build:ext` — Ready-to-load **Chrome Manifest V3 Side Panel extension** (`web/dist-ext/`).
  2. **`MailPageAdapter` seam (`src/adapters/mail/`)** isolating DOM access behind two concrete adapters:
     - `OutlookWebAdapter` (message reading, safe draft insertion and email switching on the four Outlook Web hosts listed below).
     - `MockInboxAdapter` (deterministic in-memory adapter for local preview, Vitest tests, and offline demos).
  3. **`CopilotApiClient` seam (`src/adapters/api/`)** with two concrete adapters:
     - `HttpCopilotClient` connecting to M1 FastAPI (`http://127.0.0.1:8000` by default, configurable in extension/panel settings).
     - `DemoFixtureClient` providing realistic instant fixture responses when explicitly switched to Demo Mode (or offered as a fallback banner if the local backend is offline).
  4. **Copilot Side Panel UI (~400px)** benchmarked against **Linear / Plain / Raycast / Superhuman**:
     - Warm-alabaster **Light Mode** default (`#FAFAFA` / `#FFFFFF`, `1px` neutral borders, restrained slate/indigo accent) + **Dark Mode** toggle.
     - **600ms debounced Auto-Analyze** with `AbortController` cancellation on rapid email switches, backend cache reuse, **Pause Auto-Analyze**, and manual **Re-analyze** (`force_refresh: true`).
     - **Triage header.** The standalone panel shows the decision and responsible offices in one line. Staff can inspect the redacted message and sender history there. In the console, the reading pane provides that context.
     - **Side panel tabs** (`Draft` and `Ask Policy`)
       - `Draft` includes the editable **Reply**, official policy sources, policy dates and fees, the **Dual-Language Reply** toggle for eligible emails, and sentence-level **Pre-Send Check** results in the **Proof** view.
       - `Ask Policy`: Context-bound follow-up Q&A thread (scoped per active email, with 2–3 intuitive suggestion chips) routed through `POST /api/emails/{id}/followup`.
     - **Sticky Bottom Action Bar** offers **Verify Draft** and **Insert into Outlook**. Staff use **Review** above the draft to flag or override routing (`PATCH /api/emails/{id}/review`).
- **Non-Goals**:
  - Wide-screen inbox, batch import, full **Sender Timeline**, and the **Policy Gap** and **Shadow Replay** API endpoints belong to M3.
  - The native Office.js Outlook add-in and Microsoft Graph authentication belong to a future enterprise integration. [ADR-0002](../docs/adr/0002-chrome-side-panel-pilot-over-outlook-addin.md)
  - Gmail adapter (deferred until after Outlook Web adapter ships).
  - Auto-sending emails or modifying Outlook DOM outside the active reply composer.
  - Modifying protected files `score.py` or `llm/utils.py`, or adding hardcoded CORS bypasses to `api/app.py`.

## 2. Domain Terms

All labels and types follow [GLOSSARY.md](../docs/GLOSSARY.md): **Email**, **Question**, **Private Data**, **Office**, **Policy**, **Decision**, **Claim**, **Left Out**, **Reply**, **Details**, **Staff Note**, **Copilot**, **Escalation Brief**, **Pre-Send Check**, **Dual-Language Reply**, **Sender Timeline**.

## 3. Interfaces & Seams

### 3.1 Workspace & Build Layout
```text
web/
├── package.json                 # React 19, Vite, TS, Tailwind v4, motion, Phosphor icons, Vitest
├── vite.config.ts               # Web preview (Mock Outlook + Side Panel; publicDir: false excludes manifest)
├── vite.ext.config.ts           # Chrome MV3 side panel HTML/CSS/JS -> web/dist-ext/
├── vite.ext-scripts.config.ts   # Standalone IIFE MV3 background & content-outlook scripts -> web/dist-ext/
├── index.html                   # Mock Outlook + Copilot sandbox entry
├── sidepanel.html               # Chrome MV3 Side Panel entry
├── public/
│   └── manifest.json            # Chrome MV3 manifest (sidePanel, activeTab, storage)
└── src/
    ├── types/domain.ts          # TS contracts mirroring api/schemas.py (SPEC-002)
    ├── adapters/
    │   ├── mail/
    │   │   ├── types.ts         # MailPageAdapter interface + ActiveEmail type
    │   │   ├── outlook.ts       # OutlookWebAdapter (DOM selectors + safe text insert)
    │   │   ├── chromeBridge.ts  # Side panel <-> content script RPC adapter
    │   │   └── mock.ts          # MockInboxAdapter for web sandbox & tests
    │   └── api/
    │       ├── types.ts         # CopilotApiClient interface
    │       ├── http.ts          # HttpCopilotClient (fetch + AbortSignal -> M1 FastAPI)
    │       └── demo.ts          # DemoFixtureClient (offline preview / fixture mode)
    ├── hooks/
    │   └── useCopilot.ts        # Debounced auto-analyze, AbortController, verify, followup, review
    ├── components/
    │   ├── copilot/             # Shared by the side panel and web console
    │   │   ├── CopilotPanel.tsx
    │   │   ├── TriageHeader.tsx
    │   │   ├── DraftWorkspace.tsx
    │   │   ├── FollowupTab.tsx
    │   │   ├── ReviewPopover.tsx
    │   │   └── ActionBar.tsx
    │   └── console/
    │       └── OutlookInboxView.tsx  # Mail list, reading pane, reply composer and docked Copilot
    ├── extension/
    │   ├── background.ts        # Opens Chrome sidePanel on action click
    │   └── content-outlook.ts   # Mounts OutlookWebAdapter & handles RPC messages
    ├── entries/
    │   ├── sandbox.tsx          # Mounts AppShell with OutlookInboxView as the default view
    │   └── sidepanel.tsx        # Mounts CopilotPanel over ChromeBridgeAdapter
    └── styles/
        └── tokens.css           # Light (warm alabaster) & Dark neutral design tokens
```

### 3.2 `MailPageAdapter` Seam (`src/adapters/mail/types.ts`)
```ts
export interface ActiveEmail {
  time: string;
  email_id: string;
  subject: string;
  body: string;
}

export interface InsertResult {
  ok: boolean;
  method: "composer" | "clipboard" | "failed";
  message?: string;
}

export interface MailPageAdapter {
  readActiveEmail(): Promise<ActiveEmail | null>;
  insertReplyDraft(text: string, emailKey: string): Promise<InsertResult>;
  readComposeDraft(): Promise<string | null>;
  subscribeToEmailChange(listener: (email: ActiveEmail | null) => void): () => void;
}
```
- **`OutlookWebAdapter`**:
  - Extracts `{subject, email_id, time, body}` using defensive, ordered selector fallbacks matching Outlook Web (`[role="main"]` reading pane, heading, sender email attribute/text, body container); returns `null` when no email is selected.
  - Uses plain-text insertion (`textContent` / `InputEvent` / `Range` insertion into `[contenteditable="true"][role="textbox"]`) — **never writes unsanitized HTML via `innerHTML`**.
  - **Never triggers Outlook's Send button.**
  - If necessary, open **Reply** on the selected incoming message. Never resume a saved draft automatically. If a unique reply box cannot be opened safely, report failure to the panel.
- **Chrome MV3 RPC Messages**:
  - `HHD_GET_EMAIL` → `{email: ActiveEmail | null}`
  - `HHD_EMAIL_CHANGED` → pushed by content script when debounced DOM fingerprint changes
  - `HHD_INSERT_DRAFT` carries `{text: string, emailKey: string}` and returns `InsertResult`. The content script checks the analyzed message key before opening Reply and again before writing.
  - `HHD_READ_DRAFT` → `{text: string | null}`

### 3.3 `CopilotApiClient` Seam (`src/adapters/api/types.ts`)
```ts
export interface CopilotApiClient {
  readonly mode: "http" | "demo";
  health(signal?: AbortSignal): Promise<HealthResponse>;
  analyzeEmail(req: AnalyzeEmailRequest, signal?: AbortSignal): Promise<AnalyzeEmailResponse>;
  verifyDraft(req: DraftVerifyRequest, signal?: AbortSignal): Promise<DraftVerifyResponse>;
  askFollowup(recordId: number, question: string, signal?: AbortSignal): Promise<FollowupResponse>;
  submitReview(recordId: number, req: ReviewUpdateRequest): Promise<EmailRecordResponse>;
}
```
- Maps 1:1 onto M1 endpoints defined in [02-m1-core-api-spec.md](02-m1-core-api-spec.md).
- Default base URL: `http://127.0.0.1:8000` (persisted in `chrome.storage.local` or `localStorage`).
- **CORS Setup (Local Extension Dev)**: Start FastAPI with explicit opt-in regex:
  `CORS_ORIGIN_REGEX='^chrome-extension://.*$' python3 -m uvicorn api.app:create_app --factory --reload`
  (or pin `CORS_ORIGINS=chrome-extension://<unpacked-id>`).

### 3.4 `useCopilot` Controller Contract (`src/hooks/useCopilot.ts`)
- State phases: `idle | waiting_manual | debouncing | loading | ready | error`.
- Switching `activeEmail` computes a client key `email_id|time|subject|body`:
  - Aborts any in-flight `analyzeEmail` request via `AbortController`.
  - Resets `preSendResult`, restores/scopes `followupMessages` per email key, and clears transient errors.
  - When `autoAnalyze === true`, waits `600ms` before calling `analyzeEmail`. When `autoAnalyze === false`, enters `waiting_manual` until user clicks **Analyze**.
- Editing the draft marks `draftDirty = true` and marks any prior `preSendResult` as `stale` so staff never confuse an old green badge with newly typed text (anti-rubber-stamping guardrail).
- For an unedited English draft, toggling `EN + Native` reuses the active record’s native summary or requests it with `include_native_summary: true`. After a staff edit, the panel hides the old summary and inserts or copies English alone. Restoring the generated draft makes its summary eligible again (AC-M2-14).
- Clicking **Insert into Outlook**:
  - Builds plain text from the current English draft. In bilingual mode the English-authority notice and native summary precede the standard closing. [Email formatting](05-email-formatting.md)
  - Calls `mailAdapter.insertReplyDraft(text, emailKey)`. On failure the panel tries to copy the same text to the clipboard and reports the outcome.
  - **Refused state safety**: when `decision === "refused"`, displays refusal rationale clearly and requires explicit click before inserting refusal text (never silently overwrites composer).

### 3.5 Visual & Motion System (`src/styles/tokens.css`)
- **Light (default)**: Background `#FAFAFA`, elevated card `#FFFFFF`, hairline border `#E5E7EB`, primary ink `#111827`, muted ink `#6B7280`, primary accent `#334155` / `#4338CA` (restrained UW slate-indigo).
- **Dark (toggle)**: Background `#0B0D10`, elevated card `#14171D`, hairline border `#242933`, primary ink `#F3F4F6`, muted ink `#9CA3AF`.
- **Semantic pills (quiet tints, no neon)**:
  - `answered` (`Auto-Draft`): muted emerald tint
  - `human` (`Needs Staff`): muted amber tint
  - `refused` (`Refused`): muted rose tint
- **Motion (`motion/react`)**: The panel uses animated tab transitions and loading indicators within `<MotionConfig reducedMotion="user">`.

### 3.6 Security & Permissions (`manifest.json`)
- Manifest V3 with minimal permissions: `sidePanel`, `activeTab`, `storage`.
- `host_permissions` covers the four HTTPS Outlook hosts (`outlook.cloud.microsoft`, `outlook.office.com`, `outlook.office365.com`, `outlook.live.com`) and the local API on `http://127.0.0.1:8000` or `http://localhost:8000`. Only the Outlook hosts load the content script.
- No remote code execution, no `eval`, no `innerHTML` with email or LLM content.

## 4. Acceptance Criteria

- **AC-M2-01 (MailPageAdapter Read & Change Detection).** Read the sender, time and body from the same latest incoming message, skipping draft cards and trailing staff replies. If Outlook exposes only a display name, show it without attributing sender history to it. Emit each changed message once. Return `null` when nothing is selected. A narrow full-pane reply may retain the previous message only when its quoted thread contains the original body.
- **AC-M2-02 (Safe Draft Insertion, Never Auto-Send).** Insert plain text and line breaks above any quoted thread. Never execute HTML or click Send. If no composer is open, only use the selected message’s Reply control outside the email body. Fail without writing if the analyzed message changes, multiple editors are present, the composer belongs to an earlier message or quotes a different thread, a newly opened draft contains edits, or no reply box is available.
- **AC-M2-03 (Debounced Auto-Analyze & Abort)**: Switching across 3 emails within 300ms fires only 1 `analyzeEmail` call (for the final email after 600ms). Switching emails while a request is in flight aborts the previous `AbortSignal` and ignores stale responses.
- **AC-M2-04 (Pause & Manual Re-Analyze)**: Turning off Auto-Analyze puts a newly selected email into `waiting_manual` without calling `analyzeEmail` until the user clicks **Analyze**; clicking **Re-analyze** passes `force_refresh: true`. In the web console, the manual action lives in the selected email’s **Context** tab. The standalone Outlook panel retains a manual re-analysis control.
- **AC-M2-05 (Selected email context).** In the standalone side panel, staff can inspect the selected email’s decision, responsible offices, privacy preview and sender history count. In the web console, the reading pane owns the incoming summary, original request highlights and privacy preview. The docked assistant focuses on the reply and its evidence.
- **AC-M2-06 (Human review).** For a request needing both Registrar and International Student Services, show one compact human-review line naming both offices. Show each office once in that line. A human review has no separate escalation card or missing-information checklist. Verify that an answered email opens its draft and a refused email displays its refusal.
- **AC-M2-07 (Pre-Send Check & Stale Invalidation)**: Clicking **Verify Draft** submits the current editable textarea text to `verifyDraft` and displays `supported` claims with clickable policy source links and `unsupported` claims highlighted as warnings. Editing the draft afterward marks the prior verification result stale until re-verified.
- **AC-M2-17 (Reply editor and optional verification).** The reply editor shows **To** with the selected sender’s address or display name and opens in editable mode. **Review results** appears only after verification. A persistent status distinguishes **Not verified**, **Checking**, **Verified**, **Needs review**, and **Verification out of date**. Editing invalidates the previous result and returns to editing; old results remain explicitly stale. Keeping an unsupported sentence never changes its verification status or removes it from the warning count. Staff may insert a nonempty draft into Outlook without verification; only Outlook sends the actual email. Insertion and manual delivery never imply policy verification or approval.
- **AC-M2-08 (Dual-Language Reply Toggle)**: For an unedited draft of a non-English email (e.g., `Chinese`), toggling `EN + Native` calls `analyzeEmail` with `include_native_summary: true`, displays the native summary alongside the authoritative English text and binding disclaimer, and inserts both when clicking **Insert into Outlook**.
- **AC-M2-09 (Scoped Policy-Grounded Follow-Up)**: In `Ask Policy`, submitting a question calls `askFollowup(record.id, question)` and renders cited policy links (or refusal styling when `decision === "refused"`). Switching to a different email shows that email's own empty/separate thread without leaking messages across emails.
- **AC-M2-10 (Staff Review and Override, AC-BUTTON-04).** Staff open **Review** above the draft. The footer omits the flag and pull-from-composer controls. Submitting an override in `ReviewPopover` calls `submitReview(record.id, ...)` with the chosen `review_status`, optional `override_decision` / `override_office`, and `note`, updates the displayed status pill, and surfaces confirmation feedback.
- **AC-M2-11 (Offline Backend Resilience & Demo Mode)**: When `HttpCopilotClient` fails with a network error, the panel shows a clean recovery card with **Retry** and **Switch to Demo Mode** (zero unhandled rejections or blank crash screens); Demo Mode renders functional triage, Pre-Send Check, and follow-up flows using `DemoFixtureClient`.
- **AC-M2-12 (Dual Build & Theme Toggle)**: `npm run test` passes all Vitest tests offline; `npm run build` compiles the Mock Outlook sandbox; `npm run build:ext` outputs a valid MV3 `dist-ext/manifest.json` + `sidepanel.html` + `background.js` + `content-outlook.js`; Light/Dark theme toggles root `data-theme` cleanly.
- **AC-M2-14 (English edits invalidate the native summary).** Correct a deadline in the English draft before requesting a summary, while the request is in flight, and after a summary is displayed. The panel may display and insert a native summary only for the current English text. Until a matching summary is available, the panel explains that only the English draft is available for insertion. Test the actual text inserted into the composer.
- **AC-M2-16 (Read the incoming email in the side panel).** Once the selected message has been analyzed, the standalone panel shows its staff summary and the student's highlighted requests in the original language. Only passages found verbatim in that message's body qualify. Switching messages clears the previous message's intake. Draft insertion copies only the reply content. [Staff intake contract](02-m1-core-api-spec.md#4-acceptance-criteria)

### Pending acceptance criteria

- **AC-M2-13 (Insert into the analyzed email).** With composers for emails A and B open, inserting A’s draft updates only A’s composer. If staff switch messages or tabs between analysis and insertion, or the adapter cannot uniquely associate a composer with A, every composer retains its contents and the panel reports that insertion did not occur. Exercise both the content script and the side-panel bridge.
- **AC-M2-15 (Private Data and sources in Pre-Send Check).** Add a synthetic student identifier and a claim supported only by an edited database policy to a draft, then run **Verify Draft** in hybrid mode. Assert that the remote model receives a redacted draft and question. Staff retain their original editable text and can locate the unsupported claim in it. Grounding requires support from `data/policies.json`. [M1 AC-M1-13 and AC-M1-15](02-m1-core-api-spec.md)

## 5. Verification Plan (Vertical TDD Slices)

Implement one slice at a time (`red → green`) after confirming the seams above:

1. **Slice 1 — Scaffold `web/` + Domain Types + `HttpCopilotClient` & `DemoFixtureClient`**:
   - Seam: `CopilotApiClient` (`src/adapters/api/`)
   - Tests: `src/adapters/api/http.test.ts` (mocked `fetch`, abort propagation, HTTP error mapping)
2. **Slice 2 — `OutlookWebAdapter` & `MockInboxAdapter`**:
   - Seam: `MailPageAdapter` (`src/adapters/mail/`)
   - Tests: `src/adapters/mail/outlook.test.ts` (`AC-M2-01`, `AC-M2-02` — jsdom DOM fixtures + XSS plain-text check + missing composer)
3. **Slice 3 — `useCopilot` Controller Hook**:
   - Seam: `useCopilot(mailAdapter, apiClient)`
   - Tests: `src/hooks/useCopilot.test.ts` (`AC-M2-03`, `AC-M2-04`, `AC-M2-07` stale flag, `AC-M2-08`, `AC-M2-14`, `AC-M2-09` scoping, `AC-M2-10`, `AC-M2-11`)
4. **Slice 4 — Copilot Side Panel UI (`CopilotPanel` + subcomponents + Light/Dark tokens + `motion`)**:
   - Seam: `CopilotPanel` component with fake adapters (`@testing-library/react`)
   - Tests: `src/components/copilot/CopilotPanel.test.tsx` (`AC-M2-05`, `AC-M2-06`, `AC-M2-07`, `AC-M2-08`, `AC-M2-14`, `AC-M2-09`, `AC-M2-10`, `AC-M2-11`)
5. **Slice 5 — `OutlookInboxView` + Chrome MV3 Extension Entrypoints + Dual Build Verification**:
   - Seam: `npm run build` + `npm run build:ext` + manifest asset assertions (`AC-M2-12`)
   - Manual / browser verification: Preview `OutlookInboxView` with its docked Copilot in both themes and load the unpacked extension on `outlook.office.com`.
6. **Pending tests.** Complete multi-composer association coverage for AC-M2-13 in `web/src/adapters/mail/outlook.test.ts`. The backend protects edited drafts in hybrid verification and uses the official source snapshot. AC-M2-15 still calls for exercising both together through the editor. [API tests](../tests/test_api.py) · [Hybrid route test](../tests/test_copilot.py)
