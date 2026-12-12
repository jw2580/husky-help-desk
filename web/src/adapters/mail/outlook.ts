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
  '[role="heading"][aria-level="3"]:not([data-testid="SentReceivedSavedTime"])',
  "span.allowTextSelection[role='heading']",
  "h1",
  "h2",
];

const SENDER_SELECTORS = [
  '[data-test-id="sender"] [title*="@"]',
  '[data-test-id="sender"]',
  '[aria-label^="From:"]',
  '[data-testid="sender-name"]',
  'a[href^="mailto:"]',
  'span[title*="@"]',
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

const COMPOSER = '[contenteditable="true"][role="textbox"]';
const MESSAGE_CARD = '[aria-label="Email message"]';
const BODY = BODY_SELECTORS.join(",");

function firstMatch(root: ParentNode, selectors: string[]): Element | null {
  for (const selector of selectors) {
    const el = root.querySelector(selector);
    if (el) return el;
  }
  return null;
}

const STAFF_CLOSING_RE = /best wishes,\s*\n+\s*husky help desk\s*$/i;

function isDraftMessageCard(el: Element): boolean {
  const card = el.closest(MESSAGE_CARD);
  if (!card) return false;
  return Array.from(card.querySelectorAll('[role="heading"]')).some(
    (heading) => (heading.textContent || "").trim() === "[Draft]",
  );
}

function isTrailingStaffReplyCard(el: Element, root: ParentNode): boolean {
  const card = el.closest(MESSAGE_CARD);
  if (!card) return false;
  const bodyEl = firstMatch(card, BODY_SELECTORS);
  if (!bodyEl) return false;
  if (!STAFF_CLOSING_RE.test(readVisibleMessageBody(bodyEl))) return false;
  // Only skip our own sent Husky Help Desk reply when an earlier incoming message exists in the thread.
  const cards = Array.from(root.querySelectorAll(MESSAGE_CARD));
  const idx = cards.indexOf(card);
  return idx > 0 && cards.slice(0, idx).some((prev) => !isDraftMessageCard(prev));
}

function latestBody(pane: Element): Element | undefined {
  return Array.from(pane.querySelectorAll(BODY)).reverse().find(
    (el) => !el.closest(COMPOSER) && !isDraftMessageCard(el) && !isTrailingStaffReplyCard(el, pane),
  );
}

function extractSender(root: Element): string | null {
  for (const selector of SENDER_SELECTORS) {
    const el = Array.from(root.querySelectorAll(selector)).reverse().find(
      (node) => !node.closest(BODY) && !node.closest(COMPOSER),
    );
    if (!el) continue;
    const label = el.getAttribute("aria-label") || el.textContent || "";
    for (const raw of [el.getAttribute("title"), el.getAttribute("href"), label, el.textContent]) {
      const match = raw?.match(EMAIL_RE);
      if (match) return match[0].toLowerCase();
    }
    // Same-tenant Outlook can expose only a display name in the From field.
    const name = label.replace(/^from:\s*/i, "").trim();
    if (name) return name;
  }
  return null;
}

function extractTime(root: Element): string {
  const el = Array.from(root.querySelectorAll(TIME_SELECTORS.join(","))).reverse().find(
    (node) => !node.closest(BODY) && !node.closest(COMPOSER),
  );
  // Keep missing timestamps empty & stable so unrelated DOM mutations never alter emailClientKey.
  if (!el) return "";
  return (el.getAttribute("datetime") || el.textContent || "").trim();
}

function readVisibleMessageBody(el: Element | DocumentFragment): string {
  const parts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push(node.textContent ?? "");
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const tag = (node as Element).tagName;
      if (tag === "STYLE" || tag === "SCRIPT" || tag === "NOSCRIPT") return;
      if (tag === "BR") {
        parts.push("\n");
        return;
      }
      node.childNodes.forEach(walk);
    }
  };
  el.childNodes.forEach(walk);
  return parts.join("").trim();
}

function findQuotedThreadMarker(composer: HTMLElement): Node | null {
  const quoted = composer.querySelector("#divRplyFwdMsg");
  if (!quoted) return null;
  // Walk up to the direct child of composer containing #divRplyFwdMsg.
  let marker: Node = quoted;
  while (marker.parentNode && marker.parentNode !== composer) {
    marker = marker.parentNode;
  }
  if (marker.parentNode !== composer) return null;
  // Include an immediately preceding <hr> divider so it stays attached to the quoted thread.
  const prev = marker.previousSibling;
  if (prev instanceof HTMLElement && prev.tagName === "HR") {
    return prev;
  }
  return marker;
}

function quotesMessage(composer: HTMLElement, email: ActiveEmail): boolean {
  const marker = findQuotedThreadMarker(composer);
  if (!marker) return false;
  const quote = composer.ownerDocument.createRange();
  quote.selectNodeContents(composer);
  quote.setStartBefore(marker);
  const normalize = (text: string) => text.replace(/\s+/g, " ").trim();
  return normalize(readVisibleMessageBody(quote.cloneContents())).includes(normalize(email.body));
}

function readPlainTextWithNewlines(el: HTMLElement): string {
  const marker = findQuotedThreadMarker(el);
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
  for (const child of Array.from(el.childNodes)) {
    if (child === marker) break;
    walk(child);
  }
  return parts.join("").trim();
}

function writePlainTextSafely(doc: Document, composer: HTMLElement, text: string): void {
  const lines = text.split("\n");
  const marker = findQuotedThreadMarker(composer);
  const frag = doc.createDocumentFragment();
  lines.forEach((line, idx) => {
    if (idx > 0) frag.appendChild(doc.createElement("br"));
    frag.appendChild(doc.createTextNode(line));
  });
  if (marker) {
    while (composer.firstChild && composer.firstChild !== marker) {
      composer.removeChild(composer.firstChild);
    }
    frag.appendChild(doc.createElement("br"));
    frag.appendChild(doc.createElement("br"));
    composer.insertBefore(frag, marker);
    return;
  }
  composer.replaceChildren(frag);
}

/**
 * Isolates all Outlook Web DOM reads and writes.
 * Never uses innerHTML and never triggers Outlook's Send button.
 */
export class OutlookWebAdapter implements MailPageAdapter {
  private readonly doc: Document;
  private readonly debounceMs: number;
  private lastActiveEmail: ActiveEmail | null = null;

  constructor(doc: Document = document, debounceMs = 250) {
    this.doc = doc;
    this.debounceMs = debounceMs;
  }

  private readSync(): ActiveEmail | null {
    const pane = firstMatch(this.doc, READING_PANE_SELECTORS);
    if (!pane) return null;

    const subjectEl = firstMatch(pane, SUBJECT_SELECTORS);
    const bodyEl = latestBody(pane);
    if (!bodyEl) return null;
    const message = bodyEl.closest(MESSAGE_CARD) ?? pane;
    const sender = extractSender(message);

    const subject = (subjectEl?.textContent || "").trim();
    const body = readVisibleMessageBody(bodyEl);
    if (!sender || !body) return null;

    return {
      time: extractTime(message),
      email_id: sender,
      subject,
      body,
    };
  }

  private readActiveOrComposing(): ActiveEmail | null {
    const current = this.readSync();
    if (current) {
      this.lastActiveEmail = current;
      return current;
    }
    // Narrow Outlook panes temporarily replace the Reading Pane with the Reply composer.
    const composer = this.findComposer();
    if (this.lastActiveEmail && composer && quotesMessage(composer, this.lastActiveEmail)) {
      return this.lastActiveEmail;
    }
    this.lastActiveEmail = null;
    return null;
  }

  async readActiveEmail(): Promise<ActiveEmail | null> {
    return this.readActiveOrComposing();
  }

  private findComposer(): HTMLElement | null {
    const pane = firstMatch(this.doc, READING_PANE_SELECTORS);
    const editors = pane?.querySelectorAll<HTMLElement>(COMPOSER);
    if (!pane || editors?.length !== 1) return null;
    const editor = editors[0];
    const card = editor.closest(MESSAGE_CARD);
    if (card && card !== latestBody(pane)?.closest(MESSAGE_CARD)) return null;
    return editor;
  }

  async readComposeDraft(): Promise<string | null> {
    const composer = this.findComposer();
    if (!composer) return null;
    return readPlainTextWithNewlines(composer);
  }

  private async openReply(): Promise<HTMLElement | null> {
    const pane = firstMatch(this.doc, READING_PANE_SELECTORS);
    if (!pane || pane.querySelector(COMPOSER)) return null;
    const body = latestBody(pane);
    if (!body) return null;
    const message = body.closest(MESSAGE_CARD) ?? pane;
    const trigger = Array.from(
      message.querySelectorAll<HTMLElement>('button, [role="menuitem"], [role="button"]'),
    ).find((el) => {
      const label = (el.getAttribute("aria-label") || el.textContent || "").trim();
      return /^reply$/i.test(label) && !el.closest(BODY) && !el.matches(':disabled, [aria-disabled="true"]');
    });
    if (!trigger) return null;
    trigger.click();
    const deadline = Date.now() + 1500;
    while (Date.now() < deadline) {
      const opened = this.findComposer();
      if (opened) return readPlainTextWithNewlines(opened) ? null : opened;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return null;
  }

  async insertReplyDraft(text: string, emailKey?: string): Promise<InsertResult> {
    const failed: InsertResult = {
      ok: false, method: "failed", message: "Check the selected message and open a single Reply box in Outlook.",
    };
    const active = this.readActiveOrComposing();
    if (!active) return failed;
    const expected = emailKey ?? emailClientKey(active);
    if (emailClientKey(active) !== expected) return failed;

    const composer = this.findComposer() ?? await this.openReply();
    const current = this.readActiveOrComposing();
    if (!composer || composer !== this.findComposer() || !current || emailClientKey(current) !== expected) {
      return failed;
    }

    if (findQuotedThreadMarker(composer) && !quotesMessage(composer, current)) return failed;

    composer.focus();
    // Strict text-node + <br> insertion preserves newlines without any HTML execution.
    writePlainTextSafely(this.doc, composer, text);
    composer.dispatchEvent(new Event("input", { bubbles: true }));
    composer.dispatchEvent(new Event("change", { bubbles: true }));
    return { ok: true, method: "composer" };
  }

  subscribeToEmailChange(listener: (email: ActiveEmail | null) => void): () => void {
    let lastKey = (() => {
      const initial = this.readActiveOrComposing();
      return initial ? emailClientKey(initial) : null;
    })();
    let timer: ReturnType<typeof setTimeout> | null = null;

    const check = () => {
      const next = this.readActiveOrComposing();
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
