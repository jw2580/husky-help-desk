"""Opt-in local Ollama intake checks; no triage, email storage or policy verification."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

from httpx import TransportError

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "data/my_cases/intake_summary_tests.json"


def assess(case, intake):
    """Check explicit source concepts and exact highlights, not general semantic accuracy."""
    summary = intake["summary"]
    problems = [f"missing summary concept: {pattern}" for pattern in case["summary_patterns"]
                if not re.search(pattern, summary, re.I)]
    problems += [f"unexpected summary content: {pattern}" for pattern in case.get("summary_excludes", [])
                 if re.search(pattern, summary, re.I)]
    if case.get("attributed_terms"):
        clauses = re.split(r"(?<=[.!?])\s+|[,;]\s*|\s+and\s+", summary, flags=re.I)
        for clause in clauses:
            if (re.search(case["attributed_terms"], clause, re.I)
                    and not re.search(r"\b(claims?|claiming|says?|states?|reports?|asserts?|alleges?|purports?)\b", clause, re.I)):
                problems.append("unverified assertion lacks attribution in its clause")
    if intake["request_highlights"] != case["highlights"]:
        problems.append("source highlights differ from the annotated requests")
    return problems


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--case", action="append", help="Fixture ID; repeat to select several")
    parser.add_argument("--repeat", type=int, default=1)
    parser.add_argument("--output", type=Path, required=True, help="New JSON evidence file")
    args = parser.parse_args()
    cases = json.loads(FIXTURE.read_text())
    if args.repeat < 1 or set(args.case or []) - {c["id"] for c in cases}:
        parser.error("Use known case IDs and a positive repeat count.")
    if args.output.exists() or args.output.resolve().is_relative_to(ROOT / "data"):
        parser.error("Choose a new result filename outside product data/.")
    if args.case:
        cases = [c for c in cases if c["id"] in args.case]
    sys.path.insert(0, str(ROOT))
    from llm.intake import summarize_intake
    import ollama
    os.environ["OLLAMA_MODEL"] = "llama3.2"
    try:
        ollama.show("llama3.2")
    except (ConnectionError, ollama.ResponseError, TransportError) as exc:
        print(f"Ollama preflight failed: {exc}", file=sys.stderr)
        return 2
    evidence = {
        "started_at": datetime.now(timezone.utc).isoformat(), "model": "llama3.2",
        "commit": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
        "working_tree_dirty": bool(subprocess.check_output(["git", "status", "--porcelain"], cwd=ROOT)),
        "source_sha256": {str(p.relative_to(ROOT)): hashlib.sha256(p.read_bytes()).hexdigest()
                          for p in (ROOT / "llm/intake.py", FIXTURE, Path(__file__).resolve())},
        "scope": "Direct intake module with local Ollama; concept/highlight checks plus human review required.",
        "results": [],
    }
    for repeat in range(1, args.repeat + 1):
        for case in cases:
            result = {"id": case["id"], "repeat": repeat}
            try:
                intake = summarize_intake(case["body"], case.get("redacted_text", case["body"]),
                                          case.get("private_data", {}), subject=case["subject"])
                result.update(intake=intake, problems=assess(case, intake))
                result["status"] = "FAIL" if result["problems"] else "PASS"
            except (ValueError, ConnectionError, ollama.ResponseError, TransportError) as exc:
                result.update(status="ERROR", problems=[str(exc)])
            evidence["results"].append(result)
            print(f"{repeat} {case['id']}: {result['status']} {result['problems']}", flush=True)
    with args.output.open("x") as stream:
        json.dump(evidence, stream, indent=2, ensure_ascii=False)
    return int(any(r["status"] != "PASS" for r in evidence["results"]))


if __name__ == "__main__":
    raise SystemExit(main())
