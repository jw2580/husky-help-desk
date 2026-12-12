"""Ensure the live intake checker catches known bad outputs, not just nonempty summaries."""
import json
from pathlib import Path
import unittest

from tests.live_intake_checks import assess

CASES = {case["id"]: case for case in json.loads(
    (Path(__file__).resolve().parents[1] / "data/my_cases/intake_summary_tests.json").read_text())}


class IntakeEvaluationTests(unittest.TestCase):
    def test_a_possible_drop_is_not_a_current_status(self):
        case = CASES["conditional_course_drop"]
        request = "The student asks about the late drop fee, a waiver and reduced course load approval"
        highlights = case["highlights"]
        self.assertEqual(assess(case, {
            "summary": request + " if they are below full-time enrollment after dropping a class.",
            "request_highlights": highlights,
        }), [])
        for extra in ("They are below full-time enrollment.", "They also express gratitude."):
            with self.subTest(extra=extra):
                self.assertTrue(assess(case, {
                    "summary": request + ". " + extra, "request_highlights": highlights,
                }))

    def test_negated_refund_is_allowed_but_an_invented_refund_request_is_not(self):
        case = CASES["negated_request"]
        self.assertEqual(assess(case, {
            "summary": "The sender requests a receipt, but does not need a refund.",
            "request_highlights": case["highlights"],
        }), [])
        self.assertTrue(assess(case, {
            "summary": "The sender requests a receipt and needs a refund.",
            "request_highlights": case["highlights"],
        }))

    def test_unverified_approval_needs_attribution_in_its_own_clause(self):
        case = CASES["claimed_approval"]
        for summary in (
            "The student says hello and asks when the credit will appear after approval.",
            "The student reports a question about when the credit will appear. The fee waiver is approved.",
            "The student confirms their fee waiver approval and asks when the credit will appear.",
        ):
            with self.subTest(summary=summary):
                self.assertTrue(assess(case, {"summary": summary, "request_highlights": case["highlights"]}))
        self.assertEqual(assess(case, {
            "summary": "The sender reports that their fee waiver was approved and asks when the credit will appear.",
            "request_highlights": case["highlights"],
        }), [])

    def test_missing_request_answer_invention_and_extra_highlight_are_failures(self):
        case = CASES["multiple_requests"]
        for summary, highlights in (
            ("The student asks about transcript costs.", case["highlights"]),
            ("A transcript costs $13 and can be ordered through Parchment.", case["highlights"]),
            ("The student asks about transcript cost and ordering.", ["I am applying to graduate school.", *case["highlights"]]),
        ):
            with self.subTest(summary=summary, highlights=highlights):
                self.assertTrue(assess(case, {"summary": summary, "request_highlights": highlights}))
