# [SPEC-NNN] <Title>

| Field | Value |
|---|---|
| **ID** | `SPEC-NNN` |
| **Type** | Feature Spec |
| **Status** | `Draft` \| `Approved` \| `Partially implemented` \| `Implemented` |
| **Branch / Issue** | `<branch-or-#issue>` |
| **Last Updated** | `YYYY-MM-DD` |

## 1. Goal & Scope

- **Problem**: What user/staff/system gap this solves in 1–3 sentences.
- **In Scope**: Concrete capabilities to deliver.
- **Non-Goals**: What is explicitly excluded from this change.

## 2. Domain Terms

Confirm all concepts align with `GLOSSARY.md`. List any new terms or updates to add to `GLOSSARY.md`:
- **Term**: One-sentence definition.

## 3. Interface & Seams

Define the public boundary (API endpoint, UI state/action contract, or module signature) and where I/O lives:
- **Seam**: `<module / route / component>`
- **Input / Request**:
- **Output / Response**:
- **Failure / Degradation Mode**:

## 4. Acceptance Criteria

Numbered, testable criteria written from observable behavior:
- **AC-01**: Given ..., when ..., then ...
- **AC-02**: ...

## 5. Verification Plan

- **Agreed Seams Under Test**: Which public interfaces tests exercise (no internal mocks where avoidable).
- **Test Mapping**:
  - `AC-01` → `<test_file::test_name>`
  - `AC-02` → `<test_file::test_name>`
- **Outstanding criteria**: Identify any unimplemented behavior or verification still to run by its AC ID.
- **Manual / Live Model Checks** (if applicable):
