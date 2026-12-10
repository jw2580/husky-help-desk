"""Standard email template and Pre-Send Check boundaries (AC-FMT-02, 04)."""
import unittest
from unittest.mock import patch

from llm.email_formatting import format_email_reply
from llm.copilot import verify_staff_draft


class EmailFormattingTests(unittest.TestCase):
    def test_preserves_body_and_is_idempotent(self):
        body = "The fee is $13.\n\nIf you cancel by Friday, no fee applies."
        expected = "Hi,\n\n" + body + "\n\nBest wishes,\nHusky Help Desk"
        self.assertEqual(format_email_reply(body), expected)
        self.assertEqual(format_email_reply(expected), expected)
        self.assertEqual(format_email_reply(expected.replace("\n", "\r\n")), expected)
        self.assertEqual(format_email_reply("   "), "")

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
