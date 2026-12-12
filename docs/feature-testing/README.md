# Test email analysis and draft verification with local Ollama

Run these checks against a temporary inbox. See [Current integration](#current-integration) for the separate summary tests and their results.

## Files

- `data/my_cases/email_feature_tests.json`: 10 synthetic emails, expected intake/routing/reply properties, and 18 edited-draft verification variants.
- `tests/live_email_feature_checks.py`: calls the real FastAPI analyze and verify endpoints in-process using TestClient and local Ollama llama3.2, with a fresh temporary SQLite database. No existing inbox/history is modified; no mail is sent.
- [Archived test report and screenshot index](email_feature_test_report.md)

## Run from repository root

Install the existing project requirements in the activated virtual environment and ensure the local Ollama service is running with llama3.2 available.

```sh
source .venv/bin/activate
python -m pip install -r requirements.txt
ollama list
python tests/live_email_feature_checks.py --validate-fixtures
python tests/live_email_feature_checks.py --case TC01
python tests/live_email_feature_checks.py --output /tmp/hhd-live-results.json
```

You can run the checks without Vite or a separate API server. The runner uses local Ollama with `llama3.2` for both model providers. Use synthetic messages and a new output filename for each run. Exit code `0` means all automated assertions passed, `1` means a check failed or returned an error, and `2` means the environment check failed.

The runner compares replies with expected phrases and checks edited drafts against the retrieved policies. If none were retrieved, it checks all official policies. A valid paraphrase can fail a phrase check. Verification of the original draft is recorded as `OBSERVED` or, if the request fails, `ERROR`. TC10 tests a standard refusal, so draft verification is marked `N/A`.

Review summaries, highlights, translations, and wording by hand. These tests do not exercise the browser or send mail. Keep the original results when repeating a run, since model output can vary.

## Recorded live runs

On December 11, 2026, the original run passed 6 of 10 cases. The [report](email_feature_test_report.md) and [original results](hhd-phase3-results.json) preserve those observations. The next run passed 7 of 10. TC01 completed without an HTTP error and TC03 returned request highlights.

After the three fixes below, the local `llama3.2` run passed **10 of 10 cases** using the original fixtures and assertions, including all 18 edited-draft variants. The runner records checks of the initial drafts separately as observations. TC09 still routed the expedited transcript request to staff and flagged the fallback apology for review.

| Case | Previous failure | Verified behavior |
|---|---|---|
| TC03 · Winter housing cancellation | Missing schedule, instructions and citation. Both correct fee examples were flagged. | The reply quotes the complete cancellation schedule and StarRez instructions, then refers the individual decision to staff. For this assigned-room example, the November 20 check accepts $500, rejects $350 and accepts the quoted date range. |
| TC05 · Reduced course load | The approval request reached staff without the policy link. | The staff handoff cites the reduced course load policy. The reply leaves the decision with International Student Services. |
| TC08 · Tuition and housing | The model repeated one passage and the draft lost both requested facts. | The draft includes both verified passages once, with the January 22 tuition deadline and $500 housing prepayment. |

All ten command-line sample emails passed in an isolated directory. Seven replies included the expected policy text, two referred the student to staff and one refused a private-data request. The synthetic private record stayed unchanged. [Batch procedure](../../specs/00-baseline-system.md#ac-pipe-08--live-batch-regression)

## Current integration

- `tests/test_classify_history.py` retains all 16 history scenarios, adapted to the current shared CLI/API contract. It uses `data/my_cases/history_test.json` in temporary storage, counts all distinct policy citations, and treats legacy verification status as Unknown.
- Ask Policy includes the explicit policy-limit response and its HTTP tests, including early staff referral and isolated local-provider settings. Details retains both decimal-amount and shared-deadline regression tests.
- `tests/test_intake.py`, `tests/test_intake_evaluation.py`, and the API tests cover summary validation, privacy, source highlights, malformed-output recovery and known evaluator false positives.
- `data/my_cases/intake_summary_tests.json` and `tests/live_intake_checks.py` provide 14 synthetic summary cases covering multiple requests, conditional enrollment changes, courtesy lines, Spanish/Chinese mail, subject-only requests, unverified authority/approval/eligibility, quoted mail and negation. Fixes preserve source questions, attribute unverified claims and exclude quoted context from the summary inputs.

The [archived local Ollama results](intake-summary-live-validated.json) cover two rounds of the original 12 cases with **24/24 checks passed**, plus the source/fixture/runner hashes. Outputs were also inspected against the inputs. This is a bounded check of these examples, not a general accuracy estimate or a full browser/triage evaluation. The evidence was captured in the working tree based on `8e1edfc`; the hashes identify the exact tested code independently of subsequent merge commits. Intermediate debugging results are omitted from the repository.

```sh
python3 -m unittest tests.test_intake tests.test_intake_evaluation tests.test_classify_history -v
OLLAMA_HOST=http://127.0.0.1:11434 python3 tests/live_intake_checks.py --repeat 2 --output /tmp/hhd-intake-new-run.json
```

Use a new result filename for every run. Existing cached emails need **Re-analyze email** to run the updated analysis. Search still covers only the first 100 loaded emails; its `it.fails` case documents that limit. Ask Policy's HTTP tests mock model calls and do not replace a real-model conversation evaluation.
