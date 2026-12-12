"""HHD.B Privacy: hides personal details before a question reaches the later tools.

Function: redact(text, *, original_text=None)

Input:
    text (str): a student's question in English.
    original_text (str, optional): the original message when the question was translated.
    Sample: "I am Sam Lee, student number 2412345. How do I reset my UW NetID password?"

Output (dict):
    redacted_text (str): the text with each item replaced by [NAME], [STUDENT_NUMBER], [PHONE] or [EMAIL].
                         Names of UW offices, websites and systems (such as MyUW) stay.
    items_hidden (int): how many items were hidden.
    private_data (dict): original hidden values grouped by names, student_numbers, phones and emails.
    Sample: {"redacted_text": "I am [NAME], student number [STUDENT_NUMBER]. How do I reset my UW NetID password?",
             "items_hidden": 2,
             "private_data": {"names": ["Sam Lee"], "student_numbers": ["2412345"], "phones": [], "emails": []}}

Raises ValueError if the LLM's answer can't be used.
Test it: python3 llm/privacy.py      Score it: python3 score.py privacy
"""
import re

# This lets the file work both as "python3 llm/privacy.py" and as "from llm.privacy import ...".
if __package__:
    from .provider import generate_json
    from .utils import read_json
else:
    from provider import generate_json
    from utils import read_json

PLACEHOLDERS = {"names": "[NAME]", "student_numbers": "[STUDENT_NUMBER]", "phones": "[PHONE]", "emails": "[EMAIL]"}
# Limit repeated entries as well as enforcing the JSON shape during generation.
PRIVACY_SCHEMA = {
    "type": "object",
    "properties": {
        key: {"type": "array", "items": {"type": "string"}, "maxItems": 40}
        for key in (*PLACEHOLDERS, "uw_terms")
    },
    "required": [*PLACEHOLDERS, "uw_terms"],
    "additionalProperties": False,
}
# The LLM sometimes lists these words as names. They are never names, so never hide them.
NOT_NAMES = ["someone", "somebody", "anyone", "everyone", "nobody", "neighbor", "neighbors",
             "owner", "resident", "residents", "we", "they", "i", "me", "my",
             "thanks", "regards", "sincerely", "gracias", "saludos", "谢谢"]
PROTECTED_TERMS = [
    "MyUW", "UW NetID", "Duo", "FAFSA", "Canvas", "Workday", "Husky Card",
    "Parchment", "StarRez", "ISS", "MyISSS", "WASFA",
    "UW Registrar", "HuskyHelpDesk", "University of Washington", "UW-IT",
    "Office of the University Registrar", "International Student Services",
    "Office of Student Financial Aid", "Housing & Food Services",
]

# These patterns back up the model for clearly formatted contact information.
# Student numbers require a label so ordinary fees, dates and reference codes stay.
EMAIL_PATTERN = re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.IGNORECASE)
SIGNATURE_NAME = re.compile(
    r"^[ \t]*(?:(?:thanks|thank you)(?: for [^.!?\r\n]+)?|best(?: wishes| regards)?|"
    r"(?:kind |warm )?regards|sincerely|gracias|saludos|谢谢)[,.!，。！]?[ \t]*\r?\n\s*"
    r"([^\W\d_]+(?:[-'’][^\W\d_]+)*)\s*\Z", re.IGNORECASE | re.MULTILINE
)
STUDENT_NUMBER_PATTERN = re.compile(
    r"\b(?:student\s*(?:(?:identification\s+)?(?:id|number|no\.?|#))|UW\s+id|my\s+id)"
    r"\s*(?:is\s*|[:#=]\s*)?([0-9]{7})(?!\w)", re.IGNORECASE
)
PHONE_PATTERN = re.compile(
    r"(?<![\w$])(?:\+?1[ .-]?)?(?:\([2-9][0-9]{2}\)|[2-9][0-9]{2})"
    r"[ .-]?[2-9][0-9]{2}[ .-]?[0-9]{4}(?![\w-])"
)
PHONE_LABEL = re.compile(
    r"(?:phone(?:\s+number)?|mobile|telephone|tel|call(?:\s+me)?|text(?:\s+me)?)"
    r"\s*(?:is|at|:|#)?\s*$", re.IGNORECASE
)
NONPRIVATE_NUMBER_LABEL = re.compile(
    r"(?:\$\s*|(?:reference(?:\s+(?:code|number|id))?|(?:support\s+)?ticket"
    r"(?:\s+(?:number|id))?|SLN|error(?:\s+code)?)\s*(?:is|:|#|=)?\s*)$",
    re.IGNORECASE,
)


instruction = """You are a privacy assistant for the University of Washington
HuskyHelpDesk. Identify personal information in student questions so that
it can be hidden before the question reaches the later tools.
Only identify the information. Do not rewrite the question."""


context = """Find these four types of personal information:
1. names: Full names or clearly identified personal names.
2. student_numbers: Student identification numbers.
3. phones: Personal telephone numbers.
4. emails: Personal email addresses.

Also identify uw_terms: names of University of Washington offices,
websites, services and systems.

Rules:
- Copy each identified item exactly as it appears in the question.
- Do not include surrounding punctuation or extra words.
- Do not invent information that is not present.
- Do not classify UW terms as personal names.
- Preserve terms such as MyUW, UW NetID, Duo, FAFSA, Canvas,
  Workday, Husky Card, and UW Registrar.
- Do not classify ordinary words or pronouns as names.
- Personal names may be lowercase or written in any script, including Chinese.
- Dates, fees, course SLNs, error codes, reference codes and ticket numbers are not personal information.
- List each item once. uw_terms must also be copied from the question; do not add examples that are absent.
- If a category has no matches, return an empty list.
- Return all five lists, even when they are empty."""


examples = """Example 1:
Question: I am Lee Park and my email is lee.park@example.com.
I cannot log in to MyUW.
Output:
{"names": ["Lee Park"],
"student_numbers": [],
"phones": [],
"emails": ["lee.park@example.com"],
"uw_terms": ["MyUW"]}

Example 2:
Question: My student number is 2412345. How do I reset my UW NetID?
Output:
{"names": [],
"student_numbers": ["2412345"],
"phones": [],
"emails": [],
"uw_terms": ["UW NetID"]}

Example 3:
Question: Can someone help me access Duo and FAFSA?
Output:
{"names": [],
"student_numbers": [],
"phones": [],
"emails": [],
"uw_terms": ["Duo", "FAFSA"]}

Example 4:
Question: I am Jordan Example. Call me at 206-555-0123
about my Canvas account.
Output:
{"names": ["Jordan Example"],
"student_numbers": [],
"phones": ["206-555-0123"],
"emails": [],
"uw_terms": ["Canvas"]}

Example 5:
Question: My name is 张伟. My friend is li wei. We use MyUW.
Output:
{"names": ["张伟", "li wei"],
"student_numbers": [],
"phones": [],
"emails": [],
"uw_terms": ["MyUW"]}

Example 6:
Question: Does UW Registrar explain the $1000 fee due on January 22, 2027?
My reference code is 7654321 and ticket number is 4255550142.
Output:
{"names": [], "student_numbers": [], "phones": [], "emails": [],
"uw_terms": ["UW Registrar"]}"""


output_format = """Return only a valid JSON object with exactly these five keys:
{
  "names": [],
  "student_numbers": [],
  "phones": [],
  "emails": [],
  "uw_terms": []
}

Each value must be a list of strings.
Do not include explanations, Markdown or additional text."""



def build_prompt(text):
    prompt = f"""<instruction>{instruction}</instruction>
<context>{context}</context>
<examples>{examples}</examples>
<output_format>{output_format}</output_format>
<query>Question: {text}
Output:</query>"""
    return prompt


def should_hide(item, key, text, uw_terms):
    # Only process strings that actually appear in the question.
    if not isinstance(item, str):
        return False

    if not item or item not in text:
        return False

    if key in ("student_numbers", "phones"):
        occurrences = list(re.finditer(r"(?<!\w)" + re.escape(item) + r"(?!\w)", text))
        if occurrences and all(NONPRIVATE_NUMBER_LABEL.search(text[:match.start()]) for match in occurrences):
            return False

    # UW terms protect names, not personal emails or phone numbers.
    if key == "names":
        # Match complete words: Al is a name, not part of International.
        for term in list(uw_terms) + PROTECTED_TERMS:
            if not isinstance(term, str) or not term:
                continue
            item_in_term = re.search(r"(?<!\w)" + re.escape(item) + r"(?!\w)", term, re.IGNORECASE)
            term_in_item = re.search(r"(?<!\w)" + re.escape(term) + r"(?!\w)", item, re.IGNORECASE)
            if item_in_term or term_in_item:
                return False

    if key == "names":
        if item.lower() in NOT_NAMES:
            return False

        if not any(char.isalpha() for char in item):
            return False

        # Keep the old single-initial guard, but allow names in uncased scripts.
        if len(item) == 1 and item.lower() != item.upper():
            return False

    elif key == "emails":
        if "@" not in item:
            return False

    # checks that the entire student ID consists of exactly seven digits, standard for UW ids
    # rather than just counting the digits inside a longer string, since need exactly 7 consecutive digits only
    elif key == "student_numbers":
        if len(item) != 7 or not item.isdigit():
            return False

    elif key == "phones":
        digits = ""

        for char in item:
            if char.isdigit():
                digits += char

        if not 10 <= len(digits) <= 15 or not re.fullmatch(r"[+0-9().\s-]+", item):
            return False

    return True


def formatted_private_data(text):
    """Find unambiguous email, student-number and phone formats the model missed."""
    result = {key: [] for key in PLACEHOLDERS}
    result["emails"] = EMAIL_PATTERN.findall(text)
    result["student_numbers"] = STUDENT_NUMBER_PATTERN.findall(text)
    for match in PHONE_PATTERN.finditer(text):
        number = match.group()
        # Bare ten-digit reference codes are not necessarily phone numbers.
        if any(char in number for char in "()+ .-") or PHONE_LABEL.search(text[:match.start()]):
            result["phones"].append(number)
    return result


def mask_stored_signature(text, body, private_data):
    """Protect older mailbox records on read without re-running triage or changing reviews."""
    match = SIGNATURE_NAME.search(text)
    if not match or not should_hide(match[1], "names", text, []):
        return text, private_data
    name = match[1]
    masked = re.sub(r"(?<!\w)" + re.escape(name) + r"(?!\w)", PLACEHOLDERS["names"], text)
    original = SIGNATURE_NAME.search(body)
    if original and should_hide(original[1], "names", body, []):
        names = list(dict.fromkeys([*private_data.get("names", []), original[1]]))
        private_data = {**private_data, "names": names}
    return masked, private_data


def redact(text, *, original_text=None):
    translated = original_text is not None and original_text != text
    extraction_text = original_text + "\n\n" + text if translated else text
    prompt = build_prompt(extraction_text)

    # Try up to three times to get a valid JSON response.
    for attempt in range(3):
        raw = generate_json(
            prompt,
            stage="privacy",
            schema=PRIVACY_SCHEMA,
            max_tokens=500,
            temperature=0,
        )

        answer = read_json(raw)

        required_keys = list(PLACEHOLDERS.keys()) + ["uw_terms"]

        valid = isinstance(answer, dict)

        if valid:
            for key in required_keys:
                if key not in answer or not isinstance(answer[key], list):
                    valid = False
                    break

                for item in answer[key]:
                    if not isinstance(item, str):
                        valid = False
                        break

                if not valid:
                    break

        if valid:
            break

        prompt += (
            "\nCorrection: Return only one compact JSON object with names, "
            "student_numbers, phones, emails and uw_terms. Each value must be "
            "a list of strings. Use [] for categories with no personal information."
        )

    else:
        raise ValueError("Could not get a valid privacy response")

    redacted_source = original_text if translated else text
    redacted_english = text
    items_hidden = 0
    uw_terms = answer["uw_terms"]

    # Keep track of the original private information.
    private_data = {
        "names": [],
        "student_numbers": [],
        "phones": [],
        "emails": []
    }

    # Collect valid personal details and their placeholders.
    replacements = []
    fallback = formatted_private_data(extraction_text)
    # A translation may omit or respell the final signature.
    for message in (original_text, text) if translated else (text,):
        signature = SIGNATURE_NAME.search(message)
        if signature:
            fallback["names"].append(signature.group(1))

    for key in PLACEHOLDERS:
        for item in dict.fromkeys(answer[key] + fallback[key]):
            if should_hide(item, key, extraction_text, uw_terms):
                replacements.append((item, PLACEHOLDERS[key], key))

    # Replace longer items first to avoid partial replacements.
    replacements.sort(key=lambda entry: len(entry[0]), reverse=True)

    for item, placeholder, key in replacements:
        pattern = re.escape(item)
        # Names in uncased scripts such as Chinese can touch adjacent words.
        if key != "names" or item.lower() != item.upper():
            pattern = r"(?<!\w)" + pattern + r"(?!\w)"
        redacted_source, count = re.subn(pattern, placeholder, redacted_source)
        if translated:
            redacted_english = re.sub(pattern, placeholder, redacted_english)
        items_hidden += count

        # Keep each original value once, and only if it was actually hidden.
        if count > 0 and item not in private_data[key]:
            private_data[key].append(item)

    return {
        "redacted_text": redacted_english if translated else redacted_source,
        "items_hidden": items_hidden,
        "private_data": private_data
    }


if __name__ == "__main__":
    text = input("Text: ")
    result = redact(text)
    print(result)
