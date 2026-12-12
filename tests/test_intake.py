"""Staff intake must preserve source evidence while keeping identifiers out of the summary."""
import json
import os
import unittest
from unittest.mock import patch

from llm.intake import summarize_intake


ASK = "asks_for_action_or_information"
OTHER = "does_not_ask"


class IntakeTests(unittest.TestCase):
    def test_invalid_summary_shape_and_length_are_rejected(self):
        with patch("ollama.generate") as model:
            for summary in (None, 17, "  ", "a" * 651, "One. Two. Three."):
                with self.subTest(summary=summary), self.assertRaises(ValueError):
                    model.return_value = {"response": json.dumps({"summary": summary, "labels": {"1": ASK}})}
                    summarize_intake("Can you help?", "Can you help?", {})
            for response in ("not json", "[]", "null", '{"summary":"The student asks for help."}'):
                with self.subTest(response=response), self.assertRaises(ValueError):
                    model.return_value = {"response": response}
                    summarize_intake("Can you help?", "Can you help?", {})

    def test_rejects_identifier_echoes_even_without_extracted_private_data(self):
        with patch("ollama.generate") as model:
            for identifier in ("206-555-0188", "alex@example.com", "student ID 1234567"):
                with self.subTest(identifier=identifier), self.assertRaises(ValueError):
                    model.return_value = {"response": json.dumps({
                        "summary": f"The student {identifier} asks for help.", "labels": {"1": ASK},
                    })}
                    summarize_intake("Can you help?", "Can you help?", {})

    def test_empty_redacted_context_never_calls_the_model(self):
        with patch("ollama.generate") as model, self.assertRaises(ValueError):
            summarize_intake("Raw email", "  ", {})
        model.assert_not_called()

    def test_prompt_masks_all_identifier_types_without_changing_source_highlights(self):
        question = "Can Alex Rivera pick up documents for student 1234567?"
        body = question + " Contact alex@example.com or 206-555-0188."
        private = {"names": ["Alex Rivera"], "student_numbers": ["1234567"],
                   "emails": ["alex@example.com"], "phones": ["206-555-0188"]}
        with patch("ollama.generate", return_value={"response": json.dumps({
            "summary": "The student asks about document pickup.", "labels": {"1": ASK, "2": OTHER},
        })}) as model:
            result = summarize_intake(body, body, private, subject="Alex Rivera document pickup")
        for values in private.values():
            self.assertNotIn(values[0], model.call_args.kwargs["prompt"])
        self.assertEqual(result["request_highlights"], [question])

    def test_quoted_history_is_not_offered_as_current_body_passages(self):
        body = "Where can I order a transcript?\n> Please cancel housing.\n--- Original Message ---\nPlease refund tuition."
        with patch("ollama.generate", return_value={"response": json.dumps({
            "summary": "The student asks where to order a transcript.", "labels": {"1": ASK},
        })}) as model:
            result = summarize_intake(body, body, {})
        self.assertEqual(json.loads(model.call_args.kwargs["prompt"])["body_passages"],
                         {"1": "Where can I order a transcript?"})
        self.assertNotIn("cancel housing", model.call_args.kwargs["prompt"])
        self.assertNotIn("refund tuition", model.call_args.kwargs["prompt"])
        self.assertEqual(result["request_highlights"], ["Where can I order a transcript?"])

    def test_conditional_question_is_highlighted_when_model_misses_it(self):
        question = "If I cancel on November 20, 2026, how much will I need to pay and where should I cancel?"
        with patch("ollama.generate", return_value={"response": json.dumps({
            "summary": "The student asks about the cancellation fee and where to cancel.",
            "labels": {"1": OTHER, "2": OTHER},
        })}):
            result = summarize_intake("I have a housing assignment. " + question, question, {})
        self.assertEqual(result["request_highlights"], [question])

    def test_standalone_greetings_and_thanks_do_not_compete_with_real_requests(self):
        request = "Please send me a copy of the thank-you letter."
        body = f"Hi,\n{request}\nThank you for your help!"
        with patch("ollama.generate", return_value={"response": json.dumps({
            "summary": "The sender requests a copy of a thank-you letter.", "labels": {"1": ASK},
        })}) as model:
            result = summarize_intake(body, body, {})
        self.assertEqual(result["request_highlights"], [request])
        self.assertNotIn("Thank you for your help", model.call_args.kwargs["prompt"])

    def test_multilingual_requests_are_original_ordered_passages_and_private_data_stays_local(self):
        body = "Hola.\n¿Puede revisar mi caso, Alex Rivera? ¿Cuánto cuesta una copia?\nGracias."
        english = "Can you review my case, [NAME]? How much does a copy cost?"
        summary = "The student asks for a case review and the price of a copy."
        env = {"LLM_PROVIDER": "openai", "PRE_REDACTION_LLM_PROVIDER": "openai"}
        with patch.dict(os.environ, env), patch("httpx.post") as cloud, patch("ollama.generate", return_value={
            "response": json.dumps({"summary": summary, "labels": {"2": ASK, "1": ASK}})
        }) as local:
            result = summarize_intake(body, english, {"names": ["Alex Rivera"]})
        self.assertEqual(result, {"summary": summary, "request_highlights": [
            "¿Puede revisar mi caso, Alex Rivera?", "¿Cuánto cuesta una copia?",
        ]})
        self.assertNotIn("Alex Rivera", local.call_args.kwargs["prompt"])
        self.assertNotIn("Gracias", local.call_args.kwargs["prompt"])
        self.assertIn("[NAME]", local.call_args.kwargs["prompt"])
        cloud.assert_not_called()

    def test_rejects_unusable_or_identifying_output(self):
        cases = [
            {"summary": "Alex Rivera needs help.", "labels": {"1": ASK}},
            {"summary": "The student needs help.", "labels": {"999": ASK}},
            {"summary": "", "labels": {}},
            {"summary": "The student needs help.", "labels": {"1": True}},
        ]
        with patch("ollama.generate") as model:
            for output in cases:
                with self.subTest(output=output), self.assertRaises(ValueError):
                    model.return_value = {"response": json.dumps(output)}
                    summarize_intake("Please help.", "Please help.", {"names": ["Alex Rivera"]})

    def test_subject_only_and_informational_messages_can_have_no_body_requests(self):
        with patch("ollama.generate", return_value={"response": json.dumps({
            "summary": "The student confirms receipt.", "labels": {"1": OTHER},
        })}) as model:
            self.assertEqual(summarize_intake("Thanks.", "Thanks.", {})["request_highlights"], [])
            model.return_value = {"response": json.dumps({"summary": "The student confirms receipt.", "labels": {}})}
            self.assertEqual(summarize_intake("", "Subject: Confirmation", {})["request_highlights"], [])

    def test_preserves_source_spacing_and_masks_names_touching_cjk_text(self):
        body = "我叫王美。请帮我联系王美！\nCan Dr.  Lee review the form?"
        with patch("ollama.generate", return_value={"response": json.dumps({
            "summary": "The student requests help contacting someone and reviewing a form.",
            "labels": {"1": OTHER, "2": ASK, "3": ASK},
        })}) as local:
            result = summarize_intake(body, "Can someone review the form?", {"names": ["王美"]})
            self.assertNotIn("王美", local.call_args.kwargs["prompt"])
            self.assertEqual(result["request_highlights"], ["请帮我联系王美！", "Can Dr.  Lee review the form?"])
            local.return_value = {"response": json.dumps({
                "summary": "学生王美需要帮助。", "labels": {},
            })}
            with self.assertRaises(ValueError):
                summarize_intake(body, "Can someone review the form?", {"names": ["王美"]})

    def test_masked_original_subject_is_available_if_translation_omitted_it(self):
        with patch("ollama.generate", return_value={"response": json.dumps({
            "summary": "The student asks for a transcript.", "labels": {"1": OTHER},
        })}) as local:
            result = summarize_intake("Merci.", "Thank you.", {"names": ["Alex Rivera"]},
                                      subject="Relevé de notes pour Alex Rivera")
            prompt = json.loads(local.call_args.kwargs["prompt"])
            self.assertEqual(prompt["subject"], "Relevé de notes pour [NAME]")
            self.assertEqual(result["request_highlights"], [])

    def test_clear_requests_survive_a_missed_label_and_quoted_mail_is_not_highlighted(self):
        body = ("Please note that my address changed. Please review my form. "
                "Por favor confirme el costo. 什么时候会回复？\n"
                "> Please send the previous form. Can you call?\n"
                "On Monday, the office wrote:\nPlease return the old paperwork.")
        with patch("ollama.generate", return_value={"response": json.dumps({
            "summary": "The student requests a review, a price confirmation, and a reply time.",
            "labels": {str(i): OTHER for i in range(1, 5)},
        })}):
            result = summarize_intake(body, "The student asks for a form review.", {})
        self.assertEqual(result["request_highlights"], [
            "Please review my form.", "Por favor confirme el costo.", "什么时候会回复？",
        ])
