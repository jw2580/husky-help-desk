"""Offline unit tests for llm.retriever (AC-M1-04)."""
import unittest

from llm import retriever


def _policy(pid, office, title, text):
    return {
        "id": pid,
        "office": office,
        "title": title,
        "url": f"https://example.edu/{pid}",
        "text": text,
    }


class RetrieverTests(unittest.TestCase):
    def test_unknown_office_or_empty_policies_returns_empty(self):
        sample = [_policy("p1", "registrar", "Transcripts", "Fee is $13.")]
        self.assertEqual(retriever.retrieve_policies("transcript fee", [], primary_office="registrar"), [])
        self.assertEqual(retriever.retrieve_policies("weather", sample, primary_office="unknown"), [])
        self.assertEqual(retriever.retrieve_policies("transcript fee", sample, primary_office="registrar", top_k=0), [])

    def test_small_catalog_returns_all_with_primary_office_first(self):
        policies = [
            _policy("aid1", "financial_aid", "FAFSA", "File FAFSA by deadline."),
            _policy("reg1", "registrar", "Transcripts", "Costs $13."),
            _policy("it1", "it", "NetID", "Reset your password online."),
            _policy("reg2", "registrar", "Course drops", "Drop fee is $20."),
        ]
        result = retriever.retrieve_policies(
            "How do I reset my password?", policies, primary_office="registrar", top_k=10
        )
        self.assertEqual([p["id"] for p in result], ["reg1", "reg2", "aid1", "it1"])

    def test_none_primary_office_searches_all_without_office_boost(self):
        policies = [
            _policy("aid1", "financial_aid", "FAFSA", "File FAFSA."),
            _policy("reg1", "registrar", "Transcripts", "Costs $13."),
        ]
        result = retriever.retrieve_policies("anything", policies, primary_office=None, top_k=10)
        self.assertEqual([p["id"] for p in result], ["aid1", "reg1"])

    def test_large_catalog_ranks_relevant_and_cross_office_policies_in_top_k(self):
        policies = [
            _policy(
                f"filler_{i}",
                "registrar" if i % 2 == 0 else "housing",
                f"General procedure {i}",
                f"Standard campus bulletin item number {i} covering lockers and parking permits.",
            )
            for i in range(23)
        ]
        drop_policy = _policy(
            "winter_drops",
            "registrar",
            "Winter 2027 course drops",
            "During the Late Course Drop Period, use Current Quarter Drop and pay a $20 fee.",
        )
        opt_policy = _policy(
            "reduced_load",
            "international_student",
            "F-1 reduced course load",
            "F-1 students must maintain full-time enrollment unless authorized by ISS for reduced course load.",
        )
        policies.extend([drop_policy, opt_policy])

        result = retriever.retrieve_policies(
            "I am an F-1 student. How does a late course drop affect my full-time enrollment?",
            policies,
            primary_office="registrar",
            top_k=5,
        )
        ids = [p["id"] for p in result]
        self.assertEqual(len(result), 5)
        self.assertEqual(set(ids[:2]), {"winter_drops", "reduced_load"})

    def test_zero_match_primary_office_never_outranks_matched_cross_office_policy(self):
        # Create many housing docs containing the common token "campus" so its IDF is very low.
        policies = [
            _policy(f"common_{i}", "housing", "Campus note", "General campus rule.")
            for i in range(10)
        ]
        policies.append(_policy("reg_zero", "registrar", "Unrelated", "Lockers and badges only."))
        result = retriever.retrieve_policies("campus", policies, primary_office="registrar", top_k=10)
        ids = [p["id"] for p in result]
        self.assertNotIn("reg_zero", ids)

    def test_primary_office_breaks_ties_for_equal_text_relevance(self):
        policies = [
            _policy(f"noise_{i}", "it", f"Server {i}", f"Linux terminal patch {i}.")
            for i in range(10)
        ]
        policies.append(_policy("other_fee", "housing", "Late fee policy", "The late fee is $50."))
        policies.append(_policy("reg_fee", "registrar", "Late fee policy", "The late fee is $50."))
        result = retriever.retrieve_policies(
            "What is the late fee?", policies, primary_office="registrar", top_k=2
        )
        self.assertEqual(result[0]["id"], "reg_fee")
        self.assertEqual(result[1]["id"], "other_fee")


if __name__ == "__main__":
    unittest.main()
