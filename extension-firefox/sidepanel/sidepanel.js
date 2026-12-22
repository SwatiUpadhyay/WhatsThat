// WhatsThat Side Panel Script
// Persistent conversation history, real-time popup sync, user/AI role icons,
// SVG action controls, collapsible preferences, active context banner, and 5-bullet page summaries.

const STORAGE_CONVERSATION_KEY = "whatsThatConversation";
const STORAGE_FEEDBACK_KEY = "whatsThatFeedback";
const STORAGE_PREFS_KEY = "whatsThatPrefs";
const STORAGE_USER_KEY = "whatsThatUserGeminiKey";

const DEFAULT_PREFS = {
  depth: "beginner",
  target_language: "English",
  niche_mode: "general",
  access_code: "",
};

let prefs = { ...DEFAULT_PREFS };

let conversationState = {
  turns: [],
  context: {
    selected_text: "",
    surrounding_text: "",
    page_title: "",
    page_url: "",
  },
};

const messagesContainer = document.getElementById("chat-messages");
const emptyState = document.getElementById("empty-state");
const welcomeSummarizeBtn = document.getElementById("welcome-summarize-btn");
const loadingIndicator = document.getElementById("loading-indicator");
const userInput = document.getElementById("user-input");
const sendBtn = document.getElementById("send-btn");
const clearBtn = document.getElementById("clear-btn");
const minimizeBtn = document.getElementById("minimize-btn");

const summarizePageBtn = document.getElementById("summarize-page-btn");
const toggleSettingsBtn = document.getElementById("toggle-settings-btn");
const activePrefsPill = document.getElementById("active-prefs-pill");
const settingsDrawer = document.getElementById("settings-drawer");
const settingDepth = document.getElementById("setting-depth");
const settingLanguage = document.getElementById("setting-language");
const settingNiche = document.getElementById("setting-niche");
const settingAccessCode = document.getElementById("setting-access-code");
const settingUserGeminiKey = document.getElementById("setting-user-gemini-key");
const saveUserKeyBtn = document.getElementById("save-user-key-btn");
const removeUserKeyBtn = document.getElementById("remove-user-key-btn");
const userKeyStatusEl = document.getElementById("user-key-status");
const userKeyFeedbackEl = document.getElementById("user-key-feedback");
const applySettingsBtn = document.getElementById("apply-settings-btn");

const contextBanner = document.getElementById("context-banner");
const contextBannerText = document.getElementById("context-banner-text");

let activePort = null;
let isGenerating = false;
let userKeyEnding = "";

// --- SVG Icon Builder (No Emojis) ---

const SVG_ICONS = {
  assistant: [["path", { d: "M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z" }]],
  user: [
    ["path", { d: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" }],
    ["circle", { cx: "12", cy: "7", r: "4" }],
  ],
  thumbUp: [
    ["path", { d: "M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3H14z" }],
    ["path", { d: "M7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3" }],
  ],
  thumbDown: [
    ["path", { d: "M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3H10z" }],
    ["path", { d: "M17 2h2.67A2.31 2.31 0 0 1 22 4v7a2.31 2.31 0 0 1-2.33 2H17" }],
  ],
  copy: [
    ["rect", { x: "9", y: "9", width: "13", height: "13", rx: "2", ry: "2" }],
    ["path", { d: "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" }],
  ],
  check: [["polyline", { points: "20 6 9 17 4 12" }]],
};

function createSvg(shapes, size = 12) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2.1");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.style.flexShrink = "0";
  for (const [tag, attrs] of shapes) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, v);
    }
    svg.appendChild(node);
  }
  return svg;
}

// --- UI Helpers ---

function scrollToBottom() {
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

function stripTrailingSource(rawText) {
  const sourceRegex = /\n*Source:\s*"([^"]+)"\s*$/i;
  return rawText.trim().replace(sourceRegex, "").trim();
}

function appendFormattedInline(parent, text) {
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parent.append(document.createTextNode(text.slice(lastIndex, match.index)));
    }
    const token = match[0];
    if (token.startsWith("**")) {
      const strong = document.createElement("strong");
      strong.textContent = token.slice(2, -2);
      parent.append(strong);
    } else {
      const code = document.createElement("code");
      code.textContent = token.slice(1, -1);
      parent.append(code);
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    parent.append(document.createTextNode(text.slice(lastIndex)));
  }
}

function renderFormattedText(container, rawText) {
  container.replaceChildren();
  const lines = (rawText || "").split(/\r?\n/);
  let currentList = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      currentList = null;
      continue;
    }

    const bulletMatch = line.match(/^(?:[-*•]|\d+\.)\s+(.*)$/);
    if (bulletMatch) {
      if (!currentList) {
        currentList = document.createElement("ul");
        container.append(currentList);
      }
      const li = document.createElement("li");
      appendFormattedInline(li, bulletMatch[1]);
      currentList.append(li);
    } else {
      currentList = null;
      const p = document.createElement("p");
      appendFormattedInline(p, line);
      container.append(p);
    }
  }
}

function setInputsDisabled(disabled) {
  isGenerating = Boolean(disabled);
  sendBtn.disabled = isGenerating;
  userInput.disabled = isGenerating;
  userInput.placeholder = isGenerating
    ? "Wait for WhatsThat to finish answering..."
    : "Ask a follow-up question about this page...";
  if (summarizePageBtn) summarizePageBtn.disabled = isGenerating;
  if (welcomeSummarizeBtn) welcomeSummarizeBtn.disabled = isGenerating;
}

function renderContextBanner() {
  if (!contextBanner || !contextBannerText) return;
  const topic = (conversationState.context?.selected_text || "").trim();
  const title = (conversationState.context?.page_title || "").trim();

  if (!topic && !title) {
    contextBanner.classList.remove("visible");
    contextBannerText.textContent = "";
    return;
  }

  const shortTopic = topic.length > 42 ? `${topic.slice(0, 42)}...` : topic;
  const parts = [];
  if (shortTopic) parts.push(`"${shortTopic}"`);
  if (title) parts.push(title);

  contextBannerText.textContent = `Context: ${parts.join(" · ")}`;
  contextBanner.classList.add("visible");
}

function sendFeedback(rating, explanationText) {
  const payload = {
    rating,
    selected_text: conversationState.context.selected_text || "",
    explanation: explanationText || "",
    page_url: conversationState.context.page_url || "",
    mode: "sidepanel",
  };

  chrome.runtime.sendMessage({
    type: "FEEDBACK_REQUEST",
    payload,
  });

  chrome.storage.local.get([STORAGE_FEEDBACK_KEY], (res) => {
    const list = res[STORAGE_FEEDBACK_KEY] || [];
    list.push({ ...payload, timestamp: Date.now() });
    if (list.length > 50) {
      list.shift();
    }
    chrome.storage.local.set({ [STORAGE_FEEDBACK_KEY]: list });
  });
}

function renderMessageBubble(turn) {
  const isAssistant = turn.role === "assistant";

  const row = document.createElement("div");
  row.className = `msg-row ${isAssistant ? "assistant" : "user"}`;

  // Distinct role header with User vs AI icon
  const header = document.createElement("div");
  header.className = "msg-role-header";

  const avatar = document.createElement("span");
  avatar.className = `role-avatar ${isAssistant ? "assistant" : "user"}`;
  avatar.append(createSvg(isAssistant ? SVG_ICONS.assistant : SVG_ICONS.user, 11));

  const roleName = document.createElement("span");
  roleName.textContent = isAssistant ? "WhatsThat" : "You";

  if (isAssistant) {
    header.append(avatar, roleName);
  } else {
    header.append(roleName, avatar);
  }

  const bubble = document.createElement("div");
  bubble.className = `chat-bubble ${isAssistant ? "assistant" : "user"}`;

  const textEl = document.createElement("div");
  textEl.className = "chat-content";
  if (isAssistant) {
    renderFormattedText(textEl, turn.content);
  } else {
    textEl.textContent = turn.content;
  }
  bubble.appendChild(textEl);

  if (isAssistant) {
    if (turn.supporting_quote) {
      const sourceBox = document.createElement("div");
      sourceBox.className = "source-box";
      sourceBox.textContent = `Based on: "${turn.supporting_quote}"`;
      bubble.appendChild(sourceBox);
    }

    const actionBar = document.createElement("div");
    actionBar.className = "bubble-actions";

    const ratingGroup = document.createElement("div");
    ratingGroup.className = "bubble-action-group";

    const upBtn = document.createElement("button");
    upBtn.type = "button";
    upBtn.className = `bubble-icon-btn ${turn.rating === "up" ? "active" : ""}`;
    upBtn.title = "Helpful response";
    upBtn.setAttribute("aria-label", "Helpful response");
    upBtn.append(createSvg(SVG_ICONS.thumbUp, 12));

    const downBtn = document.createElement("button");
    downBtn.type = "button";
    downBtn.className = `bubble-icon-btn ${turn.rating === "down" ? "active" : ""}`;
    downBtn.title = "Needs improvement";
    downBtn.setAttribute("aria-label", "Needs improvement");
    downBtn.append(createSvg(SVG_ICONS.thumbDown, 12));

    upBtn.addEventListener("click", () => {
      turn.rating = "up";
      upBtn.classList.add("active");
      downBtn.classList.remove("active");
      saveConversation();
      sendFeedback("up", turn.content);
    });

    downBtn.addEventListener("click", () => {
      turn.rating = "down";
      downBtn.classList.add("active");
      upBtn.classList.remove("active");
      saveConversation();
      sendFeedback("down", turn.content);
    });

    ratingGroup.append(upBtn, downBtn);

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "bubble-icon-btn";
    copyBtn.title = "Copy response";
    const copyLabel = document.createElement("span");
    copyLabel.textContent = "Copy";
    copyBtn.append(createSvg(SVG_ICONS.copy, 12), copyLabel);

    copyBtn.addEventListener("click", () => {
      if (!turn.content) return;
      navigator.clipboard?.writeText(turn.content).then(() => {
        copyBtn.replaceChildren();
        const doneLabel = document.createElement("span");
        doneLabel.textContent = "Copied";
        copyBtn.append(createSvg(SVG_ICONS.check, 12), doneLabel);
        setTimeout(() => {
          copyBtn.replaceChildren();
          const resetLabel = document.createElement("span");
          resetLabel.textContent = "Copy";
          copyBtn.append(createSvg(SVG_ICONS.copy, 12), resetLabel);
        }, 1500);
      });
    });

    actionBar.append(ratingGroup, copyBtn);
    bubble.appendChild(actionBar);
  }

  row.append(header, bubble);
  messagesContainer.appendChild(row);
  scrollToBottom();
  return { bubble, textEl };
}

function renderConversation(state) {
  messagesContainer.replaceChildren();
  renderContextBanner();

  if (!state.turns || state.turns.length === 0) {
    emptyState.style.display = "block";
    messagesContainer.appendChild(emptyState);
    return;
  }

  emptyState.style.display = "none";
  for (const turn of state.turns) {
    renderMessageBubble(turn);
  }
}

function saveConversation() {
  chrome.storage.local.set({ [STORAGE_CONVERSATION_KEY]: conversationState });
}

// --- Preferences Management & Drawer State ---

function formatPrefsSummary(p) {
  const depthLabel = p.depth === "professional" ? "Professional" : "Beginner";
  const nicheLabel = p.niche_mode === "finance_regulatory" ? "Financial & Regulatory" : "General";
  const codeBadge = (p.access_code || "").trim() ? " · Passcode set" : "";
  const keyBadge = userKeyEnding ? ` · Own key (....${userKeyEnding})` : "";
  return `${depthLabel} · ${p.target_language || "English"} · ${nicheLabel}${codeBadge}${keyBadge}`;
}

function updateUserKeyUI(storedKey) {
  const trimmed = (storedKey || "").trim();
  userKeyEnding = trimmed.length >= 4 ? trimmed.slice(-4) : "";

  if (userKeyStatusEl) {
    if (userKeyEnding) {
      userKeyStatusEl.textContent = `Using your own key (ending ....${userKeyEnding})`;
      userKeyStatusEl.classList.add("is-active");
    } else {
      userKeyStatusEl.textContent = "Using shared free-tier key";
      userKeyStatusEl.classList.remove("is-active");
    }
  }
  if (removeUserKeyBtn) {
    removeUserKeyBtn.disabled = !trimmed;
  }
  if (settingUserGeminiKey) {
    settingUserGeminiKey.placeholder = userKeyEnding
      ? "Saved (paste new key to replace)"
      : "Paste Gemini API key";
  }
  if (activePrefsPill) {
    activePrefsPill.textContent = formatPrefsSummary(prefs);
  }
}

function showUserKeyFeedback(message, isError = false) {
  if (!userKeyFeedbackEl) return;
  if (!message) {
    userKeyFeedbackEl.textContent = "";
    userKeyFeedbackEl.className = "byok-feedback";
    return;
  }
  userKeyFeedbackEl.textContent = message;
  userKeyFeedbackEl.className = `byok-feedback is-visible ${isError ? "is-error" : "is-ok"}`;
}

function saveUserKeyFromUI() {
  if (!settingUserGeminiKey) return;
  const candidate = settingUserGeminiKey.value.trim();
  if (!candidate) {
    showUserKeyFeedback("Paste your Gemini API key first.", true);
    return;
  }
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(candidate)) {
    showUserKeyFeedback("That key format looks invalid. Paste the exact key from Google AI Studio.", true);
    return;
  }

  chrome.storage.local.set({ [STORAGE_USER_KEY]: candidate }, () => {
    settingUserGeminiKey.value = "";
    updateUserKeyUI(candidate);
    showUserKeyFeedback("Key saved in this browser.", false);
  });
}

function removeUserKey() {
  chrome.storage.local.remove([STORAGE_USER_KEY], () => {
    if (settingUserGeminiKey) {
      settingUserGeminiKey.value = "";
    }
    updateUserKeyUI("");
    showUserKeyFeedback("Personal key removed. Using shared free-tier key.", false);
  });
}

function applyPrefsToUI(nextPrefs) {
  prefs = { ...DEFAULT_PREFS, ...(nextPrefs || {}) };
  if (settingDepth) settingDepth.value = prefs.depth;
  if (settingLanguage) settingLanguage.value = prefs.target_language;
  if (settingNiche) settingNiche.value = prefs.niche_mode;
  if (settingAccessCode) settingAccessCode.value = prefs.access_code || "";
  if (activePrefsPill) activePrefsPill.textContent = formatPrefsSummary(prefs);
}

function savePrefsFromUI() {
  prefs = {
    depth: settingDepth ? settingDepth.value : DEFAULT_PREFS.depth,
    target_language: settingLanguage ? settingLanguage.value : DEFAULT_PREFS.target_language,
    niche_mode: settingNiche ? settingNiche.value : DEFAULT_PREFS.niche_mode,
    access_code: settingAccessCode ? settingAccessCode.value.trim() : "",
  };
  if (activePrefsPill) activePrefsPill.textContent = formatPrefsSummary(prefs);
  chrome.storage.local.set({ [STORAGE_PREFS_KEY]: prefs });
}

function setDrawerOpen(isOpen) {
  if (!settingsDrawer) return;
  settingsDrawer.classList.toggle("open", isOpen);
  if (toggleSettingsBtn) {
    toggleSettingsBtn.classList.toggle("is-active", isOpen);
  }
}

function loadInitialState() {
  chrome.storage.local.get([STORAGE_CONVERSATION_KEY, STORAGE_PREFS_KEY, STORAGE_USER_KEY], (result) => {
    updateUserKeyUI(result && result[STORAGE_USER_KEY]);

    if (result && result[STORAGE_PREFS_KEY]) {
      applyPrefsToUI(result[STORAGE_PREFS_KEY]);
    } else {
      applyPrefsToUI(DEFAULT_PREFS);
    }

    if (result && result[STORAGE_CONVERSATION_KEY]) {
      conversationState = result[STORAGE_CONVERSATION_KEY];
    }
    renderConversation(conversationState);
  });
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") return;

  if (changes[STORAGE_USER_KEY]) {
    updateUserKeyUI(changes[STORAGE_USER_KEY].newValue || "");
  }

  if (changes[STORAGE_CONVERSATION_KEY] && !isGenerating) {
    conversationState = changes[STORAGE_CONVERSATION_KEY].newValue || {
      turns: [],
      context: { selected_text: "", surrounding_text: "", page_title: "", page_url: "" },
    };
    renderConversation(conversationState);
  }

  if (changes[STORAGE_PREFS_KEY]) {
    applyPrefsToUI(changes[STORAGE_PREFS_KEY].newValue);
  }
});

// --- Shared Streaming Helper ---

function streamToSidePanel({
  displayPrompt,
  requestText,
  surroundingText,
  pageTitle,
  pageUrl,
  mode,
  historyTurns,
}) {
  setInputsDisabled(true);
  setDrawerOpen(false);

  const userTurn = { role: "user", content: displayPrompt };
  conversationState.turns.push(userTurn);
  saveConversation();
  renderConversation(conversationState);

  loadingIndicator.classList.add("active");
  scrollToBottom();

  const assistantTurn = { role: "assistant", content: "", supporting_quote: null, rating: null };
  const { bubble, textEl } = renderMessageBubble(assistantTurn);

  let streamedText = "";
  if (activePort) {
    try {
      activePort.disconnect();
    } catch {}
  }

  const port = chrome.runtime.connect({ name: "whatsthat-explain" });
  activePort = port;

  port.onMessage.addListener((msg) => {
    if (port !== activePort) return;

    if (msg.type === "chunk") {
      loadingIndicator.classList.remove("active");
      streamedText += msg.text || "";
      renderFormattedText(textEl, streamedText.replace(/\n*Source:\s*"[^"]*"?\s*$/i, ""));
      scrollToBottom();
    } else if (msg.type === "done") {
      loadingIndicator.classList.remove("active");
      setInputsDisabled(false);

      assistantTurn.content = stripTrailingSource(streamedText);
      assistantTurn.supporting_quote = msg.supporting_quote || null;

      conversationState.turns.push(assistantTurn);
      if (conversationState.turns.length > 20) {
        conversationState.turns = conversationState.turns.slice(-20);
      }
      saveConversation();
      renderConversation(conversationState);

      try {
        port.disconnect();
      } catch {}
      activePort = null;
    } else if (msg.type === "error") {
      loadingIndicator.classList.remove("active");
      setInputsDisabled(false);
      const actionsBar = bubble.querySelector(".bubble-actions");
      if (actionsBar) actionsBar.remove();
      textEl.textContent = msg.message || "Could not get explanation.";
      textEl.style.color = "#991b1b";
      bubble.style.backgroundColor = "#fef2f2";
      bubble.style.borderColor = "#fecaca";
      scrollToBottom();
      try {
        port.disconnect();
      } catch {}
      activePort = null;
    }
  });

  port.onDisconnect.addListener(() => {
    if (port === activePort) {
      loadingIndicator.classList.remove("active");
      setInputsDisabled(false);
      activePort = null;
    }
  });

  port.postMessage({
    type: "EXPLAIN_REQUEST",
    payload: {
      selected_text: requestText,
      surrounding_text: surroundingText,
      page_title: pageTitle,
      page_url: pageUrl,
      mode,
      depth: prefs.depth,
      target_language: prefs.target_language,
      niche_mode: prefs.niche_mode,
      history: historyTurns,
    },
  });
}

// --- Actions: Follow-up & 5-Bullet Page Summary ---

function mergeContextWithOverview(focusedText, overviewText) {
  const focused = (focusedText || "").trim();
  const overview = (overviewText || "").trim();
  if (!focused) return overview.slice(0, 3800);
  if (!overview || overview.includes(focused)) {
    return (overview.length > focused.length ? overview : focused).slice(0, 3800);
  }
  return `${focused}\n\n${overview}`.slice(0, 3800);
}

function resolveActivePageContext(callback) {
  const currentCtx = conversationState.context || {};

  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const activeTab = tabs && tabs[0];
    if (!activeTab || typeof activeTab.id !== "number") {
      callback(currentCtx);
      return;
    }

    chrome.tabs.sendMessage(activeTab.id, { type: "GET_PAGE_OVERVIEW" }, (response) => {
      if (chrome.runtime.lastError || !response) {
        const fallbackTitle = (activeTab.title || "").trim().slice(0, 280);
        if (fallbackTitle && !currentCtx.page_title) {
          conversationState.context = {
            ...currentCtx,
            page_title: fallbackTitle,
            page_url: (activeTab.url || currentCtx.page_url || "").slice(0, 1900),
          };
          saveConversation();
        }
        callback(conversationState.context || currentCtx);
        return;
      }

      const liveUrl = (response.url || activeTab.url || "").trim().slice(0, 1900);
      const liveTitle = (response.title || activeTab.title || "").trim().slice(0, 280);
      const liveOverview = (response.overview || "").trim();
      const storedUrl = (currentCtx.page_url || "").trim();
      const isNewPage = Boolean(liveUrl && storedUrl && liveUrl !== storedUrl);

      if (isNewPage || !(currentCtx.page_title || "").trim() || !(currentCtx.surrounding_text || "").trim()) {
        conversationState.context = {
          selected_text: isNewPage ? "" : currentCtx.selected_text || "",
          surrounding_text: (isNewPage
            ? liveOverview
            : mergeContextWithOverview(currentCtx.surrounding_text, liveOverview)
          ).slice(0, 3800),
          page_title: liveTitle || currentCtx.page_title || "",
          page_url: liveUrl || storedUrl,
        };
        saveConversation();
        callback(conversationState.context);
        return;
      }

      // Same page with existing highlight focus: enrich request with full page overview without dropping banner topic.
      const combinedSurrounding = mergeContextWithOverview(currentCtx.surrounding_text, liveOverview);
      callback({
        ...currentCtx,
        page_title: liveTitle || currentCtx.page_title || "",
        surrounding_text: combinedSurrounding,
      });
    });
  });
}

function sendFollowup() {
  if (isGenerating) return;

  const text = (userInput.value || "").trim();
  if (!text) return;

  if (text.length > 1500) {
    showInlineErrorBubble(
      `Your question is too long (${text.length} characters). Please keep it under 1,500 characters.`
    );
    return;
  }

  setInputsDisabled(true);
  userInput.value = "";
  userInput.style.height = "auto";

  const historyPayload = conversationState.turns
    .slice(-10)
    .filter((t) => (t.content || "").trim().length > 0)
    .map((t) => ({
      role: t.role,
      content: t.content.trim().slice(0, 2800),
    }));

  resolveActivePageContext((ctx) => {
    streamToSidePanel({
      displayPrompt: text,
      requestText: text,
      surroundingText: ctx.surrounding_text || "",
      pageTitle: ctx.page_title || "",
      pageUrl: ctx.page_url || "",
      mode: "followup",
      historyTurns: historyPayload,
    });
  });
}

function showInlineErrorBubble(message) {
  emptyState.style.display = "none";
  const { textEl } = renderMessageBubble({ role: "assistant", content: "", supporting_quote: null });
  textEl.textContent = message;
  textEl.style.color = "#dc2626";
}

function summarizeActivePage() {
  if (isGenerating) return;
  setInputsDisabled(true);
  setDrawerOpen(false);

  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const activeTab = tabs && tabs[0];
    if (!activeTab || typeof activeTab.id !== "number") {
      setInputsDisabled(false);
      showInlineErrorBubble("No active webpage tab found to summarize.");
      return;
    }

    chrome.tabs.sendMessage(activeTab.id, { type: "GET_PAGE_OVERVIEW" }, (response) => {
      if (chrome.runtime.lastError || !response) {
        setInputsDisabled(false);
        showInlineErrorBubble(
          "Cannot read this page. Please refresh the webpage (Ctrl+F5) or make sure it is not a protected banking, email, or browser-internal page."
        );
        return;
      }

      const overview = (response.overview || "").trim();
      if (!overview) {
        setInputsDisabled(false);
        showInlineErrorBubble("Not enough readable paragraph text was found on this page to summarize.");
        return;
      }

      const title = response.title || "this page";
      const url = response.url || "";

      conversationState.context = {
        selected_text: `Summarize: ${title}`,
        surrounding_text: overview,
        page_title: title,
        page_url: url,
      };

      streamToSidePanel({
        displayPrompt: `Summarize "${title}" in 5 bullets`,
        requestText: `Provide a clear 5-bullet summary of the key ideas, findings, and takeaways on "${title}".`,
        surroundingText: overview,
        pageTitle: title,
        pageUrl: url,
        mode: "summarize",
        historyTurns: [],
      });
    });
  });
}

// --- Event Listeners ---

sendBtn.addEventListener("click", sendFollowup);

userInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    if (!isGenerating) {
      sendFollowup();
    }
  }
});

userInput.addEventListener("input", () => {
  userInput.style.height = "auto";
  userInput.style.height = `${Math.min(userInput.scrollHeight, 110)}px`;
});

clearBtn.addEventListener("click", () => {
  if (activePort) {
    try {
      activePort.disconnect();
    } catch {}
    activePort = null;
  }
  loadingIndicator.classList.remove("active");
  setInputsDisabled(false);
  conversationState = {
    turns: [],
    context: {
      selected_text: "",
      surrounding_text: "",
      page_title: "",
      page_url: "",
    },
  };
  saveConversation();
  chrome.storage.local.remove(["whatsThatCache", "whatsThatFeedback"]);
  renderConversation(conversationState);
});

if (minimizeBtn) {
  minimizeBtn.addEventListener("click", () => {
    if (typeof browser !== "undefined" && browser.sidebarAction?.close) {
      browser.sidebarAction.close().catch(() => window.close());
    } else {
      window.close();
    }
  });
}

if (toggleSettingsBtn && settingsDrawer) {
  toggleSettingsBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    setDrawerOpen(!settingsDrawer.classList.contains("open"));
  });
}

if (activePrefsPill && settingsDrawer) {
  activePrefsPill.addEventListener("click", (e) => {
    e.stopPropagation();
    setDrawerOpen(!settingsDrawer.classList.contains("open"));
  });
}

if (applySettingsBtn) {
  applySettingsBtn.addEventListener("click", () => {
    savePrefsFromUI();
    setDrawerOpen(false);
  });
}

// Collapse Preferences drawer if the user clicks outside it in the chat panel
document.addEventListener("click", (e) => {
  if (
    settingsDrawer &&
    settingsDrawer.classList.contains("open") &&
    !settingsDrawer.contains(e.target) &&
    e.target !== toggleSettingsBtn &&
    !toggleSettingsBtn?.contains(e.target) &&
    e.target !== activePrefsPill
  ) {
    setDrawerOpen(false);
  }
});

if (summarizePageBtn) {
  summarizePageBtn.addEventListener("click", summarizeActivePage);
}

if (welcomeSummarizeBtn) {
  welcomeSummarizeBtn.addEventListener("click", summarizeActivePage);
}

[settingDepth, settingLanguage, settingNiche, settingAccessCode].forEach((el) => {
  if (el) {
    el.addEventListener("change", savePrefsFromUI);
  }
});

if (saveUserKeyBtn) {
  saveUserKeyBtn.addEventListener("click", saveUserKeyFromUI);
}

if (removeUserKeyBtn) {
  removeUserKeyBtn.addEventListener("click", removeUserKey);
}

if (settingUserGeminiKey) {
  settingUserGeminiKey.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      saveUserKeyFromUI();
    }
  });
}

// Initial load
loadInitialState();
