# Ship v1 Copilot as a Chrome Side Panel extension behind a MailPageAdapter seam

We will ship the v1 Outlook Copilot as a Chrome Manifest V3 Side Panel extension (`chrome.sidePanel`) paired with a thin `MailPageAdapter` DOM interface, rather than building a native Microsoft 365 Outlook Web Add-in (`Office.js`). UW staff standardize on Outlook / Exchange Online shared mailboxes, where testing and deploying a custom `Office.js` add-in requires tenant admin consent and OAuth On-Behalf-Of Graph flows that block rapid piloting; a Chrome Side Panel lets staff stay inside Outlook Web with zero migration friction and stays persistent across rapid email switching.

## Considered Options

- **Native Outlook Web Add-in (`Office.js` + Graph API)**: Official API without DOM fragility and supports central M365 Admin rollout across Web/Desktop, but blocked for rapid 0→1 prototyping by institutional tenant sideloading policies, Graph OBO token complexity, and task-pane reloads on item switch. Deferred to a future enterprise integration behind the same backend API and adapter contract.
- **Standalone Web App only**: Cleanest engineering and zero DOM scraping, but forces university staff to abandon Outlook for yet another inbox. Instead, we keep a lightweight shared Web Console strictly for batch triage, Sender Timelines, and Policy Gap Shadow Replay where a 400px side panel is too narrow.

## Consequences

- Outlook Web DOM reads/writes are strictly isolated inside a single replaceable `MailPageAdapter` module (with a local mock inbox adapter for deterministic tests and offline demos).
- When Microsoft changes Outlook Web markup, only that adapter changes—UI components and backend API remain untouched.
- Enterprise rollout beyond pilot requires replacing the DOM adapter with an `Office.js` manifest and Microsoft Graph webhooks for server-side pre-triage.
