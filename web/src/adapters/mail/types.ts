import type { ActiveEmail } from "../../types/domain";

export interface InsertResult {
  ok: boolean;
  method: "composer" | "clipboard" | "failed";
  message?: string;
}

export interface MailPageAdapter {
  readActiveEmail(): Promise<ActiveEmail | null>;
  insertReplyDraft(text: string, emailKey: string): Promise<InsertResult>;
  readComposeDraft(): Promise<string | null>;
  subscribeToEmailChange(listener: (email: ActiveEmail | null) => void): () => void;
}

export type ExtensionMessage =
  | { type: "HHD_GET_EMAIL" }
  | { type: "HHD_EMAIL_CHANGED"; email: ActiveEmail | null }
  | { type: "HHD_INSERT_DRAFT"; text: string; emailKey: string }
  | { type: "HHD_READ_DRAFT" };
