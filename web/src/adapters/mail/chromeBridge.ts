import type { ActiveEmail } from "../../types/domain";
import type { ExtensionMessage, InsertResult, MailPageAdapter } from "./types";

async function queryActiveTab(): Promise<chrome.tabs.Tab | null> {
  if (typeof chrome === "undefined" || !chrome.tabs?.query) return null;
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0] ?? null;
}

async function sendToActiveTab<T>(message: ExtensionMessage): Promise<T | null> {
  const tab = await queryActiveTab();
  if (tab?.id === undefined || !chrome.tabs?.sendMessage) return null;
  try {
    return (await chrome.tabs.sendMessage(tab.id, message)) as T;
  } catch {
    return null;
  }
}

/** Side-panel adapter bridging RPC messages strictly to the active Outlook tab in this window. */
export class ChromeBridgeAdapter implements MailPageAdapter {
  async readActiveEmail(): Promise<ActiveEmail | null> {
    const resp = await sendToActiveTab<{ email: ActiveEmail | null }>({
      type: "HHD_GET_EMAIL",
    });
    return resp?.email ?? null;
  }

  async insertReplyDraft(text: string, emailKey: string): Promise<InsertResult> {
    const resp = await sendToActiveTab<InsertResult>({
      type: "HHD_INSERT_DRAFT",
      text,
      emailKey,
    });
    if (!resp) {
      return {
        ok: false,
        method: "failed",
        message: "Open an Outlook Web tab with a Reply composer to insert directly.",
      };
    }
    return resp;
  }

  async readComposeDraft(): Promise<string | null> {
    const resp = await sendToActiveTab<{ text: string | null }>({
      type: "HHD_READ_DRAFT",
    });
    return resp?.text ?? null;
  }

  subscribeToEmailChange(listener: (email: ActiveEmail | null) => void): () => void {
    if (typeof chrome === "undefined" || !chrome.runtime?.onMessage) {
      return () => {};
    }

    let seq = 0;
    let activeTabId: number | null = null;
    let currentWindowId: number | null = null;

    const refreshFromActiveTab = () => {
      const mySeq = ++seq;
      void queryActiveTab().then(async (tab) => {
        if (mySeq !== seq) return;
        activeTabId = tab?.id ?? null;
        currentWindowId = tab?.windowId ?? null;
        if (activeTabId === null || !chrome.tabs?.sendMessage) {
          listener(null);
          return;
        }
        try {
          const resp = (await chrome.tabs.sendMessage(activeTabId, {
            type: "HHD_GET_EMAIL",
          } satisfies ExtensionMessage)) as { email: ActiveEmail | null } | undefined;
          if (mySeq === seq) {
            listener(resp?.email ?? null);
          }
        } catch {
          if (mySeq === seq) listener(null);
        }
      });
    };

    void queryActiveTab().then((tab) => {
      activeTabId = tab?.id ?? null;
      currentWindowId = tab?.windowId ?? null;
    });

    const handleMessage = (
      msg: ExtensionMessage,
      sender: chrome.runtime.MessageSender,
    ) => {
      if (msg?.type !== "HHD_EMAIL_CHANGED") return;
      // Ignore background tabs or other browser windows so drafts never target the wrong tab.
      if (sender.tab) {
        if (!sender.tab.active) return;
        if (currentWindowId !== null && sender.tab.windowId !== currentWindowId) return;
        if (activeTabId !== null && sender.tab.id !== activeTabId) return;
      }
      seq += 1;
      listener(msg.email);
    };

    const handleTabActivated = (info: chrome.tabs.TabActiveInfo) => {
      if (currentWindowId !== null && info.windowId !== currentWindowId) return;
      refreshFromActiveTab();
    };

    const handleTabUpdated = (
      tabId: number,
      changeInfo: chrome.tabs.TabChangeInfo,
    ) => {
      if (changeInfo.status === "complete" && tabId === activeTabId) {
        refreshFromActiveTab();
      }
    };

    chrome.runtime.onMessage.addListener(handleMessage);
    chrome.tabs?.onActivated?.addListener(handleTabActivated);
    chrome.tabs?.onUpdated?.addListener(handleTabUpdated);
    return () => {
      seq += 1;
      chrome.runtime.onMessage.removeListener(handleMessage);
      chrome.tabs?.onActivated?.removeListener(handleTabActivated);
      chrome.tabs?.onUpdated?.removeListener(handleTabUpdated);
    };
  }
}
