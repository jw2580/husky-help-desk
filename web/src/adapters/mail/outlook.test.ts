import { describe, expect, it, vi } from "vitest";
import { ChromeBridgeAdapter } from "./chromeBridge";
import { MockInboxAdapter } from "./mock";
import { OutlookWebAdapter } from "./outlook";

function renderOutlookDom(opts: {
  subject: string;
  senderEmail: string;
  time: string;
  body: string;
  withComposer?: boolean;
}) {
  document.body.innerHTML = `
    <div role="main">
      <div role="heading" aria-level="2">${opts.subject}</div>
      <div data-test-id="sender">
        <span title="${opts.senderEmail}">Student &lt;${opts.senderEmail}&gt;</span>
      </div>
      <time datetime="${opts.time}">${opts.time}</time>
      <div aria-label="Message body">${opts.body}</div>
      ${
        opts.withComposer
          ? `<div contenteditable="true" role="textbox" aria-label="Message body, press Alt+F10 to exit"></div>
             <button type="button" aria-label="Send" id="outlook-send-btn">Send</button>`
          : ""
      }
    </div>
  `;
}

describe("OutlookWebAdapter (AC-M2-01, AC-M2-02)", () => {
  it("returns null when no reading pane is rendered", async () => {
    document.body.innerHTML = `<div id="empty">Nothing selected</div>`;
    const adapter = new OutlookWebAdapter(document);
    expect(await adapter.readActiveEmail()).toBeNull();
  });

  it("reads ActiveEmail fields from Outlook Web DOM", async () => {
    renderOutlookDom({
      subject: "Official transcript cost",
      senderEmail: "maya.chen@example.com",
      time: "2026-12-02 09:00",
      body: "How much does an official UW transcript cost?",
    });
    const adapter = new OutlookWebAdapter(document);
    const active = await adapter.readActiveEmail();
    expect(active).toEqual({
      subject: "Official transcript cost",
      email_id: "maya.chen@example.com",
      time: "2026-12-02 09:00",
      body: "How much does an official UW transcript cost?",
    });
  });

  it("inserts plain text safely without executing HTML and never clicks Send", async () => {
    renderOutlookDom({
      subject: "Fee",
      senderEmail: "a@example.com",
      time: "2026-12-02 09:00",
      body: "Question",
      withComposer: true,
    });
    const sendClick = vi.fn();
    document.getElementById("outlook-send-btn")?.addEventListener("click", sendClick);

    const adapter = new OutlookWebAdapter(document);
    const malicious = 'Hello <img src=x onerror="window.__xss=1"><script>window.__xss=2</script>';
    const result = await adapter.insertReplyDraft(malicious);

    expect(result).toEqual({ ok: true, method: "composer" });
    const composer = document.querySelector('[contenteditable="true"][role="textbox"]')!;
    expect(composer.querySelector("img")).toBeNull();
    expect(composer.querySelector("script")).toBeNull();
    expect(composer.textContent).toBe(malicious);
    expect(await adapter.readComposeDraft()).toBe(malicious);
    expect(sendClick).not.toHaveBeenCalled();
  });

  it("returns failed when no composer is open", async () => {
    renderOutlookDom({
      subject: "Fee",
      senderEmail: "a@example.com",
      time: "2026-12-02 09:00",
      body: "Question",
      withComposer: false,
    });
    const adapter = new OutlookWebAdapter(document);
    const result = await adapter.insertReplyDraft("Draft text");
    expect(result.ok).toBe(false);
    expect(result.method).toBe("failed");
  });

  it("emits once when active email changes in DOM", async () => {
    vi.useFakeTimers();
    try {
      renderOutlookDom({
        subject: "First",
        senderEmail: "one@example.com",
        time: "2026-12-02 09:00",
        body: "Body 1",
      });
      const adapter = new OutlookWebAdapter(document, 100);
      const listener = vi.fn();
      const unsub = adapter.subscribeToEmailChange(listener);

      renderOutlookDom({
        subject: "Second",
        senderEmail: "two@example.com",
        time: "2026-12-02 10:00",
        body: "Body 2",
      });
      await vi.advanceTimersByTimeAsync(150);

      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith({
        subject: "Second",
        email_id: "two@example.com",
        time: "2026-12-02 10:00",
        body: "Body 2",
      });
      unsub();
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads latest thread message, preserves newlines, keeps missing timestamp stable, and detects attribute updates", async () => {
    vi.useFakeTimers();
    try {
      document.body.innerHTML = `
        <div role="main">
          <div aria-label="Reading Pane">
            <div role="heading" aria-level="2">Thread subject</div>
            <div data-test-id="sender"><span title="older@example.com">older@example.com</span></div>
            <div aria-label="Message body">Older message</div>
            <div data-test-id="sender"><span title="latest@example.com">latest@example.com</span></div>
            <div aria-label="Message body">Latest reply</div>
            <div contenteditable="true" role="textbox"></div>
          </div>
        </div>
      `;
      const adapter = new OutlookWebAdapter(document, 50);
      const listener = vi.fn();
      const unsub = adapter.subscribeToEmailChange(listener);

      const active = await adapter.readActiveEmail();
      expect(active?.email_id).toBe("latest@example.com");
      expect(active?.body).toBe("Latest reply");
      expect(active?.time).toBe("");

      // Advancing clock + typing in composer must NOT emit spurious email change.
      vi.advanceTimersByTime(120_000);
      await adapter.insertReplyDraft("Line one\nLine two");
      await vi.advanceTimersByTimeAsync(100);
      expect(listener).not.toHaveBeenCalled();
      expect(await adapter.readComposeDraft()).toBe("Line one\nLine two");

      // Reused node attribute mutation updates active email.
      const senderSpan = document.querySelectorAll('[data-test-id="sender"] span')[1];
      senderSpan.setAttribute("title", "updated@example.com");
      await vi.advanceTimersByTimeAsync(100);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener.mock.calls[0][0].email_id).toBe("updated@example.com");
      unsub();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("ChromeBridgeAdapter cross-tab isolation", () => {
  it("ignores HHD_EMAIL_CHANGED messages from inactive background tabs", async () => {
    let messageHandler: ((msg: unknown, sender: chrome.runtime.MessageSender) => void) | undefined;
    const fakeChrome = {
      tabs: {
        query: vi.fn().mockResolvedValue([{ id: 10, windowId: 1, active: true }]),
        sendMessage: vi.fn(),
        onActivated: { addListener: vi.fn(), removeListener: vi.fn() },
        onUpdated: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      runtime: {
        onMessage: {
          addListener: vi.fn((fn) => {
            messageHandler = fn;
          }),
          removeListener: vi.fn(),
        },
      },
    };
    vi.stubGlobal("chrome", fakeChrome);
    try {
      const bridge = new ChromeBridgeAdapter();
      const listener = vi.fn();
      const unsub = bridge.subscribeToEmailChange(listener);
      await Promise.resolve();

      messageHandler?.(
        {
          type: "HHD_EMAIL_CHANGED",
          email: { time: "", email_id: "bg@example.com", subject: "BG", body: "BG" },
        },
        { tab: { id: 99, windowId: 1, active: false } as chrome.tabs.Tab },
      );
      expect(listener).not.toHaveBeenCalled();

      const activeMail = { time: "", email_id: "fg@example.com", subject: "FG", body: "FG" };
      messageHandler?.(
        { type: "HHD_EMAIL_CHANGED", email: activeMail },
        { tab: { id: 10, windowId: 1, active: true } as chrome.tabs.Tab },
      );
      expect(listener).toHaveBeenCalledWith(activeMail);
      unsub();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("MockInboxAdapter", () => {
  it("tracks active email switching and draft insertion", async () => {
    const onInsert = vi.fn();
    const adapter = new MockInboxAdapter(
      {
        subject: "Init",
        email_id: "init@example.com",
        time: "2026-12-01 08:00",
        body: "Hello",
      },
      onInsert,
    );
    const listener = vi.fn();
    const unsub = adapter.subscribeToEmailChange(listener);

    const next = {
      subject: "Next",
      email_id: "next@example.com",
      time: "2026-12-01 09:00",
      body: "World",
    };
    adapter.setActiveEmail(next);
    expect(listener).toHaveBeenCalledWith(next);
    expect(await adapter.readActiveEmail()).toEqual(next);

    const inserted = await adapter.insertReplyDraft("Reply body");
    expect(inserted).toEqual({ ok: true, method: "composer" });
    expect(onInsert).toHaveBeenCalledWith("Reply body");
    expect(await adapter.readComposeDraft()).toBe("Reply body");
    unsub();
  });
});
