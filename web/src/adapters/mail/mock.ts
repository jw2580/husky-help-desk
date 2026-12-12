import type { ActiveEmail } from "../../types/domain";
import type { InsertResult, MailPageAdapter } from "./types";

/** Deterministic in-memory MailPageAdapter for the local Outlook sandbox and tests. */
export class MockInboxAdapter implements MailPageAdapter {
  private active: ActiveEmail | null;
  private composerOpen = true;
  private composerText = "";
  private readonly listeners = new Set<(email: ActiveEmail | null) => void>();
  private readonly onInsert?: (text: string) => void;

  constructor(initial: ActiveEmail | null = null, onInsert?: (text: string) => void) {
    this.active = initial;
    this.onInsert = onInsert;
  }

  setActiveEmail(email: ActiveEmail | null): void {
    this.active = email;
    this.composerText = "";
    for (const listener of this.listeners) {
      listener(email);
    }
  }

  setComposerState(opts: { open?: boolean; text?: string }): void {
    if (opts.open !== undefined) this.composerOpen = opts.open;
    if (opts.text !== undefined) this.composerText = opts.text;
  }

  async readActiveEmail(): Promise<ActiveEmail | null> {
    return this.active;
  }

  async readComposeDraft(): Promise<string | null> {
    return this.composerOpen ? this.composerText : null;
  }

  async insertReplyDraft(text: string): Promise<InsertResult> {
    if (!this.composerOpen) {
      return {
        ok: false,
        method: "failed",
        message: "Open a Reply box first or copy to clipboard.",
      };
    }
    this.composerText = text;
    this.onInsert?.(text);
    return { ok: true, method: "composer" };
  }

  subscribeToEmailChange(listener: (email: ActiveEmail | null) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
