# Husky Help Desk

Husky Help Desk helps UW office staff answer student email from official policy text. A question about transcript cost and pickup, for example, gets a draft with the registrar’s policy and its source. A request for an individual fee waiver goes to staff. A request for another student’s records gets a refusal.

![Husky Mail showing a transcript inquiry, its highlighted requests, and the assistant’s formatted reply](docs/demo/mail.png)

## Try the staff console

From the repository root, use Node.js 20 and npm to start the web app.

```sh
npm --prefix web ci
npm --prefix web run dev
```

Open the Demo URL below. The inbox contains synthetic emails and prepared analyses. You can try this walkthrough without an API server, Ollama, or an Outlook account. [Open Demo mode](http://localhost:5173/?demo=1)

1. In **Mail**, open **Official transcript fee and pickup**. The summary sits above the original email, where the student's questions about cost and pickup are highlighted. If the assistant is hidden, choose **Draft with AI** beside the mailbox search to open **AI Assistant → Draft**. The button disappears while the assistant is visible. On narrow screens, switch between **Email** and **AI Assistant**. In **Draft**, expand **Official policy sources** to see the evidence. **Context → Hidden personal details → View redacted email** shows what the assistant used for policy lookup.
2. Use **Ask Policy** for a follow-up. Back in **Draft**, change the fee to an unsupported amount, select **Verify Draft**, then correct the flagged sentence. **Insert into Outlook** opens the draft in the reply composer. You can leave to check a policy and return to the same message to resume editing in the same tab. **Send (demo)** records a simulated reply.
3. Choose **Needs action** to see emails that require staff judgment. Open a message to see the responsible office and any handoff. **Context** shows the sender timeline and prior reviews. Use the flag beside **Verify Draft** to record a review or override the routing. The **← Inbox** button returns to the list.
4. In **Policies**, search by title or filter by office, then open a policy to read its wording. Below it, supported official pages open inline. Financial Aid’s key dates page has a dated snapshot. **Open website** takes you to the original. Staff can also create and edit catalog entries.

Choose **Reply manually** beside the sender information to write your own reply. Manual replies and edited AI drafts are kept separately for each email during the current session.

Mail is ordered by receipt time. In Demo, a blue dot marks an unread email. Opening it clears the dot and keeps its place in the list. Right-click a message or open its **…** menu to mark it unread again. Use **Filters → Unreplied** to find messages still awaiting a reply, including ones you’ve already read.

The sidebar **Demo** / **Live** control switches modes directly. Its gray or green dot indicates the selected mode, not API availability. Use `⌘K` or `Ctrl+K` to open the command palette for navigation and common actions.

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

Open Live mode and choose **Simulate incoming email** from the mailbox **…** menu. Try a fresh synthetic question such as “¿Cuánto cuesta una copia de mi expediente académico oficial?” Open its analysis to inspect the language, redacted text, office, and policy-backed reply. Choose **EN + Spanish** to read a Spanish summary alongside the authoritative English text. Live mode runs the Python pipeline for a new email and reuses a cached analysis for an unchanged one. The web console supplies the simulated mailbox in both modes. [Open Live mode](http://localhost:5173/?mode=live) · [API health](http://127.0.0.1:8000/api/health)

### Use the Chrome side panel with Outlook Web

Build the extension with `npm --prefix web run build:ext`. In Chrome, open `chrome://extensions`, enable **Developer mode**, select **Load unpacked**, and choose `web/dist-ext/`. Copy the extension ID shown there. Stop the API server started above and restart it with that ID in the allowed origin, replacing `YOUR_EXTENSION_ID` below.

```sh
CORS_ORIGINS='http://localhost:5173,http://127.0.0.1:5173,chrome-extension://YOUR_EXTENSION_ID' \
  python -m uvicorn api.app:create_app --factory --reload
```

Open a message on `outlook.office.com` or `outlook.live.com`, click the extension, and choose **Live**. Open the intended reply composer and check where the draft was inserted before sending. The adapter depends on Outlook Web’s page structure. [Outlook adapter and verification cases](specs/03-m2-outlook-copilot-spec.md)

### Use the command line

From the activated Python environment, run `python main.py` to type a policy question. Enter `classify` for the same batch reports available in Mail. Choose `0` to return to the prompt and `quit` to exit. To process a batch, run the following command.

```sh
python main.py data/blind_testing.json
```

Each batch email appends one record to `data/history.json`, including repeat runs. Each input needs string fields named `time`, `email_id`, `subject`, and `body`. The assistant translates the question, redacts private details, selects the office and relevant policies, checks claims, and extracts staff details such as fees and deadlines. A refusal or referral can end the workflow early. [Run the ten-email check in an isolated directory](specs/00-baseline-system.md#ac-pipe-08--live-batch-regression)

## Data and operating limits

This is a single-operator local pilot. Keep both model providers on their default local Ollama settings when handling private text. The CLI history, API database, and staff history export contain the original messages and extracted identifiers. The API uses SQLite by default. Its pilot endpoints have no sign-in. [Storage decision](docs/adr/0001-private-data-in-history-not-private-records.md) · [Provider settings](docs/adr/0003-pluggable-llm-provider-with-local-privacy-firewall.md)

Live analysis, Ask Policy and Verify Draft use the official text loaded from `data/policies.json` at API startup. The **Policies** editor saves staff changes in the SQL catalog. The API can identify recurring gaps and run a proposed change against historical emails. To change the official evidence used for live replies, update the official file and restart the API. [Official policy file](data/policies.json) · [Policy API](specs/02-m1-core-api-spec.md) · [Analysis endpoints](specs/04-m3-web-console-spec.md#3-interfaces--seams)

## Verify the project

```sh
python -m unittest discover -v
npm --prefix web run test
npm --prefix web run build
npm --prefix web run build:ext
```

These checks run offline after dependencies are installed. Use the live ten-email check above to assess real model outputs. The specification index lists coverage and outstanding checks for the API, Outlook side panel, and web console. [Specifications](specs/README.md)
