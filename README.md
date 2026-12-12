# Husky Help Desk

Husky Help Desk helps UW office staff answer student email from official policy text. A question about transcript cost and pickup, for example, gets a draft with the registrar’s policy and its source. A request for an individual fee waiver goes to staff. A request for another student’s records gets a refusal.

[Demo setup](#try-the-staff-console) · [Illustrated walkthrough](#check-a-transcript-reply) · [Live setup](#run-the-local-model) · [Outlook](#use-the-chrome-side-panel-with-outlook-web) · [Command line](#use-the-command-line) · [Tests](#verify-the-project)

## Demo video (2:33)

https://github.com/user-attachments/assets/2b4ebdaa-e6d6-490b-a491-75bbdfd90a53

## Try the staff console

On the submitted GitHub branch, choose **Code → Download ZIP** and extract it, or use your existing checkout. Start each terminal in the folder containing `main.py`, `requirements.txt` and `web/`. The commands below use macOS or Linux. For the command line alone, skip to [model setup](#run-the-local-model).

In **Terminal A**, use Node.js 20 and npm to start the web app. Leave it running.

```sh
npm --prefix web ci
npm --prefix web run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Wait for Vite to print `http://127.0.0.1:5173/`. If the port is busy, stop the old project server with Ctrl+C in its terminal and retry. Otherwise the link may open an older copy.

[Open Demo mode](http://127.0.0.1:5173/?demo=1) and check for **Mail**, **Policies** and the **Demo** indicator in the sidebar. Demo uses synthetic emails, prepared summaries and keyword rules. You can follow this walkthrough without an API server, Ollama or an Outlook account.

### Check a transcript reply

**1. Find both questions.** In **Mail**, search for `pickup` and open Maya Chen’s **Official transcript fee and pickup**. The summary and yellow highlights show what Maya wants to know. The Registrar draft answers both questions. Each copy costs `$13`, and paper copies cannot be picked up at a campus registration office.

[![Maya’s two highlighted questions, the Registrar draft and its official policy source. Select the image to return to the demo video.](docs/demo/mail.png)](#demo-video-233)

If the assistant is hidden, choose **Draft with AI** beside the search box. On narrow screens, switch between **Email** and **AI Assistant**.

**2. Check the source.** In **Draft**, expand **Official policy sources** and open **Official transcripts**. In **Ask Policy**, try “Can I pick up an official transcript on campus?” Follow the citation back to the same policy.

**3. Test a wrong fee.** Return to **Draft**, change `$13` to `$99` and choose **Verify Draft**. Click the flagged sentence in **Review results**. Choose **Keep** to see that the warning remains. Then choose **Edit**, restore `$13` and verify again.

| With the test error · `$99` | After correction · `$13` |
| --- | --- |
| ![The $99 sentence needs review. The panel offers Remove sentence and Keep.](docs/demo/transcript-review.png) | ![All sentences are supported. The $13 sentence cites Official transcripts.](docs/demo/transcript-verified.png) |

**4. Check the recipient and reply.** Confirm **To** and choose **Send**. The console shows **Reply sent** and returns to Inbox. **Send is simulated in both Demo and Live.** It records a local timestamp and clears the draft without delivering email. Verification is optional. Each edit invalidates the previous check. For real delivery, [use Outlook Web](#use-the-chrome-side-panel-with-outlook-web).

### Explore the inbox

Clear the search before switching queues. The Demo inbox includes the [ten sample emails](data/testing.json) and one extra cross-office example.

| To try | Where to look |
| --- | --- |
| Staff handoff and privacy | In **Cross-office**, open **Late drop below full-time as F-1 student**. The Registrar and ISS policies appear together. The waiver and approval need staff review. Open **Context → Hidden personal details → View redacted email** to see the name and phone number masked. |
| Refusals and review | In **Security refused**, open **Request for the previous student's email**. Choose **Review** beside **Standard refusal** or **Reply draft** to record a review or override the routing. **Context** shows prior reviews and the sender timeline. |
| Policy search | In **Policies**, search by title or filter by office. Supported pages appear inline. Financial Aid’s key dates page has a dated snapshot. **Open website** opens the original. |

**Reply manually** beside the sender focuses the same editor. You can visit another email or check a policy and return to your unfinished reply during the same mailbox session.

Mail is ordered by receipt time. In Demo, a blue dot marks an unread email. Opening it clears the dot and keeps its place in the list. Right-click a message or open its **…** menu to mark it unread again. In Demo, use **Filters → Unreplied** to find messages still awaiting a reply, including ones you’ve already read.

The sidebar **Demo** / **Live** control switches modes directly. Its gray or green dot shows the selected mode. Use the API health link below to check connectivity. Use `⌘K` or `Ctrl+K` to open the command palette for navigation and common actions.

The **…** menu beside the mailbox search opens actions for the whole inbox. Choose **Simulate incoming email** or **Import JSON batch** to add mail. Open **Needs action** to find requests waiting for staff.

In Live mode, newly analyzed messages get a short English summary for staff. Each highlighted passage uses the student's original wording, including for non-English mail. A status update can have a summary with no highlighted request. The Outlook side panel shows the same summary and request excerpts beside the message. Demo mode includes prepared summaries and highlights for its sample emails. Use Live mode to analyze your own text.

Open **… → History summary** beside the mailbox search to see counts by office, cited policy, day, month, year, language, decision or fact-check result. Live reads the CLI batch history in `data/history.json`. Demo shows a ten-email sample. This report contains category labels and counts. The web inbox keeps its own records.

Generated replies open with “Hi,” and close with “Best wishes,” followed by “Husky Help Desk” on its own line. Demo and Live preserve the paragraphs when you copy the draft or insert it into Outlook. **Verify Draft** checks the body and any edits to the signature. [Email formatting](specs/05-email-formatting.md)

## Run the local model

Both Live mode and the command line use Python 3.11 or newer and local Ollama. Start the Ollama app or run `ollama serve` in a separate terminal. In **Terminal B**, install the Python dependencies and download the model.

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
ollama pull llama3.2
ollama list
```

Check that `llama3.2` or `llama3.2:latest` appears. You can now [run the command line](#use-the-command-line) without either web server. In a new terminal, repeat `source .venv/bin/activate` before running Python commands.

### Start the Live inbox

Keep Terminal A running and start the API in Terminal B.

```sh
python -m uvicorn api.app:create_app --factory --reload
```

Check [API health](http://127.0.0.1:8000/api/health) for `"status":"ok"`. To test the model, [open Live mode](http://127.0.0.1:5173/?mode=live) and choose **Simulate incoming email** from the mailbox **…** menu. Try a fresh synthetic question such as “¿Cuánto cuesta una copia de mi expediente académico oficial?” Open its analysis to inspect the language, redacted text, office, and policy-backed reply. Choose **EN + Spanish** to read a Spanish summary alongside the authoritative English text. If you edit the English reply, the panel hides the original summary and inserts or copies only your English draft. Live mode runs the Python pipeline for a new email and reuses a cached analysis for an unchanged one. The web console supplies the simulated mailbox in both modes.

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

From the activated Python environment, run `python main.py`. Try “Where can I order an official transcript?” and look for Parchment. The CLI command `demo` runs ten examples through Ollama. Enter `classify` and choose `7` to count saved batch emails by decision. Choose `0` to return to the prompt and `quit` to exit.

To process a batch and see each reply as it finishes, run the following command.

```sh
python -u main.py data/blind_testing.json
```

The checkout includes ten sample records in `data/history.json`. Each run of this batch appends ten more, including repeats. The expected decisions for the ten **new** records are seven `answered`, two `human` and one `refused`. [Run the ten-email check in an isolated directory](specs/00-baseline-system.md#ac-pipe-08--live-batch-regression) to start with empty history.

Each input needs string fields named `time`, `email_id`, `subject`, and `body`. The assistant translates the question, redacts private details, selects the office and relevant policies, checks claims, and extracts staff details such as fees and deadlines. A refusal or referral can end the workflow early.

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

These checks run offline after dependencies are installed. With Ollama running, use `python -m unittest tests.live_reply_checks -v` to check Housing, Duo and a cross-office F-1 course drop without writing batch history. The course drop reply should include the published fee and ISS authorization requirement while leaving approval to staff. Use the [ten-email check](#use-the-command-line) to test the full pipeline. The [specification index](specs/README.md) lists coverage and outstanding checks for the API, Outlook side panel and web console.
