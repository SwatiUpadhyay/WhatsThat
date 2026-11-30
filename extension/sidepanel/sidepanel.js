// WhatsThat Side Panel Script (Phase 6)
// Manages persistent conversation history, real-time sync with popup,
// follow-up streaming, and thumbs up/down feedback ratings.

const STORAGE_CONVERSATION_KEY = "whatsThatConversation";
const STORAGE_FEEDBACK_KEY = "whatsThatFeedback";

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
const loadingIndicator = document.getElementById("loading-indicator");
const userInput = document.getElementById("user-input");
const sendBtn = document.getElementById("send-btn");
const clearBtn = document.getElementById("clear-btn");

let activePort = null;

// --- Helper Functions ---

function scrollToBottom() {
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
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
  const bubble = document.createElement("div");
  bubble.className = `chat-bubble ${turn.role}`;

  const textEl = document.createElement("span");
  textEl.textContent = turn.content;
  bubble.appendChild(textEl);

  if (turn.role === "assistant") {
    if (turn.supporting_quote) {
      const sourceBox = document.createElement("div");
      sourceBox.className = "source-box";
      sourceBox.textContent = `Based on: "${turn.supporting_quote}"`;
      bubble.appendChild(sourceBox);
    }

    // Thumbs up / down rating bar
    const rateBar = document.createElement("div");
    rateBar.className = "bubble-actions";

    const upBtn = document.createElement("button");
    upBtn.className = `bubble-rate-btn ${turn.rating === "up" ? "active" : ""}`;
    upBtn.title = "Good response";
    upBtn.textContent = "👍";

    const downBtn = document.createElement("button");
    downBtn.className = `bubble-rate-btn ${turn.rating === "down" ? "active" : ""}`;
    downBtn.title = "Poor response";
    downBtn.textContent = "👎";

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

    rateBar.append(upBtn, downBtn);
    bubble.appendChild(rateBar);
  }

  messagesContainer.appendChild(bubble);
  scrollToBottom();
  return { bubble, textEl };
}

function renderConversation(state) {
  messagesContainer.innerHTML = "";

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

// --- Load Saved Conversation ---

function loadSavedConversation() {
  chrome.storage.local.get([STORAGE_CONVERSATION_KEY], (result) => {
    if (result && result[STORAGE_CONVERSATION_KEY]) {
      conversationState = result[STORAGE_CONVERSATION_KEY];
      renderConversation(conversationState);
    } else {
      renderConversation(conversationState);
    }
  });
}

// Listen for updates from the popup content script
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes[STORAGE_CONVERSATION_KEY]) {
    conversationState = changes[STORAGE_CONVERSATION_KEY].newValue || {
      turns: [],
      context: { selected_text: "", surrounding_text: "", page_title: "", page_url: "" },
    };
    renderConversation(conversationState);
  }
});

// --- Send Follow-up Message ---

function sendFollowup() {
  const text = (userInput.value || "").trim();
  if (!text) {
    return;
  }

  userInput.value = "";
  userInput.style.height = "auto";
  sendBtn.disabled = true;

  // Add user turn
  const userTurn = { role: "user", content: text };
  conversationState.turns.push(userTurn);
  saveConversation();
  renderConversation(conversationState);

  // Show loading
  loadingIndicator.classList.add("active");
  scrollToBottom();

  // Create temporary assistant bubble for streaming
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
    if (msg.type === "chunk") {
      loadingIndicator.classList.remove("active");
      streamedText += msg.text || "";
      textEl.textContent = streamedText;
      scrollToBottom();
    } else if (msg.type === "done") {
      loadingIndicator.classList.remove("active");
      sendBtn.disabled = false;
      assistantTurn.content = streamedText;
      assistantTurn.supporting_quote = msg.supporting_quote || null;

      conversationState.turns.push(assistantTurn);
      saveConversation();
      renderConversation(conversationState);

      try {
        port.disconnect();
      } catch {}
      activePort = null;
    } else if (msg.type === "error") {
      loadingIndicator.classList.remove("active");
      sendBtn.disabled = false;
      textEl.textContent = `[Error: ${msg.message || "Could not get explanation."}]`;
      textEl.style.color = "#dc2626";
      try {
        port.disconnect();
      } catch {}
      activePort = null;
    }
  });

  port.onDisconnect.addListener(() => {
    loadingIndicator.classList.remove("active");
    sendBtn.disabled = false;
    activePort = null;
  });

  const historyPayload = conversationState.turns.slice(-10).map((t) => ({
    role: t.role,
    content: t.content,
  }));

  port.postMessage({
    type: "EXPLAIN_REQUEST",
    payload: {
      selected_text: text,
      surrounding_text: conversationState.context.surrounding_text || "",
      page_title: conversationState.context.page_title || "",
      page_url: conversationState.context.page_url || "",
      mode: "followup",
      history: historyPayload,
    },
  });
}

// --- Event Listeners ---

sendBtn.addEventListener("click", sendFollowup);

userInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendFollowup();
  }
});

userInput.addEventListener("input", () => {
  userInput.style.height = "auto";
  userInput.style.height = `${Math.min(userInput.scrollHeight, 120)}px`;
});

clearBtn.addEventListener("click", () => {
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
  renderConversation(conversationState);
});

// Initial load
loadSavedConversation();
