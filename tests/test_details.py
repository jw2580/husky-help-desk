"""Strict Details regression checks without Ollama."""
import json
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from llm.details import extract


class DetailsTests(unittest.TestCase):
    def extract_candidates(self, policy, dates, documents=()):
        response = SimpleNamespace(response=json.dumps({
            "deadlines": dates, "fees": [], "required_documents": documents,
        }))
        with patch("ollama.generate", return_value=response):
            return extract(policy)

    def test_keeps_required_forms_but_excludes_submission_portals(self):
        for portal in ["StarRez Housing Portal", "student portal"]:
            with self.subTest(portal=portal):
                policy = f"Submit the Portal Access Form and a passport through the {portal}."
                result = self.extract_candidates(policy, [], ["Portal Access Form", "passport", portal])
                self.assertEqual(result["required_documents"], ["Portal Access Form", "passport"])

    def test_transcripts_for_order_or_viewing_are_not_required_documents(self):
        policy = ("Order an official UW transcript online through Parchment. "
                  "Paper transcripts can no longer be ordered or picked up at a campus registration office. "
                  "An official transcript costs $13 for each copy. You can view your unofficial transcript in MyUW.")
        result = self.extract_candidates(policy, [], [
            "official UW transcript", "Paper transcripts", "official transcript", "unofficial transcript",
        ])
        self.assertEqual(result["fees"], ["$13"])
        self.assertEqual(result["required_documents"], [])

    def test_document_supplied_to_order_another_document_is_required(self):
        policy = ("An official transcript costs $13. "
                  "Submit an official transcript to order a replacement diploma.")
        result = self.extract_candidates(policy, [], ["official transcript", "replacement diploma"])
        self.assertEqual(result["required_documents"], ["official transcript"])

    def test_order_references_do_not_hide_explicit_requirements(self):
        for policy, document in [
            ("Submit the Transcript Order Form with your request.", "Transcript Order Form"),
            ("An official transcript is required for this order.", "official transcript"),
        ]:
            with self.subTest(policy=policy):
                result = self.extract_candidates(policy, [], [document])
                self.assertEqual(result["required_documents"], [document])

    def test_preserves_complete_decimal_amounts(self):
        for amount in ["$25.5", "$0.125", "$1,234.567", "$25", "$25.50", "$1,000"]:
            with self.subTest(amount=amount):
                result = self.extract_candidates(f"The fee is {amount}.", [])
                self.assertEqual(result["fees"], [amount])


    def test_starting_date_that_is_also_a_deadline_is_preserved(self):
        for policy in [
            "A late fee applies starting May 5, 2027. The appeal deadline is May 5, 2027.",
            "The appeal deadline is May 5, 2027. A late fee applies starting May 5, 2027.",
            "A late fee applies starting May 5, 2027, which is also the appeal deadline.",
        ]:
            with self.subTest(policy=policy):
                result = self.extract_candidates(policy, ["May 5, 2027"])
                self.assertEqual(result["deadlines"], ["May 5, 2027"])


    def test_removes_late_fee_start_but_preserves_submission_deadline(self):
        result = self.extract_candidates(
            "The scholarship deadline is February 28, 2027. "
            "A late submission fee of $35 applies starting March 1, 2027.",
            ["February 28, 2027", "March 1, 2027"],
        )
        self.assertEqual(result["deadlines"], ["February 28, 2027"])
        self.assertEqual(result["fees"], ["$35"])

    def test_decimal_amount_does_not_end_the_late_fee_clause(self):
        result = self.extract_candidates(
            "Applications are due August 15, 2027. "
            "A late fee of $25.50 applies starting August 16, 2027.",
            ["August 15, 2027", "August 16, 2027"],
        )
        self.assertEqual(result["deadlines"], ["August 15, 2027"])
        self.assertEqual(result["fees"], ["$25.50"])

    def test_repeated_date_with_another_deadline_use_is_preserved(self):
        for policy in [
            "A late fee of $25 starts May 5, 2027. Submit the appeal by May 5, 2027.",
            "Submit the appeal by May 5, 2027. A late fee starts May 5, 2027.",
            "A late fee starts May 5, 2027 and applications close May 5, 2027.",
            "A late fee starts May 5, 2027; applications close May 5, 2027.",
        ]:
            with self.subTest(policy=policy):
                result = self.extract_candidates(policy, ["May 5, 2027"])
                self.assertEqual(result["deadlines"], ["May 5, 2027"])

    def test_different_dates_in_one_sentence_keep_their_own_roles(self):
        for separator in [", and ", "; ", ", "]:
            policy = ("A late fee starts May 5, 2027" + separator
                      + "registration starts May 8, 2027.")
            with self.subTest(policy=policy):
                result = self.extract_candidates(policy, ["May 5, 2027", "May 8, 2027"])
                self.assertEqual(result["deadlines"], ["May 8, 2027"])

    def test_one_occurrence_explicitly_serves_both_roles(self):
        for suffix in [
            "which is also the registration deadline",
            "which is also the tuition payment deadline",
            "which is the final deadline for payment",
            "when payment is due",
            "that is the final deadline for submission",
            "the tuition payment deadline",
            "the deadline for payment",
            "the final deadline for payment",
            "the payment deadline",
        ]:
            with self.subTest(suffix=suffix):
                result = self.extract_candidates(
                    "A late payment fee starts on May 5, 2027, " + suffix + ".",
                    ["May 5, 2027"],
                )
                self.assertEqual(result["deadlines"], ["May 5, 2027"])

    def test_later_independent_deadline_does_not_rescue_fee_start(self):
        for separator in [", and ", "; ", ". ", ", "]:
            policy = ("A late fee starts May 5, 2027, which is a Monday" + separator
                      + "the payment deadline is May 8, 2027.")
            with self.subTest(policy=policy):
                result = self.extract_candidates(policy, ["May 5, 2027", "May 8, 2027"])
                self.assertEqual(result["deadlines"], ["May 8, 2027"])
        result = self.extract_candidates(
            "A late fee starts May 5, 2027, the payment deadline is May 8, 2027.",
            ["May 5, 2027", "May 8, 2027"],
        )
        self.assertEqual(result["deadlines"], ["May 8, 2027"])

    def test_after_dates_are_deadlines_even_when_a_late_fee_applies(self):
        for policy in [
            "A $50 charge applies if submitted after September 10, 2027.",
            "A late submission fee applies if submitted after September 10, 2027.",
            "A separate $20 late drop fee applies after September 10, 2027.",
        ]:
            with self.subTest(policy=policy):
                result = self.extract_candidates(policy, ["September 10, 2027"])
                self.assertEqual(result["deadlines"], ["September 10, 2027"])

    def test_late_payment_fee_assessment_date_is_not_a_deadline(self):
        result = self.extract_candidates(
            "Tuition is due January 22, 2027. "
            "A Late Payment Fee is added to unpaid tuition balances on January 25, 2027.",
            ["January 22, 2027", "January 25, 2027"],
        )
        self.assertEqual(result["deadlines"], ["January 22, 2027"])


if __name__ == "__main__":
    unittest.main()
