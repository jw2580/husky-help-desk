# Route model calls by stage and protect raw text in hybrid mode

The CLI uses local Ollama with `llama3.2`. The local pilot also supports an OpenAI-compatible HTTP provider for internal tasks through `llm.provider.generate_json`. The `language` and `privacy` stages read raw text and use `PRE_REDACTION_LLM_PROVIDER`. The `intake` stage always uses local Ollama because it locates requests in the original language. The other internal stages use `LLM_PROVIDER`. Both settings default to `ollama`. User-facing policy generation has its own local `ollama.chat()` path, which receives the redacted question and verified passages. [Provider implementation](../../llm/provider.py) · [Interactive answer contract](../../specs/02-m1-core-api-spec.md#4-acceptance-criteria)

In hybrid mode, the accepted requirement is to redact **Private Data** locally before a downstream model receives it. This applies to incoming **Emails**, staff follow-up questions, and staff-edited drafts and optional question context in **Pre-Send Check**.

## Considered Options

- **Call `ollama.generate` in each module.** Changing providers would then require edits across the pipeline.
- **Adopt LangChain or LiteLLM.** These add dependencies for a pilot that needs one structured JSON generation interface.

## Consequences

- The Ollama adapter calls `ollama.generate` directly, preserving the internal model interface and its existing test mocks. Provider changes belong outside the protected `score.py` and `llm/utils.py` files.
- The incoming **Email** pipeline translates and redacts locally when `PRE_REDACTION_LLM_PROVIDER=ollama` and `LLM_PROVIDER=openai`. Its offline hybrid test inspects mocked outbound HTTP payloads for the fixture's private values. The follow-up helper calls the privacy stage on new staff input before drafting. [Hybrid test](../../tests/test_provider.py) · [Copilot helpers](../../llm/copilot.py)
- **Pre-Send Check.** When the fact checker uses the HTTP provider, the privacy stage redacts the staff draft and optional question before verification. In hybrid mode that stage runs locally. Checks are mapped back to the original sentences so staff can find them in the editor. If redaction fails or changes sentence boundaries, the API returns HTTP `503` before downstream verification. The route test inspects mocked outbound payloads. [Verification helper](../../llm/copilot.py) · [Regression test](../../tests/test_copilot.py)
- `GET /api/health` reports `hybrid_privacy` from the configured pre-redaction provider. The flag describes stage routing only. Setting `PRE_REDACTION_LLM_PROVIDER=openai` permits raw input to reach the configured HTTP endpoint and makes this flag false. [Provider status](../../llm/provider.py)
