# Husky Help Desk

Husky Help Desk helps UW office staff answer student email from official policy text. A question about transcript cost and pickup, for example, gets a draft with the registrar’s policy and its source. A request for an individual fee waiver goes to staff. A request for another student’s records gets a refusal.

![Husky Mail showing a transcript inquiry, its summary, the student's highlighted questions, and the policy source for the draft reply](docs/demo/mail.png)

## Try the staff console

From the repository root, use Node.js 20 and npm to start the web app.

```sh
npm --prefix web ci
npm --prefix web run dev
```

Open the Demo URL below. The inbox contains synthetic emails and prepared analyses. You can try this walkthrough without an API server, Ollama, or an Outlook account. [Open Demo mode](http://localhost:5173/?demo=1)

1. In **Mail**, select **Official transcript fee and pickup**. Read the incoming email summary above the message. The highlighted question shows where the student asks about both price and pickup. Open **Official policy sources** to check the evidence for the draft. To inspect the masked email used for policy lookup, choose **View redacted email** under **Assistant → Context → Hidden personal details**.
2. Open **Ask Policy** for a follow-up about the selected email. In the draft, try changing the fee to an unsupported amount, then select **Verify Draft**. Review the flagged sentence and correct it. Choose **Insert into Outlook** to open the simulated reply with that draft, or **Reply** to write from scratch. Staff control sending.
3. Open a **Needs Action** email. The review line names the offices responsible for handling it. Use **Context** to see the sender timeline and prior review decisions, or record an override if the routing needs to change.
4. In **Policies**, find a policy by office or title, read its wording and open the official source. Staff can create and edit entries in the local catalog.

Use the inbox’s **More actions** menu to simulate an incoming email or import a JSON batch. The included ten-email file contains supported questions, requests needing staff judgment, and a private-data request. [Sample batch](data/testing.json)

In Live mode, newly analyzed messages get a short English summary for staff. Each highlighted passage uses the student's original wording, including for non-English mail. A status update can have a summary with no highlighted request. The Outlook side panel shows the same summary and request excerpts beside the message. Demo mode includes prepared summaries and highlights for its sample emails. Use Live mode to analyze your own text.

Open **More actions → History summary** to see how many processed emails fall into each office, cited policy, date, language, decision or fact-check category. Live reads the CLI batch history in `data/history.json`; emails processed in the web inbox are stored separately. Demo shows a ten-email sample. Only category labels and counts are returned.

Generated email drafts use a standard “Hi,” greeting and “Best wishes,” closing,
followed by “Husky Help Desk.” The same plain-text format is used in Demo and Live
mode and preserved when inserted into Outlook. Verify Draft checks the body, not
these fixed template lines. Staff can edit the draft and signature before sending.

## Run the local model

Live mode uses Python 3.11 or newer, FastAPI, and a local Ollama installation with `llama3.2`. Start the Ollama app or run `ollama serve` in a separate terminal. With the web server still running, start the API from the repository root.

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
ollama pull llama3.2
python -m uvicorn api.app:create_app --factory --reload
```

Open Live mode and use **More actions → Simulate incoming email**. Try a fresh synthetic question such as “¿Cuánto cuesta una copia de mi expediente académico oficial?” Open its analysis to inspect the language, redacted text, office, and policy-backed reply. Choose **EN + Spanish** to read a Spanish summary alongside the authoritative English text. Live mode runs the Python pipeline for a new email and reuses a cached analysis for an unchanged one. The web console supplies the simulated mailbox in both modes. [Open Live mode](http://localhost:5173/?mode=live) · [API health](http://127.0.0.1:8000/api/health)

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
