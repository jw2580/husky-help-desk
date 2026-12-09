import { emailClientKey, type ActiveEmail } from "../../types/domain";
import type { InsertResult, MailPageAdapter } from "./types";

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

// Specific reading-pane selectors first so we don't match an outer message-list container.
const READING_PANE_SELECTORS = [
  '[aria-label="Reading Pane"]',
  '[data-app-section="ConversationContainer"]',
  '[role="main"]',
];

const SUBJECT_SELECTORS = [
  '[role="heading"][aria-level="2"]',
  '[role="heading"][aria-level="1"]',
  '[data-testid="subject-line"]',
  "span.allowTextSelection[role='heading']",
  "h1",
  "h2",
];

const SENDER_SELECTORS = [
  '[data-test-id="sender"] [title*="@"]',
  '[data-test-id="sender"]',
  'a[href^="mailto:"]',
  'span[title*="@"]',
  '[aria-label*="From:"]',
  '[data-testid="sender-name"]',
];

const TIME_SELECTORS = [
  "time[datetime]",
  "time",
  '[data-testid="SentReceivedSavedTime"]',
];

const BODY_SELECTORS = [
  '[aria-label="Message body"]:not([contenteditable="true"])',
  '[role="document"][aria-label*="Message body"]',
  ".UniqueMessageBody",
  '[data-testid="message-body"]',
];

const COMPOSER_SELECTORS = [
  '[contenteditable="true"][role="textbox"][aria-label*="Message body"]',
  '[contenteditable="true"][role="textbox"]',
];

function firstMatch(root: ParentNode, selectors: string[]): Element | null {
  for (const selector of selectors) {
    const el = root.querySelector(selector);
    if (el) return el;
  }
  return null;
}

/** Prefer the latest message node in an expanded thread while staying single-email compatible. */
function lastMatch(root: ParentNode, selectors: string[]): Element | null {
  for (const selector of selectors) {
    const nodes = root.querySelectorAll(selector);
    if (nodes.length > 0) return nodes[nodes.length - 1];
  }
  return null;
}

function extractSenderEmail(root: ParentNode): string | null {
  for (const selector of SENDER_SELECTORS) {
    const nodes = root.querySelectorAll(selector);
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
      const el = nodes[i];
      const candidates = [
        el.getAttribute("title"),
        el.getAttribute("href")?.replace(/^mailto:/i, ""),
        el.getAttribute("aria-label"),
        el.textContent,
      ];
      for (const raw of candidates) {
        const match = raw?.match(EMAIL_RE);
        if (match) return match[0].toLowerCase();
      }
    }
  }
  return null;
}

function extractTime(root: ParentNode): string {
  const el = lastMatch(root, TIME_SELECTORS);
  // Keep missing timestamps empty & stable so unrelated DOM mutations never alter emailClientKey.
  if (!el) return "";
  return (el.getAttribute("datetime") || el.textContent || "").trim();
}

function readPlainTextWithNewlines(el: HTMLElement): string {
  const parts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push(node.textContent ?? "");
    } else if (node instanceof HTMLElement) {
      if (node.tagName === "BR") {
        parts.push("\n");
        return;
      }
      node.childNodes.forEach(walk);
    }
  };
  el.childNodes.forEach(walk);
  return parts.join("").trim();
}

function writePlainTextSafely(doc: Document, composer: HTMLElement, text: string): void {
  const lines = text.split("\n");
  composer.replaceChildren();
  lines.forEach((line, idx) => {
    if (idx > 0) composer.appendChild(doc.createElement("br"));
    composer.appendChild(doc.createTextNode(line));
  });
}

/**
 * Isolates all Outlook Web (outlook.office.com / outlook.live.com) DOM reads and writes.
 * Never uses innerHTML and never triggers Outlook's Send button.
 */
export class OutlookWebAdapter implements MailPageAdapter {
  private readonly doc: Document;
  private readonly debounceMs: number;

  constructor(doc: Document = document, debounceMs = 250) {
    this.doc = doc;
    this.debounceMs = debounceMs;
  }

  private readSync(): ActiveEmail | null {
    const pane = firstMatch(this.doc, READING_PANE_SELECTORS);
    if (!pane) return null;

    const subjectEl = firstMatch(pane, SUBJECT_SELECTORS);
    const bodyEl = lastMatch(pane, BODY_SELECTORS);
    const sender = extractSenderEmail(pane);

    const subject = (subjectEl?.textContent || "").trim();
    const body = (bodyEl?.textContent || "").trim();
    if (!sender || !body) return null;

    return {
      time: extractTime(pane),
      email_id: sender,
      subject,
      body,
    };
  }

  async readActiveEmail(): Promise<ActiveEmail | null> {
    return this.readSync();
  }

  private findComposer(): HTMLElement | null {
    const el = firstMatch(this.doc, COMPOSER_SELECTORS);
    return el instanceof HTMLElement ? el : null;
  }

  async readComposeDraft(): Promise<string | null> {
    const composer = this.findComposer();
    if (!composer) return null;
    return readPlainTextWithNewlines(composer);
  }

  async insertReplyDraft(text: string): Promise<InsertResult> {
    const composer = this.findComposer();
    if (!composer) {
      return {
        ok: false,
        method: "failed",
        message: "Open a Reply box in Outlook first, or copy the draft to clipboard.",
      };
    }

    composer.focus();
    // Strict text-node + <br> insertion preserves newlines without any HTML execution.
    writePlainTextSafely(this.doc, composer, text);
    composer.dispatchEvent(new Event("input", { bubbles: true }));
    composer.dispatchEvent(new Event("change", { bubbles: true }));
    return { ok: true, method: "composer" };
  }

  subscribeToEmailChange(listener: (email: ActiveEmail | null) => void): () => void {
    let lastKey = (() => {
      const initial = this.readSync();
      return initial ? emailClientKey(initial) : null;
    })();
    let timer: ReturnType<typeof setTimeout> | null = null;

    const check = () => {
      const next = this.readSync();
      const nextKey = next ? emailClientKey(next) : null;
      if (nextKey !== lastKey) {
        lastKey = nextKey;
        listener(next);
      }
    };

    const observer = new MutationObserver(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(check, this.debounceMs);
    });

    if (this.doc.body) {
      observer.observe(this.doc.body, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["title", "datetime", "aria-label"],
      });
    }

    return () => {
      if (timer) clearTimeout(timer);
      observer.disconnect();
    };
  }
}
