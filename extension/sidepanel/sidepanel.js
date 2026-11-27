// WhatsThat Side Panel Script
// Will manage the persistent conversation history and follow-up questions in Phase 5.

document.addEventListener("DOMContentLoaded", () => {
  const statusEl = document.getElementById("status-message");
  if (statusEl) {
    statusEl.textContent =
      "WhatsThat extension skeleton is loaded! Text selection and AI chat will be added in the next phases.";
  }
  console.log("[WhatsThat] Side panel loaded.");
});
