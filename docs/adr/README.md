# Architecture Decision Records (ADRs)

These records explain the design choices, alternatives, and trade-offs behind Husky Help Desk. When a decision changes, describe the previous approach in a new record and remove the superseded file. Git retains the original.

| ID | File | Status | Decision |
|---|---|---|---|
| `ADR-0001` | [0001-private-data-in-history-not-private-records.md](0001-private-data-in-history-not-private-records.md) | `Accepted` | Keep extracted `private_data` with the staff email record in CLI history or API storage. Preserve `private_records.json`. |
| `ADR-0002` | [0002-chrome-side-panel-pilot-over-outlook-addin.md](0002-chrome-side-panel-pilot-over-outlook-addin.md) | `Accepted` | Ship the Outlook Web pilot as a Chrome side panel. Defer the Office.js add-in to a future enterprise integration. |
| `ADR-0003` | [0003-pluggable-llm-provider-with-local-privacy-firewall.md](0003-pluggable-llm-provider-with-local-privacy-firewall.md) | `Accepted` | Use local chat for interactive replies and keep pre-redaction stages local in hybrid mode |
