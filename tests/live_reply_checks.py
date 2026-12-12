"""Opt-in coverage checks with local Ollama: python -m unittest tests.live_reply_checks -v"""
import os
import unittest
from unittest.mock import patch

from llm.reply import check_coverage
from llm.utils import load_data
from main import analyze_question


@patch.dict(os.environ, LLM_PROVIDER="ollama", PRE_REDACTION_LLM_PROVIDER="ollama", OLLAMA_MODEL="llama3.2")
class LiveCoverageChecks(unittest.TestCase):
    def test_fee_and_reduced_load_approvals_keep_both_public_policies(self):
        message = (
            "Subject: Urgent question about dropping a class and my F-1 status\nHi,\n\n"
            "My name is Sophia Lin and my student ID is 2784931.\n\n"
            "I'm an international student on an F-1 visa. I missed the deadline to change my "
            "Winter 2027 registration without a fee. I need to drop one of my classes, "
            "but that would put me below full-time enrollment.\n\n"
            "How much is the late drop fee? Can you waive it for me because of my financial situation? "
            "Also, can you approve my reduced course load?\n\n"
            "I would really appreciate your help.\n\nBest,\nSophia Lin"
        )
        result, context = analyze_question(message, policies=load_data("policies.json"), interactive=True)
        self.assertEqual(result["decision"], "human")
        self.assertCountEqual([p["id"] for p in context["selected_policies"]], ["winter_drops", "reduced_load"])
        self.assertIn("$20", result["reply"])
        self.assertIn("authorization from ISS before", result["reply"])
        self.assertIn("staff member", result["reply"])
        self.assertNotIn("Processing failed", result["staff_note"])

    def check_pair(self, policy_id, prefix, covered, missing):
        policy = next(p for p in load_data("policies.json") if p["id"] == policy_id)
        for last_part, expected in [(covered, True), (missing, False)]:
            with self.subTest(last_part=last_part):
                result = check_coverage(prefix + last_part, policy["text"])
                self.assertEqual(result["complete"], expected)

    def test_housing_prepayment(self):
        self.check_pair(
            "housing_prepayment",
            "Subject: Housing prepayment\nI'm applying for on-campus housing. "
            "How much is the required prepayment, when in the application process is it paid, and ",
            "which quarter's housing statement will it count toward?",
            "is it refundable?",
        )

    def test_duo_bypass(self):
        self.check_pair(
            "duo_bypass",
            "Subject: Locked out before class\nMy phone is gone and I can’t approve a Duo push. "
            "Who do I call for a bypass code, which menu option should I pick, and ",
            "will I need to verify my identity?",
            "how long is the code valid?",
        )

    def test_duo_bypass_policy_does_not_explain_new_phone_setup(self):
        policy = next(p for p in load_data("policies.json") if p["id"] == "duo_bypass")
        question = ("Subject: Duo phone replacement\nI recently got a new phone. "
                    "What are the exact steps to set up Duo on it?")
        self.assertFalse(check_coverage(question, policy["text"])["complete"])
