"""Evidence and condition regression checks; no Ollama server is needed."""
import json
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from llm.fact_check import check_answer


def response(value):
    return SimpleNamespace(response=json.dumps(value))


class FactCheckEvidenceTests(unittest.TestCase):
    travel = ("A travel signature is valid for one year. "
              "For F-1 students on OPT, a travel signature is valid for six months.")
    cancellation = ("There is no charge if you cancel within one week of applying "
                    "and you have not been assigned a room.")

    def test_exact_charge_in_a_later_period_does_not_conflict_with_the_earlier_rate(self):
        early = ("For a Winter 2027 residence hall application, the cancellation charge is "
                 "$350 from November 1, 2026 to November 15, 2026.")
        later = "The charge is $500 from November 16, 2026 to November 30, 2026."
        question = "For my Winter 2027 residence hall application, what is the charge on November 20?"
        with patch("ollama.generate") as model:
            result = check_answer(later, early + " " + later, question=question)
        self.assertEqual(result["status"], "supported")
        model.assert_not_called()

    def test_specific_group_cannot_borrow_general_duration(self):
        with patch("ollama.generate") as model:
            result = check_answer(
                "For F-1 students on OPT, a travel signature is valid for one year.",
                self.travel)
        self.assertEqual(result["status"], "needs_review")
        model.assert_not_called()

    def test_question_context_prevents_inapplicable_exact_quote(self):
        with patch("ollama.generate") as model:
            result = check_answer("A travel signature is valid for one year.",
                                  self.travel, question="I am on OPT. How long is it valid?")
        self.assertEqual(result["status"], "needs_review")
        model.assert_not_called()

    def test_full_policy_retains_general_rule_and_exception(self):
        with patch("ollama.generate") as model:
            result = check_answer(self.travel, self.travel, question="I am on OPT.")
        self.assertEqual(result["status"], "supported")
        model.assert_not_called()

    def test_missing_second_condition_rejected_despite_model_support(self):
        with patch("ollama.generate", return_value=response({
            "status": "supported", "evidence": [self.cancellation],
        })):
            result = check_answer(
                "There is no charge if you cancel within one week of applying.",
                self.cancellation)
        self.assertEqual(result["status"], "needs_review")

    def test_evidence_fragment_does_not_hide_condition(self):
        with patch("ollama.generate", return_value=response({
            "status": "supported", "evidence": ["There is no charge"],
        })):
            result = check_answer("Canceling is free.", self.cancellation)
        self.assertEqual(result["status"], "needs_review")

    def test_unsupported_number_rejected_despite_model_support(self):
        with patch("ollama.generate", return_value=response({
            "status": "supported", "evidence": ["The fee is $13."],
        })):
            result = check_answer("The fee is $14.", "The fee is $13.")
        self.assertEqual(result["status"], "needs_review")

    def test_supported_paraphrase_preserves_both_conditions(self):
        with patch("ollama.generate", return_value=response({
            "status": "supported", "evidence": [self.cancellation],
        })):
            result = check_answer(
                "If you cancel within one week of applying and have not been assigned "
                "a room, there is no cancellation charge.", self.cancellation)
        self.assertEqual(result["status"], "supported")

    def test_selected_sentence_ids_retrieve_complete_conditions(self):
        outputs = [response({"status": "supported"}),
                   response({"sentence_ids": [1]})]
        with patch("ollama.generate", side_effect=outputs):
            result = check_answer(
                "There is no charge if you cancel within one week of applying.",
                self.cancellation)
        self.assertEqual(result["status"], "needs_review")

    def test_number_and_description_can_use_two_source_sentences(self):
        policy = "The prepayment is $500. The prepayment applies to autumn housing."
        outputs = [response({"status": "supported"}),
                   response({"sentence_ids": [1, 2]})]
        with patch("ollama.generate", side_effect=outputs):
            result = check_answer("The $500 prepayment applies to autumn housing.", policy)
        self.assertEqual(result["status"], "supported")

    def test_overbroad_evidence_can_be_replaced_by_verified_single_sentence(self):
        policy = ("You can update your account in Student Portal. "
                  "If you forgot your username, use the recovery form.")
        outputs = [response({"status": "supported"}),
                   response({"sentence_ids": [1, 2]}),
                   response({"status": "supported"})]
        with patch("ollama.generate", side_effect=outputs) as model:
            result = check_answer("Update your account using Student Portal.", policy)
        self.assertEqual(result["status"], "supported")
        self.assertEqual(model.call_count, 3)
        self.assertNotIn("forgot your username", model.call_args.kwargs["prompt"])

    def test_empty_selection_can_recover_verified_evidence(self):
        policy = "You can find your application in Student Portal."
        outputs = [response({"status": "supported"}),
                   response({"sentence_ids": []}),
                   response({"status": "supported"})]
        with patch("ollama.generate", side_effect=outputs):
            result = check_answer("Applications can be found in Student Portal.", policy)
        self.assertEqual(result["status"], "supported")

    def test_recovery_can_combine_two_needed_facts(self):
        policy = "The prepayment is $500. The prepayment applies to autumn housing."
        outputs = [response({"status": "supported"}),
                   response({"sentence_ids": []}),
                   response({"status": "unsupported"}),
                   response({"status": "supported"})]
        with patch("ollama.generate", side_effect=outputs) as model:
            result = check_answer("The $500 prepayment applies to autumn housing.", policy)
        self.assertEqual(result["status"], "supported")
        self.assertEqual(model.call_count, 4)

    def test_full_policy_rejection_does_not_start_recovery(self):
        with patch("ollama.generate", return_value=response({"status": "unsupported"})) as model:
            result = check_answer("All students receive free passes.", "Some students receive passes.")
        self.assertEqual(result["status"], "needs_review")
        model.assert_called_once()

    def test_recovery_is_bounded_and_still_requires_semantic_support(self):
        policy = ("Applications open in autumn. Applications close in winter. "
                  "Applications need a reference. Applications require a signature.")
        outputs = [response({"status": "supported"}), response({"sentence_ids": []})]
        outputs += [response({"status": "unsupported"})] * 6
        with patch("ollama.generate", side_effect=outputs) as model:
            result = check_answer("Applications are approved instantly.", policy)
        self.assertEqual(result["status"], "needs_review")
        self.assertLessEqual(model.call_count, 8)

    def test_contradiction_is_not_fixed_by_quoting_exception_elsewhere(self):
        with patch("ollama.generate") as model:
            result = check_answer(
                "For F-1 students on OPT, a travel signature is valid for one year. "
                + self.travel, self.travel)
        self.assertEqual(result["checks"][0]["status"], "unsupported")
        model.assert_not_called()


if __name__ == "__main__":
    unittest.main()
