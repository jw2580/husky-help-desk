"""Staff intake must preserve source evidence while keeping identifiers out of the summary."""
import json
import os
import unittest
from unittest.mock import patch

from llm.intake import summarize_intake


ASK = "asks_for_action_or_information"
OTHER = "does_not_ask"


class IntakeTests(unittest.TestCase):
    def test_multilingual_requests_are_original_ordered_passages_and_private_data_stays_local(self):
        body = "Hola.\n¿Puede revisar mi caso, Alex Rivera? ¿Cuánto cuesta una copia?\nGracias."
        english = "Can you review my case, [NAME]? How much does a copy cost?"
        summary = "The student asks for a case review and the price of a copy."
        env = {"LLM_PROVIDER": "openai", "PRE_REDACTION_LLM_PROVIDER": "openai"}
        with patch.dict(os.environ, env), patch("httpx.post") as cloud, patch("ollama.generate", return_value={
            "response": json.dumps({"summary": summary, "labels": {"1": OTHER, "3": ASK, "2": ASK, "4": OTHER}})
        }) as local:
            result = summarize_intake(body, english, {"names": ["Alex Rivera"]})
        self.assertEqual(result, {"summary": summary, "request_highlights": [
            "¿Puede revisar mi caso, Alex Rivera?", "¿Cuánto cuesta una copia?",
        ]})
        self.assertNotIn("Alex Rivera", local.call_args.kwargs["prompt"])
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
