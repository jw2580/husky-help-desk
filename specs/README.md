# Specifications Index

The Python CLI, local API, Outlook Web side panel, and staff console use the same policy pipeline. The index lists their behavior, acceptance criteria, and verification plans. [Product guide](../README.md)

| ID | File | Type | Status | Summary |
|---|---|---|---|---|
| `SPEC-000` | [00-baseline-system.md](00-baseline-system.md) | Baseline Architecture | `Active` | Core CLI pipeline, invariants (`AC-INV-*`), data contracts, and 7 `llm/` seams |
| `PRD-001` | [01-product-roadmap.md](01-product-roadmap.md) | Product Roadmap / PRD | `Approved` | Competitive positioning, user pain points, KPIs, surface split, and M1–M3 milestones |
| `SPEC-002` | [02-m1-core-api-spec.md](02-m1-core-api-spec.md) | Feature Spec (M1) | `Partially implemented` | Email analysis, staff draft verification, storage, reviews, and policy retrieval |
| `SPEC-003` | [03-m2-outlook-copilot-spec.md](03-m2-outlook-copilot-spec.md) | Feature Spec (M2) | `Partially implemented` | Chrome side panel, Outlook draft insertion, dual-language replies, and Pre-Send Check |
| `SPEC-004` | [04-m3-web-console-spec.md](04-m3-web-console-spec.md) | Feature Spec (M3) | `Partially implemented` | Chronological mail, message actions, incoming email summaries and highlights, per-email drafts, policy source previews, batch history summary and analysis APIs |
| `SPEC-005` | [05-email-formatting.md](05-email-formatting.md) | Feature Spec | `Implemented` | Standard greeting and signature for email drafts, insertion, and body-only verification |
| `AC-BUTTON` | [05-draft-buttons.md](05-draft-buttons.md) | Acceptance criteria | `Implemented` | Shared reply editor, optional verification and simulated send |

## Which paths exercise the live pipeline?

| Entry point | What it exercises |
|---|---|
| Interactive CLI | `python3 main.py` accepts a typed question and uses local Ollama chat to compose a policy answer from verified passages. Enter `classify` for offline batch history counts. |
| Batch CLI | `python3 main.py data/blind_testing.json` runs Language, Privacy, Sorter, Fact Check, and Details as applicable. A refusal or referral can end analysis early. For a regression run that preserves the existing history, use the [baseline verification instructions](00-baseline-system.md#5-verification-matrix). |
| Browser console in Demo mode (`?demo=1`) | Sample emails and prepared analyses support offline triage. Staff can mark messages read or unread and record a simulated reply. Opening an external source requires a network connection. |
| Browser console in Live mode (`?mode=live`) | Analyzing a new email calls FastAPI and the same Python pipeline as the CLI. Cached analyses reuse the saved result. The browser mailbox and reply composer are simulated. |
| Chrome side panel in Live mode | The extension reads the selected Outlook Web email, uses FastAPI for analysis, and can insert a reply for staff to review and send. The [Outlook spec](03-m2-outlook-copilot-spec.md) lists the draft-targeting cases that still need verification. |

## Reading milestone status

`Partially implemented` means the main workflow exists and the milestone identifies outstanding acceptance criteria. The [baseline](00-baseline-system.md) defines the CLI behavior and regression cases, the [roadmap](01-product-roadmap.md) defines the product metrics, and each milestone lists its automated and manual checks. An offline demo, a passing unit suite, and a live Outlook or Ollama run provide different evidence.

## Authoring a New Spec

Copy [templates/feature-spec.template.md](templates/feature-spec.template.md) to the next sequential slot (`NN-short-kebab-spec.md`), add a row above, and align all terminology with [GLOSSARY.md](../GLOSSARY.md).

## Related Documents

- Agent instructions & commands → [AGENTS.md](../AGENTS.md)
- Canonical domain vocabulary → [GLOSSARY.md](../GLOSSARY.md)
- Coding & testing conventions → [CODING_STANDARDS.md](../CODING_STANDARDS.md)
- Architecture Decision Records → [docs/adr/README.md](../docs/adr/README.md)
