"""Unified structured-JSON LLM provider seam with optional local pre-redaction routing.

Pre-redaction stages ("language", "privacy") inspect raw student text and default to
local Ollama via PRE_REDACTION_LLM_PROVIDER. Downstream stages use LLM_PROVIDER.
Internal tasks use ollama.generate. User-facing conversations use ollama.chat.
"""
import os

import httpx
import ollama

PRE_REDACTION_STAGES = frozenset({"language", "privacy"})
POST_REDACTION_STAGES = frozenset({"sorter", "reply", "fact_check", "details", "followup", "dual_language"})
VALID_STAGES = PRE_REDACTION_STAGES | POST_REDACTION_STAGES | {"intake"}
SUPPORTED_PROVIDERS = frozenset({"ollama", "openai"})


def _resolve_provider_name(stage: str) -> str:
    if stage == "intake":
        return "ollama"
    if stage not in VALID_STAGES:
        raise ValueError(f"Unknown LLM stage {stage!r}.")
    env_key = "PRE_REDACTION_LLM_PROVIDER" if stage in PRE_REDACTION_STAGES else "LLM_PROVIDER"
    name = (os.environ.get(env_key, "ollama") or "ollama").strip().lower()
    if name not in SUPPORTED_PROVIDERS:
        raise ValueError(f"Unsupported LLM provider {name!r} for {env_key}.")
    return name


def provider_status() -> dict:
    """Report active provider routing without revealing secrets."""
    llm_provider = _resolve_provider_name("reply")
    pre_redaction_provider = _resolve_provider_name("privacy")
    return {
        "llm_provider": llm_provider,
        "pre_redaction_provider": pre_redaction_provider,
        "hybrid_privacy": pre_redaction_provider == "ollama",
    }


def chat_json(messages: list[dict[str, str]], *, schema: dict) -> str:
    """Run a user-facing conversation on Ollama independently of internal provider routing."""
    model = (os.environ.get("OLLAMA_MODEL", "llama3.2") or "llama3.2").strip()
    response = ollama.chat(
        model=model,
        messages=messages,
        format=schema,
        options={"temperature": 0},
    )
    message = response.get("message") if isinstance(response, dict) else getattr(response, "message", None)
    content = message.get("content") if isinstance(message, dict) else getattr(message, "content", None)
    if not isinstance(content, str) or not content.strip():
        raise ValueError("Ollama chat returned no assistant content.")
    return content


def _call_ollama(
    prompt: str,
    *,
    system: str | None,
    schema: dict | None,
    max_tokens: int,
    temperature: float,
    seed: int | None,
) -> str:
    model = (os.environ.get("OLLAMA_MODEL", "llama3.2") or "llama3.2").strip()
    options: dict = {"num_predict": max_tokens, "temperature": temperature}
    if seed is not None:
        options["seed"] = seed
    kwargs: dict = {
        "model": model,
        "prompt": prompt,
        "format": schema if schema is not None else "json",
        "options": options,
    }
    if system is not None:
        kwargs["system"] = system
    response = ollama.generate(**kwargs)
    text = response["response"] if isinstance(response, dict) else response.response
    if not isinstance(text, str):
        raise ValueError("Ollama returned a non-string response.")
    return text


def _call_openai_compatible(
    prompt: str,
    *,
    stage: str,
    system: str | None,
    schema: dict | None,
    max_tokens: int,
    temperature: float,
    seed: int | None,
) -> str:
    api_key = os.environ.get("OPENAI_API_KEY", "").strip()
    if not api_key:
        raise ValueError("OPENAI_API_KEY is required when using the openai provider.")
    base_url = (
        os.environ.get("OPENAI_BASE_URL", "https://api.openai.com/v1")
        or "https://api.openai.com/v1"
    ).strip().rstrip("/")
    model = (os.environ.get("OPENAI_MODEL", "gpt-4o-mini") or "gpt-4o-mini").strip()

    messages = []
    if system is not None:
        messages.append({"role": "system", "content": system})
    messages.append({"role": "user", "content": prompt})

    if schema is not None:
        response_format: dict = {
            "type": "json_schema",
            "json_schema": {"name": f"{stage}_output", "strict": True, "schema": schema},
        }
    else:
        response_format = {"type": "json_object"}

    payload: dict = {
        "model": model,
        "messages": messages,
        "response_format": response_format,
        "max_tokens": max_tokens,
        "temperature": temperature,
    }
    if seed is not None:
        payload["seed"] = seed

    response = httpx.post(
        f"{base_url}/chat/completions",
        headers={"Authorization": f"Bearer {api_key}"},
        json=payload,
        timeout=60.0,
    )
    if response.status_code >= 400:
        raise ConnectionError(f"OpenAI-compatible API returned HTTP {response.status_code}.")
    try:
        data = response.json()
        content = data["choices"][0]["message"]["content"]
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise ValueError("OpenAI-compatible API returned an unexpected payload.") from exc
    if not isinstance(content, str):
        raise ValueError("OpenAI-compatible API returned non-string content.")
    return content


def generate_json(
    prompt: str,
    *,
    stage: str,
    system: str | None = None,
    schema: dict | None = None,
    max_tokens: int = 500,
    temperature: float = 0,
    seed: int | None = None,
) -> str:
    """Invoke the configured provider for `stage` and return raw JSON text."""
    backend = _resolve_provider_name(stage)
    if backend == "ollama":
        return _call_ollama(
            prompt,
            system=system,
            schema=schema,
            max_tokens=max_tokens,
            temperature=temperature,
            seed=seed,
        )
    return _call_openai_compatible(
        prompt,
        stage=stage,
        system=system,
        schema=schema,
        max_tokens=max_tokens,
        temperature=temperature,
        seed=seed,
    )
