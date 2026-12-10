# Standard email reply formatting

ID: SPEC-005
Status: Implemented
Branch: feature/email-formatting (based on testing-spec)

## Scope

Generated student-facing Replies use a fixed greeting and closing:

    Hi,

    [Existing reply body]

    Best wishes,
    Husky Help Desk

Formatting is deterministic and adds no model calls. The greeting does not use
Private Data. Staff edits and saved final replies remain under staff control.
Ask Policy answers are staff conversations, not emails, and keep their current format.

## Acceptance criteria

- AC-FMT-01: Answered, human, refused, and processing-error Replies share the template;
  the CLI History Record stores exactly the displayed Reply.
- AC-FMT-02: Formatting twice does not duplicate the greeting or signature. Existing
  body paragraphs, policy facts, and conditions are preserved; blank text stays blank.
- AC-FMT-03: Live and Demo drafts display the same template. Copy and Outlook insertion
  retain line breaks. With a native-language summary, the closing stays at the end.
- AC-FMT-04: Pre-Send Check excludes only the exact standard greeting and closing at
  the boundaries. Unsupported body claims and altered signature text are still checked.
- AC-FMT-05: Existing staff-edited final replies and active edits are not reformatted.

## Verification

Python workflow and formatter tests cover all decisions, history, idempotence, and
Pre-Send Check. Frontend tests cover Demo, restored drafts, insertion, and bilingual
formatting. Run the full Python and frontend suites, web build, and extension build.

Verified: 146 Python tests and 59 frontend tests passed. Web and Chrome extension
builds passed. Demo UI preview and simulated Outlook insertion were checked.
Real Outlook sending and a new live-model batch were not run; no model prompts
or policy selection behavior changed.
