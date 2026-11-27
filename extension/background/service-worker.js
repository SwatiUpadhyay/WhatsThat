// WhatsThat Background Service Worker
// Acts as the safe bridge between web pages (content script) and our Python backend.

chrome.runtime.onInstalled.addListener((details) => {
  console.log("[WhatsThat] Service worker installed/updated:", details.reason);

  // Set default ON/OFF state to ON only if the user hasn't saved a preference yet.
  chrome.storage.local.get(["whatsThatEnabled"], (result) => {
    if (typeof result.whatsThatEnabled !== "boolean") {
      chrome.storage.local.set({ whatsThatEnabled: true });
    }
  });

  // Clicking the WhatsThat toolbar icon opens the side panel automatically.
  if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
    chrome.sidePanel
      .setPanelBehavior({ openPanelOnActionClick: true })
      .catch((error) => console.warn("[WhatsThat] Could not set side panel behavior:", error));
  }
});

// Message listener placeholder for Phase 2+ (content script <-> service worker).
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.log("[WhatsThat] Message received in service worker:", message?.type);
  sendResponse({ ok: true, phase: 1 });
  return false;
});
