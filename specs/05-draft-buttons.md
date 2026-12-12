# Single draft editor and simulated send

- AC-BUTTON-01: The web console edits replies only in the right assistant. Reply manually focuses that editor. Switching messages preserves unfinished drafts.
- AC-BUTTON-02: The footer shows Verify Draft above Send. Verification is optional in Demo and Live. Disable Send for an empty draft, a check in progress or an email already marked as replied.
- AC-BUTTON-03: Send records a local reply timestamp, clears the saved draft, returns to Inbox and shows Reply sent. Only Demo can retain the timestamp across reloads. Live keeps it for the current mailbox session. The console never delivers mail. The extension inserts drafts for staff to send in Outlook. [Mailbox state](04-m3-web-console-spec.md#4-acceptance-criteria)
- AC-BUTTON-04: Remove pull-from-composer and footer flag controls. Preserve staff review via a text Review action above the draft.
