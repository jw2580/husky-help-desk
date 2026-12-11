"""Opt-in live Ollama feature regression; never part of offline unittest discovery."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "data/my_cases/email_feature_tests.json"


def draft(variant):
    return "Hi,\n\n" + "\n\n".join(c["text"] for c in variant["claims"]) + "\n\nBest wishes,\nHusky Help Desk"


def check_proof(actual, variant):
    expected = variant["claims"]
    checks = actual["checks"]
    problems = []
    status = "needs_review" if any(c["status"] == "unsupported" for c in expected) else "supported"
    if actual["status"] != status:
        problems.append(f"overall: expected {status}, got {actual['status']}")
    if len(checks) != len(expected):
        problems.append(f"claim count: expected {len(expected)}, got {len(checks)}")
    for wanted, got in zip(expected, checks):
        if wanted["text"] != got["claim"] or wanted["status"] != got["status"]:
            problems.append(f"claim mismatch: {wanted['text']} ({wanted['status']}) -> {got}")
        ids = {p["id"] for p in got.get("matched_policies", [])}
        if wanted.get("policy_id") and wanted["policy_id"] not in ids:
            problems.append(f"missing citation {wanted['policy_id']}: {ids}")
        if wanted["status"] == "unsupported" and ids:
            problems.append("unsupported claim has citations")
    return problems


def run_case(client, case):
    result = {"id": case["id"], "checks": []}
    def record(name, problems=None, actual=None, status=None):
        result["checks"].append({"name": name, "status": status or ("FAIL" if problems else "PASS"),
                                 "problems": problems or [], "actual": actual})
    def request(path, payload):
        response = client.post(path, json=payload)
        response.raise_for_status()
        return response.json()
    email = dict(case["email"], time=datetime.now(timezone.utc).isoformat(), force_refresh=True)
    try:
        data = request("/api/emails/analyze", email)
    except Exception as exc:
        record("intake", [str(exc)], status="ERROR")
        return result
    expected = case["expected"]
    brief = data["escalation_brief"]
    offices = {data["office"], brief["primary_office"], *brief["secondary_offices"]} - {"unknown"}
    ids = [p["id"] for p in brief["policy_links"] if p["id"]]
    reply = data["reply"]
    intake = data.get("intake") or {}
    record("intake summary", [] if intake.get("summary") else ["missing summary"], intake)
    highlights = intake.get("request_highlights") or []
    record("request highlights", [] if highlights else ["missing highlights"], highlights)
    if expected["offices"]:
        record("office routing", [] if offices == set(expected["offices"]) else ["unexpected offices"], sorted(offices))
    if expected["policy_ids"]:
        record("policy retrieval", [] if set(expected["policy_ids"]) <= set(ids) else ["missing policies"], ids)
    if expected["decision"]:
        record("decision", [] if data["decision"] == expected["decision"] else ["unexpected decision"], data["decision"])
    for field in ("language", "urgency"):
        if field in expected:
            got = data["language"] if field == "language" else brief["urgency"]
            record(field, [] if got.lower() == expected[field].lower() else ["unexpected value"], got)
    record("draft content", [f"missing {x}" for x in expected["reply_contains"] if x.lower() not in reply.lower()]
           + [f"unexpected {x}" for x in expected["reply_excludes"] if x.lower() in reply.lower()], reply)
    if expected["decision"] == "refused":
        record("standard refusal", [] if "cannot share" in reply.lower() else ["expected refusal wording"], reply)
        queue = client.get("/api/emails", params={"decision": "refused", "email_id": email["email_id"]})
        record("security queue", [] if queue.is_success and any(x["id"] == data["id"] for x in queue.json()["items"]) else ["record not in refusal queue"])
        record("verify draft", status="N/A")
        return result
    if data["decision"] == "refused":
        record("unexpected refusal", ["non-refusal case was blocked"])
        return result
    if len(expected["offices"]) > 1:
        queue = client.get("/api/emails", params={"cross_office": True, "email_id": email["email_id"]})
        record("cross-office queue", [] if queue.is_success and any(x["id"] == data["id"] for x in queue.json()["items"]) else ["record not in cross-office queue"])
    def verify(text):
        payload = {"draft_text": text, "question": data.get("redacted_text") or None}
        if ids:
            payload["policy_ids"] = ids
        return request("/api/drafts/verify", payload)
    try:
        original = verify(reply)
        # Record original proof without demanding courtesy/template sentences pass.
        record("original proof", actual=original, status="OBSERVED")
    except Exception as exc:
        record("original proof", [str(exc)], status="ERROR")
    for variant in case["variants"]:
        try:
            actual = verify(draft(variant))
            record(variant["name"], check_proof(actual, variant), actual)
        except Exception as exc:
            record(variant["name"], [str(exc)], status="ERROR")
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--case", choices=[f"TC{i:02}" for i in range(1, 11)])
    parser.add_argument("--output", type=Path, help="Optional JSON result file outside repository data")
    parser.add_argument("--validate-fixtures", action="store_true", help="Offline fixture and assertion smoke check")
    args = parser.parse_args()
    cases = json.loads(FIXTURE.read_text())
    assert [c["id"] for c in cases] == [f"TC{i:02}" for i in range(1, 11)]
    if args.validate_fixtures:
        for case in cases:
            for v in case["variants"]:
                good = {"status": "needs_review" if any(x["status"] == "unsupported" for x in v["claims"]) else "supported",
                        "checks": [{"claim": x["text"], "status": x["status"], "matched_policies": [{"id": x["policy_id"]}] if x.get("policy_id") else []} for x in v["claims"]]}
                assert not check_proof(good, v)
                bad = dict(good, checks=[])
                assert check_proof(bad, v)
        print(f"Validated {len(cases)} fixtures and {sum(len(c['variants']) for c in cases)} verification variants.")
        return 0
    if args.output:
        output = args.output.resolve()
        if output.is_relative_to(ROOT / "data"):
            parser.error("Do not write results into product data/")
        if output.exists():
            parser.error("Output already exists; choose a new filename.")
    os.environ["LLM_PROVIDER"] = "ollama"
    os.environ["PRE_REDACTION_LLM_PROVIDER"] = "ollama"
    os.environ["OLLAMA_MODEL"] = "llama3.2"
    sys.path.insert(0, str(ROOT))
    os.chdir(ROOT)
    from fastapi.testclient import TestClient
    from api.app import create_app
    import ollama
    try:
        ollama.show("llama3.2")
    except Exception as exc:
        print(f"Ollama preflight failed: {exc}", file=sys.stderr)
        return 2
    results = []
    with tempfile.TemporaryDirectory(prefix="hhd-live-tests-") as tmp:
        with TestClient(create_app(database_url=f"sqlite:///{Path(tmp) / 'test.db'}")) as client:
            health = client.get("/api/health").json()
            if health.get("llm_provider") != "ollama" or health.get("pre_redaction_provider") != "ollama":
                print("Expected local Ollama for both stages.", file=sys.stderr)
                return 2
            for case in cases:
                if args.case and case["id"] != args.case:
                    continue
                print(f"Running {case['id']}...", flush=True)
                try:
                    result = run_case(client, case)
                except Exception as exc:
                    result = {"id": case["id"], "checks": [{"name": "case", "status": "ERROR", "problems": [str(exc)], "actual": None}]}
                results.append(result)
                for check in result["checks"]:
                    print(f"  {check['status']:8} {check['name']}: {'; '.join(check['problems'])}", flush=True)
    passed = sum(all(c["status"] not in ("FAIL", "ERROR") for c in r["checks"]) for r in results)
    print(f"Cases meeting automated assertions: {passed}/{len(results)}")
    if args.output:
        with args.output.open("x") as stream:
            json.dump({"model": "llama3.2", "run_at": datetime.now(timezone.utc).isoformat(), "health": health,
                       "cases": results}, stream, indent=2, ensure_ascii=False)
        print(f"Results: {args.output}")
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
