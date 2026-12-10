"""Deterministic email greeting and signature; no model calls or private data."""

GREETING = "Hi,"
CLOSING = "Best wishes,\nHusky Help Desk"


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
