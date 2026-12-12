"""Stan's 16 history scenarios (299925e), adapted to the shared AC-M3-15 API/CLI contract."""
from contextlib import redirect_stdout
from io import StringIO
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from api.app import create_app
from main import classify_history

FIXTURE = Path(__file__).resolve().parents[1] / "data/my_cases/history_test.json"
GROUPS = {"1": "office", "2": "policy", "3": "day", "4": "month", "5": "year",
          "6": "language", "7": "decision", "8": "fact_check"}


class TestClassifyHistory(unittest.TestCase):
    def setUp(self):
        self.folder = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch("llm.utils.DATA_FOLDER", self.folder))
        self.history = json.loads(FIXTURE.read_text())
        policies = [
            {"id": str(i), "title": title, "url": f"https://example.edu/policy/{i}",
             "office": "registrar", "text": title}
            for i, title in enumerate(("Official transcripts", "Secondary policy example",
                                       "Duo authentication", "Housing cancellation", "Tuition deadlines"))
        ]
        (self.folder / "policies.json").write_text(json.dumps(policies))
        self.client = self.enterContext(TestClient(create_app(
            database_url=f"sqlite:///{self.folder / 'test.db'}", seed_policies=policies,
        )))

    def run_classification(self, choices, history=None):
        records = self.history if history is None else history
        history_file = self.folder / "history.json"
        history_file.write_text(json.dumps(records))
        before = history_file.read_bytes()
        output = StringIO()
        with patch("builtins.input", side_effect=choices), redirect_stdout(output):
            classify_history()
        self.assertEqual(history_file.read_bytes(), before)
        return output.getvalue()

    def check_counts(self, choice, expected, history=None, total=10):
        output = self.run_classification([choice, "0"], history)
        results = output.split("CLASSIFICATION RESULTS\n")[1].split("HISTORY CLASSIFICATION")[0]
        actual = {}
        for line in results.splitlines():
            if ": " in line and not line.startswith("Total emails:"):
                label, count = line.rsplit(": ", 1)
                actual[label] = int(count)
        self.assertEqual(actual, expected)
        self.assertIn(f"Total emails: {total}", results.splitlines())
        response = self.client.get("/api/history/summary", params={"group_by": GROUPS[choice]})
        self.assertEqual(response.status_code, 200)
        report = response.json()
        self.assertEqual(report["total"], total)
        self.assertEqual({b["label"]: b["count"] for b in report["buckets"]}, expected)

    def test_01_office(self):
        self.check_counts("1", {"Registrar": 3, "UW-IT": 2, "Housing & Food": 2,
                                "Financial Aid": 1, "ISS (International)": 1, "General UW": 1})

    def test_02_policy(self):
        self.check_counts("2", {"Official transcripts": 3, "Duo authentication": 2,
                                "Housing cancellation": 1, "Tuition deadlines": 1,
                                "Secondary policy example": 1, "No cited policy": 3})

    def test_03_day(self):
        self.check_counts("3", {"2026-12-01": 3, "2026-12-02": 2, "2027-01-05": 3, "2027-02-10": 2})

    def test_04_month(self):
        self.check_counts("4", {"2026-12": 5, "2027-01": 3, "2027-02": 2})

    def test_05_year(self):
        self.check_counts("5", {"2026": 5, "2027": 5})

    def test_06_language(self):
        self.check_counts("6", {"English": 7, "French": 2, "Spanish": 1})

    def test_07_decision(self):
        self.check_counts("7", {"Answered": 5, "Needs staff": 4, "Refused": 1})

    def test_08_fact_check(self):
        self.check_counts("8", {"Unknown": 10})
        for record, status in zip(self.history, ("supported", "needs_review", "not_checked")):
            record["fact_check_status"] = status
        self.check_counts("8", {"Supported": 1, "Needs review": 1, "Not checked": 1, "Unknown": 7})

    def test_09_no_policy(self):
        self.check_counts("2", {"No cited policy": 3}, self.history[7:], total=3)

    def test_10_empty_history(self):
        self.check_counts("1", {}, [], total=0)

    def test_11_invalid_option(self):
        output = self.run_classification(["99", "0"])
        self.assertIn("Invalid option. Please try again.", output)
        self.assertNotIn("CLASSIFICATION RESULTS", output)

    def test_12_repeated_classification(self):
        output = self.run_classification(["1", "1", "0"])
        self.assertEqual(output.count("Registrar: 3\n"), 2)
        self.assertEqual(output.count("Total emails: 10\n"), 2)

    def test_13_privacy(self):
        output = self.run_classification(list("12345678") + ["0"])
        reports = json.dumps([self.client.get("/api/history/summary", params={"group_by": group}).json()
                              for group in GROUPS.values()])
        for record in self.history:
            for key in ("email_id", "subject", "body", "reply", "staff_note"):
                self.assertNotIn(record[key], output + reports)
            for claim in record["left_out"]:
                self.assertNotIn(claim, output + reports)
        for identifier in ("2714826", "Emily Carter"):
            self.assertNotIn(identifier, output + reports)

    def test_14_single_record(self):
        self.check_counts("1", {"Registrar": 1}, self.history[:1], total=1)

    def test_15_all_distinct_policies_and_legacy_single_citation(self):
        record = self.history[0]
        record["policies"].append(record["policies"][0])
        self.check_counts("2", {"Official transcripts": 1, "Secondary policy example": 1}, [record], total=1)
        del record["policies"]
        self.check_counts("2", {"Official transcripts": 1}, [record], total=1)

    def test_16_exit_without_classification(self):
        self.assertNotIn("CLASSIFICATION RESULTS", self.run_classification(["0"]))
