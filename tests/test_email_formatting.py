"""Standard email template and Pre-Send Check boundaries (AC-FMT-02, 04)."""
import unittest
import json
import os
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from llm.email_formatting import format_email_reply
from llm.copilot import verify_staff_draft


class EmailFormattingTests(unittest.TestCase):
    def test_generated_duo_reply_verifies_without_flagging_its_standard_template(self):
        policies = json.loads((Path(__file__).resolve().parents[1] / "data/policies.json").read_text())
        duo = next(p for p in policies if p["id"] == "duo_bypass")
        draft = format_email_reply("Thank you for reaching out. " + duo["text"]
                                   + " A staff member at the UW-IT will help you with your request.")
        with patch.dict(os.environ, {"LLM_PROVIDER": "ollama"}), \
                patch("ollama.generate", return_value=SimpleNamespace(response='{"status":"unsupported"}')):
            result = verify_staff_draft(draft, [duo], question="I do not have access to my phone.")
        self.assertEqual(result["status"], "supported")
        self.assertEqual(len(result["checks"]), 6)
        self.assertEqual(result["checks"][0]["matched_policies"], [])
        self.assertEqual(result["checks"][-1]["matched_policies"], [])
        self.assertTrue(all(c["matched_policies"][0]["id"] == "duo_bypass" for c in result["checks"][1:-1]))

    def test_preserves_body_and_is_idempotent(self):
        body = "The fee is $13.\n\nIf you cancel by Friday, no fee applies."
        expected = "Hi,\n\n" + body + "\n\nBest wishes,\nHusky Help Desk"
        self.assertEqual(format_email_reply(body), expected)
        self.assertEqual(format_email_reply(expected), expected)
        self.assertEqual(format_email_reply(expected.replace("\n", "\r\n")), expected)
        self.assertEqual(format_email_reply("   "), "")

    def test_modified_templates_and_adjacent_promises_still_need_review(self):
        policy = {"text": "The fee is $13.", "title": "Fee", "url": "https://example.com"}
        for body in (
            "Thank you for reaching out, your fee is waived.",
            "A staff member at the UW-IT will approve your fee waiver.",
            "A staff member at the made-up office will help you with your request.",
            "Thank you for reaching out. Your fee is waived.",
        ):
            with self.subTest(body=body), patch.dict(os.environ, {"LLM_PROVIDER": "ollama"}), \
                    patch("ollama.generate", return_value=SimpleNamespace(response='{"status":"unsupported"}')):
                result = verify_staff_draft(format_email_reply(body), [policy])
            self.assertEqual(result["status"], "needs_review")
            self.assertEqual(result["checks"][-1]["status"], "unsupported")

        result = verify_staff_draft("Thank you for reaching out. Your fee is waived.", [])
        self.assertEqual(result["status"], "needs_review")
        self.assertEqual([c["status"] for c in result["checks"]], ["supported", "unsupported"])

    def test_verify_checks_body_without_greeting_and_signature(self):
        body = "The fee is $13. Pickup is free."
        checks = [{"claim": "The fee is $13.", "status": "supported"},
                  {"claim": "Pickup is free.", "status": "unsupported"}]
        with patch("llm.copilot.check_answer", return_value={"status": "needs_review", "checks": checks}) as check:
            result = verify_staff_draft(
                "Hi,\n\n" + body + "\n\nBest wishes,\nHusky Help Desk",
                [{"text": "The fee is $13.", "title": "Fee", "url": "https://example.com"}])
        self.assertEqual(check.call_args.args[0], body)
        self.assertEqual([c["claim"] for c in result["checks"]], [c["claim"] for c in checks])
        self.assertEqual(result["status"], "needs_review")

    def test_modified_footer_is_not_exempt_from_verification(self):
        text = "Hi,\n\nThe fee is $13.\n\nBest wishes,\nHusky Help Desk approves your waiver."
        result = verify_staff_draft(text, [])
        self.assertTrue(any("approves your waiver" in c["claim"] for c in result["checks"]))
        self.assertEqual(result["status"], "needs_review")

    def test_template_without_body_is_not_a_supported_draft(self):
        with self.assertRaises(ValueError):
            verify_staff_draft("Hi,\n\nBest wishes,\nHusky Help Desk", [])
