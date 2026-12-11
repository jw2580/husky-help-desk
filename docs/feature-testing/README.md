# Phase 3 — Live email feature testing

The original package is described below. The latest summary-specific checks and integrated teammate tests are listed under [Current integration](#current-integration).

Target working branch: `feature/email-summary`. This package adds only test fixtures, an opt-in runner, and documentation; it does not change product logic or the Phase 1 scorer.

## Files

- `data/my_cases/email_feature_tests.json`: 10 synthetic emails, expected intake/routing/reply properties, and 18 edited-draft verification variants.
- `tests/live_email_feature_checks.py`: calls the real FastAPI analyze and verify endpoints in-process using TestClient and local Ollama llama3.2, with a fresh temporary SQLite database. No existing inbox/history is modified; no mail is sent.
- `docs/feature-testing/email_feature_test_report.md`: original manual testing report, including screenshot evidence index. Manual observations remain unchanged.

## Run from repository root

Install the existing project requirements in the activated virtual environment and ensure the local Ollama service is running with llama3.2 available.

```sh
source .venv/bin/activate
python -m pip install -r requirements.txt
ollama list
python tests/live_email_feature_checks.py --validate-fixtures
python tests/live_email_feature_checks.py --case TC01
python tests/live_email_feature_checks.py --output /tmp/hhd-phase3-results.json
```

The runner does not require Vite or a separately running FastAPI server. It forces the two model providers to Ollama and uses llama3.2. Run only with synthetic data and the intended local Ollama service. The optional output file must not exist yet; select a new name for each run. Exit codes: 0 all automated assertions passed, 1 one or more failed/errored, 2 preflight failure.

PASS/FAIL checks are expectations, not frozen observations. Original-draft proof is recorded as OBSERVED (or ERROR on request failure); manual inspection remains necessary for semantic summary accuracy, visual highlights, translations and template wording. Reply content assertions use simple case-insensitive substring checks and may flag valid paraphrases. TC10 proof is N/A by design. The runner mirrors UI verification by using retrieved policy IDs when available, otherwise all official policies. It does not assert UI rendering or actual send behavior. Reported model checks may vary across runs and should not overwrite the original manual results.

Validation performed when preparing this package: Python syntax compilation and offline fixture/assertion smoke check (10 cases, 18 variants). Live Ollama execution has not been performed in the packaging environment because Ollama and the full Python dependencies are unavailable there.

## Recorded live run

The tester subsequently ran all ten cases on the local feature/email-summary branch on December 11, 2026: 6/10 cases met all assertions. The report includes the separate automated-results section, and hhd-phase3-results.json preserves the original machine-readable output. The preparation-environment limitations above still apply to the packaging environment.

## Current integration

The `ui/v2` history includes the original commits `299925e` (Stan's history tests), `7310da7` (Ivie's Ask Policy changes), and `de0870a` (Ivie's Details fixes), followed by compatibility and summary-testing updates.

- `tests/test_classify_history.py` retains all 16 history scenarios, adapted to the current shared CLI/API contract. It uses `data/my_cases/history_test.json` in temporary storage, counts all distinct policy citations, and treats legacy verification status as Unknown.
- Ask Policy includes the explicit policy-limit response and its HTTP tests, including early staff referral and isolated local-provider settings. Details retains both decimal-amount and shared-deadline regression tests.
- `tests/test_intake.py`, `tests/test_intake_evaluation.py`, and the API tests cover summary validation, privacy, source highlights, malformed-output recovery and known evaluator false positives.
- `data/my_cases/intake_summary_tests.json` and `tests/live_intake_checks.py` provide 12 synthetic summary cases, including multiple requests, conditional questions, Spanish/Chinese mail, subject-only requests, unverified authority/approval/eligibility, quoted mail and negation. Fixes preserve source questions, attribute unverified claims and exclude quoted context from the summary inputs.

The [final local Ollama evidence](intake-summary-live-validated.json) records two rounds with **24/24 checks passed**, plus the source/fixture/runner hashes. Outputs were also inspected against the inputs. This is a bounded check of these examples, not a general accuracy estimate or a full browser/triage evaluation. The evidence was captured in the working tree based on `8e1edfc`; the hashes identify the exact tested code independently of subsequent merge commits. Intermediate debugging results are omitted from the repository.

```sh
python3 -m unittest tests.test_intake tests.test_intake_evaluation tests.test_classify_history -v
OLLAMA_HOST=http://127.0.0.1:11434 python3 tests/live_intake_checks.py --repeat 2 --output /tmp/hhd-intake-new-run.json
```

Use a new result filename for every run. Existing cached emails need **Re-analyze email** to use the updated summary prompt. Policy verification's historical failures still need a separate Live retest. Search still covers only the first 100 loaded emails; its `it.fails` case documents that limit. Ask Policy's HTTP tests mock model calls and do not replace a real-model conversation evaluation.
