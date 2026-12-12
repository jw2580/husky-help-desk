"""Privacy regressions: python3 -m unittest -v test_privacy."""
import json
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from llm import privacy


class PrivacyTests(unittest.TestCase):
    def redact_with(self, text, *, original_text=None, **detected):
        answer = {key: [] for key in (*privacy.PLACEHOLDERS, "uw_terms")}
        answer.update(detected)
        with patch("ollama.generate", return_value=SimpleNamespace(response=json.dumps(answer))):
            return privacy.redact(text, original_text=original_text)

    def test_chinese_and_lowercase_names_are_hidden(self):
        result = self.redact_with("My name is 张伟. My friend is li wei.", names=["张伟", "li wei"])
        self.assertEqual(result["redacted_text"], "My name is [NAME]. My friend is [NAME].")
        self.assertCountEqual(result["private_data"]["names"], ["张伟", "li wei"])

    def test_signed_first_name_is_hidden_when_the_model_misses_it(self):
        body = "Can you waive the prepayment?\n\nThank you for your understanding.\n\n"
        result = self.redact_with(body + "Olivia")
        self.assertEqual(result["redacted_text"], body + "[NAME]")
        self.assertEqual(result["private_data"]["names"], ["Olivia"])
        self.assertEqual(result["items_hidden"], 1)

    def test_translated_signature_hides_both_spellings_and_stores_only_original(self):
        for closing, name, translated in [("Gracias,", "José", "Jose"), ("谢谢！", "小雨", "Xiaoyu")]:
            with self.subTest(closing=closing):
                result = self.redact_with("MyUW?\r\nThanks,\r\n" + translated,
                                          original_text=f"MyUW?\n{closing}\n{name}")
                self.assertEqual(result["redacted_text"], "MyUW?\r\nThanks,\r\n[NAME]")
                self.assertEqual(result["private_data"]["names"], [name])
                self.assertEqual(result["items_hidden"], 1)

    def test_closings_and_uw_terms_are_not_signatures(self):
        for ending in ("Thanks,", "Thanks!\nRegards", "Best,\nDuo", "Thank you.\nParchment",
                       "Thank you!\nCan I order it online?", "MyUW"):
            with self.subTest(ending=ending):
                question = "How can I order a transcript?\n" + ending
                result = self.redact_with(question)
                self.assertEqual(result["redacted_text"], question)
                self.assertEqual(result["items_hidden"], 0)

    def test_chinese_name_without_spaces_is_retained_for_masking_after_translation(self):
        source = "我叫王美，请问成绩单多少钱？"
        result = self.redact_with("How much is a transcript?", original_text=source, names=["王美"])
        self.assertEqual(result["private_data"]["names"], ["王美"])
        self.assertEqual(result["items_hidden"], 1)
        self.assertEqual(self.redact_with(source, names=["王美"])["redacted_text"],
                         "我叫[NAME]，请问成绩单多少钱？")

    def test_name_substring_does_not_match_an_office_word(self):
        result = self.redact_with(
            "I am Al. International Student Services helps me use MyUW.",
            names=["Al", "International Student Services", "MyUW"],
            uw_terms=["International Student Services", "MyUW"],
        )
        self.assertEqual(result["redacted_text"],
                         "I am [NAME]. International Student Services helps me use MyUW.")
        self.assertEqual(result["private_data"]["names"], ["Al"])

    def test_contact_formats_are_hidden_when_the_model_misses_them(self):
        result = self.redact_with(
            "Email li.wei+uw@example.com. My student ID is 0714311. "
            "Call me at (206) 555-0123 or phone: 4255550199."
        )
        self.assertEqual(result["redacted_text"],
                         "Email [EMAIL]. My student ID is [STUDENT_NUMBER]. "
                         "Call me at [PHONE] or phone: [PHONE].")
        self.assertEqual(result["items_hidden"], 4)
        self.assertEqual(result["private_data"], {
            "names": [], "student_numbers": ["0714311"],
            "emails": ["li.wei+uw@example.com"],
            "phones": ["(206) 555-0123", "4255550199"],
        })

    def test_fallback_preserves_policy_numbers_codes_and_institutions(self):
        text = (
            "The UW Registrar fee is $13 and tuition is due January 22, 2027. "
            "FAFSA covers 2027-2028. My reference code is 2714305, "
            "ticket 2065550123 and SLN 12345. I have an I-20 and F-1 visa."
        )
        result = self.redact_with(text, names=["UW Registrar", "FAFSA"],
                                  student_numbers=["2714305", "12345"], phones=["2065550123"])
        self.assertEqual(result["redacted_text"], text)
        self.assertEqual(result["items_hidden"], 0)

    def test_repeated_and_model_detected_contacts_are_counted_once_per_occurrence(self):
        result = self.redact_with(
            "Email ann@example.com or ann@example.com. Student number: 2412345.",
            emails=["ann@example.com", "ann@example.com"],
            student_numbers=["2412345"],
        )
        self.assertEqual(result["items_hidden"], 3)
        self.assertEqual(result["private_data"]["emails"], ["ann@example.com"])
        self.assertEqual(result["private_data"]["student_numbers"], ["2412345"])

    def test_student_number_fallback_requires_exactly_seven_digits(self):
        text = "Student ID 12345678, student number 654321, my ID 0714311."
        result = self.redact_with(text)
        self.assertEqual(result["redacted_text"],
                         "Student ID 12345678, student number 654321, my ID [STUDENT_NUMBER].")

    def test_generic_words_and_initials_are_preserved(self):
        text = "Someone needs help. My neighbor and I use Canvas."
        result = self.redact_with(text, names=["Someone", "neighbor", "I", "Canvas"])
        self.assertEqual(result["redacted_text"], text)

    def test_truncated_model_output_does_not_release_unredacted_text(self):
        broken = SimpleNamespace(response='{"names": ["Ann"], "uw_terms": ["Canvas"')
        with patch("ollama.generate", return_value=broken) as model:
            with self.assertRaises(ValueError):
                privacy.redact("I am Ann. My email is ann@example.com.")
        self.assertEqual(model.call_count, 3)

    def test_valid_retry_still_hides_the_original_name(self):
        answer = {key: [] for key in (*privacy.PLACEHOLDERS, "uw_terms")}
        answer["names"] = ["张伟"]
        outputs = [SimpleNamespace(response='{"names": ['),
                   SimpleNamespace(response=json.dumps(answer))]
        with patch("ollama.generate", side_effect=outputs) as model:
            result = privacy.redact("My name is 张伟.")
        self.assertEqual(result["redacted_text"], "My name is [NAME].")
        self.assertEqual(model.call_count, 2)


if __name__ == "__main__":
    unittest.main()
