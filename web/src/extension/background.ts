/** Chrome MV3 service worker: opens Husky Help Desk Side Panel when toolbar icon is clicked. */
chrome.runtime.onInstalled.addListener(() => {
  void chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true });
});

chrome.action.onClicked.addListener((tab) => {
  if (tab.windowId !== undefined) {
    void chrome.sidePanel?.open({ windowId: tab.windowId });
  }
});
