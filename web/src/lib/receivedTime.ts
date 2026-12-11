import type { EmailRecord } from "../types/domain";

type TimedRecord = Pick<EmailRecord, "time" | "created_at">;

/** Legacy mailbox timestamps have a space between the local date and time. */
export function receivedTimeMs(record: TimedRecord): number {
  const received = Date.parse(record.time.trim().replace(/^(\d{4}-\d{2}-\d{2}) /, "$1T"));
  if (Number.isFinite(received)) return received;
  return Date.parse(record.created_at ?? "");
}

export function newestReceivedFirst(a: EmailRecord, b: EmailRecord): number {
  const left = receivedTimeMs(a);
  const right = receivedTimeMs(b);
  if (!Number.isFinite(left)) return Number.isFinite(right) ? 1 : b.id - a.id;
  if (!Number.isFinite(right)) return -1;
  return right - left || b.id - a.id;
}
