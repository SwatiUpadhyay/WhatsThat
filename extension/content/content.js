// WhatsThat Content Script (Phase 6)
// Shadow DOM floating toggle, sensitive-page guard, context extraction, streamed AI popup,
// persistent conversation history, local explanation caching, ratings, and 3-minute idle toast.

(() => {
  if (window.__whatsThatLoaded) {
    return;
  }
  window.__whatsThatLoaded = true;

  const STORAGE_KEY = "whatsThatEnabled";
  const STORAGE_CONVERSATION_KEY = "whatsThatConversation";
  const STORAGE_CACHE_KEY = "whatsThatCache";
  const STORAGE_FEEDBACK_KEY = "whatsThatFeedback";

  const MAX_SELECTION_CHARS = 1500;
  const MAX_CONTEXT_CHARS = 1200;
  const MAX_SUMMARY_CONTEXT_CHARS = 3500;
  const MAX_CACHE_ENTRIES = 50;
  const IDLE_TIMEOUT_MS = 3 * 60 * 1000; // 3 minutes

  // --- 1. Privacy & Sensitive Page Guards ---

  function isSensitivePage() {
    const protocol = (window.location.protocol || "").toLowerCase();
    if (!["http:", "https:", "file:"].includes(protocol)) {
      return true;
    }

    const hostname = (window.location.hostname || "").toLowerCase();
    const pathname = (window.location.pathname || "").toLowerCase();

    const emailHostPatterns = [
      /(^|\.)mail\.google\.com$/,
      /(^|\.)outlook\.(live|office|office365)\.com$/,
      /(^|\.)mail\.yahoo\.com$/,
      /(^|\.)mail\.proton\.me$/,
      /(^|\.)proton\.me$/,
      /(^|\.)mail\.zoho\.com$/,
      /(^|\.)fastmail\.com$/,
      /(^|\.)tuta\.com$/,
      /^(webmail|mail)\./,
    ];
    if (emailHostPatterns.some((pattern) => pattern.test(hostname))) {
      return true;
    }

    const bankingHostPatterns = [
      /(^|\.)(onlinebanking|netbanking|ebanking|ibanking)\./,
      /(^|\.)(chase|bankofamerica|wellsfargo|citibank|capitalone|hsbc|barclays|santander|lloydsbank|natwest|usbank|pnc|ally|discover|americanexpress|paypal|venmo|wise|revolut|monzo|starlingbank|hdfcbank|icicibank|axisbank|onlinesbi)\./,
    ];
    if (bankingHostPatterns.some((pattern) => pattern.test(hostname))) {
      return true;
    }

    if (/\/(netbanking|ebanking|online-banking|wire-transfer)(\/|$)/.test(pathname)) {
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

  if (isSensitivePage()) {
    console.log("[WhatsThat] Sensitive page detected; extension disabled here.");
    return;
  }

  // --- 2. Privacy-Safe Context Extraction ---

  function extractSurroundingContext(range, selectedText) {
    const node = range.commonAncestorContainer;
    const startEl = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    if (!startEl) {
      return "";
    }

    const block =
      startEl.closest("p, li, blockquote, td, th, dd, figcaption, pre") ||
      startEl.closest("article, section, div") ||
      startEl;

    const rawText = (block.innerText || block.textContent || "").replace(/\s+/g, " ").trim();
    if (!rawText) {
      return "";
    }

    if (rawText.length <= MAX_CONTEXT_CHARS) {
      return rawText;
    }

    const idx = rawText.toLowerCase().indexOf(selectedText.toLowerCase());
    if (idx === -1) {
      return rawText.slice(0, MAX_CONTEXT_CHARS);
    }

    const half = Math.floor((MAX_CONTEXT_CHARS - selectedText.length) / 2);
    const start = Math.max(0, idx - half);
    const end = Math.min(rawText.length, start + MAX_CONTEXT_CHARS);
    const prefix = start > 0 ? "..." : "";
    const suffix = end < rawText.length ? "..." : "";
    return `${prefix}${rawText.slice(start, end).trim()}${suffix}`;
  }

  function extractPageOverview() {
    const container =
      document.querySelector("article, main, #mw-content-text, .entry-content, .post-content") ||
      document.body;

    const blocks = Array.from(container.querySelectorAll("h1, h2, h3, p"))
      .map((el) => {
        const text = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
        if (text.length < 25) {
          return "";
        }
        if (el.tagName.startsWith("H")) {
          return `\n## ${text}\n`;
        }
        return text;
      })
      .filter(Boolean);

    const merged = blocks.join("\n\n");
    return merged.slice(0, MAX_SUMMARY_CONTEXT_CHARS).trim();
  }

  // --- 3. Shadow DOM UI Setup ---

  const host = document.createElement("div");
  host.id = "whatsthat-shadow-host";
  host.style.cssText =
    "position: absolute; top: 0; left: 0; width: 0; height: 0; z-index: 2147483647; pointer-events: none;";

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
      z-index: 2147483647;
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
      position: absolute;
      width: 380px;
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
      z-index: 2147483647;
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
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .wt-badge-cached {
      font-size: 10px;
      font-weight: 600;
      background: #e2e8f0;
      color: #475569;
      padding: 2px 6px;
      border-radius: 4px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      display: none;
    }

    .wt-badge-cached.is-visible {
      display: inline-block;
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
      max-height: 340px;
      overflow-y: auto;
    }

    .wt-selected-preview {
      margin: 0 0 10px;
      padding: 6px 9px;
      background: #f1f5f9;
      border-left: 3px solid #334155;
      border-radius: 4px;
      font-size: 12.5px;
      color: #334155;
      word-break: break-word;
    }

    .wt-loading {
      display: none;
      align-items: center;
      gap: 8px;
      color: #475569;
      font-size: 13px;
      padding: 4px 0;
    }

    .wt-loading.is-active {
      display: flex;
    }

    .wt-spinner {
      width: 14px;
      height: 14px;
      border: 2px solid #cbd5e1;
      border-top-color: #0f172a;
      border-radius: 50%;
      animation: wt-spin 0.75s linear infinite;
      flex-shrink: 0;
    }

    @keyframes wt-spin {
      to { transform: rotate(360deg); }
    }

    .wt-answer {
      margin: 0;
      color: #1e293b;
      white-space: pre-wrap;
      word-break: break-word;
    }

    .wt-source-box {
      display: none;
      margin-top: 10px;
      padding: 7px 9px;
      background: #fefce8;
      border: 1px solid #fef08a;
      border-radius: 6px;
      font-size: 12px;
      color: #713f12;
      word-break: break-word;
    }

    .wt-source-box.is-visible {
      display: block;
    }

    .wt-actions {
      display: none;
      align-items: center;
      justify-content: space-between;
      margin-top: 12px;
      padding-top: 10px;
      border-top: 1px solid #f1f5f9;
    }

    .wt-actions.is-visible {
      display: flex;
    }

    .wt-actions-left {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }

    .wt-actions-right {
      display: flex;
      gap: 4px;
      align-items: center;
    }

    .wt-action-btn {
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 5px 9px;
      font-size: 12px;
      font-weight: 500;
      color: #334155;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      transition: all 0.15s ease;
    }

    .wt-action-btn:hover {
      background: #e2e8f0;
      color: #0f172a;
      border-color: #94a3b8;
    }

    .wt-rate-btn {
      background: transparent;
      border: 1px solid transparent;
      border-radius: 6px;
      padding: 4px 6px;
      font-size: 13px;
      cursor: pointer;
      line-height: 1;
      transition: background-color 0.15s ease, border-color 0.15s ease;
    }

    .wt-rate-btn:hover {
      background: #f1f5f9;
      border-color: #cbd5e1;
    }

    .wt-rate-btn.is-active {
      background: #e2e8f0;
      border-color: #94a3b8;
    }

    .wt-error {
      display: none;
      padding: 8px 10px;
      background: #fef2f2;
      border: 1px solid #fecaca;
      border-radius: 6px;
      color: #991b1b;
      font-size: 12.5px;
    }

    .wt-error.is-visible {
      display: block;
    }

    /* Idle toast styling */
    .wt-idle-toast {
      pointer-events: auto;
      position: fixed;
      bottom: 80px;
      right: 20px;
      max-width: 320px;
      background: #0f172a;
      color: #ffffff;
      padding: 12px 14px;
      border-radius: 12px;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.25);
      display: none;
      flex-direction: column;
      gap: 8px;
      font-size: 13px;
      line-height: 1.4;
      z-index: 2147483647;
      animation: wt-fade-in 0.2s ease-out;
    }

    .wt-idle-toast.is-visible {
      display: flex;
    }

    @keyframes wt-fade-in {
      from { opacity: 0; transform: translateY(6px); }
      to { opacity: 1; transform: translateY(0); }
    }

    .wt-toast-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 8px;
    }

    .wt-toast-close {
      border: none;
      background: transparent;
      color: #94a3b8;
      font-size: 16px;
      line-height: 1;
      cursor: pointer;
      padding: 0;
    }

    .wt-toast-close:hover {
      color: #ffffff;
    }

    .wt-toast-actions {
      display: flex;
      gap: 8px;
      margin-top: 4px;
    }

    .wt-toast-btn {
      background: #ffffff;
      color: #0f172a;
      border: none;
      border-radius: 6px;
      padding: 6px 12px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: background-color 0.15s ease;
    }

    .wt-toast-btn:hover {
      background: #f1f5f9;
    }
  `;

  // Floating ON/OFF button
  const toggleBtn = document.createElement("button");
  toggleBtn.type = "button";
  toggleBtn.className = "wt-toggle";
  toggleBtn.setAttribute("aria-pressed", "true");

  const dotEl = document.createElement("span");
  dotEl.className = "wt-dot";

  const labelEl = document.createElement("span");
  labelEl.textContent = "WhatsThat: ON";

  toggleBtn.append(dotEl, labelEl);

  // Popup container
  const popup = document.createElement("div");
  popup.className = "wt-popup";
  popup.setAttribute("role", "dialog");
  popup.setAttribute("aria-label", "WhatsThat explanation");

  const popupHeader = document.createElement("div");
  popupHeader.className = "wt-popup-header";

  const popupTitleBox = document.createElement("div");
  popupTitleBox.className = "wt-popup-title";

  const popupTitle = document.createElement("span");
  popupTitle.textContent = "WhatsThat";

  const cachedBadge = document.createElement("span");
  cachedBadge.className = "wt-badge-cached";
  cachedBadge.textContent = "Cached";

  popupTitleBox.append(popupTitle, cachedBadge);

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "wt-close-btn";
  closeBtn.setAttribute("aria-label", "Close WhatsThat popup");
  closeBtn.textContent = "×";

  popupHeader.append(popupTitleBox, closeBtn);

  const popupBody = document.createElement("div");
  popupBody.className = "wt-popup-body";

  const selectedPreviewEl = document.createElement("p");
  selectedPreviewEl.className = "wt-selected-preview";

  const loadingEl = document.createElement("div");
  loadingEl.className = "wt-loading";
  const spinnerEl = document.createElement("span");
  spinnerEl.className = "wt-spinner";
  const loadingTextEl = document.createElement("span");
  loadingTextEl.textContent = "Explaining...";
  loadingEl.append(spinnerEl, loadingTextEl);

  const answerEl = document.createElement("p");
  answerEl.className = "wt-answer";

  const sourceEl = document.createElement("div");
  sourceEl.className = "wt-source-box";

  // Actions bar: Simplify, Follow-up, and Rating buttons
  const actionsEl = document.createElement("div");
  actionsEl.className = "wt-actions";

  const actionsLeft = document.createElement("div");
  actionsLeft.className = "wt-actions-left";

  const simplifyBtn = document.createElement("button");
  simplifyBtn.type = "button";
  simplifyBtn.className = "wt-action-btn";
  simplifyBtn.textContent = "✨ Simplify";

  const followupBtn = document.createElement("button");
  followupBtn.type = "button";
  followupBtn.className = "wt-action-btn";
  followupBtn.textContent = "💬 Ask follow-up";

  actionsLeft.append(simplifyBtn, followupBtn);

  const actionsRight = document.createElement("div");
  actionsRight.className = "wt-actions-right";

  const rateUpBtn = document.createElement("button");
  rateUpBtn.type = "button";
  rateUpBtn.className = "wt-rate-btn";
  rateUpBtn.title = "Good explanation";
  rateUpBtn.textContent = "👍";

  const rateDownBtn = document.createElement("button");
  rateDownBtn.type = "button";
  rateDownBtn.className = "wt-rate-btn";
  rateDownBtn.title = "Poor explanation";
  rateDownBtn.textContent = "👎";

  actionsRight.append(rateUpBtn, rateDownBtn);
  actionsEl.append(actionsLeft, actionsRight);

  const errorEl = document.createElement("div");
  errorEl.className = "wt-error";

  popupBody.append(selectedPreviewEl, loadingEl, answerEl, sourceEl, actionsEl, errorEl);
  popup.append(popupHeader, popupBody);

  // Idle toast
  const idleToast = document.createElement("div");
  idleToast.className = "wt-idle-toast";

  const toastHeader = document.createElement("div");
  toastHeader.className = "wt-toast-header";

  const toastText = document.createElement("span");
  toastText.textContent = "You've been idle for a while. Want a summary of this page?";

  const toastClose = document.createElement("button");
  toastClose.type = "button";
  toastClose.className = "wt-toast-close";
  toastClose.setAttribute("aria-label", "Dismiss toast");
  toastClose.textContent = "×";

  toastHeader.append(toastText, toastClose);

  const toastActions = document.createElement("div");
  toastActions.className = "wt-toast-actions";

  const summarizeBtn = document.createElement("button");
  summarizeBtn.type = "button";
  summarizeBtn.className = "wt-toast-btn";
  summarizeBtn.textContent = "Summarize Page";

  toastActions.append(summarizeBtn);
  idleToast.append(toastHeader, toastActions);

  shadow.append(style, toggleBtn, popup, idleToast);
  (document.documentElement || document.body).appendChild(host);

  // --- 4. State & Caching ---

  let isEnabled = true;
  let activePort = null;
  let currentSelectionContext = {
    rect: null,
    selectedText: "",
    surroundingText: "",
    lastAnswer: "",
    lastQuote: "",
    mode: "explain",
  };

  let hasShownIdleToast = false;
  let lastActivityTime = Date.now();

  function disconnectActivePort() {
    if (activePort) {
      try {
        activePort.disconnect();
      } catch {}
      activePort = null;
    }
  }

  function renderToggleState(enabled) {
    isEnabled = Boolean(enabled);
    toggleBtn.classList.toggle("is-on", isEnabled);
    toggleBtn.setAttribute("aria-pressed", String(isEnabled));
    labelEl.textContent = isEnabled ? "WhatsThat: ON" : "WhatsThat: OFF";
    if (!isEnabled) {
      hidePopup();
      idleToast.classList.remove("is-visible");
    }
  }

  function hidePopup() {
    disconnectActivePort();
    popup.classList.remove("is-visible");
    cachedBadge.classList.remove("is-visible");
  }

  function positionPopupNearRect(rect) {
    popup.classList.add("is-visible");

    const margin = 12;
    const popupWidth = popup.offsetWidth || 380;
    const popupHeight = popup.offsetHeight || 200;

    let viewportLeft = rect ? rect.left : window.innerWidth / 2 - popupWidth / 2;
    if (viewportLeft + popupWidth > window.innerWidth - margin) {
      viewportLeft = window.innerWidth - popupWidth - margin;
    }
    viewportLeft = Math.max(margin, viewportLeft);

    let viewportTop = rect ? rect.bottom + 8 : window.innerHeight / 2 - popupHeight / 2;
    if (viewportTop + popupHeight > window.innerHeight - margin) {
      const aboveTop = (rect ? rect.top : viewportTop) - popupHeight - 8;
      viewportTop =
        aboveTop >= margin
          ? aboveTop
          : Math.max(margin, window.innerHeight - popupHeight - margin);
    }

    const hostRect = host.getBoundingClientRect();
    popup.style.left = `${Math.round(viewportLeft - hostRect.left)}px`;
    popup.style.top = `${Math.round(viewportTop - hostRect.top)}px`;
  }

  function renderAnswerAndSource(rawText, explicitQuote) {
    const trimmed = rawText.trim();
    const sourceRegex = /\n*Source:\s*"([^"]+)"\s*$/i;
    const match = trimmed.match(sourceRegex);

    const bodyText = match ? trimmed.replace(sourceRegex, "").trim() : trimmed;
    const quote = explicitQuote || (match ? match[1].trim() : "");

    answerEl.textContent = bodyText;
    if (quote) {
      sourceEl.textContent = `Based on: "${quote}"`;
      sourceEl.classList.add("is-visible");
    } else {
      sourceEl.classList.remove("is-visible");
    }

    currentSelectionContext.lastAnswer = bodyText;
    currentSelectionContext.lastQuote = quote;
    return { bodyText, quote };
  }

  function saveTurnToSharedConversation(userPrompt, assistantAnswer, quote, context) {
    chrome.storage.local.get([STORAGE_CONVERSATION_KEY], (res) => {
      const conv = res[STORAGE_CONVERSATION_KEY] || { turns: [], context: {} };
      conv.context = {
        selected_text: context.selectedText,
        surrounding_text: context.surroundingText,
        page_title: document.title || "",
        page_url: window.location.href,
      };

      conv.turns.push({ role: "user", content: userPrompt });
      conv.turns.push({
        role: "assistant",
        content: assistantAnswer,
        supporting_quote: quote || null,
      });

      if (conv.turns.length > 20) {
        conv.turns = conv.turns.slice(-20);
      }
      chrome.storage.local.set({ [STORAGE_CONVERSATION_KEY]: conv });
    });
  }

  function getCacheKey(text, mode) {
    return `${mode}:${text.trim().toLowerCase()}`;
  }

  function saveToCache(key, bodyText, quote) {
    chrome.storage.local.get([STORAGE_CACHE_KEY], (res) => {
      const cache = res[STORAGE_CACHE_KEY] || {};
      cache[key] = {
        explanation: bodyText,
        supporting_quote: quote,
        timestamp: Date.now(),
      };

      const keys = Object.keys(cache);
      if (keys.length > MAX_CACHE_ENTRIES) {
        keys.sort((a, b) => cache[a].timestamp - cache[b].timestamp);
        delete cache[keys[0]];
      }
      chrome.storage.local.set({ [STORAGE_CACHE_KEY]: cache });
    });
  }

  function submitRating(rating) {
    rateUpBtn.classList.toggle("is-active", rating === "up");
    rateDownBtn.classList.toggle("is-active", rating === "down");

    const feedbackPayload = {
      rating,
      selected_text: currentSelectionContext.selectedText,
      explanation: currentSelectionContext.lastAnswer,
      page_url: window.location.href,
      mode: currentSelectionContext.mode,
    };

    chrome.runtime.sendMessage({
      type: "FEEDBACK_REQUEST",
      payload: feedbackPayload,
    });

    chrome.storage.local.get([STORAGE_FEEDBACK_KEY], (res) => {
      const list = res[STORAGE_FEEDBACK_KEY] || [];
      list.push({ ...feedbackPayload, timestamp: Date.now() });
      if (list.length > 50) {
        list.shift();
      }
      chrome.storage.local.set({ [STORAGE_FEEDBACK_KEY]: list });
    });
  }

  function startExplanation(rect, selectedText, surroundingText, mode = "explain") {
    disconnectActivePort();

    currentSelectionContext = {
      rect,
      selectedText,
      surroundingText,
      lastAnswer: "",
      lastQuote: "",
      mode,
    };

    rateUpBtn.classList.remove("is-active");
    rateDownBtn.classList.remove("is-active");
    cachedBadge.classList.remove("is-visible");

    const trimmed = selectedText.trim();
    const preview = trimmed.length > 120 ? `${trimmed.slice(0, 120)}...` : trimmed;
    selectedPreviewEl.textContent =
      mode === "simplify"
        ? `Simplifying: "${preview}"`
        : mode === "summarize"
        ? `Page Summary: "${document.title || "Current Page"}"`
        : `"${preview}"`;

    answerEl.textContent = "";
    sourceEl.textContent = "";
    sourceEl.classList.remove("is-visible");
    actionsEl.classList.remove("is-visible");
    errorEl.textContent = "";
    errorEl.classList.remove("is-visible");

    if (trimmed.length > MAX_SELECTION_CHARS) {
      loadingEl.classList.remove("is-active");
      errorEl.textContent = `Selection is too long (${trimmed.length} characters). Please highlight up to ${MAX_SELECTION_CHARS} characters.`;
      errorEl.classList.add("is-visible");
      positionPopupNearRect(rect);
      return;
    }

    const cacheKey = getCacheKey(trimmed, mode);
    chrome.storage.local.get([STORAGE_CACHE_KEY], (res) => {
      const cache = res[STORAGE_CACHE_KEY] || {};
      const cachedItem = cache[cacheKey];

      if (cachedItem && cachedItem.explanation) {
        renderAnswerAndSource(cachedItem.explanation, cachedItem.supporting_quote);
        cachedBadge.classList.add("is-visible");
        actionsEl.classList.add("is-visible");
        positionPopupNearRect(rect);

        const userPrompt =
          mode === "simplify"
            ? `Explain in simpler terms: "${trimmed}"`
            : mode === "summarize"
            ? "Summarize this page"
            : trimmed;
        saveTurnToSharedConversation(
          userPrompt,
          cachedItem.explanation,
          cachedItem.supporting_quote,
          currentSelectionContext
        );
        return;
      }

      loadingTextEl.textContent =
        mode === "simplify" ? "Simplifying..." : mode === "summarize" ? "Summarizing page..." : "Explaining...";
      loadingEl.classList.add("is-active");
      positionPopupNearRect(rect);

      let streamedText = "";
      const port = chrome.runtime.connect({ name: "whatsthat-explain" });
      activePort = port;

      port.onMessage.addListener((msg) => {
        if (port !== activePort) {
          return;
        }

        if (msg.type === "chunk") {
          loadingEl.classList.remove("is-active");
          streamedText += msg.text || "";
          answerEl.textContent = streamedText;
        } else if (msg.type === "done") {
          loadingEl.classList.remove("is-active");
          const { bodyText, quote } = renderAnswerAndSource(streamedText, msg.supporting_quote);
          actionsEl.classList.add("is-visible");

          saveToCache(cacheKey, bodyText, quote);

          const userPrompt =
            mode === "simplify"
              ? `Explain in simpler terms: "${trimmed}"`
              : mode === "summarize"
              ? "Summarize this page"
              : trimmed;
          saveTurnToSharedConversation(userPrompt, bodyText, quote, currentSelectionContext);

          disconnectActivePort();
        } else if (msg.type === "error") {
          loadingEl.classList.remove("is-active");
          errorEl.textContent = msg.message || "Could not explain this selection.";
          errorEl.classList.add("is-visible");
          disconnectActivePort();
        }
      });

      port.onDisconnect.addListener(() => {
        if (port === activePort) {
          loadingEl.classList.remove("is-active");
          activePort = null;
        }
      });

      chrome.storage.local.get([STORAGE_CONVERSATION_KEY], (res) => {
        const conv = res[STORAGE_CONVERSATION_KEY];
        const history = (conv?.turns || []).slice(-6).map((t) => ({
          role: t.role,
          content: t.content,
        }));

        port.postMessage({
          type: "EXPLAIN_REQUEST",
          payload: {
            selected_text: trimmed,
            surrounding_text: surroundingText,
            page_title: document.title || "",
            page_url: window.location.href,
            mode: mode,
            history: history,
          },
        });
      });
    });
  }

  // --- 5. Idle Detection ---

  function recordActivity() {
    lastActivityTime = Date.now();
  }

  window.addEventListener("mousemove", recordActivity, { passive: true });
  window.addEventListener("keydown", recordActivity, { passive: true });
  window.addEventListener("scroll", recordActivity, { passive: true });
  window.addEventListener("click", recordActivity, { passive: true });

  setInterval(() => {
    if (!isEnabled || hasShownIdleToast) {
      return;
    }
    const idleDuration = Date.now() - lastActivityTime;
    if (idleDuration >= IDLE_TIMEOUT_MS) {
      hasShownIdleToast = true;
      idleToast.classList.add("is-visible");
    }
  }, 10000);

  // --- 6. Event Listeners ---

  chrome.storage.local.get([STORAGE_KEY], (result) => {
    const saved = typeof result[STORAGE_KEY] === "boolean" ? result[STORAGE_KEY] : true;
    renderToggleState(saved);
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "local" && changes[STORAGE_KEY]) {
      renderToggleState(changes[STORAGE_KEY].newValue);
    }
  });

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

  simplifyBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    if (currentSelectionContext.selectedText) {
      startExplanation(
        currentSelectionContext.rect,
        currentSelectionContext.selectedText,
        currentSelectionContext.surroundingText,
        "simplify"
      );
    }
  });

  followupBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    hidePopup();
    chrome.runtime.sendMessage({ type: "OPEN_SIDEPANEL" });
  });

  rateUpBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    submitRating("up");
  });

  rateDownBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    submitRating("down");
  });

  toastClose.addEventListener("click", (event) => {
    event.stopPropagation();
    idleToast.classList.remove("is-visible");
  });

  summarizeBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    idleToast.classList.remove("is-visible");
    const overviewText = extractPageOverview();
    startExplanation(
      null,
      `Provide a clear, 3 to 5 bullet summary of the key ideas, findings, and takeaways on "${document.title || "this page"}".`,
      overviewText,
      "summarize"
    );
  });

  document.addEventListener("mouseup", (event) => {
    if (event.composedPath().includes(host)) {
      return;
    }

    if (!isEnabled) {
      return;
    }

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

      if (!rect || (rect.width === 0 && rect.height === 0)) {
        return;
      }

      const surroundingText = extractSurroundingContext(range, text);
      startExplanation(rect, text, surroundingText, "explain");
    }, 10);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      hidePopup();
      idleToast.classList.remove("is-visible");
    }
  });
})();
