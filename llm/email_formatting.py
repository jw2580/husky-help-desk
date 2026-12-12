"""Deterministic email greeting and signature; no model calls or private data."""

GREETING = "Hi,"
CLOSING = "Best wishes,\nHusky Help Desk"
OFFICE_NAMES = {
    "registrar": "Office of the University Registrar",
    "international_student": "International Student Services",
    "financial_aid": "Office of Student Financial Aid",
    "it": "UW-IT",
    "housing": "Housing & Food Services",
    "unknown": "appropriate UW office",
}


def referral_for(office):
    return f"A staff member at the {OFFICE_NAMES[office]} will help you with your request."


def is_standard_reply_sentence(sentence):
    """Recognize whole generated template sentences, never staff-added promises."""
    return sentence == "Thank you for reaching out." or any(
        sentence == referral_for(office) for office in OFFICE_NAMES
    )


def email_body(text):
    """Remove only our exact standard greeting and closing at the boundaries."""
    body = text.replace("\r\n", "\n").strip()
    if body.startswith(GREETING + "\n"):
        body = body[len(GREETING):].strip()
    if body == CLOSING or body.endswith("\n\n" + CLOSING):
        body = body[:-len(CLOSING)].rstrip()
    return body


def format_email_reply(text):
    """Wrap a nonempty reply body once, retaining its paragraphs and facts."""
    body = email_body(text)
    if not body:
        return ""
    return f"{GREETING}\n\n{body}\n\n{CLOSING}"
