"""Offline unit tests for llm.provider (AC-M1-02, AC-M1-03)."""
import json
import os
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import httpx

import main
from llm import details, language, provider


def _ollama_response(value):
    return SimpleNamespace(response=json.dumps(value))


def _openai_response(value, status_code=200):
    payload = {"choices": [{"message": {"content": json.dumps(value)}}]}
    return httpx.Response(status_code, json=payload)


class ProviderTests(unittest.TestCase):
    def test_interactive_chat_uses_ollama_with_role_messages_even_in_hybrid_mode(self):
        messages = [{"role": "system", "content": "Use the policy."},
                    {"role": "user", "content": "How much is a transcript?"}]
        responses = [
            SimpleNamespace(message=SimpleNamespace(content='{"passages": []}')),
            {"message": {"content": '{"passages": []}'}},
        ]
        with patch.dict(os.environ, {"LLM_PROVIDER": "openai", "OLLAMA_MODEL": "local-model"}, clear=True), \
                patch("ollama.chat", side_effect=responses) as chat, \
                patch("ollama.generate") as generate, patch("httpx.post") as post:
            for _ in responses:
                self.assertEqual(provider.chat_json(messages, schema={"type": "object"}), '{"passages": []}')
        self.assertEqual(chat.call_count, len(responses))
        self.assertEqual(chat.call_args.kwargs["model"], "local-model")
        self.assertEqual(chat.call_args.kwargs["messages"], messages)
        self.assertEqual(chat.call_args.kwargs["format"], {"type": "object"})
        generate.assert_not_called()
        post.assert_not_called()

    def test_defaults_to_ollama_and_normalizes_dict_and_attribute_responses(self):
        with patch.dict(os.environ, {}, clear=True):
            with patch("ollama.generate", return_value={"response": '{"ok": true}'}) as mock_gen:
                out = provider.generate_json("hello", stage="language", max_tokens=120)
            self.assertEqual(out, '{"ok": true}')
            mock_gen.assert_called_once_with(
                model="llama3.2",
                prompt="hello",
                format="json",
                options={"num_predict": 120, "temperature": 0},
            )

            with patch("ollama.generate", return_value=SimpleNamespace(response='{"ok": 2}')):
                out2 = provider.generate_json("hello", stage="sorter", seed=42)
            self.assertEqual(out2, '{"ok": 2}')

    def test_unknown_stage_raises_value_error(self):
        with patch.dict(os.environ, {"LLM_PROVIDER": "openai", "OPENAI_API_KEY": "k"}, clear=True):
            with patch("httpx.post") as mock_post:
                with self.assertRaises(ValueError):
                    provider.generate_json("hello", stage="privcy")
            mock_post.assert_not_called()

    def test_openai_provider_requires_api_key_without_network_call(self):
        with patch.dict(os.environ, {"LLM_PROVIDER": "openai"}, clear=True):
            with patch("httpx.post") as mock_post:
                with self.assertRaises(ValueError):
                    provider.generate_json("hello", stage="sorter")
            mock_post.assert_not_called()

    def test_openai_provider_returns_json_content_and_passes_schema(self):
        schema = {
            "type": "object",
            "properties": {"ok": {"type": "boolean"}},
            "required": ["ok"],
            "additionalProperties": False,
        }
        env = {
            "LLM_PROVIDER": "openai",
            "OPENAI_API_KEY": "test-key",
            "OPENAI_BASE_URL": "https://api.example.test/v1/",
            "OPENAI_MODEL": "codex-mini",
        }
        with patch.dict(os.environ, env, clear=True):
            with patch("httpx.post", return_value=_openai_response({"ok": True})) as mock_post:
                out = provider.generate_json(
                    "check", stage="reply", system="sys", schema=schema, max_tokens=200
                )
        self.assertEqual(json.loads(out), {"ok": True})
        self.assertEqual(mock_post.call_args.args[0], "https://api.example.test/v1/chat/completions")
        sent_json = mock_post.call_args.kwargs["json"]
        self.assertEqual(sent_json["model"], "codex-mini")
        self.assertEqual(sent_json["messages"][0], {"role": "system", "content": "sys"})
        self.assertEqual(sent_json["response_format"]["type"], "json_schema")
        self.assertEqual(sent_json["response_format"]["json_schema"]["schema"], schema)

    def test_openai_http_error_raises_connection_error(self):
        env = {"LLM_PROVIDER": "openai", "OPENAI_API_KEY": "test-key"}
        with patch.dict(os.environ, env, clear=True):
            with patch("httpx.post", return_value=httpx.Response(502, text="bad gateway")):
                with self.assertRaises(ConnectionError):
                    provider.generate_json("hello", stage="sorter")

    def test_language_and_details_fail_fast_on_provider_errors_without_retrying(self):
        env = {"PRE_REDACTION_LLM_PROVIDER": "openai", "LLM_PROVIDER": "openai", "OPENAI_API_KEY": "k"}
        with patch.dict(os.environ, env, clear=True):
            with patch("httpx.post", return_value=httpx.Response(401, text="unauthorized")) as mock_post:
                with self.assertRaises(ConnectionError):
                    language.to_english("Hello")
                self.assertEqual(mock_post.call_count, 1)

            with patch("httpx.post", return_value=httpx.Response(401, text="unauthorized")) as mock_post:
                with self.assertRaises(ConnectionError):
                    details.extract("The fee is $13.")
                self.assertEqual(mock_post.call_count, 1)

        with patch.dict(os.environ, {"PRE_REDACTION_LLM_PROVIDER": "openai"}, clear=True):
            with self.assertRaisesRegex(ValueError, "OPENAI_API_KEY"):
                language.to_english("Hello")

    def test_unsupported_provider_raises_value_error(self):
        with patch.dict(os.environ, {"LLM_PROVIDER": "unknown_backend"}, clear=True):
            with self.assertRaises(ValueError):
                provider.generate_json("hello", stage="sorter")

    def test_provider_status_reflects_hybrid_privacy_flag(self):
        with patch.dict(
            os.environ,
            {"PRE_REDACTION_LLM_PROVIDER": "ollama", "LLM_PROVIDER": "openai"},
            clear=True,
        ):
            self.assertEqual(
                provider.provider_status(),
                {
                    "llm_provider": "openai",
                    "pre_redaction_provider": "ollama",
                    "hybrid_privacy": True,
                },
            )
        with patch.dict(
            os.environ,
            {"PRE_REDACTION_LLM_PROVIDER": "openai", "LLM_PROVIDER": "openai"},
            clear=True,
        ):
            self.assertFalse(provider.provider_status()["hybrid_privacy"])

    def test_hybrid_mode_keeps_raw_private_data_off_outbound_openai_requests(self):
        """AC-M1-02: language & privacy stay on local Ollama; cloud sees only redacted text."""
        raw_message = (
            "Hi, I am Jordan Blake, ID 2714826. Call 206-555-0199 or email "
            "jordan.blake@example.com. What is the transcript fee?"
        )
        private_values = ["Jordan Blake", "2714826", "206-555-0199", "jordan.blake@example.com"]
        policy = {
            "id": "transcripts",
            "office": "registrar",
            "title": "Official transcripts",
            "url": "https://example.com/transcripts",
            "text": "An official transcript costs $13 for each copy.",
        }

        ollama_outputs = [
            _ollama_response({"language": "English", "english_text": raw_message}),
            _ollama_response({
                "names": ["Jordan Blake"],
                "student_numbers": ["2714826"],
                "phones": ["206-555-0199"],
                "emails": ["jordan.blake@example.com"],
                "uw_terms": [],
            }),
        ]
        openai_outputs = [
            _openai_response({"decision": "answered"}),
            _openai_response({"office": "registrar", "urgency": "normal", "reason": "Transcripts."}),
            _openai_response({
                "policy_numbers": [1],
                "evidence": ["An official transcript costs $13 for each copy."],
            }),
            _openai_response({
                "answer": "An official transcript costs $13 for each copy.",
                "needs_human": False,
            }),
            _openai_response({"deadlines": [], "fees": ["$13"], "required_documents": []}),
        ]
        env = {
            "PRE_REDACTION_LLM_PROVIDER": "ollama",
            "LLM_PROVIDER": "openai",
            "OPENAI_API_KEY": "test-key",
        }
        with patch.dict(os.environ, env, clear=True), \
                patch.object(main, "available_policies", return_value=[policy]), \
                patch("ollama.generate", side_effect=ollama_outputs) as mock_ollama, \
                patch("httpx.post", side_effect=openai_outputs) as mock_http:
            result = main.handle_question(raw_message)

        self.assertEqual(result["decision"], "answered")
        self.assertEqual(mock_ollama.call_count, 2)
        self.assertEqual(mock_http.call_count, 5)
        for call in mock_http.call_args_list:
            serialized = json.dumps(call.kwargs["json"])
            for secret in private_values:
                self.assertNotIn(secret, serialized)
        for secret in private_values:
            self.assertNotIn(secret, result["reply"])


if __name__ == "__main__":
    unittest.main()
