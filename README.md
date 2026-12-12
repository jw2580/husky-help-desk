# Husky Help Desk

Husky Help Desk drafts replies to student emails using University of Washington (UW) policies. Staff can see what the student asked, check each sentence against its source, and decide how to handle exceptions.

For example, a student might ask how much a transcript costs and whether the fee can be waived. The draft can quote the published fee and leave the waiver decision to staff. If someone asks for another student’s records, the assistant prepares a refusal.

[Try the demo](#try-the-staff-console) · [Follow a sample email](#check-a-transcript-reply) · [Set up Ollama](#run-the-local-model) · [Outlook](#use-the-chrome-side-panel-with-outlook-web) · [Command line](#use-the-command-line) · [Tests](#verify-the-project)

## Demo video (2:33)

https://github.com/user-attachments/assets/2b4ebdaa-e6d6-490b-a491-75bbdfd90a53

## Try the staff console

The **Husky Mail** web app has two modes. **Demo** uses sample emails, prepared summaries, and keyword matching. **Live** uses [Ollama](#run-the-local-model) to analyze new messages locally by default. **Send** is simulated in both modes. To send a real reply, use [Outlook](#use-the-chrome-side-panel-with-outlook-web).

On GitHub, choose **Code → Download ZIP** and extract the archive, or clone the repository. Open a terminal in the folder containing `main.py`, `requirements.txt`, and `web/`. The commands below assume macOS or Linux. For the command line alone, skip to [model setup](#run-the-local-model).

For Demo, you only need Node.js 20 and npm. In **Terminal A**, run the following commands.

```sh
npm --prefix web ci
npm --prefix web run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Leave the server running. Once Vite prints `http://127.0.0.1:5173/`, [open Demo mode](http://127.0.0.1:5173/?demo=1). Look for **Husky Mail** and the **Demo** indicator in the sidebar. If another copy is using port 5173, stop it with Ctrl+C and rerun the second command.

### Check a transcript reply

**1. Find the student’s questions.** In **Mail**, search for `pickup` and open Maya Chen’s **Official transcript fee and pickup**. Compare the summary with the two highlighted questions about cost and campus pickup. The draft cites the Office of the University Registrar.

[![Maya’s two highlighted questions and the draft with its policy source. Select the image to return to the demo video.](docs/demo/mail.png)](#demo-video-233)

If the assistant is hidden, choose **Draft with AI** beside the search box. On narrow screens, switch between **Email** and **AI Assistant**.

**2. Check the source.** In **Draft**, expand **Official policy sources** and open **Official transcripts**. In **Ask Policy**, try “Can I pick up an official transcript on campus?” The cited policy states that students can’t pick up paper copies at a campus registration office.

**3. See how verification catches an incorrect fee.** In **Draft**, change `$13` to `$99` and choose **Verify Draft**. Select the flagged sentence in **Review results**. Choosing **Keep** leaves the warning in place. Choose **Edit**, restore `$13`, and verify again. Click the corrected sentence to see its source.

| Incorrect fee · `$99` | Verified fee · `$13` |
| --- | --- |
| ![The $99 sentence needs review. The panel offers Remove sentence and Keep.](docs/demo/transcript-review.png) | ![The $13 sentence cites Official transcripts. All sentences are supported.](docs/demo/transcript-verified.png) |

**4. Try a simulated reply.** Check the address in **To** and choose **Send**. The console records the time, clears the draft, and returns to the inbox with a **Reply sent** notice. Verification is optional, and each edit invalidates the previous check.

### Explore the inbox

Clear the search before switching queues. Demo includes the [ten sample emails](data/testing.json) and one additional message that involves two offices.

| Task | What to try |
| --- | --- |
| Review a request that involves two offices | In **Cross-office**, open **Late drop below full-time as F-1 student**. The draft cites policies from the Registrar and International Student Services (ISS). Staff decide whether to waive the fee or approve a reduced course load. |
| Inspect personal details | In the same email, open **Context → Hidden personal details → View redacted email**. Look for the placeholders that replace the student’s name and phone number. |
| Review a refusal | In **Security refused**, open **Request for the previous student's email**. Use **Review** beside **Standard refusal** or **Reply draft** to record your decision or change the assigned office. **Context** shows earlier messages from this sender and past reviews. |
| Find a policy | In **Policies**, search by title or filter by office. Some sources open inside the console. The Financial Aid key dates page has a dated snapshot. Choose **Open website** for the original. |
| Find unanswered mail | In Demo, **Filters → Unreplied** includes messages you’ve already read. A blue dot marks unread mail. Opening a message clears the dot and keeps the message in chronological order. Right-click or choose **…** on the message to mark it unread again. |
| Add mail | Choose **…** beside the search box, then **Simulate incoming email** or **Import JSON batch**. Open **Needs action** to find requests waiting for staff. |

**Reply manually** opens the same editor. You can check another message or policy and return to your draft during the same session. Use `⌘K` or `Ctrl+K` to open the command palette.

Open **… → History summary** beside the search box for counts by office, policy, date, language, decision, or verification result. Demo uses a ten-message sample. Live counts command-line batches in `data/history.json`. The web inbox has separate records.

## Run the local model

Live mode and the command line both use Python 3.11 or newer and Ollama. Start the Ollama app or run `ollama serve` in a separate terminal. Open **Terminal B** in the project folder, install the Python dependencies, and download the model.

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
ollama pull llama3.2
ollama list
```

Check that `llama3.2` or `llama3.2:latest` appears. You can now [use the command line](#use-the-command-line) without either web server. In a new terminal, repeat `source .venv/bin/activate` before running Python commands.

### Start the Live inbox

Leave the web app running in Terminal A. In Terminal B, start the API.

```sh
python -m uvicorn api.app:create_app --factory --reload
```

1. Check that [API health](http://127.0.0.1:8000/api/health) returns `"status":"ok"`. [Open Live mode](http://127.0.0.1:5173/?mode=live) or switch from **Demo** to **Live** in the sidebar. The green dot indicates Live mode.
2. Choose **… → Simulate incoming email** and enter a sample question such as “¿Cuánto cuesta una copia de mi expediente académico oficial?”
3. Open the message. The summary is in English. The highlights show the student’s original Spanish. A message that only gives an update may have a summary without any highlights.
4. Choose **EN + Spanish** to see a Spanish summary beside the English policy text. The English policy text takes precedence. Editing the English reply hides the previous translation, so copying or inserting the draft uses only your edited English text.

Live mode can reuse an earlier analysis of the same email. **Context → Re-analyze email** runs the analysis again. This resets the current review to pending and clears any overrides and the saved final reply. Earlier reviews remain in the review history.

### Use the Chrome side panel with Outlook Web

The Chrome side panel shows a summary and the student’s questions beside the original email in Outlook. It inserts a draft into Outlook. You decide when to send it.

1. Run `npm --prefix web run build:ext` in the project folder.
2. In Chrome, open `chrome://extensions`, enable **Developer mode**, select **Load unpacked**, and choose `web/dist-ext/`.
3. Copy the extension ID shown in Chrome. Stop the API in Terminal B with Ctrl+C. Replace `YOUR_EXTENSION_ID` below with your ID and restart the API.

```sh
CORS_ORIGINS='http://localhost:5173,http://127.0.0.1:5173,chrome-extension://YOUR_EXTENSION_ID' \
  python -m uvicorn api.app:create_app --factory --reload
```

The extension supports `outlook.cloud.microsoft`, `outlook.office.com`, `outlook.office365.com`, and `outlook.live.com`. Reload any Outlook tabs that were open during installation.

**Try it with mailboxes you control.** Try “How much does an official transcript cost?” Keep just one message and reply box open. [Selecting the correct draft when several are open](specs/03-m2-outlook-copilot-spec.md#4-acceptance-criteria) still needs testing.

1. Open the message in Outlook and click the extension. If the panel shows **Demo**, click it once to switch to **Live**.
2. Review the reply and optionally choose **Verify Draft**. Choose **Insert into Outlook**. The extension can open **Reply** for you. If insertion fails, check the panel’s clipboard message before pasting manually.
3. Confirm the full recipient address in Outlook. The panel may show only a display name. Outlook’s **Send** button delivers real email. To confirm delivery, check **Sent Items** and the recipient’s inbox.

Generated replies start with “Hi,” and end with “Best wishes,” followed by “Husky Help Desk” on its own line. Copying or inserting the draft preserves paragraph breaks. **Verify Draft** checks the message body and any edits to the signature. [Email formatting](specs/05-email-formatting.md)

### Use the command line

With the Python environment active, run `python main.py`. Ask “Where can I order an official transcript?” The reply should mention Parchment.

- Enter `demo` to run ten sample questions through Ollama.
- Enter `classify` and choose `7` to count saved batch emails by decision. Choose `0` to return to the prompt.
- Enter `quit` to exit.

To process a sample batch and print each reply as it finishes, run the command below.

```sh
python -u main.py data/blind_testing.json
```

Each run adds ten records to `data/history.json`, including repeat messages. The file starts with ten examples. For the ten **new** messages, expect seven `answered`, two `human`, and one `refused`. To keep your existing history unchanged, [run the sample batch in an isolated directory](specs/00-baseline-system.md#ac-pipe-08--live-batch-regression).

For your own batch, replace `data/blind_testing.json` with the path to a JSON file containing an array of emails. Each email needs four string fields named `time`, `email_id`, `subject`, and `body`. See the [sample file](data/testing.json).

## Data and operating limits

**Local use.** This project is designed for one staff member at a time. The API has no sign-in. Keep it on localhost and use sample messages when exploring the app. By default, Ollama handles both redaction and drafting locally. Keep these settings when working with private text. [Provider settings](docs/adr/0003-pluggable-llm-provider-with-local-privacy-firewall.md)

**Stored messages.** The assistant masks personal details before routing questions and drafting policy replies. The command-line history, API database, and staff history export still contain the original messages and extracted identifiers. The API uses SQLite by default. [How email history is stored](docs/adr/0001-private-data-in-history-not-private-records.md)

**Policy sources.** Live analysis, **Ask Policy**, and **Verify Draft** use the [policy file](data/policies.json) loaded at API startup. In Live mode, the **Policies** editor saves changes to the API database without changing that file. Staff can use the [analysis endpoints](specs/04-m3-web-console-spec.md#3-interfaces--seams) to identify recurring questions and try proposed changes against past emails. To use new policy text for Live replies, update the file and restart the API. [Policy API](specs/02-m1-core-api-spec.md)

**Optional Docker setup.** [Docker Compose](docker-compose.yml) binds the API and PostgreSQL to localhost. The image includes only `policies.json` from the data directory. Compose mounts `data/history.json` read-only for batch reports. Keep local credentials in an untracked `.env` file.

## Verify the project

Install the [web dependencies](#try-the-staff-console) and [Python dependencies](#run-the-local-model) first. Run these checks from the project folder with the Python environment active. They work offline after installation.

```sh
python -m unittest discover -v
npm --prefix web run test
npm --prefix web run build
npm --prefix web run build:ext
```

With Ollama running, use `python -m unittest tests.live_reply_checks -v` to test housing prepayments, Duo sign-in, and an F-1 student’s course drop. These checks leave batch history unchanged. In the course drop example, the draft should explain the fee and ISS authorization requirement while leaving the approval decision to staff.

See the [Live test guide](docs/feature-testing/README.md) for additional cases and the [technical specifications](specs/README.md) for known limitations.
