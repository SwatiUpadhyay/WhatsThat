// WhatsThat Background Service Worker (Phase 9)
// Bridges content script/sidepanel with the Python backend, manages side panel opening,
// and routes user ratings/feedback.

// Central backend URL config (live Vercel deployment).
const BACKEND_BASE_URL = "https://whatsthat-kappa.vercel.app";

const STORAGE_USER_KEY = "whatsThatUserGeminiKey";

async function getBackendHeaders(includeUserGeminiKey = false) {
  const headers = { "Content-Type": "application/json" };
  try {
    const keysToRead = includeUserGeminiKey
      ? ["whatsThatPrefs", STORAGE_USER_KEY]
      : ["whatsThatPrefs"];
    const result = await chrome.storage.local.get(keysToRead);
    const code = (result?.whatsThatPrefs?.access_code || "").trim();
    if (code) {
      headers["X-WhatsThat-Code"] = code;
    }

    if (includeUserGeminiKey) {
      const userKey = (result?.[STORAGE_USER_KEY] || "").trim();
      const targetUrl = new URL(BACKEND_BASE_URL);
      if (userKey && targetUrl.protocol === "https:") {
        headers["X-User-Gemini-Key"] = userKey;
      }
    }
  } catch {
    // Ignore storage or URL errors and proceed with default headers only.
  }
  return headers;
}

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

// Stream an explanation from /explain over a long-lived port to the content script or side panel.
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "whatsthat-explain") {
    return;
  }

  let abortController = null;
  let portDisconnected = false;

  const safePost = (payload) => {
    if (!portDisconnected) {
      try {
        port.postMessage(payload);
      } catch {
        portDisconnected = true;
      }
    }
  };

  port.onDisconnect.addListener(() => {
    portDisconnected = true;
    if (abortController) {
      abortController.abort();
      abortController = null;
    }
  });

  port.onMessage.addListener(async (message) => {
    if (message?.type !== "EXPLAIN_REQUEST") {
      return;
    }

    if (abortController) {
      abortController.abort();
    }
    abortController = new AbortController();
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      if (abortController) {
        abortController.abort();
      }
    }, 35000);

    try {
      const headers = await getBackendHeaders(true);
      const response = await fetch(`${BACKEND_BASE_URL}/explain`, {
        method: "POST",
        headers,
        signal: abortController.signal,
        body: JSON.stringify({
          selected_text: message.payload?.selected_text || "",
          surrounding_text: message.payload?.surrounding_text || "",
          page_title: message.payload?.page_title || "",
          page_url: message.payload?.page_url || "",
          mode: message.payload?.mode || "explain",
          depth: message.payload?.depth || "beginner",
          target_language: message.payload?.target_language || "English",
          niche_mode: message.payload?.niche_mode || "general",
          history: message.payload?.history || [],
          stream: true,
        }),
      });

      if (!response.ok) {
        let errorMessage = `Backend error (${response.status}). Please try again.`;
        try {
          const errData = await response.json();
          if (errData?.detail) {
            errorMessage = errData.detail;
          }
        } catch {
          // Keep default errorMessage if response body is not JSON.
        }
        safePost({ type: "error", message: errorMessage });
        return;
      }

      if (!response.body) {
        safePost({ type: "error", message: "Empty response stream from WhatsThat backend." });
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let receivedTerminalEvent = false;

      const processFrame = (frame) => {
        const dataLines = frame
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trim());

        if (dataLines.length === 0) {
          return;
        }

        try {
          const eventData = JSON.parse(dataLines.join("\n"));
          if (eventData?.type === "done" || eventData?.type === "error") {
            receivedTerminalEvent = true;
          }
          safePost(eventData);
        } catch {
          // Ignore malformed SSE lines cleanly.
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        // Normalize CRLF if present so SSE frame splitting always works cleanly.
        buffer = buffer.replace(/\r\n/g, "\n");
        const frames = buffer.split("\n\n");
        buffer = frames.pop() || "";

        for (const frame of frames) {
          processFrame(frame);
        }
      }

      // Flush any trailing SSE frame if the stream closed without a final double-newline.
      buffer += decoder.decode();
      if (buffer.trim()) {
        processFrame(buffer.replace(/\r\n/g, "\n"));
      }

      if (!receivedTerminalEvent && !portDisconnected) {
        safePost({
          type: "error",
          message: "The response stream ended unexpectedly. Please try again.",
        });
      }
    } catch (error) {
      if (error?.name === "AbortError") {
        if (timedOut) {
          safePost({
            type: "error",
            message: "The request timed out after 35 seconds. Please try again.",
          });
        }
        return;
      }
      safePost({
        type: "error",
        message: `Could not reach the WhatsThat backend at ${BACKEND_BASE_URL}. Please check your internet connection and try again.`,
      });
    } finally {
      clearTimeout(timeoutId);
    }
  });
});

// Handle requests from content scripts and side panel
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "OPEN_SIDEPANEL") {
    if (sender.tab?.id && chrome.sidePanel && chrome.sidePanel.open) {
      chrome.sidePanel
        .open({ tabId: sender.tab.id })
        .then(() => sendResponse({ ok: true }))
        .catch((err) => {
          console.warn("[WhatsThat] Could not open side panel:", err);
          sendResponse({ ok: false, error: err.message });
        });
      return true; // Keep message channel open for async response
    }
  }

  if (message?.type === "FEEDBACK_REQUEST") {
    getBackendHeaders(false)
      .then((headers) =>
        fetch(`${BACKEND_BASE_URL}/feedback`, {
          method: "POST",
          headers,
          body: JSON.stringify(message.payload || {}),
        })
      )
      .then((res) => res.json())
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err) => {
        console.warn("[WhatsThat] Could not submit feedback to backend:", err);
        sendResponse({ ok: false, error: err.message });
      });
    return true; // Keep message channel open for async response
  }

  sendResponse({ ok: true });
  return false;
});
