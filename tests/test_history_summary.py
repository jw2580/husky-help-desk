"""Offline batch-history reporting through the HTTP seam (AC-M3-15)."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from api.app import create_app
from llm.history_summary import HistorySummaryUnavailable, read_batch_history_summary


class HistorySummaryTests(unittest.TestCase):
    def setUp(self):
        folder = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch("llm.utils.DATA_FOLDER", folder))
        self.history_file = folder / "history.json"
        self.policies = [
            {"id": slug, "title": title, "url": f"https://example.edu/{slug}",
             "office": "registrar", "text": title}
            for slug, title in [("fees", "Transcript fees"), ("pickup", "Office pickup")]
        ]
        self.client = self.enterContext(TestClient(create_app(
            database_url=f"sqlite:///{folder / 'test.db'}", seed_policies=self.policies,
        )))

    def save(self, records):
        self.history_file.write_text(json.dumps(records), encoding="utf-8")

    def report(self, group):
        response = self.client.get("/api/history/summary", params={"group_by": group})
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(set(data), {"group_by", "total", "buckets"})
        self.assertEqual(data["group_by"], group)
        self.assertTrue(all(set(item) == {"label", "count"} for item in data["buckets"]))
        return data["total"], [(item["label"], item["count"]) for item in data["buckets"]]

    def test_eight_groups_count_records_and_only_expose_safe_metadata(self):
        marker = "sensitive-test@example.invalid"
        first = {"office": "registrar", "decision": "answered", "language": "Spanish",
                 "fact_check_status": "supported", "time": "2026-12-01 23:45",
                 "email_id": marker, "subject": marker, "body": marker, "reply": marker,
                 "private_data": {"names": [marker]}, "staff_note": marker,
                 "policies": [self.policies[0], self.policies[0], self.policies[1]]}
        second = {"office": "housing", "decision": "human", "language": "SPANISH",
                  "time": "2026-12-02T00:15:00+08:00", "fact_check_status": "needs_review",
                  "policy": self.policies[0], "left_out": [marker]}
        third = {"office": "registrar", "decision": "refused", "language": "English",
                 "time": "2027-01-01", "left_out": [], "fact_check_status": "not_checked"}
        malformed = {key: marker for key in ("office", "decision", "language", "fact_check_status")}
        malformed.update(time="2026-02-30 " + marker, policy={"title": marker}, left_out=[])
        self.save([first, second, third, malformed, {}])
        before = self.history_file.read_bytes()
        expected = {
            "office": [("Registrar", 2), ("Unknown", 2), ("Housing & Food", 1)],
            "policy": [("No cited policy", 2), ("Transcript fees", 2), ("Office pickup", 1), ("Unknown", 1)],
            "day": [("Unknown", 2), ("2026-12-01", 1), ("2026-12-02", 1), ("2027-01-01", 1)],
            "month": [("2026-12", 2), ("Unknown", 2), ("2027-01", 1)],
            "year": [("2026", 2), ("Unknown", 2), ("2027", 1)],
            "language": [("Spanish", 2), ("Unknown", 2), ("English", 1)],
            "decision": [("Unknown", 2), ("Answered", 1), ("Needs staff", 1), ("Refused", 1)],
            "fact_check": [("Unknown", 2), ("Needs review", 1), ("Not checked", 1), ("Supported", 1)],
        }
        for group, counts in expected.items():
            with self.subTest(group=group):
                self.assertEqual(self.report(group), (5, counts))
        self.assertEqual(self.history_file.read_bytes(), before)

    def test_missing_empty_and_newly_appended_history(self):
        self.assertEqual(self.client.get("/api/history/summary").json(),
                         {"group_by": "office", "total": 0, "buckets": []})
        self.assertFalse(self.history_file.exists())
        self.save([])
        self.assertEqual(self.report("office"), (0, []))
        self.history_file.write_text("", encoding="utf-8")
        self.assertEqual(self.report("office"), (0, []))
        offices = ["registrar"] * 3 + ["it", "housing", "financial_aid"] * 2 + ["international_student"]
        self.save([{"office": office} for office in offices])
        self.assertEqual(self.report("office"), (10, [
            ("Registrar", 3), ("Financial Aid", 2), ("Housing & Food", 2),
            ("UW-IT", 2), ("ISS (International)", 1),
        ]))

    def test_older_records_do_not_infer_check_status_from_left_out_or_decision(self):
        self.save([{"decision": "answered", "left_out": []},
                   {"decision": "human", "left_out": ["previously withheld text"]}])
        self.assertEqual(self.report("fact_check"), (2, [("Unknown", 2)]))

    def test_unreadable_history_and_corrupt_documents_have_recoverable_generic_errors(self):
        for contents in ("private-source-example", '{"unexpected":"private-source-example"}', "[null]"):
            with self.subTest(contents=contents):
                self.history_file.write_text(contents, encoding="utf-8")
                response = self.client.get("/api/history/summary")
                self.assertEqual(response.status_code, 503)
                self.assertEqual(response.json(), {"detail": "Batch history is unavailable."})
        self.save([])
        self.assertEqual(self.report("office"), (0, []))
        self.assertEqual(self.client.get("/api/history/summary?group_by=subject").status_code, 422)

    def test_shared_reader_handles_unavailable_files_without_revealing_file_details(self):
        self.save([{"policy": self.policies[0]}])
        with self.assertRaisesRegex(HistorySummaryUnavailable, "^Batch history is unavailable\\.$"):
            read_batch_history_summary("policy")
        self.history_file.unlink()
        self.history_file.mkdir()
        self.assertEqual(self.client.get("/api/history/summary").json(),
                         {"detail": "Batch history is unavailable."})
