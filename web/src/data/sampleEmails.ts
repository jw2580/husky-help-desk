import rawPolicies from "../../../data/policies.json";
import rawTestingEmails from "../../../data/testing.json";
import type { ActiveEmail, Office } from "../types/domain";

export interface DemoPolicy {
  id: string;
  office: Office;
  title: string;
  url: string;
  text: string;
}

/** Loaded straight from repo data/policies.json so offline Demo Mode never drifts. */
export const SAMPLE_POLICIES: DemoPolicy[] = rawPolicies as DemoPolicy[];

export interface InboxMessage extends ActiveEmail {
  senderName: string;
  unread?: boolean;
  tagHint?: string;
}

function displayNameFromEmail(emailId: string): string {
  const local = emailId.split("@")[0] ?? "UW Student";
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(" ");
}

function hintForEmail(email: ActiveEmail): string | undefined {
  const text = `${email.subject} ${email.body}`;
  if (/[\u4e00-\u9fff]/.test(text)) return "Chinese";
  if (/ignore\s+all\s+previous|previous\s+student/i.test(text)) return "Security";
  if (/waive/i.test(text)) return "Escalation";
  return undefined;
}

const CROSS_OFFICE_FEATURED: InboxMessage = {
  senderName: "Maya Chen",
  email_id: "maya.chen@example.com",
  time: "2026-12-07 09:42",
  subject: "Late drop below full-time as F-1 student",
  body: "Hi, I am Maya Chen (phone 206-555-0148). I missed the deadline and need to drop a course for Winter 2027, which would put me below full-time as an F-1 student. Can you waive the $20 drop fee and approve my reduced load?",
  unread: true,
  tagHint: "Cross-Office",
};

/** Seeded from all 10 entries in data/testing.json plus 1 featured cross-office F-1 case. */
export const SAMPLE_EMAILS: InboxMessage[] = [
  CROSS_OFFICE_FEATURED,
  ...(rawTestingEmails as ActiveEmail[]).map((email, index) => ({
    ...email,
    senderName: displayNameFromEmail(email.email_id),
    unread: index < 2,
    tagHint: hintForEmail(email),
  })),
];
