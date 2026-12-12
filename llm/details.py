
"""HHD.D Details: copies deadlines, fees and required documents from a UW policy.

Function: extract(policy_text)

Input:
    policy_text (str): the policy text.
    Sample: "The Winter 2027 tuition due date is January 22, 2027. A $20 Change of Registration Fee is charged."

Output (dict):
    deadlines (list of str): dates copied exactly from the policy.
    fees (list of str): dollar amounts copied exactly from the policy.
    required_documents (list of str): forms or documents the student must have.

Every deadline and fee must appear in the policy, word for word.
Raises ValueError if the LLM's answer can't be used.
Test it: python3 llm/details.py
Score it: python3 score.py details
"""

import re

# Support both direct execution and package imports.
if __package__:
    from .provider import generate_json
    from .utils import read_json
else:
    from provider import generate_json
    from utils import read_json


KEYS = ["deadlines", "fees", "required_documents"]
_CLAUSE_BREAK = r"(?<=[.!?])\s+|[;\n]|,(?!\s*\d)|\b(?:and|but|while|whereas)\b"



instruction = """You are an information extraction assistant for University of Washington (UW) policy text.

Your task is to extract policy dates, fees, and required documents.

For dates, follow this process:
1. Read the entire policy and identify every explicit date.
2. Examine each date separately, including dates in later sentences.
3. Include dates related to application availability, opening periods,
   submission deadlines, registration, payments, and cancellation.
4. Exclude unrelated dates such as financial aid disbursement dates
   and late-fee start dates.
5. Before returning the JSON, check that every qualifying date is included.

Important: An application availability date is relevant even when it
appears after the application deadline or is introduced by "it becomes available".

Copy all extracted text exactly from the policy.
Never invent information. Return only the requested JSON."""



context = """Return three lists:
- deadlines: explicit dates or time periods relevant to student deadlines, filing windows,
  payments, eligibility, and policy schedules. Include both start and end dates of any explicit policy period, including periods when a particular fee or cancellation charge applies. For "From DATE to DATE", extract both dates, even when the sentencedescribes a charge rather than an application deadline.
  Exclude financial aid disbursement dates and dates when late fees begin unless they
  are explicitly stated as deadlines. Do not treat a year alone or phone number as a date.
  Include explicit validity periods such as 'one year' or 'six months' when relevant. Include dates when applications or forms become available, even when described in a separate sentence using "it". Include payment deadlines that determine whether a fee is charged, waived, or reduced. When different sentences describe different student actions, check each sentence for relevant dates independently. 
- fees: explicit monetary amounts shown with a dollar sign ($), copied exactly.
  Include charges, prepayments, prices, and daily fees.
  Do not infer an amount from phrases such as 'a late payment fee'.
  If a fee is mentioned without an explicit dollar amount, do not add an amount for it.
  Never invent amounts such as '$0' or '$'.
- required_documents: names of forms/documents explicitly required for a student
  to supply, hold, or submit, such as I-20, DS-2019, passport, or a specific form.
  Do not invent documents.
Preserve capitalization, punctuation, and spacing within copied spans.
Use an empty list when nothing is present.
Do not add duplicates or information not in the policy."""


examples = """Policy: Apply by May 5, 2027 and pay a $25 fee. Submit a valid passport.
Output: {"deadlines": ["May 5, 2027"], "fees": ["$25"], "required_documents": ["passport"]}

Policy: Contact UW-IT using your NetID. No deadline or dollar amount is given.
Output: {"deadlines": [], "fees": [], "required_documents": []}

Policy: The enrollment window runs from April 3, 2027 to April 18, 2027. A $15 fee is charged.
Output: {"deadlines": ["April 3, 2027", "April 18, 2027"], "fees": ["$15"], "required_documents": []}

Policy: A travel signature is valid for one year. For F-1 students on OPT, it is valid for six months.
Output: {"deadlines": ["one year", "six months"], "fees": [], "required_documents": []}

Policy: Winter 2027 financial aid starts to pay into your tuition account on December 31, 2026. The Winter 2027 tuition due date is January 22, 2027. A Late Payment Fee is added to unpaid tuition balances on January 25, 2027.
Output: {"deadlines": ["January 22, 2027"], "fees": [], "required_documents": []}

Policy: Scholarship applications must be submitted by June 20, 2027. They become available May 1, 2027.
Output: {"deadlines": ["June 20, 2027", "May 1, 2027"], "fees": [], "required_documents": []}"""



output_format = """Reply with ONE valid JSON object and nothing else.
No Markdown and no explanation.
Use exactly these three keys with arrays of strings:
{"deadlines": [], "fees": [], "required_documents": []}
Copy all extracted values exactly from the policy.
If a category is absent, return [].
Never use null or a plain string."""


def build_prompt(policy_text):
    prompt = f"""<instruction>{instruction}</instruction>
<context>{context}</context>
<examples>{examples}</examples>
<output_format>{output_format}</output_format>
<query>Policy: {policy_text}
Output:</query>"""
    return prompt


def _only_late_fee_start(value, policy_text):
    """Exclude a date only when every occurrence clearly starts a late fee.

    A repeated date may also be a real deadline elsewhere. Check each occurrence
    in its own clause, and keep ambiguous uses. In particular, a charge for work
    submitted *after* a date defines a deadline, not merely a fee's start date.
    """
    occurrences = list(re.finditer(re.escape(value), policy_text))
    if not occurrences:
        return False
    for occurrence in occurrences:
        # A decimal point is not a sentence boundary; commas within dates and
        # dollar amounts are not clause boundaries either.
        clause = re.split(
            _CLAUSE_BREAK,
            policy_text[:occurrence.start()], flags=re.IGNORECASE,
        )[-1]
        late_fee = re.search(
            r"\blate(?:[\s-]+(?:submission|payment))?[\s-]+(?:fees?|charges?|penalties)\b",
            clause, re.IGNORECASE,
        )
        starts_here = re.search(
            r"\b(?:starts?|starting|begins?|beginning|effective)(?:\s+(?:on|from))?\s*$"
            r"|\b(?:applies|apply|added|assessed|charged|applied)\b.*\b(?:on|from)\s*$",
            clause, re.IGNORECASE,
        )
        suffix = policy_text[occurrence.end():]
        reference = re.match(
            r"\s*,?\s*(?:(?:which|that|when|also)\b|and\s+is\b)",
            suffix, re.IGNORECASE,
        )
        apposition = re.match(r"\s*,\s*the\b", suffix, re.IGNORECASE)
        # A relative clause can give this same date a second role. Stop at the
        # next independent clause so a later deadline does not rescue this one.
        reference = reference or apposition
        same_date_use = (re.split(_CLAUSE_BREAK, suffix[reference.end():],
                                 flags=re.IGNORECASE)[0] if reference else "")
        # ", the payment deadline" renames this date. A new statement such as
        # ", the payment deadline is June 1, 2027" instead describes another date.
        if apposition and re.search(r"\b(?:is|are|was|were|will|falls)\b|\d", same_date_use,
                                    re.IGNORECASE):
            same_date_use = ""
        also_deadline = re.search(r"\b(?:deadline|due)\b", same_date_use, re.IGNORECASE)
        if not late_fee or not starts_here or also_deadline:
            return False
    return True


def _only_ordered_or_priced(item, policy_text):
    """A document offered for purchase or viewing is not a required submission."""
    # In "submit X to order Y", X and Y play different roles.
    clauses = re.split(_CLAUSE_BREAK + r"|\b(?:to|before|when)\s+", policy_text, flags=re.IGNORECASE)
    contexts = [clause.replace(item, " ") for clause in clauses if item in clause]
    return bool(contexts) and all(
        re.search(r"\b(?:order(?:ed|ing)?|view(?:ed|ing)?|costs?|priced)\b", context, re.IGNORECASE)
        and not re.search(r"\b(?:submit|provide|require[ds]?)\b", context, re.IGNORECASE)
        for context in contexts
    )


def extract(policy_text):
    prompt = build_prompt(policy_text)

    # Match dollar amounts directly from the original policy.
    amount_pattern = r"\$(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?"
    source_fees = list(dict.fromkeys(
        re.findall(amount_pattern, policy_text)
    ))

    # Ask the LLM up to three times.
    for attempt in range(3):
        raw = generate_json(
            prompt,
            stage="details",
            max_tokens=500,
            temperature=0,
            seed=42,
        )
        try:
            answer = read_json(raw)

            # The answer must be a dictionary.
            if not isinstance(answer, dict):
                continue

            # All three keys must exist and contain lists.
            if not all(
                key in answer and isinstance(answer[key], list)
                for key in KEYS
            ):
                continue

            # Every list element must be a string.
            if not all(
                isinstance(item, str)
                for key in KEYS
                for item in answer[key]
            ):
                continue

            # Remove empty strings and duplicate entries.
            # Exclude dollar amounts incorrectly classified as deadlines.
            
            deadlines = list(dict.fromkeys(
                item for item in answer["deadlines"]
                if item and "$" not in item
            ))

            # Complete date ranges such as "from DATE to DATE".
            month = r"(?:January|February|March|April|May|June|July|August|September|October|November|December)"
            date = rf"{month}\s+\d{{1,2}},\s*\d{{4}}"
            range_pattern = rf"\bfrom\s+({date})\s+to\s+({date})"

            for match in re.finditer(
                range_pattern, policy_text, flags=re.IGNORECASE
            ):
                start_date, end_date = match.groups()

                if start_date in deadlines or end_date in deadlines:
                    if start_date not in deadlines:
                        deadlines.append(start_date)
                    if end_date not in deadlines:
                        deadlines.append(end_date)


            fees = list(dict.fromkeys(
                item for item in answer["fees"] if item
            ))

            documents = list(dict.fromkeys(
                item for item in answer["required_documents"] if item
            ))

            # Every deadline must appear in the policy.
            if any(item not in policy_text for item in deadlines):
                continue

            deadlines = [item for item in deadlines
                         if not _only_late_fee_start(item, policy_text)]

            # Keep only explicit dollar amounts from the policy.
            fees = list(dict.fromkeys(
                item for item in fees
                if item in policy_text and item in source_fees
            ))

            # Add explicit dollar amounts the LLM may have missed.
            fees = list(dict.fromkeys(fees + source_fees))

            # Exclude submission portals while keeping names such as "Portal Access Form".
            documents = [
                item for item in documents
                if item in policy_text and not re.search(r"\bportal[.\s]*$", item, re.IGNORECASE)
                and not _only_ordered_or_priced(item, policy_text)
            ]

            return {
                "deadlines": deadlines,
                "fees": fees,
                "required_documents": documents
            }

        except (ValueError, TypeError, KeyError):
            continue

    raise ValueError(
        "LLM did not return usable Details JSON after 3 tries"
    )


if __name__ == "__main__":
    policy = input("Policy: ")
    print(extract(policy))
