# Single draft editor and verified demo send

- AC-BUTTON-01: The web console edits replies only in the right assistant. Reply manually focuses that editor. Switching messages preserves unfinished drafts.
- AC-BUTTON-02: The footer shows Verify Draft above Send. In Demo and Live, simulated Send is disabled until the current nonempty draft returns supported; needs_review, pending verification, errors, and subsequent edits disable it.
- AC-BUTTON-03: Demo Send records the existing sandbox reply timestamp, clears saved drafts, returns to Inbox after a successful send, and does not show a send notification banner. It never sends email. Live uses a local simulated reply timestamp without a send API; the extension retains insert-only behavior.
- AC-BUTTON-04: Remove pull-from-composer and footer flag controls. Preserve staff review via a text Review action above the draft.
