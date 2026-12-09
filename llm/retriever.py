"""Lightweight local policy retriever seam (pure-Python Okapi BM25 + office boost).

Keeps exact baseline behavior when len(policies) <= top_k (returning every policy
ordered with primary_office first) and scales cleanly to larger policy catalogs
without adding an external vector database.
"""
import math
import re
from collections import Counter

_STOPWORDS = frozenset({
    "a", "an", "and", "are", "as", "at", "be", "by", "can", "do", "does",
    "for", "from", "how", "i", "in", "is", "it", "my", "of", "on", "or",
    "that", "the", "this", "to", "what", "when", "where", "with", "you", "your",
})
_K1 = 1.5
_B = 0.75
_OFFICE_BOOST = 0.25


def tokenize(text: str) -> list[str]:
    """Extract lowercase alphanumeric tokens, dropping tiny English stopwords."""
    tokens = re.findall(r"[a-z0-9]+", text.lower())
    filtered = [tok for tok in tokens if tok not in _STOPWORDS]
    return filtered or tokens


def retrieve_policies(
    question: str,
    policies: list[dict],
    *,
    primary_office: str | None = "unknown",
    top_k: int = 10,
) -> list[dict]:
    """Return up to top_k candidate policies.

    Pass primary_office="unknown" to return [] (matches baseline triage).
    Pass primary_office=None to search across all offices without an office boost.
    """
    if not policies or primary_office == "unknown" or top_k <= 0:
        return []
    if len(policies) <= top_k:
        if primary_office is None:
            return list(policies)
        return sorted(policies, key=lambda policy: policy.get("office") != primary_office)

    corpus = [
        tokenize(
            f"{policy.get('title', '')} {policy.get('title', '')} "
            f"{policy.get('text', '')} {policy.get('office', '').replace('_', ' ')}"
        )
        for policy in policies
    ]
    n_policies = len(corpus)
    avg_len = sum(len(tokens) for tokens in corpus) / n_policies if n_policies else 1.0
    doc_freqs: Counter[str] = Counter()
    term_counts = []
    for tokens in corpus:
        counts = Counter(tokens)
        term_counts.append(counts)
        doc_freqs.update(counts.keys())

    question_terms = tokenize(question)
    scored = []
    for idx, (policy, tokens, counts) in enumerate(zip(policies, corpus, term_counts)):
        bm25 = 0.0
        doc_len = len(tokens)
        for term in question_terms:
            tf = counts.get(term, 0)
            if tf == 0:
                continue
            df = doc_freqs[term]
            idf = math.log(1.0 + (n_policies - df + 0.5) / (df + 0.5))
            denom = tf + _K1 * (1.0 - _B + _B * (doc_len / (avg_len or 1.0)))
            bm25 += idf * (tf * (_K1 + 1.0) / denom)
        is_primary = primary_office is not None and policy.get("office") == primary_office
        # Only boost matched policies so zero-match rows never outrank a matched cross-office policy.
        score = bm25 + (_OFFICE_BOOST if (bm25 > 0 and is_primary) else 0.0)
        scored.append((bm25 > 0, score, is_primary, -idx, policy))

    scored.sort(key=lambda item: item[:4], reverse=True)
    return [item[4] for item in scored[:top_k]]
