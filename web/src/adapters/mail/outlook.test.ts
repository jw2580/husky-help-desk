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

  it("reads outlook.cloud.microsoft DOM with level-3 subject, display-name sender, and embedded style tags", async () => {
    document.body.innerHTML = `
      <main aria-label="Reading Pane">
        <div>
          <span role="heading" aria-level="3">[HHD Test] Official UW transcript question</span>
          <span role="button" aria-label="From: Maya Chen"><div><span>Maya Chen</span></div></span>
          <div role="heading" aria-level="3" data-testid="SentReceivedSavedTime">Fri 12/11/2026 7:28 PM</div>
          <div role="document" aria-label="Message body">
            <style><!-- .rps_49be p {margin-top:0; margin-bottom:0} --></style>
            <div>Hi, how much does an official UW transcript cost?</div>
          </div>
        </div>
      </main>
    `;
    const adapter = new OutlookWebAdapter(document);
    expect(await adapter.readActiveEmail()).toEqual({
      subject: "[HHD Test] Official UW transcript question",
      email_id: "Maya Chen",
      time: "Fri 12/11/2026 7:28 PM",
      body: "Hi, how much does an official UW transcript cost?",
    });
  });

  it("ignores trailing [Draft] message cards when reading latest body and timestamp", async () => {
    document.body.innerHTML = `
      <main aria-label="Reading Pane">
        <div>
          <span role="heading" aria-level="3">[HHD Test] Official UW transcript question</span>
          <div aria-label="Email message">
            <span role="button" aria-label="From: Maya Chen"><span>Maya Chen</span></span>
            <div role="heading" aria-level="3" data-testid="SentReceivedSavedTime">Fri 12/11/2026 7:28 PM</div>
            <div role="document" aria-label="Message body">Hi, how much does an official UW transcript cost?</div>
          </div>
          <div aria-label="Email message">
            <div role="heading" aria-level="3">[Draft]</div>
            <div role="heading" aria-level="3" data-testid="SentReceivedSavedTime">Saved: Fri 12/11/2026 7:29 PM</div>
            <div role="document" aria-label="Message body"></div>
          </div>
        </div>
      </main>
    `;
    const adapter = new OutlookWebAdapter(document);
    expect(await adapter.readActiveEmail()).toEqual({
      subject: "[HHD Test] Official UW transcript question",
      email_id: "Maya Chen",
      time: "Fri 12/11/2026 7:28 PM",
      body: "Hi, how much does an official UW transcript cost?",
    });
  });

  it("keeps the active email when narrow Outlook switches to a full-pane Reply composer and preserves quoted thread on insert", async () => {
    vi.useFakeTimers();
    try {
      renderOutlookDom({
        subject: "[HHD Test] Transcript",
        senderEmail: "maya.chen@example.com",
        time: "Fri 12/11/2026 7:28 PM",
        body: "How much is a transcript?",
      });
      const adapter = new OutlookWebAdapter(document, 50);
      const listener = vi.fn();
      const unsub = adapter.subscribeToEmailChange(listener);

      // Outlook replaces the reading pane with the full-pane Reply composer containing #divRplyFwdMsg.
      document.body.innerHTML = `
        <main aria-label="Reading Pane">
          <div contenteditable="true" role="textbox" aria-label="Message body">
            <div><br></div>
            <hr>
            <div id="divRplyFwdMsg"><b>From:</b> Maya Chen</div>
            <div>How much is a transcript?</div>
          </div>
        </main>
      `;
      await vi.advanceTimersByTimeAsync(100);
      expect(listener).not.toHaveBeenCalled();
      expect((await adapter.readActiveEmail())?.email_id).toBe("maya.chen@example.com");

      const inserted = await adapter.insertReplyDraft("Hi,\n\nIt costs $13.\n\nBest wishes,\nHusky Help Desk");
      expect(inserted).toEqual({ ok: true, method: "composer" });
      expect(document.getElementById("divRplyFwdMsg")).not.toBeNull();
      expect(await adapter.readComposeDraft()).toBe("Hi,\n\nIt costs $13.\n\nBest wishes,\nHusky Help Desk");

      // Closing the composer with no reading pane emits null.
      document.body.innerHTML = `<main aria-label="Reading Pane">Nothing is selected</main>`;
      await vi.advanceTimersByTimeAsync(100);
      expect(listener).toHaveBeenCalledWith(null);
      unsub();
    } finally {
      vi.useRealTimers();
    }
  });

  it("ignores trailing sent Husky Help Desk replies so staff replies are not re-analyzed as student questions", async () => {
    document.body.innerHTML = `
      <main aria-label="Reading Pane">
        <div>
          <span role="heading" aria-level="3">[HHD Test] Official UW transcript question</span>
          <div aria-label="Email message">
            <span role="button" aria-label="From: Maya Chen"><span>Maya Chen</span></span>
            <div role="heading" aria-level="3" data-testid="SentReceivedSavedTime">Fri 12/11/2026 7:28 PM</div>
            <div role="document" aria-label="Message body">Hi, how much does an official UW transcript cost?</div>
          </div>
          <div aria-label="Email message">
            <span role="button" aria-label="From: Maya Chen"><span>Maya Chen</span></span>
            <div role="heading" aria-level="3" data-testid="SentReceivedSavedTime">Fri 12/11/2026 7:46 PM</div>
            <div role="document" aria-label="Message body">Hi,<br><br>An official transcript costs $13.<br><br>Best wishes,<br>Husky Help Desk</div>
          </div>
        </div>
      </main>
    `;
    const adapter = new OutlookWebAdapter(document);
    expect(await adapter.readActiveEmail()).toEqual({
      subject: "[HHD Test] Official UW transcript question",
      email_id: "Maya Chen",
      time: "Fri 12/11/2026 7:28 PM",
      body: "Hi, how much does an official UW transcript cost?",
    });
  });

  it("reads the latest card without borrowing the sender, timestamp or a link in the body", async () => {
    document.body.innerHTML = `
      <main aria-label="Reading Pane">
        <div aria-label="Email message">
          <span data-test-id="sender">older@example.com</span><time>Yesterday</time>
          <div aria-label="Message body">Earlier question</div>
        </div>
        <div aria-label="Email message">
          <span aria-label="From: Maya Chen">Maya Chen</span>
          <div aria-label="Message body">Can I contact <a href="mailto:help@example.com">support</a>?</div>
        </div>
      </main>`;
    expect(await new OutlookWebAdapter().readActiveEmail()).toMatchObject({
      email_id: "Maya Chen", time: "", body: "Can I contact support?",
    });
  });

  it("does not carry the previous message into unrelated compose windows", async () => {
    renderOutlookDom({ subject: "Fee", senderEmail: "a@example.com", time: "", body: "Fee?" });
    const adapter = new OutlookWebAdapter();
    await adapter.readActiveEmail();
    document.body.innerHTML = `<main role="main"><div contenteditable="true" role="textbox">
      <div id="divRplyFwdMsg">Other message</div>Housing?</div></main>`;
    expect(await adapter.readActiveEmail()).toBeNull();
    expect((await adapter.insertReplyDraft("Fee reply")).ok).toBe(false);
  });

  it("rejects a single composer on an earlier card or quoting a different thread", async () => {
    document.body.innerHTML = `
      <main aria-label="Reading Pane">
        <div aria-label="Email message">
          <span aria-label="From: Maya Chen">Maya Chen</span>
          <div aria-label="Message body">Fee?</div>
          <div contenteditable="true" role="textbox">My notes</div>
        </div>
        <div aria-label="Email message">
          <span aria-label="From: Sam Lee">Sam Lee</span>
          <div aria-label="Message body">Housing?</div>
        </div>
      </main>`;
    const adapter = new OutlookWebAdapter();
    const box = document.querySelector('[role="textbox"]')!;
    expect((await adapter.insertReplyDraft("Housing reply")).ok).toBe(false);
    expect(box.textContent).toBe("My notes");
    document.querySelector("main")!.append(box);
    box.innerHTML = 'My notes<div id="divRplyFwdMsg">From: Maya Chen</div>Fee?';
    expect((await adapter.insertReplyDraft("Housing reply")).ok).toBe(false);
    expect(box.textContent).toContain("My notes");
  });

  it("never clicks controls in the body, a saved draft or a trailing staff reply", async () => {
    document.body.innerHTML = `
      <main aria-label="Reading Pane">
        <div aria-label="Email message">
          <span aria-label="From: Maya Chen">Maya Chen</span>
          <div aria-label="Message body">Fee?<button>Reply</button></div>
        </div>
        <div aria-label="Email message">
          <div role="heading">[Draft]</div><button>Continue editing</button>
        </div>
        <div aria-label="Email message">
          <div aria-label="Message body">Hi,<br>Best wishes,<br>Husky Help Desk</div>
          <button>Reply</button>
        </div>
      </main>`;
    const click = vi.fn();
    document.querySelectorAll("button").forEach((button) => button.addEventListener("click", click));
    const result = await new OutlookWebAdapter().insertReplyDraft("Fee reply");
    expect(click).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
  });

  it.each(["switched message", "existing draft"])("stops when opening Reply reveals unexpected content (%s)", async (reason) => {
    const first = { subject: "Fee", senderEmail: "a@example.com", time: "", body: "Fee?" };
    renderOutlookDom(first);
    const reply = document.createElement("button");
    reply.textContent = "Reply";
    document.querySelector('[role="main"]')!.append(reply);
    reply.onclick = () => {
      renderOutlookDom({ ...first, body: reason === "switched message" ? "Housing?" : "Fee?", withComposer: true });
      if (reason === "existing draft") document.querySelector('[role="textbox"]')!.textContent = "Keep me";
    };
    const result = await new OutlookWebAdapter().insertReplyDraft("Fee reply");
    expect(result.ok).toBe(false);
    expect(document.querySelector('[role="textbox"]')!.textContent).toBe(reason === "existing draft" ? "Keep me" : "");
  });

  it("leaves editors untouched for a stale analysis or multiple open composers", async () => {
    renderOutlookDom({ subject: "Fee", senderEmail: "a@example.com", time: "", body: "Fee?", withComposer: true });
    const adapter = new OutlookWebAdapter();
    expect((await adapter.insertReplyDraft("Wrong reply", "previous message")).ok).toBe(false);
    const box = document.querySelector('[role="textbox"]')!;
    box.after(box.cloneNode());
    expect((await adapter.insertReplyDraft("Ambiguous reply")).ok).toBe(false);
    expect(box.textContent).toBe("");
  });

  it("auto-opens Outlook Reply composer on insertReplyDraft when a Reply trigger is present and never clicks Send", async () => {
    document.body.innerHTML = `
      <main aria-label="Reading Pane">
        <div role="heading" aria-level="3">Transcript fee</div>
        <div aria-label="Email message">
          <span role="button" aria-label="From: student@example.com">student@example.com</span>
          <div role="document" aria-label="Message body">How much is a transcript?</div>
          <button type="button" id="reply-trigger" role="menuitem">Reply</button>
        </div>
      </main>
    `;
    const sendClick = vi.fn();
    document.getElementById("reply-trigger")?.addEventListener("click", () => {
      const pane = document.querySelector('[aria-label="Reading Pane"]')!;
      const composer = document.createElement("div");
      composer.setAttribute("contenteditable", "true");
      composer.setAttribute("role", "textbox");
      composer.setAttribute("aria-label", "Message body");
      const sendBtn = document.createElement("button");
      sendBtn.setAttribute("aria-label", "Send");
      sendBtn.addEventListener("click", sendClick);
      pane.appendChild(composer);
      pane.appendChild(sendBtn);
    });

    const adapter = new OutlookWebAdapter(document);
    const result = await adapter.insertReplyDraft("Hi,\n\nIt costs $13.\n\nBest wishes,\nHusky Help Desk");
    expect(result).toEqual({ ok: true, method: "composer" });
    expect(await adapter.readComposeDraft()).toBe("Hi,\n\nIt costs $13.\n\nBest wishes,\nHusky Help Desk");
    expect(sendClick).not.toHaveBeenCalled();
  });
});

describe("ChromeBridgeAdapter cross-tab isolation", () => {
  it("passes the analyzed message key to the receiving tab", async () => {
    const sendMessage = vi.fn().mockResolvedValue({ ok: false, method: "failed" });
    vi.stubGlobal("chrome", { tabs: { query: async () => [{ id: 10 }], sendMessage } });
    try {
      await new ChromeBridgeAdapter().insertReplyDraft("Text", "selected");
      expect(sendMessage).toHaveBeenCalledWith(10, { type: "HHD_INSERT_DRAFT", text: "Text", emailKey: "selected" });
    } finally {
      vi.unstubAllGlobals();
    }
  });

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
