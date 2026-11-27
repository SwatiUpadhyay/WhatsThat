// WhatsThat Content Script
// Runs on web pages to detect text selection and render the WhatsThat UI inside a Shadow DOM.

(() => {
  // Prevent running twice if the script is ever injected more than once.
  if (window.__whatsThatLoaded) {
    return;
  }
  window.__whatsThatLoaded = true;

  // Phase 1 confirmation log (visible in the page's DevTools Console).
  console.log("[WhatsThat] Content script loaded on:", window.location.hostname || window.location.href);
})();
