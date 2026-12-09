# AGENTS.md

Husky Help Desk answers UW student questions strictly from official policy text in `data/policies.json` using local Ollama (`llama3.2`).

## Commands

- Run deterministic offline unit tests: `python3 -m unittest discover -v`
- Run FastAPI backend locally: `python3 -m uvicorn api.app:create_app --factory --reload`
- Run FastAPI backend with Chrome extension CORS: `CORS_ORIGIN_REGEX='^chrome-extension://.*$' python3 -m uvicorn api.app:create_app --factory --reload`
- Run frontend Outlook sandbox locally: `npm --prefix web run dev`
- Run frontend Vitest suite: `npm --prefix web run test`
- Build Chrome MV3 extension (`web/dist-ext/`): `npm --prefix web run build:ext`
- Run batch email processing (requires Ollama): `python3 main.py data/testing.json`
- Run local end-to-end model validation (if present): `python3 validate_workflow.py`
- Score an individual tool (requires Ollama): `python3 score.py <sorter|privacy|fact_check|details|language>`

## Invariants & Protected Files

- **Policy-only grounding**: Replies must state only facts explicitly supported by `data/policies.json`; unsupported or partial cases refer to an office staff member (`decision: "human"`).
- **Privacy boundary**: Personal details are redacted before downstream tools (`request_decision`, `classify`, `draft_policy_answer`) see the text and never appear in `reply`.
- **Read-only `private_records.json`**: Email processing must never modify `data/private_records.json`. Extracted `private_data` belongs in `data/history.json`.
- **Protected files**: Never modify `score.py` or `llm/utils.py`.

## Context Pointers

Consult these documents only when working in the matching area:

- Domain terms, canonical names, or `_Avoid_` aliases → [GLOSSARY.md](GLOSSARY.md)
- Coding style, module seams, and test mocking conventions → [CODING_STANDARDS.md](CODING_STANDARDS.md)
- All specs index (IDs, status, roadmap) → [specs/README.md](specs/README.md)
- Existing pipeline contract, data schemas, and `AC-INV/PIPE-*` → [specs/00-baseline-system.md](specs/00-baseline-system.md)
- Product positioning, KPIs, and M1–M3 milestones → [specs/01-product-roadmap.md](specs/01-product-roadmap.md)
- M1 spec (Core Seams & FastAPI backend) → [specs/02-m1-core-api-spec.md](specs/02-m1-core-api-spec.md)
- M2 spec (Outlook Chrome Side Panel Copilot) → [specs/03-m2-outlook-copilot-spec.md](specs/03-m2-outlook-copilot-spec.md)
- Active milestone spec (M3 Web Console & Policy Flywheel) → [specs/04-m3-web-console-spec.md](specs/04-m3-web-console-spec.md)
- Template for scoping a new feature or change → [specs/templates/feature-spec.template.md](specs/templates/feature-spec.template.md)
- Architectural trade-offs and non-obvious constraints → [docs/adr/README.md](docs/adr/README.md)

## SDD Workflow

1. **Spec first**: Clarify ambiguities and define `AC-*` acceptance criteria in `specs/` before implementing new behavior.
2. **Domain alignment**: Use canonical terms from `GLOSSARY.md` across specs, interfaces, and tests.
3. **Vertical TDD**: Add or update tests at the agreed seam (`tests/test_*.py`), watch them fail, then implement the minimal change.
4. **Verify**: Run `python3 -m unittest discover -v` (plus `npm --prefix web run test && npm --prefix web run build && npm --prefix web run build:ext` when `web/` changes, and `validate_workflow.py` when Ollama prompts/pipeline change) before opening a PR.
