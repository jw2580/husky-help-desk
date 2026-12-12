# Husky Help Desk

Husky Help Desk helps UW office staff answer student email from official policy text. A question about transcript cost and pickup, for example, gets a draft with the registrar’s policy and its source. A request for an individual fee waiver goes to staff. A request for another student’s records gets a refusal.

![Husky Mail showing a transcript inquiry, its highlighted requests, and the assistant’s formatted reply](docs/demo/mail.png)

## Try the staff console

From the repository root, use Node.js 20 and npm to start the web app.

```sh
npm --prefix web ci
npm --prefix web run dev
```

[Open Demo mode](http://localhost:5173/?demo=1). The inbox uses synthetic emails and prepared analyses. You can follow this walkthrough without an API server, Ollama or an Outlook account.

1. Open **Mail → Official transcript fee and pickup**. Compare the summary with the two highlighted questions in the original email. If the assistant is hidden, choose **Draft with AI** beside the search box. On narrow screens, switch between **Email** and **AI Assistant**.
2. In **Draft**, expand **Official policy sources** and open the transcript policy. Use **Ask Policy** for a follow-up. To see the text used for policy lookup, open **Context → Hidden personal details → View redacted email**.
3. Return to **Draft** and check **To**. Change `$13` to `$99` and choose **Verify Draft**. In **Review results**, click the flagged sentence and choose **Keep**. The warning stays visible. Choose **Edit**, restore `$13` and verify again to see **Verified**. Each edit invalidates the previous check.
4. Choose **Send** to mark the email as replied. The console shows **Reply sent** and returns to Inbox. **Send is simulated in both Demo and Live.** It records a local timestamp and clears the draft without delivering email. Verification is optional. For real delivery, [use Outlook Web](#use-the-chrome-side-panel-with-outlook-web).
5. Open **Needs action** to inspect a staff handoff or **Security refused** to see a refusal. **Context** shows the sender timeline and prior reviews. Choose **Review** beside **Reply draft** or **Standard refusal** to record a review or override the routing.
6. In **Policies**, search by title or filter by office. Open a policy to read it alongside its source. Supported pages appear inline and Financial Aid’s key dates page has a dated snapshot. **Open website** takes you to the original.

**Reply manually** beside the sender focuses the same editor. You can visit another email or check a policy and return to your unfinished reply during the same mailbox session.

Mail is ordered by receipt time. In Demo, a blue dot marks an unread email. Opening it clears the dot and keeps its place in the list. Right-click a message or open its **…** menu to mark it unread again. In Demo, use **Filters → Unreplied** to find messages still awaiting a reply, including ones you’ve already read.

The sidebar **Demo** / **Live** control switches modes directly. Its gray or green dot shows the selected mode. Use the API health link below to check connectivity. Use `⌘K` or `Ctrl+K` to open the command palette for navigation and common actions.

The **…** menu beside the mailbox search opens actions for the whole inbox. Choose **Simulate incoming email** or **Import JSON batch** to add mail. The included ten-email file contains supported questions, requests needing staff judgment, and a private-data request. [Sample batch](data/testing.json)

In Live mode, newly analyzed messages get a short English summary for staff. Each highlighted passage uses the student's original wording, including for non-English mail. A status update can have a summary with no highlighted request. The Outlook side panel shows the same summary and request excerpts beside the message. Demo mode includes prepared summaries and highlights for its sample emails. Use Live mode to analyze your own text.

Open **… → History summary** beside the mailbox search to see counts by office, cited policy, day, month, year, language, decision or fact-check result. Live reads the CLI batch history in `data/history.json`. Demo shows a ten-email sample. This report contains category labels and counts. The web inbox keeps its own records.

Generated replies open with “Hi,” and close with “Best wishes,” followed by “Husky Help Desk” on its own line. Demo and Live preserve the paragraphs when you copy the draft or insert it into Outlook. **Verify Draft** checks the body and any edits to the signature. [Email formatting](specs/05-email-formatting.md)

## Run the local model

Live mode uses Python 3.11 or newer, FastAPI, and a local Ollama installation with `llama3.2`. Start the Ollama app or run `ollama serve` in a separate terminal. With the web server still running, start the API from the repository root.

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
ollama pull llama3.2
python -m uvicorn api.app:create_app --factory --reload
```

Open Live mode and choose **Simulate incoming email** from the mailbox **…** menu. Try a fresh synthetic question such as “¿Cuánto cuesta una copia de mi expediente académico oficial?” Open its analysis to inspect the language, redacted text, office, and policy-backed reply. Choose **EN + Spanish** to read a Spanish summary alongside the authoritative English text. If you edit the English reply, the panel hides the original summary and inserts or copies only your English draft. Live mode runs the Python pipeline for a new email and reuses a cached analysis for an unchanged one. The web console supplies the simulated mailbox in both modes. [Open Live mode](http://localhost:5173/?mode=live) · [API health](http://127.0.0.1:8000/api/health)

### Use the Chrome side panel with Outlook Web

Build the extension with `npm --prefix web run build:ext`. In Chrome, open `chrome://extensions`, enable **Developer mode**, select **Load unpacked**, and choose `web/dist-ext/`. Copy the extension ID shown there. Stop the API server started above and restart it with that ID in the allowed origin, replacing `YOUR_EXTENSION_ID` below.

```sh
CORS_ORIGINS='http://localhost:5173,http://127.0.0.1:5173,chrome-extension://YOUR_EXTENSION_ID' \
  python -m uvicorn api.app:create_app --factory --reload
```

The extension supports `outlook.cloud.microsoft`, `outlook.office.com`, `outlook.office365.com` and `outlook.live.com`. Reload any Outlook tabs that were open when you installed it.

To test delivery, use mailboxes you control and a synthetic question such as “How much does an official transcript cost?”

1. Open the test message in Outlook and click the extension. Check that the panel shows **Live**. If it shows **Demo**, click **Demo** once to switch.
2. Edit the reply and optionally run **Verify Draft**. Choose **Insert into Outlook**. The extension can open **Reply** for you. If insertion fails, check the panel’s clipboard message before pasting manually.
3. Check the reply and the actual recipient address in Outlook. The panel may show only a display name. Use Outlook’s own **Send** button, then check **Sent Items** and the recipient’s inbox to confirm delivery.

Keep only the intended message and reply box open during the pilot. Outlook’s page structure can change, and targeting one of several open composers remains pending under [AC-M2-13](specs/03-m2-outlook-copilot-spec.md#4-acceptance-criteria).

### Use the command line

From the activated Python environment, run `python main.py` to type a policy question. Enter `classify` for the same batch reports available in Mail. Choose `0` to return to the prompt and `quit` to exit. To process a batch, run the following command.

```sh
python main.py data/blind_testing.json
```

Each batch email appends one record to `data/history.json`, including repeat runs. Each input needs string fields named `time`, `email_id`, `subject`, and `body`. The assistant translates the question, redacts private details, selects the office and relevant policies, checks claims, and extracts staff details such as fees and deadlines. A refusal or referral can end the workflow early. [Run the ten-email check in an isolated directory](specs/00-baseline-system.md#ac-pipe-08--live-batch-regression)

## Data and operating limits

This is a single-operator local pilot. Keep both model providers on their default local Ollama settings when handling private text. The CLI history, API database, and staff history export contain the original messages and extracted identifiers. The API uses SQLite by default. Its pilot endpoints have no sign-in. The optional [Docker Compose setup](docker-compose.yml) binds the API and PostgreSQL to localhost. The image includes only `policies.json` from the data directory. Compose mounts `data/history.json` read-only for batch reports. Keep local credentials in an untracked `.env` file. [Storage decision](docs/adr/0001-private-data-in-history-not-private-records.md) · [Provider settings](docs/adr/0003-pluggable-llm-provider-with-local-privacy-firewall.md)

Live analysis, Ask Policy and Verify Draft use the official text loaded from `data/policies.json` at API startup. The **Policies** editor saves staff changes in the SQL catalog. The API can identify recurring gaps and run a proposed change against historical emails. To change the official evidence used for live replies, update the official file and restart the API. [Official policy file](data/policies.json) · [Policy API](specs/02-m1-core-api-spec.md) · [Analysis endpoints](specs/04-m3-web-console-spec.md#3-interfaces--seams)

## Verify the project

```sh
python -m unittest discover -v
npm --prefix web run test
npm --prefix web run build
npm --prefix web run build:ext
```

These checks run offline after dependencies are installed. Use the live ten-email check above to assess real model outputs. The specification index lists coverage and outstanding checks for the API, Outlook side panel, and web console. [Specifications](specs/README.md)
