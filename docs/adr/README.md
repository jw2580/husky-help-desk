# Architecture Decision Records (ADRs)

Short, high-bar logs recording only decisions that are hard to reverse, surprising without context, and the result of a genuine trade-off. When a decision is superseded, write a new ADR listing the old option and delete the obsolete file (Git preserves history).

| ID | File | Status | Decision |
|---|---|---|---|
| `ADR-0001` | [0001-private-data-in-history-not-private-records.md](0001-private-data-in-history-not-private-records.md) | `Accepted` | Keep extracted `private_data` with the staff email record in CLI history or API storage. Preserve `private_records.json`. |
| `ADR-0002` | [0002-chrome-side-panel-pilot-over-outlook-addin.md](0002-chrome-side-panel-pilot-over-outlook-addin.md) | `Accepted` | Ship the Outlook Web pilot as a Chrome side panel. Defer the Office.js add-in to a future enterprise integration. |
| `ADR-0003` | [0003-pluggable-llm-provider-with-local-privacy-firewall.md](0003-pluggable-llm-provider-with-local-privacy-firewall.md) | `Accepted` | Use local chat for interactive replies and keep pre-redaction stages local in hybrid mode |
