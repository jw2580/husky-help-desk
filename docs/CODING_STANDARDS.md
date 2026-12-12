# Coding Standards

Conventions for code and reviews in this repository (used alongside the Fowler smell baseline during code review).

## Module & Seam Design

- **Isolate I/O at the outer seam**: Domain and LLM modules (`llm/*.py`), `main.analyze_question()`, and `main.handle_question()` are free of disk writes. Persistence lives strictly at `main.run()` (`data/history.json`) and `api/repository.py` (SQLAlchemy storage seam).
- **Keep modules deep & respect privacy**: Expose small, clear public entry points (`to_english`, `redact`, `classify`, `request_decision`, `draft_policy_answer`, `check_answer`, `extract`, `is_private_request`, `retrieve_policies`, `tokenize`, `generate_json`, and `llm.copilot.*`). Never import private `_`-prefixed helpers across modules.
- **Protected files**: Never edit `score.py` or `llm/utils.py`.

## LLM Calls & Error Handling

- Route internal structured tasks through `llm.provider.generate_json(..., stage=..., temperature=0)`, which uses local `ollama.generate` by default. For direct user interaction, use `llm.provider.chat_json(messages, schema=...)` with local `ollama.chat`. Pass the redacted question and fully verified policy passages through `grounded_chat_answer` before displaying the reply. [ADR-0003](adr/0003-pluggable-llm-provider-with-local-privacy-firewall.md)
- Validate stages against `VALID_STAGES` in `llm/provider.py` so pre-redaction stages (`language`, `privacy`) never accidentally route to `LLM_PROVIDER`.
- Keep `generate_json()` **outside** JSON-parse retry `except` blocks so deterministic provider configuration errors (`ValueError`) and HTTP/transport failures (`ConnectionError`, `httpx.TransportError`) fail fast instead of retrying 3×.
- Raise `ValueError` when a module cannot obtain valid parsed output after 3 retries; catch `(ValueError, ConnectionError, ollama.ResponseError, TransportError)` at `main.analyze_question()` / `api/` to degrade safely to `"human"` (or `"refused"` if a private-data request was already detected), preserving known partial metadata.

## Testing Standards

- **Test at agreed seams**: Unit tests in `tests/test_*.py` verify module entry points, `main.handle_question` / `main.run`, and FastAPI `TestClient` routes without coupling to prompt wording or internal helpers unless validating deterministic parsing rules.
- **Offline determinism.** Patch `ollama.generate` for internal tasks, `ollama.chat` for interactive replies, or `httpx.post` for the OpenAI-compatible adapter. Verify the chat messages and the returned evidence at the Copilot seam. Workflow and API tests may patch module entry points.
- **Filesystem & CWD safety**: Any test exercising `run()`, `utils.save_data`, or SQLite must use `tempfile.TemporaryDirectory`; never mutate real files under `data/`, and resolve repo paths from `__file__` rather than `cwd`.
- **Independent truth**: Expected test assertions must trace to `specs/` or `data/policies.json` literals, never recomputed using production logic.

## Python Style

- Target Python 3.11+ standard library plus the approved dependencies in `requirements.txt` (`ollama`, `httpx`, `fastapi`, `sqlalchemy`, `uvicorn`).
- Use canonical vocabulary from [GLOSSARY.md](GLOSSARY.md) across specs, production code, and tests (avoid `_Avoid_` aliases such as `PII` or `query` for domain concepts).
- Keep `llm/*.py` runnable both as modules (`from llm.x import ...`) and standalone scripts (`python3 llm/x.py`).
- Preserve existing module-level docstrings documenting the function contract.

## Frontend & Chrome Extension Standards (`web/`)

- **Isolate DOM, HTTP & browser storage at adapter/util seams**: Access Outlook Web DOM only inside `src/adapters/mail/outlook.ts`, network requests only inside `src/adapters/api/`, and `localStorage`/clipboard through `src/lib/utils.ts` (wrapped in `try/catch`).
- **Safe rendering & DOM writes**: Never assign email or model content via `innerHTML` or trigger Outlook's Send button; insert replies strictly as text nodes + `<br>`. Validate rendered external policy links with `safeExternalUrl()` (`http:` / `https:` only).
- **Async race & MV3 safety**: Pass `AbortSignal` and guard state updates against stale email keys / record IDs (`useCopilot.ts`). Keep React state updaters pure (never call another `setState` inside an updater). Wait for async `chrome.storage.local.get` hydration before writing defaults back. Attach `.catch(() => {})` to `chrome.runtime.sendMessage` calls and verify `sender.tab.active` / window ID inside `ChromeBridgeAdapter`.
- **Frontend tests**: Test adapter seams (`http.test.ts`, `outlook.test.ts`), controller hook (`useCopilot.test.ts`), and `CopilotPanel` (`CopilotPanel.test.tsx`) offline with Vitest + React Testing Library.
