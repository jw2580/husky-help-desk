# Specifications Index

The [product guide](../README.md) covers setup and everyday use. These specifications describe the command line, local API, Outlook side panel, and staff console. Live mode uses the Python policy workflow. Demo mode uses sample data and keyword matching.

| ID | File | Type | Status | Summary |
|---|---|---|---|---|
| `SPEC-000` | [00-baseline-system.md](00-baseline-system.md) | Baseline Architecture | `Active` | Command-line workflow, invariants (`AC-INV-*`), data formats, and module interfaces |
| `SPEC-002` | [02-m1-core-api-spec.md](02-m1-core-api-spec.md) | Feature Spec (M1) | `Partially implemented` | Email analysis, staff draft verification, storage, reviews, and policy retrieval |
| `SPEC-003` | [03-m2-outlook-copilot-spec.md](03-m2-outlook-copilot-spec.md) | Feature Spec (M2) | `Partially implemented` | Chrome side panel, Outlook draft insertion, dual-language replies, and Pre-Send Check |
| `SPEC-004` | [04-m3-web-console-spec.md](04-m3-web-console-spec.md) | Feature Spec (M3) | `Partially implemented` | Chronological mail, message actions, incoming email summaries and highlights, per-email drafts, policy source previews, batch history summary and analysis APIs |
| `SPEC-005` | [05-email-formatting.md](05-email-formatting.md) | Feature Spec | `Implemented` | Standard greeting and signature for email drafts, insertion, and body-only verification |

## Which features use the local model?

| Entry point | What it exercises |
|---|---|
| Interactive CLI | `python3 main.py` accepts a typed question and uses local Ollama chat to compose a policy answer from verified passages. Enter `classify` for offline batch history counts. |
| Batch CLI | `python3 main.py data/blind_testing.json` runs Language, Privacy, Sorter, Fact Check, and Details as applicable. A refusal or referral can end analysis early. For a regression run that preserves the existing history, use the [baseline verification instructions](00-baseline-system.md#5-verification-matrix). |
| Browser console in Demo mode (`?demo=1`) | Sample emails and prepared analyses support offline triage. Staff can mark messages read or unread and record a simulated reply. Opening an external source requires a network connection. |
| Browser console in Live mode (`?mode=live`) | Analyzing a new email calls FastAPI and the same Python pipeline as the CLI. Cached analyses reuse the saved result. The browser mailbox and reply composer are simulated. |
| Chrome side panel in Live mode | The extension reads the selected Outlook Web email, uses FastAPI for analysis, and can insert a reply for staff to review and send. The [Outlook spec](03-m2-outlook-copilot-spec.md) lists the draft-targeting cases that still need verification. |

## Reading milestone status

`Partially implemented` means the main workflow exists and the milestone identifies outstanding acceptance criteria. The [baseline](00-baseline-system.md) defines the CLI behavior and regression cases. Each milestone lists its automated and manual checks. An offline demo, a passing unit suite, and a live Outlook or Ollama run provide different evidence.

## Related documents

- [Domain glossary](../docs/GLOSSARY.md)
- [Coding and testing standards](../docs/CODING_STANDARDS.md)
- [Architecture decisions](../docs/adr/README.md)
- [Live testing instructions and results](../docs/feature-testing/README.md)
