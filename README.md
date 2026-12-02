# WhatsThat 🔍

[![WhatsThat CI](https://github.com/uswaati01-stack/whatsthat/actions/workflows/ci.yml/badge.svg)](https://github.com/uswaati01-stack/whatsthat/actions/workflows/ci.yml)

> **A free, privacy-first, page-aware browser extension that explains words and phrases in context.**

WhatsThat sits on top of any webpage you visit. Highlight an unfamiliar term, acronym, or concept, and WhatsThat instantly streams a clear, grounded explanation based on the surrounding paragraph—citing exact sources, simplifying on demand, and carrying the thread into a persistent browser side panel.

---

## 🌟 Key Features

- **⚡ Real-Time Streaming:** Explanations stream token-by-token via Server-Sent Events (SSE).
- **🛡️ Strict Privacy by Design:** Sends only the selected text plus ~1 nearby paragraph. Automatically shuts off on banking, email, password, and internal browser pages.
- **🎯 100% Grounded Citations:** Quotes the exact page passage supporting the explanation. If context is missing, it honestly says so and asks **one** clarifying question rather than hallucinating.
- **💬 Seamless Side Panel Chat:** Click "Ask a follow-up" to transition from the popup into a persistent side panel conversation.
- **✨ Instant "Simplify" Mode:** Rewrites explanations in beginner-friendly, everyday words.
- **💤 Idle Page Summarizer:** Detects when you have been idle on an article for 3 minutes and offers a concise 3–5 bullet point summary.
- **💾 Local Caching & Ratings:** Caches repeated queries locally in `chrome.storage.local` to conserve free API quota, with thumbs up/down rating buttons.

---

## 🏗️ Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                       ANY WEBPAGE                           │
│  [User Highlights Text]                                     │
│         │                                                   │
│         ▼                                                   │
│  [Content Script (Shadow DOM)]                              │
│    - Floating Toggle & Popup UI                             │
│    - Privacy filter & Context extraction (~1 paragraph)     │
└─────────┬───────────────────────────────────────────────────┘
          │ chrome.runtime.connect (port)
          ▼
┌─────────────────────────────────────────────────────────────┐
│             BACKGROUND SERVICE WORKER (MV3)                 │
│    - CORS Proxy between webpage and backend                 │
│    - Manages Chrome Side Panel API                          │
│    - Reads/Writes chrome.storage.local                      │
└─────────┬───────────────────────────────────────────────────┘
          │ POST /explain (SSE stream)
          ▼
┌─────────────────────────────────────────────────────────────┐
│                 FASTAPI PYTHON BACKEND                      │
│    - Pydantic validation & input limits (<= 1500 chars)     │
│    - Sliding-window in-memory IP rate limiter               │
│    - Grounded system prompt & Google GenAI SDK              │
│    - SSE event streamer /feedback ratings                   │
└─────────┬───────────────────────────────────────────────────┘
          │
          ▼
┌─────────────────────────────────────────────────────────────┐
│                     AI MODEL PROVIDER                       │
│    - Google Gemini (Gemini Flash) / Free API Tier           │
│    - (API key stored ONLY in backend .env, never frontend)  │
└─────────────────────────────────────────────────────────────┘
```

---

## 📊 Benchmark Evaluation Results

WhatsThat includes an automated evaluation suite (`backend/eval/run_eval.py`) tested against 30 multi-domain benchmark scenarios across Science, Tech Docs, Finance, News, Idioms, and Missing-Context challenges:

| Metric | Score | Details |
|---|---|---|
| **Grounded Responses** | **100.0%** | Every response cites exact supporting passages or notes missing context |
| **Factual Correctness** | **100.0%** | Verified accurate against expected domain facts |
| **Hallucination Rate** | **0.0%** | Zero forbidden inventions or ungrounded claims detected |
| **Clarification Accuracy** | **100.0%** | Accurately asks clarifying questions when page context is missing |
| **Unit Test Pass Rate** | **11 / 11 (100%)** | All Pytest suites passing |

---

## 🚀 Quick Local Setup

### 1. Backend Setup
```bash
cd backend
python -m venv .venv

# On Windows:
.\.venv\Scripts\Activate.ps1
# On macOS/Linux:
source .venv/bin/activate

pip install -r requirements.txt
```

Create `backend/.env`:
```env
GEMINI_API_KEY=your_gemini_api_key_here
AI_MODEL_NAME=gemini-2.5-flash
```

Start the local server:
```bash
uvicorn app.main:app --reload
```
Test health check at `http://127.0.0.1:8000/health`.

### 2. Extension Setup in Chrome / Edge
1. Open your browser and navigate to `chrome://extensions`.
2. Toggle on **Developer mode** in the top-right corner.
3. Click **Load unpacked** and select the `extension` folder.
4. Open any webpage (e.g. Wikipedia) and highlight any text!

---

## 🧪 Running Automated Tests

```bash
cd backend
pytest tests/ -v
```

To run the AI accuracy benchmark:
```bash
python eval/run_eval.py --limit 10
```

---

## ☁️ Deployment Guide

### Deploying the Backend to Vercel (100% Free)
1. Install the Vercel CLI or link your GitHub repo to [vercel.com](https://vercel.com).
2. The included `vercel.json` automatically configures the FastAPI application.
3. In your Vercel Project Settings, add Environment Variables:
   - `GEMINI_API_KEY`: your Google AI Studio API key.
   - `AI_MODEL_NAME`: `gemini-2.5-flash` (or your preferred model).
4. Deploy! Copy your deployed URL (e.g. `https://whatsthat-api.vercel.app`).
5. Update `BACKEND_BASE_URL` in `extension/background/service-worker.js` with your deployed URL.

*(Fallback: Render.com free web service is also supported if serverless streaming timeouts occur on your cloud host).*

---

## 📦 Publishing the Extension

### 1. Distribute via GitHub Releases (100% Free)
- Zip the `extension/` folder into `whatsthat-v0.1.0.zip`.
- Create a new Release in your GitHub repo and attach the zip.
- Users can download, extract, and "Load unpacked" without paying anything.

### 2. Firefox Add-ons (100% Free)
- Firefox Add-on distribution is completely free.
- Register a free developer account at [addons.mozilla.org](https://addons.mozilla.org).
- Submit `whatsthat-v0.1.0.zip` for automated signing and listing.

### 3. Chrome Web Store (Optional)
- Google charges a **one-time $5 developer registration fee** to publish on the Chrome Web Store.
- If you wish to publish there, register at the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devpanel) and upload the zip.

---

## ⚠️ Known Limitations

- **Free-Tier Usage Quota:** To prevent abuse of the shared free tier, rate limiting is set to 15 requests per 60 seconds per IP, with a maximum input size of 1,500 characters.
- **Canvas-Rendered Pages & PDFs:** Standard DOM text selection does not work inside canvas-based editors (like Google Docs canvas mode) or closed embedded PDF reader plugins without OCR.
- **Language Optimization:** The grounded explanation system prompt is currently optimized for English-language web content.

---

## 🔒 License & Privacy
- **License:** MIT License. Free for everyone to use and inspect.
- **Privacy Policy:** Read our full [Privacy Policy](docs/privacy.html).
