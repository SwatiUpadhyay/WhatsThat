# WhatsThat

[![WhatsThat CI](https://github.com/SwatiUpadhyay/WhatsThat/actions/workflows/ci.yml/badge.svg)](https://github.com/SwatiUpadhyay/WhatsThat/actions/workflows/ci.yml)

> **A free, privacy-first, page-aware browser extension that explains words, acronyms, and passages in context.**

WhatsThat sits cleanly on top of any webpage you visit across **Chromium browsers** (Chrome, Edge, Brave, Opera, Vivaldi) and **Mozilla Firefox**. Highlight an unfamiliar term, acronym, or phrase, and WhatsThat streams a clear, grounded explanation based on the page context—citing supporting passages, simplifying on demand, and carrying the conversation into a persistent side panel / Firefox sidebar.

---

## Quick Install (For Users)

No Python, terminal setup, or API key is required to try the packaged extension (connected to the live Vercel backend at `https://whatsthat-kappa.vercel.app`):

1. Go to [GitHub Releases](https://github.com/SwatiUpadhyay/WhatsThat/releases) and download the latest package for your browser:
   - **Chrome / Edge / Brave / Opera / Vivaldi:** `whatsthat-v0.1.0.zip`
   - **Mozilla Firefox:** Install from [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/whatsthat/) or download `whatsthat-firefox-v0.1.2.zip`
2. **Chromium Install:**
   - Extract `whatsthat-v0.1.0.zip` into a folder on your computer.
   - Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
   - Turn on **Developer mode** and click **Load unpacked**, then select the extracted `extension` folder (containing `manifest.json`).
3. **Firefox Install:**
   - Install directly from [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/whatsthat/), or open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on...**, and select `manifest.json` inside `extension-firefox/`.
   - If Firefox MV3 prompts for host access, allow WhatsThat to access page data on websites you browse.

---

## Key Features

- **Real-Time Streaming:** Explanations stream token-by-token via Server-Sent Events (SSE) with clean Markdown formatting.
- **Cross-Browser Builds:** Includes `extension/` (Chromium MV3 `sidePanel` + `service_worker`) and `extension-firefox/` (Firefox MV3 `sidebar_action`, `background.scripts`, and `data_collection_permissions`), each with `16x16`, `48x48`, and `128x128` PNG brand icons.
- **Draggable Floating Dock & Persistent Side Panel / Sidebar:** Drag the WhatsThat toggle pill anywhere on screen (mouse, touch, or pen with `8px` viewport clamping across scrollbars, resizes, and 200% zoom, persisted across sites in `chrome.storage.local`), toggle ON/OFF via click (`<= 5px`) or keyboard (`Enter`/`Space`), or open the Side Panel / Firefox sidebar chat anytime. Only one floating dock renders per page (never duplicated inside `<iframe>` elements), and follow-up chats automatically sync with your active tab's title, URL, and readable overview.
- **Smart Context & Acronym Extraction:** Extracts nearby paragraphs on articles as well as `<div>`, `<span>`, and `<li>` blocks on Google Search / AI Overviews and modern SPAs, matching acronyms case-insensitively against expanded terms on the page.
- **Typo-Tolerant Greetings & Small Talk:** Warm conversational replies for greetings and small talk (including typos like `"helllo"` or `"thankyou"`) with capability hints and page-specific example questions—never falsely triggering missing-context notices.
- **Strict Privacy by Design:** Sends highlighted text or prompts only on request, and automatically disables itself on webmail, online banking/payment sites, password/credit-card fields, and internal browser pages (`chrome://`, `about:`).
- **Grounded Citations & Honesty:** Cites supporting snippets from the page and asks one clarifying question when context is insufficient rather than inventing facts.
- **Custom Depth, Language & Domain Modes:** Switch between **Beginner** (plain analogies) and **Professional** (technical depth), choose from 9 output languages, or enable **Financial & Regulatory** focus in Preferences.
- **5-Bullet Page Summarizer & Auto-Dismiss Idle Prompt:** Summarize the active page on demand from the panel, or via the once-per-page 3-minute idle prompt (which automatically hides 1.5 seconds after reading/scrolling/selection activity resumes).
- **Local Caching, Optional Own API Key (BYOK) & Feedback:** Caches up to 50 recent explanations locally, supports thumbs up/down feedback, and lets users optionally paste their own free-tier Gemini API key in **Preferences** (stored solely in their browser and forwarded per-request over HTTPS via `X-User-Gemini-Key` without ever being stored or logged by the backend).

---

## Architecture

```
+-------------------------------------------------------------+
|                       ANY WEBPAGE                           |
|  [User Highlights Text or Opens Side Panel / Sidebar]       |
|         |                                                   |
|         v                                                   |
|  [Content Script (Shadow DOM)]                              |
|    - Floating Toggle + Chat Launcher & Popup UI             |
|    - Privacy filter, Search/div fallback & Context extract  |
+---------+---------------------------------------------------+
          | chrome.runtime.connect (port)
          v
+-------------------------------------------------------------+
|      EXTENSION BACKGROUND (MV3 Service Worker / Script)     |
|    - CORS Bridge between webpage and backend                |
|    - Optional X-WhatsThat-Code header & Panel/Sidebar APIs  |
|    - Reads/Writes chrome.storage.local                      |
+---------+---------------------------------------------------+
          | POST /explain (SSE stream)
          v
+-------------------------------------------------------------+
|                 FASTAPI PYTHON BACKEND                      |
|    - Optional access code check & per-IP rate limiter       |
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

### Metrics Measured (`backend/eval/examples.json` + Pytest)

WhatsThat includes an evaluation suite (`backend/eval/run_eval.py`) with 30 multi-domain scenarios across Science, Technical Documentation, Finance, History, News, Idioms, and Missing-Context cases. On the 10-example sample (`--limit 10`, covering Science & Tech scenarios 1–10) using `gemini-3.8-flash`:

| Metric | Score | Details |
|---|---|---|
| **Grounded Responses** | **10 / 10 (100.0%)** | Cited a supporting passage from `<page_context>` |
| **Factual Correctness** | **10 / 10 (100.0%)** | Matched expected domain keywords with zero forbidden hallucinations |
| **Hallucination Rate** | **0 / 10 (0.0%)** | Zero forbidden claims detected in the 10-example sample |
| **Clarification Accuracy (Sample 1–10)** | **10 / 10 (100.0%)** | No false clarifications triggered on answerable Science/Tech passages (rows 26–30 missing-context traps require a full 30-item run) |
| **Unit & Security Test Pass Rate** | **27 / 27 (100.0%)** | All offline Pytest API, validation, greeting, acronym, quota/daily-cap, BYOK, edge-IP/CORS, rate-limit, and auth tests passing |

---

## Local Development Setup

### 1. Backend Setup

Python 3.11+ is required.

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

### 2. Extension Setup (Chromium or Firefox)
- **Chromium (`extension/`):** Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and select `extension/`.
- **Firefox (`extension-firefox/`):** Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on...**, and select `extension-firefox/manifest.json`.
- If running against your local backend instead of Vercel, update `BACKEND_BASE_URL` in `background/service-worker.js` and `host_permissions` in `manifest.json` (`http://127.0.0.1:8000/*`).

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
1. Link your GitHub repository to [vercel.com](https://vercel.com) with Root Directory `backend` (or using the included `vercel.json` + root `requirements.txt` + `backend/main.py`).
2. In Vercel Project Settings -> **Environment Variables**, add:
   - `GEMINI_API_KEY`: Your Google AI Studio API key.
   - `AI_MODEL_NAME`: Your configured Gemini model name (e.g., `gemini-3.8-flash`).
   - `ACCESS_CODE` *(optional)*: Set a passcode to restrict access to invited testers only, or leave unset for open public access protected by the per-IP rate limiter.
3. Deploy and confirm `https://<your-vercel-url>/health` returns `"status": "ok"`.
4. Point the extension builds to your backend URL if using your own deployment:
   - Update `BACKEND_BASE_URL` in `extension/background/service-worker.js` and `extension-firefox/background/service-worker.js`.
   - Update `host_permissions` in `extension/manifest.json` and `extension-firefox/manifest.json`.
5. If `ACCESS_CODE` is enabled, users enter it once in Side Panel / Sidebar -> **Preferences** -> **Access Code**.

*(Fallback: Render.com free web service is supported with Root Directory `backend` and start command `uvicorn app.main:app --host 0.0.0.0 --port $PORT`.)*

---

## Publishing the Extension

### 1. GitHub Releases (Free)
- Package `extension/` into `whatsthat-v0.1.0.zip` (Chromium) and `extension-firefox/` contents (with `manifest.json` at zip root) into `whatsthat-firefox-v0.1.2.zip`.
- Attach both archives to a GitHub Release.

### 2. Firefox Add-ons — AMO (Free)
- `extension-firefox/` targets Firefox Desktop (`140.0+`) using `sidebar_action`, `background.scripts`, AMO-safe DOM APIs (`document.createElementNS` / `replaceChildren`), and `data_collection_permissions`.
- Submit `whatsthat-firefox-v0.1.2.zip` on `addons.mozilla.org/developers/` for free public listing or an Unlisted signed `.xpi`.

### 3. Microsoft Edge Add-ons (Free) & Chrome Web Store (Optional)
- **Microsoft Edge Add-ons:** Free (`$0`) submission using `extension/` unchanged (`whatsthat-v0.1.0.zip`).
- **Chrome Web Store:** Requires a one-time `$5` developer registration fee via the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devpanel).

---

## Usage Limits & Bring Your Own Key (BYOK)

- **Shared Demo Quota:** By default, the hosted demo backend runs on a **shared free-tier Google Gemini API key** with a UTC daily usage cap (`DAILY_REQUEST_CAP`, default `500` requests per UTC day in memory) and a per-IP burst limit (`15` requests per `60` seconds). If today's shared limit is reached, WhatsThat shows a calm notice asking you to try again tomorrow or use your own free key.
- **Bring Your Own Key (Optional):** Open **Preferences** in the Side Panel / Firefox sidebar -> **Use my own Gemini API key** to save a dedicated free-tier key from [Google AI Studio](https://aistudio.google.com/apikey) (never a key with billing or shared with other apps).
  - Stored **only** in your browser (`chrome.storage.local`), sent **only** over HTTPS in the `X-User-Gemini-Key` request header to `/explain` for that single request, and **never** cached, logged, or stored by our backend.
  - Requests using your own key bypass the backend's shared `DAILY_REQUEST_CAP` while still enforcing input validation and per-IP burst rate limits.
  - **Self-Hosting Option:** If you prefer not to route your key or page snippets through the hosted demo backend at all, follow the [Deployment Guide](#deployment-guide) below to run your own backend instance cleanly.

---

## Known Limitations

- **Shared Free-Tier Usage Quota:** The hosted demo uses a shared free-tier Gemini key with a per-IP burst limit (15 requests per 60 seconds) and a UTC daily request cap (`DAILY_REQUEST_CAP`), plus a 1,500-character selection ceiling. Both in-memory limits reset on serverless cold starts and are per instance.
- **Canvas-Rendered Pages & Embedded PDFs:** Standard DOM text selection does not work inside canvas-based editors (such as Google Docs canvas mode) or native PDF plugin viewers.
- **Firefox Desktop Scope:** The Firefox build uses `sidebar_action` and targets Firefox Desktop (`140.0+`), not Firefox for Android.
- **Language Coverage:** Supports 9 output languages in Preferences, while automated benchmark testing focuses on English source passages.

---

## License & Privacy

- **License:** [MIT License](LICENSE). Free and open source.
- **Privacy Policy:** Read our full [Privacy Policy](docs/privacy.html).
