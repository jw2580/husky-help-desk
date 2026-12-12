import { OutlookWebAdapter } from "../adapters/mail/outlook";
import type { ExtensionMessage } from "../adapters/mail/types";

/** Chrome MV3 content script injected on the Outlook Web hosts in the manifest. */
const adapter = new OutlookWebAdapter(document, 250);

chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse) => {
  if (message?.type === "HHD_GET_EMAIL") {
    void adapter.readActiveEmail().then((email) => sendResponse({ email }));
    return true;
  }
  if (message?.type === "HHD_INSERT_DRAFT") {
    void adapter.insertReplyDraft(message.text, message.emailKey ?? "").then((result) => sendResponse(result));
    return true;
  }
  if (message?.type === "HHD_READ_DRAFT") {
    void adapter.readComposeDraft().then((text) => sendResponse({ text }));
    return true;
  }
  return false;
});

adapter.subscribeToEmailChange((email) => {
  try {
    const maybePromise = chrome.runtime.sendMessage({
      type: "HHD_EMAIL_CHANGED",
      email,
    } satisfies ExtensionMessage);
    void Promise.resolve(maybePromise).catch(() => {
      // Side panel is closed; ignore disconnected receiver rejection.
    });
  } catch {
    // Extension context invalidated during reload.
  }
});
