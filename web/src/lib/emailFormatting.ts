/** Keep this plain-text template in sync with llm/email_formatting.py. */
const GREETING = "Hi,";
export const EMAIL_CLOSING = "Best wishes,\nHusky Help Desk";

export function emailBody(text: string): string {
  let body = text.replace(/\r\n/g, "\n").trim();
  if (body.startsWith(`${GREETING}\n`)) body = body.slice(GREETING.length).trim();
  if (body === EMAIL_CLOSING || body.endsWith(`\n\n${EMAIL_CLOSING}`)) {
    body = body.slice(0, -EMAIL_CLOSING.length).trimEnd();
  }
  return body;
}

export function formatEmailReply(text: string): string {
  const body = emailBody(text);
  return body ? `${GREETING}\n\n${body}\n\n${EMAIL_CLOSING}` : "";
}
