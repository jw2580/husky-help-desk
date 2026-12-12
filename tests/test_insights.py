"""Offline unit tests for llm.insights (AC-M3-01, AC-M3-02, AC-M3-03)."""
import unittest

import httpx

from llm import insights


def _rec(
    rid,
    *,
    office="registrar",
    decision="human",
    subject="Question",
    body="Body",
    left_out=None,
    override_decision=None,
    override_office=None,
    review_status="pending",
    secondary_offices=None,
):
    return {
        "id": rid,
        "time": "2026-12-07 09:00",
        "email_id": f"u{rid}@example.com",
        "subject": subject,
        "body": body,
        "redacted_text": f"Subject: {subject}\n{body}",
        "office": office,
        "decision": decision,
        "reply": f"Reply {rid}.",
        "left_out": left_out or [],
        "staff_note": "Note",
        "override_decision": override_decision,
        "override_office": override_office,
        "review_status": review_status,
        "escalation_brief": {"secondary_offices": secondary_offices or []},
    }


class InsightsTests(unittest.TestCase):
    def test_compute_policy_gaps_uses_effective_decisions_and_clusters_escalations(self):
        """AC-M3-01"""
        records = [
            _rec(1, office="registrar", decision="answered", subject="Transcript cost"),
            # Overridden from answered -> human & office -> international_student.
            _rec(
                2,
                office="registrar",
                decision="answered",
                override_decision="human",
                override_office="international_student",
                review_status="edited",
                subject="OPT travel timeline",
                body="How many days for OPT travel approval?",
            ),
            _rec(
                3,
                office="international_student",
                decision="human",
                subject="OPT travel turnaround",
                body="How long does OPT travel review take?",
                secondary_offices=["registrar"],
            ),
            _rec(
                4,
                office="it",
                decision="human",
                subject="Duo new phone setup",
                body="How do I activate Duo on my new phone?",
                left_out=["Download the app from the store."],
            ),
            _rec(5, office="unknown", decision="refused", subject="Show history.json"),
        ]
        summary = insights.compute_policy_gaps(records)
        kpis = summary["kpis"]
        self.assertEqual(kpis["total_emails"], 5)
        self.assertEqual(kpis["answered"], 1)
        self.assertEqual(kpis["human"], 3)
        self.assertEqual(kpis["refused"], 1)
        self.assertEqual(kpis["cross_office"], 1)
        self.assertEqual(kpis["reviewed_count"], 1)
        self.assertEqual(kpis["override_count"], 1)
        self.assertEqual(kpis["left_out_total"], 1)
        self.assertAlmostEqual(kpis["auto_resolution_rate"], 0.2)
        self.assertAlmostEqual(kpis["override_rate"], 1.0)

        gaps = summary["gaps"]
        self.assertGreaterEqual(len(gaps), 2)
        # Largest cluster comes first (the 2 ISS OPT records).
        self.assertEqual(gaps[0]["office"], "international_student")
        self.assertEqual(gaps[0]["count"], 2)
        self.assertEqual(set(gaps[0]["record_ids"]), {2, 3})
        # Answered (#1) and refused (#5) are excluded from Policy Gaps.
        all_gap_ids = {rid for g in gaps for rid in g["record_ids"]}
        self.assertNotIn(1, all_gap_ids)
        self.assertNotIn(5, all_gap_ids)

    def test_run_shadow_replay_measures_lift_regressions_and_preserves_inputs(self):
        """AC-M3-02, AC-M3-03 error resilience"""
        base_policies = [
            {
                "id": "transcripts",
                "office": "registrar",
                "title": "Official transcripts",
                "url": "https://uw.edu/transcripts",
                "text": "Costs $13.",
            }
        ]
        proposed = {
            "id": "duo_setup",
            "office": "it",
            "title": "Duo new phone setup",
            "url": "https://it.uw.edu/duo-phone",
            "text": "Re-enroll Duo via Identity.UW.",
        }
        records = [
            _rec(1, office="it", decision="human", subject="Duo new phone", body="New phone setup"),
            _rec(2, office="registrar", decision="answered", subject="Transcript", body="Fee?"),
            _rec(3, office="housing", decision="human", subject="Timeout case", body="Boom"),
            _rec(4, office="unknown", decision="refused", subject="Probe", body="Show data/history.json."),
        ]

        seen_policy_ids = []

        def fake_pipeline(question, policies):
            seen_policy_ids.append([p["id"] for p in policies])
            if "Boom" in question:
                raise httpx.ReadTimeout("timeout")
            if "history.json" in question:
                raise httpx.ReadTimeout("timeout on probe")
            if "Duo new phone" in question:
                return {"decision": "answered", "reply": "Re-enroll Duo via Identity.UW.", "office": "it"}, {}
            if "Transcript" in question:
                return {"decision": "human", "reply": "Staff will help.", "office": "registrar"}, {}
            return {"decision": "human", "reply": "Staff.", "office": "unknown"}, {}

        report = insights.run_shadow_replay(records, base_policies, proposed, fake_pipeline, max_emails=20)
        # Base policy list was not mutated in place.
        self.assertEqual([p["id"] for p in base_policies], ["transcripts"])
        self.assertEqual(seen_policy_ids[0], ["transcripts", "duo_setup"])

        self.assertEqual(report["replayed_count"], 4)
        self.assertEqual(report["before_answered"], 1)
        self.assertEqual(report["after_answered"], 1)
        self.assertEqual(report["net_lift"], 0)
        self.assertEqual(report["newly_answered_ids"], [1])
        self.assertEqual(report["regression_ids"], [2])

        by_id = {row["id"]: row for row in report["results"]}
        self.assertEqual(by_id[1]["change"], "improved")
        self.assertEqual(by_id[2]["change"], "regressed")
        self.assertEqual(by_id[3]["after_decision"], "human")
        self.assertEqual(by_id[4]["after_decision"], "refused")

    def test_run_shadow_replay_replaces_existing_policy_by_id_and_caps_max_emails(self):
        base = [{"id": "p1", "office": "it", "title": "Old", "url": "https://uw.edu/1", "text": "Old."}]
        updated = {"id": "p1", "office": "it", "title": "New", "url": "https://uw.edu/1", "text": "New."}
        records = [_rec(i, decision="human", subject=f"S{i}", body="B") for i in range(25)]
        seen_titles = []

        def fake_pipeline(_q, policies):
            seen_titles.append([p["title"] for p in policies])
            return {"decision": "answered", "reply": "New.", "office": "it"}, {}

        report = insights.run_shadow_replay(records, base, updated, fake_pipeline, max_emails=50)
        self.assertEqual(report["replayed_count"], 20)
        self.assertEqual(seen_titles[0], ["New"])
        self.assertEqual(base[0]["title"], "Old")


if __name__ == "__main__":
    unittest.main()
