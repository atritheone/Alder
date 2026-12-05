chrome.action.onClicked.addListener((tab) => {
  if (tab.id === undefined) return;
  void chrome.sidePanel.open({ tabId: tab.id }).catch(console.error);
  void chrome.runtime.sendMessage({ type: "activate-reader-tab", tabId: tab.id, windowId: tab.windowId }).catch(() => {});
});
