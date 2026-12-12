# Why the Outlook integration uses a Chrome side panel

Staff can review a student email and prepare a reply without switching away from Outlook on the web. The pilot uses a Chrome extension with the `chrome.sidePanel` API. The `MailPageAdapter` interface separates Outlook page access from the rest of the application.

## Considered Options

- **Native Outlook add-in.** An add-in could use Microsoft 365 APIs and support centralized deployment. The pilot deferred this option because it would require additional work on tenant permissions, authentication, and message switching.
- **Standalone web app.** A web app supports batch triage, sender timelines and catalog editing. Staff handling one email at a time can use the Chrome side panel beside their existing Outlook inbox.

## Consequences

- The Outlook adapter reads the selected message and inserts draft text. Tests and offline demos use a separate adapter with a simulated inbox.
- Changes to Outlook’s page layout may break message detection or draft insertion. Keeping page access in the adapter limits the code that needs to change.
- A wider deployment could use an Office.js add-in and Microsoft Graph notifications to process incoming mail on the server.
