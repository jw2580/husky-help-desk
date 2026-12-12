# Standard email reply formatting

ID: SPEC-005
Status: Implemented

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
  [AC-M2-14](03-m2-outlook-copilot-spec.md#4-acceptance-criteria) governs edits to bilingual replies.
- AC-FMT-04: Pre-Send Check excludes the exact standard greeting and closing at
  the boundaries. The exact generated courtesy sentence (`Thank you for reaching
  out.`) and standard referral (`A staff member at the [known Office name] will
  help you with your request.`) are accepted as template text without policy
  citations, consistently in Live and Demo. These exemptions match whole sentences,
  never prefixes. Altered referrals, appended promises, unsupported body claims and
  altered signature text are still checked. Template exemptions never support an
  accompanying policy claim. A draft consisting only of the outer greeting and
  closing is invalid.
- AC-FMT-05: Preserve saved staff-edited final replies and active edits verbatim. In
  the console, edit a generated draft, visit another email or the policy catalog
  and reopen the original email. Inserting its restored draft preserves the
  staff's line breaks and does not add a second greeting or closing. [Draft session rules](04-m3-web-console-spec.md#4-acceptance-criteria)

## Verification

Python workflow and formatter tests cover all decisions, history, idempotence, and
Pre-Send Check. Frontend tests cover Demo, restored drafts, insertion, and bilingual
formatting. Run the full Python and frontend suites, web build, and extension build.

Exercise the console round trip in `web/src/components/console/DraftResume.test.tsx`
alongside the formatter, Copilot controller and Outlook adapter tests.
