# Keep Private Data with the staff History Record

Staff need the original **Email** and the identifiers extracted from it to follow up on a case. Keep `private_data` (`names`, `student_numbers`, `phones`, `emails`) with that **History Record**. The separate file `data/private_records.json` holds pre-existing confidential **Private Records** and stays read-only throughout email processing.

## Considered Options

- **Append identifiers to `private_records.json` inside `handle_question()`** (PR #18). Rejected because this loses the association with the **Email** and introduces disk writes during interactive questions and tests.
- **Retain `private_data` in the staff History Record.** Chosen to preserve the sender, timestamp, original message, and **Staff Note** together. Persistence belongs to the CLI or API caller.

## Consequences

- The batch CLI appends one record per processed **Email** to `data/history.json`, including repeat runs. Interactive questions do not create records. [CLI contract](../../specs/00-baseline-system.md)
- The local API stores the original sender, subject, body, extracted `private_data`, and redacted text in SQL `email_records` (SQLite by default, PostgreSQL when configured). It reuses or updates the row for the same email key. `GET /api/export/history` returns the CLI history shape, including the original identifiers. The export is staff data. [Storage implementation](../../api/repository.py) · [API contract](../../specs/02-m1-core-api-spec.md)
