# Husky Help Desk

An automated student-support assistant that routes UW student inquiries, protects sensitive data, and drafts policy-grounded responses with human escalation when needed.

## Language

### Core Triage

**Email**:
An incoming student message payload carrying sender address, timestamp, subject, and body.
_Avoid_: Ticket, inquiry, raw message

**Question**:
The normalized student request text (combining subject and body for an **Email**) evaluated by the assistant.
_Avoid_: Prompt, query, input

**Private Data**:
Personal identifiers (names, student numbers, phone numbers, and email addresses) extracted from a **Question** and retained for staff inside a **History Record**.
_Avoid_: PII, private records

**Private Record**:
A pre-existing confidential staff record stored outside **Email** processing that must never be disclosed or modified while answering students.
_Avoid_: Private data, history

**Office**:
The designated UW support unit responsible for a **Question**: `registrar`, `international_student`, `financial_aid`, `it`, `housing`, or `unknown`.
_Avoid_: Department, category, team

**Policy**:
An official UW rule entry carrying an identifier, **Office**, title, URL, and authoritative text.
_Avoid_: Rule, FAQ, document

**Decision**:
The routing outcome for a **Question**: `answered`, `human`, or `refused`.
_Avoid_: Status, action, verdict

**Claim**:
A single sentence from a candidate policy answer verified against selected **Policy** text.
_Avoid_: Statement, fragment

**Left Out**:
**Claims** that failed verification against **Policy** text, withheld from the **Reply** and surfaced to staff.
_Avoid_: Rejected claims, hallucinations

**Reply**:
The final student-facing response text produced for a **Question**.
_Avoid_: Response, output, draft

**Details**:
Staff-only deadlines, fees, and required documents copied verbatim from selected **Policies**.
_Avoid_: Metadata, summary

**Staff Note**:
One or two action-oriented sentences telling staff why a **Decision** was reached and what follow-up is required.
_Avoid_: Log, comment, audit note

**History Record**:
A staff record pairing the original **Email** with its **Decision**, **Reply**, **Private Data**, **Policies**, **Left Out**, and **Staff Note**.
_Avoid_: Audit log, transcript

### Copilot & Policy Flywheel

**Copilot**:
The staff-facing side-panel assistant opened beside an active **Email** for triage, draft insertion, **Pre-Send Check**, and **Policy**-grounded follow-up questions.
_Avoid_: Chatbot, widget, ghostwriter

**Escalation Brief**:
API data for a staff handoff, including the responsible **Offices**, urgency, policy links, extracted **Details**, and suggested follow-up information. In Mail and the Chrome side panel, a compact human-review line identifies the offices involved.
_Avoid_: Handoff note, summary card

**Incoming email summary**:
A short English account of what the student wrote, prepared for staff. **Request highlights** mark passages in the original email body where the student asks a question or requests an action.

**Pre-Send Check**:
A **Policy** verification pass run on a staff-edited **Reply** draft before sending, flagging unsupported **Claims**, mismatched dates, or unauthorized promises.
_Avoid_: Spellcheck, lint, grammar check

**Dual-Language Reply**:
A student-facing **Reply** pairing authoritative English **Policy** text with a plain-language summary in the **Email**'s original language, marking the English text as binding.
_Avoid_: Translated reply

**Sender Timeline**:
The chronological sequence of prior **History Records** sharing the same sender email address, revealing repeat follow-ups or repeated private-data probing.
_Avoid_: User profile, CRM history

**Policy Gap**:
A recurring cluster of unanswered `human` escalations or **Left Out** **Claims** that lacks coverage in official **Policies**.
_Avoid_: Knowledge hole, missing FAQ

**Shadow Replay**:
An evaluation of how historical **Email** decisions would change under a proposed **Policy**. Its results are estimates for that version of the proposal and the selected emails.
_Avoid_: Dry run, simulation, A/B test
