# WhatsThat

[![WhatsThat CI](https://github.com/uswaati01-stack/whatsthat/actions/workflows/ci.yml/badge.svg)](https://github.com/uswaati01-stack/whatsthat/actions/workflows/ci.yml)

> **A free, privacy-first, page-aware browser extension that explains words and phrases in context.**

WhatsThat sits on top of any webpage you visit. Highlight an unfamiliar term, acronym, or concept, and WhatsThat streams a clear, grounded explanation based on the surrounding paragraph—citing supporting passages, simplifying on demand, and carrying the thread into a persistent browser side panel.

---

## Key Features

- **Real-Time Streaming:** Explanations stream token-by-token via Server-Sent Events (SSE) with clean Markdown formatting.
- **Floating Dock & Direct Side Panel Access:** Toggle WhatsThat ON/OFF from the bottom-right dock or open the Side Panel chat anytime via the dedicated chat launcher button.
- **Strict Privacy by Design:** Sends only the selected text plus ~1 nearby paragraph. Automatically disables on banking, webmail, password/credit-card fields, and internal browser pages (`chrome://`, `about:`).
- **Grounded Citations & Honesty:** Prompted to cite exact supporting passages from the page and ask one clarifying question when context is insufficient rather than inventing facts.
- **Custom Depth, Language & Domain Modes:** Switch between **Beginner** (plain analogies) and **Professional** (technical depth), choose from 9 output languages, or enable **Financial & Regulatory** focus in Preferences.
- **5-Bullet Page Summarizer:** Summarize the active webpage on demand from the Side Panel, or via the once-per-page 3-minute idle toast.
- **Local Caching & Feedback Ratings:** Caches repeated queries locally in `chrome.storage.local` (up to 50 items) and supports thumbs up/down ratings.
- **Security & Access Code Protection:** Untrusted webpage content is isolated in XML delimiters with anti-prompt-injection instructions, strict Pydantic validation, per-IP rate limiting, and optional `ACCESS_CODE` (`X-WhatsThat-Code`) protection for public deployments.

---

## Architecture

```
+-------------------------------------------------------------+
|                       ANY WEBPAGE                           |
|  [User Highlights Text or Opens Side Panel]                 |
|         |                                                   |
|         v                                                   |
|  [Content Script (Shadow DOM)]                              |
|    - Floating Toggle + Chat Launcher & Popup UI             |
|    - Privacy filter & Context extraction (~1 paragraph)     |
+---------+---------------------------------------------------+
          | chrome.runtime.connect (port)
          v
+-------------------------------------------------------------+
|             BACKGROUND SERVICE WORKER (MV3)                 |
|    - CORS Proxy between webpage and backend                 |
|    - Attaches X-WhatsThat-Code header & manages Side Panel  |
|    - Reads/Writes chrome.storage.local                      |
+---------+---------------------------------------------------+
          | POST /explain (SSE stream)
          v
+-------------------------------------------------------------+
|                 FASTAPI PYTHON BACKEND                      |
|    - Access code check & sliding-window IP rate limiter     |
|    - Pydantic validation & input limits (<= 1,500 chars)    |
|    - Grounded anti-injection prompt & Google GenAI SDK      |
|    - SSE event streamer & /feedback ratings endpoint        |
+---------+---------------------------------------------------+
          |
          v
+-------------------------------------------------------------+
|                     AI MODEL PROVIDER                       |
|    - Google Gemini via Google AI Studio SDK                 |
|    - API key stored ONLY in backend env vars, never client  |
+-------------------------------------------------------------+
```

---

## Benchmark Evaluation & Test Results

WhatsThat includes an automated evaluation suite (`backend/eval/run_eval.py`) with 30 multi-domain benchmark scenarios across Science, Technical Documentation, Finance, History, News, Idioms, and Missing-Context cases. Results measured on a 10-example sample (`--limit 10`) using `gemini-3.8-flash`:

| Metric | Score | Details |
|---|---|---|
| **Grounded Responses** | **10 / 10 (100.0%)** | Every response cited a supporting passage from the context |
| **Factual Correctness** | **10 / 10 (100.0%)** | Verified accurate against expected domain facts |
| **Hallucination Rate** | **0 / 10 (0.0%)** | Zero forbidden inventions or ungrounded claims detected |
| **Clarification Accuracy** | **10 / 10 (100.0%)** | Accurately tested for missing-context clarification behavior |
| **Unit & Security Test Pass Rate** | **16 / 16 (100.0%)** | All Pytest API, validation, rate-limit, and auth tests passing |

---

## Quick Local Setup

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

Create `backend/.env` (never commit this file):
```env
GEMINI_API_KEY=your_gemini_api_key_here
AI_MODEL_NAME=gemini-3.8-flash
ACCESS_CODE=
```

Start the local server:
```bash
uvicorn app.main:app --reload
```
Verify health check at `http://127.0.0.1:8000/health`.

### 2. Extension Setup (Chromium Browsers)
1. Open Chrome, Edge, or Brave and navigate to `chrome://extensions`.
2. Turn on **Developer mode** in the top-right corner.
3. Click **Load unpacked** and select the `extension` folder.
4. Open any public webpage (e.g., Wikipedia) and highlight text or click the chat icon in the bottom-right dock.

---

## Running Automated Tests

```bash
cd backend
pytest tests/ -v
```

To run the AI accuracy benchmark sample:
```bash
python eval/run_eval.py --limit 10
```

---

## Deployment Guide

### Deploying the Backend to Vercel (Free Hobby Plan)
1. Link your GitHub repository to [vercel.com](https://vercel.com) (Root Directory `./`). The included `vercel.json` and root `requirements.txt` configure FastAPI automatically.
2. In Vercel Project Settings -> **Environment Variables**, add:
   - `GEMINI_API_KEY`: Your Google AI Studio API key.
   - `AI_MODEL_NAME`: Your configured Gemini model name.
   - `ACCESS_CODE`: A private passcode so only authorized testers/users can consume your backend quota.
3. Deploy and confirm `https://<your-vercel-url>/health` returns `"status": "ok"` and `"access_code_required": true`.
4. Point the extension to your live backend:
   - Update `BACKEND_BASE_URL` in `extension/background/service-worker.js`.
   - Add `"https://<your-vercel-domain>/*"` to `host_permissions` in `extension/manifest.json`.
5. Users with your passcode enter it once in Side Panel -> **Preferences** -> **Access Code**.

*(Fallback: Render.com free web service is supported with Root Directory `backend` and start command `uvicorn app.main:app --host 0.0.0.0 --port $PORT` if serverless streaming buffers or times out on Vercel.)*

---

## Publishing the Extension

### 1. Distribute via GitHub Releases (Free)
- Package the `extension/` folder as a zip archive (e.g., `whatsthat-v0.1.0.zip`).
- Attach it to a GitHub Release so users can extract it and load it via **Load unpacked** in Chromium browsers.

### 2. Firefox Add-ons (Free, Adaptation Required)
- Firefox Add-ons (`addons.mozilla.org`) is free to publish, but the current Manifest V3 build relies on Chrome's `sidePanel` API (`chrome.sidePanel`). Supporting Firefox requires adapting the manifest and panel logic to Firefox's `sidebar_action` API.

### 3. Chrome Web Store (Optional)
- Google charges a **one-time $5 developer registration fee** to publish on the Chrome Web Store via the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devpanel).

---

## Known Limitations

- **Free-Tier Usage Quota:** Rate limiting defaults to 15 requests per 60 seconds per IP, with a maximum selection length of 1,500 characters. In-memory rate limits reset on serverless cold starts.
- **Canvas-Rendered Pages & PDFs:** Standard DOM text selection does not work inside canvas-based editors (such as Google Docs canvas mode) or embedded PDF viewer plugins.
- **Browser Compatibility:** Currently targets Chromium-based browsers (Chrome, Edge, Brave, Opera, Vivaldi) due to the `sidePanel` API.
- **Language Coverage:** Supports 9 output languages in Preferences, while automated benchmark testing focuses on English source passages.

---

## License & Privacy

- **License:** [MIT License](LICENSE). Free and open source.
- **Privacy Policy:** Read our full [Privacy Policy](docs/privacy.html).
