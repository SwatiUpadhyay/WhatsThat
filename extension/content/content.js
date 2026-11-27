// WhatsThat Content Script (Phase 2)
// Adds a Shadow DOM floating ON/OFF toggle, detects text selection, and skips sensitive pages.

(() => {
  // Prevent running twice if the script is ever injected more than once.
  if (window.__whatsThatLoaded) {
    return;
  }
  window.__whatsThatLoaded = true;

  const STORAGE_KEY = "whatsThatEnabled";
  const MAX_SELECTION_CHARS = 1500;

  // --- 1. Privacy & Sensitive Page Guards ---

  // Skip browser-internal pages, webmail services, and banking portals.
  function isSensitivePage() {
    const protocol = (window.location.protocol || "").toLowerCase();
    if (!["http:", "https:", "file:"].includes(protocol)) {
      return true;
    }

    const hostname = (window.location.hostname || "").toLowerCase();
    const pathname = (window.location.pathname || "").toLowerCase();

    // Common webmail hosts and prefixes
    const emailHostPatterns = [
      /(^|\.)mail\.google\.com$/,
      /(^|\.)outlook\.(live|office|office365)\.com$/,
      /(^|\.)mail\.yahoo\.com$/,
      /(^|\.)mail\.proton\.me$/,
      /(^|\.)proton\.me$/,
      /(^|\.)mail\.zoho\.com$/,
      /(^|\.)fastmail\.com$/,
      /(^|\.)tuta\.com$/,
      /^(webmail|mail)\./
    ];
    if (emailHostPatterns.some((pattern) => pattern.test(hostname))) {
      return true;
    }

    // Banking & payment portals (keeps finance news/info sites working)
    const bankingHostPatterns = [
      /(^|\.)(onlinebanking|netbanking|ebanking|ibanking)\./,
      /(^|\.)(chase|bankofamerica|wellsfargo|citibank|capitalone|hsbc|barclays|santander|lloydsbank|natwest|usbank|pnc|ally|discover|americanexpress|paypal|venmo|wise|revolut|monzo|starlingbank|hdfcbank|icicibank|axisbank|onlinesbi)\./
    ];
    if (bankingHostPatterns.some((pattern) => pattern.test(hostname))) {
      return true;
    }

    if (/\/(netbanking|ebanking|online-banking|wire-transfer)(\/|$)/.test(pathname)) {
      return true;
    }

    return false;
  }

  // Skip password inputs or selections inside forms that contain a password field.
  function isSensitiveSelectionTarget(selection) {
    const active = document.activeElement;
    if (active && isPasswordOrSecretElement(active)) {
      return true;
    }

    const anchorNode = selection?.anchorNode;
    const anchorEl =
      anchorNode?.nodeType === Node.ELEMENT_NODE ? anchorNode : anchorNode?.parentElement;

    if (anchorEl && isPasswordOrSecretElement(anchorEl)) {
      return true;
    }

    return false;
  }

  function isPasswordOrSecretElement(el) {
    if (!el || typeof el.closest !== "function") {
      return false;
    }
    const input = el.closest("input, textarea");
    if (input) {
      const type = (input.getAttribute("type") || "").toLowerCase();
      const autocomplete = (input.getAttribute("autocomplete") || "").toLowerCase();
      if (type === "password" || autocomplete.includes("password") || autocomplete.startsWith("cc-")) {
        return true;
      }
    }
    const form = el.closest("form");
    if (form && form.querySelector('input[type="password"]')) {
      return true;
    }
    return false;
  }

  // Stop immediately on sensitive pages without creating any UI.
  if (isSensitivePage()) {
    console.log("[WhatsThat] Sensitive page detected; extension disabled here.");
    return;
  }

  // --- 2. Shadow DOM Setup ---

  const host = document.createElement("div");
  host.id = "whatsthat-shadow-host";
  // Zero-size fixed container so it never blocks clicks on the page itself.
  host.style.cssText =
    "position: fixed; top: 0; left: 0; width: 0; height: 0; z-index: 2147483647; pointer-events: none;";

  const shadow = host.attachShadow({ mode: "open" });

  const style = document.createElement("style");
  style.textContent = `
    :host {
      all: initial;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }

    .wt-toggle {
      pointer-events: auto;
      position: fixed;
      right: 20px;
      bottom: 20px;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 8px 14px;
      border-radius: 999px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #0f172a;
      font-size: 13px;
      font-weight: 600;
      line-height: 1;
      cursor: pointer;
      box-shadow: 0 4px 14px rgba(15, 23, 42, 0.14);
      transition: transform 0.12s ease, background-color 0.15s ease, border-color 0.15s ease;
      user-select: none;
    }

    .wt-toggle:hover {
      transform: translateY(-1px);
      box-shadow: 0 6px 18px rgba(15, 23, 42, 0.18);
    }

    .wt-toggle.is-on {
      background: #0f172a;
      color: #ffffff;
      border-color: #0f172a;
    }

    .wt-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #94a3b8;
      flex-shrink: 0;
    }

    .wt-toggle.is-on .wt-dot {
      background: #22c55e;
    }

    .wt-popup {
      pointer-events: auto;
      position: fixed;
      width: 320px;
      max-width: calc(100vw - 24px);
      background: #ffffff;
      color: #1e293b;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      box-shadow: 0 12px 32px rgba(15, 23, 42, 0.18);
      overflow: hidden;
      display: none;
      font-size: 13.5px;
      line-height: 1.5;
    }

    .wt-popup.is-visible {
      display: block;
    }

    .wt-popup-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 14px;
      background: #f8fafc;
      border-bottom: 1px solid #e2e8f0;
    }

    .wt-popup-title {
      font-size: 13px;
      font-weight: 700;
      color: #0f172a;
      letter-spacing: 0.01em;
    }

    .wt-close-btn {
      border: none;
      background: transparent;
      color: #64748b;
      font-size: 18px;
      line-height: 1;
      padding: 2px 6px;
      border-radius: 6px;
      cursor: pointer;
    }

    .wt-close-btn:hover {
      background: #e2e8f0;
      color: #0f172a;
    }

    .wt-popup-body {
      padding: 12px 14px;
    }

    .wt-selected-preview {
      margin: 0 0 8px;
      padding: 6px 9px;
      background: #f1f5f9;
      border-left: 3px solid #334155;
      border-radius: 4px;
      font-size: 12.5px;
      color: #334155;
      word-break: break-word;
    }

    .wt-message {
      margin: 0;
      color: #334155;
    }
  `;

  // Floating ON/OFF toggle button
  const toggleBtn = document.createElement("button");
  toggleBtn.type = "button";
  toggleBtn.className = "wt-toggle";
  toggleBtn.setAttribute("aria-pressed", "true");

  const dotEl = document.createElement("span");
  dotEl.className = "wt-dot";

  const labelEl = document.createElement("span");
  labelEl.textContent = "WhatsThat: ON";

  toggleBtn.append(dotEl, labelEl);

  // Hardcoded Phase 2 selection popup
  const popup = document.createElement("div");
  popup.className = "wt-popup";
  popup.setAttribute("role", "dialog");
  popup.setAttribute("aria-label", "WhatsThat explanation");

  const popupHeader = document.createElement("div");
  popupHeader.className = "wt-popup-header";

  const popupTitle = document.createElement("span");
  popupTitle.className = "wt-popup-title";
  popupTitle.textContent = "WhatsThat";

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "wt-close-btn";
  closeBtn.setAttribute("aria-label", "Close WhatsThat popup");
  closeBtn.textContent = "×";

  popupHeader.append(popupTitle, closeBtn);

  const popupBody = document.createElement("div");
  popupBody.className = "wt-popup-body";

  const selectedPreviewEl = document.createElement("p");
  selectedPreviewEl.className = "wt-selected-preview";

  const messageEl = document.createElement("p");
  messageEl.className = "wt-message";

  popupBody.append(selectedPreviewEl, messageEl);
  popup.append(popupHeader, popupBody);
  shadow.append(style, toggleBtn, popup);

  // Attach host to the page once DOM is ready.
  (document.documentElement || document.body).appendChild(host);

  // --- 3. State & UI Helpers ---

  let isEnabled = true;

  function renderToggleState(enabled) {
    isEnabled = Boolean(enabled);
    toggleBtn.classList.toggle("is-on", isEnabled);
    toggleBtn.setAttribute("aria-pressed", String(isEnabled));
    labelEl.textContent = isEnabled ? "WhatsThat: ON" : "WhatsThat: OFF";
    if (!isEnabled) {
      hidePopup();
    }
  }

  function hidePopup() {
    popup.classList.remove("is-visible");
  }

  function showPopupNearRect(rect, selectedText) {
    const trimmed = selectedText.trim();
    const displaySnippet = trimmed.length > 120 ? `${trimmed.slice(0, 120)}...` : trimmed;

    selectedPreviewEl.textContent = `"${displaySnippet}"`;
    if (trimmed.length > MAX_SELECTION_CHARS) {
      messageEl.textContent =
        `Selection is too long (${trimmed.length} characters). Please highlight up to ${MAX_SELECTION_CHARS} characters.`;
    } else {
      messageEl.textContent =
        "Phase 2 preview: WhatsThat detected your selection. In Phases 3–4, a live AI explanation based on this page will stream here.";
    }

    // Show briefly to measure height, then clamp inside the viewport.
    popup.style.left = "0px";
    popup.style.top = "0px";
    popup.classList.add("is-visible");

    const margin = 12;
    const popupWidth = popup.offsetWidth || 320;
    const popupHeight = popup.offsetHeight || 140;

    let left = rect.left;
    if (left + popupWidth > window.innerWidth - margin) {
      left = window.innerWidth - popupWidth - margin;
    }
    left = Math.max(margin, left);

    // Prefer placing below the selection; flip above if there is not enough room below.
    let top = rect.bottom + 8;
    if (top + popupHeight > window.innerHeight - margin) {
      const aboveTop = rect.top - popupHeight - 8;
      top = aboveTop >= margin ? aboveTop : Math.max(margin, window.innerHeight - popupHeight - margin);
    }

    popup.style.left = `${Math.round(left)}px`;
    popup.style.top = `${Math.round(top)}px`;
  }

  // Load saved ON/OFF state from chrome.storage.local.
  chrome.storage.local.get([STORAGE_KEY], (result) => {
    const saved = typeof result[STORAGE_KEY] === "boolean" ? result[STORAGE_KEY] : true;
    renderToggleState(saved);
  });

  // Sync ON/OFF state if toggled in another tab.
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "local" && changes[STORAGE_KEY]) {
      renderToggleState(changes[STORAGE_KEY].newValue);
    }
  });

  // --- 4. Event Listeners ---

  toggleBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    const nextState = !isEnabled;
    renderToggleState(nextState);
    chrome.storage.local.set({ [STORAGE_KEY]: nextState });
  });

  closeBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    hidePopup();
  });

  // Detect text selection when the user releases the mouse button.
  document.addEventListener("mouseup", (event) => {
    // Ignore clicks inside our own Shadow DOM UI.
    if (event.composedPath().includes(host)) {
      return;
    }

    if (!isEnabled) {
      return;
    }

    // Wait one tick so the browser finalizes the selection range.
    setTimeout(() => {
      const selection = window.getSelection();
      const text = selection ? selection.toString().trim() : "";

      if (!text || selection.rangeCount === 0) {
        hidePopup();
        return;
      }

      if (isSensitiveSelectionTarget(selection)) {
        hidePopup();
        return;
      }

      const range = selection.getRangeAt(0);
      const rect = range.getBoundingClientRect();

      // Skip zero-size selections (e.g., hidden or collapsed ranges).
      if (!rect || (rect.width === 0 && rect.height === 0)) {
        return;
      }

      showPopupNearRect(rect, text);
    }, 10);
  });

  // Close the popup with Escape.
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      hidePopup();
    }
  });
})();
