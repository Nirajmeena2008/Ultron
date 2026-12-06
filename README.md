<div align="center">

<img src="docs/assets/ultron-banner.svg" alt="ULTRON — Autonomous Voice & Linux Desktop AI" width="100%" />

<br />
<br />

<!-- Tech Stack & Status Badges -->
<p>
  <img src="https://img.shields.io/badge/Next.js-16.4-040103?style=for-the-badge&logo=nextdotjs&logoColor=ff3046" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/Electron-41.7-040103?style=for-the-badge&logo=electron&logoColor=00f0ff" alt="Electron 41" />
  <img src="https://img.shields.io/badge/React-19.3-040103?style=for-the-badge&logo=react&logoColor=00f0ff" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-5-040103?style=for-the-badge&logo=typescript&logoColor=ff4d8d" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-4-040103?style=for-the-badge&logo=tailwindcss&logoColor=00f0ff" alt="Tailwind CSS 4" />
</p>
<p>
  <img src="https://img.shields.io/badge/Google_Gemini-Multimodal-ff3046?style=for-the-badge&logo=googlegemini&logoColor=white" alt="Google Gemini" />
  <img src="https://img.shields.io/badge/ElevenLabs-Flash_v2.5_TTS-ff4d8d?style=for-the-badge&logo=waveform&logoColor=white" alt="ElevenLabs TTS" />
  <img src="https://img.shields.io/badge/Playwright-Firefox_Agent-00f0ff?style=for-the-badge&logo=playwright&logoColor=040103" alt="Playwright" />
  <img src="https://img.shields.io/badge/Linux-KDE_/_Wayland_/_uinput-1b040c?style=for-the-badge&logo=linux&logoColor=ff85b3" alt="Linux Desktop" />
</p>

<h3>
  <em>A voice-first, cybernetic personal AI assistant built with Next.js, Electron, Gemini Multimodal, ElevenLabs, and an Ace-style Linux Desktop &amp; Browser Agent.</em>
</h3>

<p>
  <a href="#-key-capabilities">Capabilities</a> •
  <a href="#%EF%B8%8F-system-architecture">Architecture</a> •
  <a href="#-installation--setup">Installation</a> •
  <a href="#%EF%B8%8F-environment-configuration">Configuration</a> •
  <a href="#-running-ultron">Usage</a> •
  <a href="#-project-structure">Structure</a> •
  <a href="#%EF%B8%8F-security--guardrails">Security</a>
</p>

</div>

---

## ⚡ Overview

**ULTRON** is an autonomous voice and desktop AI assistant engineered for **natural bilingual conversation (English, Hindi & Hinglish)**, **real-time Linux desktop control**, **browser automation**, and **personal productivity**. Designed with a dark crimson-magenta-cyan holographic HUD (`#040103` / `#ff3046` / `#ff4d8d` / `#00f0ff`), ULTRON lives in your system tray, wakes on <kbd>Ctrl</kbd> + <kbd>Space</kbd> or voice, perceives your screen via OCR + vision, and executes multi-step tasks across your OS and browser.

<div align="center">
  <img src="docs/assets/ultron-showcase.jpg" alt="ULTRON HUD & Agent Modules Showcase" width="92%" />
</div>

---

## ✨ Key Capabilities

| Module | What It Does | Powered By |
| :--- | :--- | :--- |
| **🎙️ Neural Voice Core** | Continuous voice capture, PipeWire WebRTC echo cancellation (`ultron_aec_source`), pitch-gated voice filtering, and streaming low-latency neural speech. | `Gemini Audio STT` + `ElevenLabs eleven_flash_v2_5` |
| **🖥️ Ace Desktop Agent** | 12-step **Perceive → Think → Act → Verify** loop. Captures screen (`spectacle`), extracts exact button/text coordinates (`tesseract` TSV OCR), and injects hardware-level input. | `src/lib/desktopAgent.ts` + `scripts/uinput_ctl.py` |
| **🌐 Playwright Web Agent** | Autonomous 8-step web navigation using a persistent Firefox profile (`~/.config/ultron-firefox-profile`), DOM element indexing, and visual screenshot reasoning. | `src/lib/browser.ts` + `Playwright` |
| **⚙️ OS & Automation Engine** | Launch/close apps, adjust volume (`pactl`), brightness (`brightnessctl`), MPRIS media (`qdbus6`), lock screen, power scheduling, and persistent JSON automation rules. | `src/lib/desktop.ts` + `src/lib/automations.ts` |
| **📅 Google Workspace** | Read & create **Google Calendar** events and fetch **YouTube Studio** channel stats, latest videos, and AI-drafted comment replies. | `Google OAuth 2.0` + `src/lib/google.ts` |
| **☀️ Morning Brief** | Pre-market executive briefing combining today's Calendar meetings, YouTube channel pulse, and live watchlist news (`NIFTY 50`, `RELIANCE`, `TCS`, `NVDA`, etc.). | `/api/brief` + `BriefModal.tsx` |
| **📝 Meeting Mode** | Live meeting transcription & executive summarization with extracted action items and automatic long-term memory storage. | `/api/meeting/summarize` + `MeetingModal.tsx` |
| **🧠 Long-Term Memory** | Keyword-weighted + recency-ranked memory recall across `identity`, `goal`, `preference`, `person`, `task`, `meeting`, and `note` categories. | `src/lib/memory.ts` + `/memory` |

---

## 🏗️ System Architecture

<div align="center">
  <img src="docs/assets/ultron-architecture.svg" alt="ULTRON System Architecture Diagram" width="100%" />
</div>

### 🔄 Voice-to-Action Execution Flow

```mermaid
sequenceDiagram
    autonumber
    actor Boss as 👤 Boss (Voice / Text)
    participant HUD as 🖥️ Electron + Next.js HUD
    participant API as ⚡ /api/chat Router
    participant Brain as 🧠 Gemini Fallback Chain
    participant Agent as 🤖 Desktop / Web / OS Agent
    participant TTS as 🔊 ElevenLabs Stream

    Boss->>HUD: Speaks command or presses Ctrl+Space
    HUD->>HUD: Pitch-filter & PipeWire AEC check
    HUD->>API: POST { audioBase64 / message, memories, history }
    API->>Brain: Multimodal prompt + 25 ranked memories
    Brain-->>API: Strict JSON { heardText, reply, newMemories, intent }

    alt Intent requires action (Desktop / Browser / Calendar / Shell)
        API->>Agent: Dispatch intent (e.g. runDesktopAgent / runBrowserTask)
        Agent-->>API: Execution summary + optional screenshot
    end

    API-->>HUD: JSON response + spokenSummary
    HUD->>TTS: POST /api/tts { text: spokenSummary }
    TTS-->>HUD: Streaming audio/mpeg (eleven_flash_v2_5)
    HUD-->>Boss: Speaks reply while UltronCore orb animates
```

### 🎨 HUD Color Palette & Design Tokens

Defined in [`src/app/globals.css`](src/app/globals.css), ULTRON uses a high-contrast cybernetic palette:

| Token | Hex | Preview | Role |
| :--- | :--- | :---: | :--- |
| `--background` | `#040103` | ![#040103](https://img.shields.io/badge/-040103-040103?style=flat-square) | Deep obsidian canvas & radial vignette |
| `--ultron-red` | `#ff3046` | ![#ff3046](https://img.shields.io/badge/-ff3046-ff3046?style=flat-square) | Primary core glow, HUD borders & alerts |
| `--ultron-pink` | `#ff4d8d` | ![#ff4d8d](https://img.shields.io/badge/-ff4d8d-ff4d8d?style=flat-square) | Concentric rings, gradients & accents |
| `--ultron-cyan` | `#00f0ff` | ![#00f0ff](https://img.shields.io/badge/-00f0ff-00f0ff?style=flat-square) | Precision ticks, active telemetry & status |
| `--foreground` | `#f8eff2` | ![#f8eff2](https://img.shields.io/badge/-f8eff2-f8eff2?style=flat-square) | Crisp high-legibility HUD typography |

---

## 📦 Installation & Setup

### 1. System Prerequisites

ULTRON is built for **Linux** (tested on **KDE Plasma / Wayland & X11**) with Node.js and Python 3.

> [!IMPORTANT]
> For full desktop control (screen perception + mouse/keyboard injection + system controls), install the Linux system utilities below before running the Desktop Agent.

<details open>
<summary><b>🐧 Ubuntu / Debian / KDE Neon</b></summary>

```bash
sudo apt update && sudo apt install -y \
  nodejs npm python3 python3-evdev python3-pil \
  spectacle tesseract-ocr pulseaudio-utils brightnessctl xdg-utils
```

</details>

<details>
<summary><b>🏔️ Arch Linux / Manjaro / EndeavourOS</b></summary>

```bash
sudo pacman -S --needed \
  nodejs npm python python-evdev python-pillow \
  spectacle tesseract tesseract-data-eng libpulse brightnessctl xdg-utils
```

</details>

<details>
<summary><b>🎩 Fedora</b></summary>

```bash
sudo dnf install -y \
  nodejs npm python3 python3-evdev python3-pillow \
  spectacle tesseract pulseaudio-utils brightnessctl xdg-utils
```

</details>

#### Enable `/dev/uinput` Access (Required for Mouse/Keyboard Control)
`scripts/uinput_ctl.py` creates a virtual input device via `/dev/uinput` so ULTRON can click, type, and scroll on both Wayland and X11:

```bash
sudo modprobe uinput
echo 'KERNEL=="uinput", MODE="0660", GROUP="input"' | sudo tee /etc/udev/rules.d/99-uinput.rules
sudo usermod -aG input "$USER"
sudo udevadm control --reload-rules && sudo udevadm trigger
```
*(Log out and back in once so the `input` group membership takes effect.)*

---

### 2. Clone & Install Dependencies

```bash
git clone https://github.com/Nirajmeena2008/Ultron.git
cd Ultron

# Install Node.js dependencies (Next.js, Electron, Playwright, React)
npm install

# Install Playwright's Firefox browser binary for the Web Agent
npx playwright install firefox
```

---

## ⚙️ Environment Configuration

Copy `.env.example` to `.env.local` and fill in your API keys:

```bash
cp .env.example .env.local
```

| Variable | Required | Description |
| :--- | :---: | :--- |
| `GEMINI_API_KEY` | ✅ | Primary Google Gemini API key (used for `/api/chat`, `/api/stt`, `/api/brief`, `/api/meeting/summarize`, and agents). |
| `GEMINI_API_KEY_FALLBACK` | ➖ | Optional secondary Gemini key; automatically used if the primary key hits rate limits (`429`) or quota errors. |
| `ELEVENLABS_API_KEY` | ✅ | ElevenLabs API key for streaming neural voice responses (`eleven_flash_v2_5`). |
| `ELEVENLABS_VOICE_ID` | ✅ | Voice ID from your ElevenLabs Voice Lab. |
| `GOOGLE_CLIENT_ID` | ➖ | Google Cloud OAuth 2.0 Client ID (enables Calendar & YouTube Studio). |
| `GOOGLE_CLIENT_SECRET` | ➖ | Google Cloud OAuth 2.0 Client Secret. |
| `GOOGLE_REDIRECT_URI` | ➖ | OAuth callback URL (default: `http://localhost:3000/api/auth/google/callback`). |
| `SESSION_SECRET` | ✅ | Random 32+ character string used to HMAC-SHA256 sign HTTP-only Google OAuth session cookies. |

> [!TIP]
> Generate a strong `SESSION_SECRET` in one command:
> ```bash
> openssl rand -base64 32
> ```

---

## 🚀 Running ULTRON

### Desktop Mode (Electron + Next.js)

```bash
# Development mode (hot-reload Next.js inside Electron)
npm run dev

# Production build + Electron desktop window
npm run desktop
```

### Quick Launcher & Linux App Menu Integration

ULTRON includes a launcher script ([`ultron`](ultron)) and a desktop entry ([`ultron.desktop`](ultron.desktop)):

```bash
# Run directly via launcher
./ultron

# Optional: Add ULTRON to your Linux application menu
cp ultron.desktop ~/.local/share/applications/
```

### Global Controls & Shortcuts

| Shortcut / Action | Behavior |
| :--- | :--- |
| <kbd>Ctrl</kbd> + <kbd>Space</kbd> | Global hotkey — brings ULTRON to focus and toggles the microphone (`ultron-toggle-mic`) |
| **Window Close (`×`)** | Minimizes ULTRON to the system tray (`ULTRON — Running in Background`) instead of quitting |
| **Tray Icon Click** | Toggles window visibility; right-click for **Show ULTRON** / **Quit ULTRON** |

---

## 📂 Project Structure

```text
ULTRON/
├── electron/
│   └── main.js                     # Electron shell, tray, Ctrl+Space hotkey, PipeWire AEC setup
├── scripts/
│   └── uinput_ctl.py               # Persistent Python evdev/uinput daemon for mouse & keyboard
├── docs/
│   └── assets/                     # README banner, showcase & architecture SVGs
├── public/
│   ├── icon-192.png                # App & tray icon (192x192)
│   └── icon-512.png                # App & desktop entry icon (512x512)
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── auth/               # Google OAuth 2.0 (login, callback, status, logout)
│   │   │   ├── automations/        # CRUD & execution for saved automation rules
│   │   │   ├── brief/              # Morning Brief generator (Calendar + YouTube + Market)
│   │   │   ├── chat/               # Core multimodal brain & 20+ intent dispatcher
│   │   │   ├── google/             # Calendar events & YouTube Studio analytics/replies
│   │   │   ├── meeting/summarize/  # Meeting transcript analyzer & action-item extractor
│   │   │   ├── stt/                # Gemini audio speech-to-text endpoint
│   │   │   └── tts/                # ElevenLabs streaming text-to-speech endpoint
│   │   ├── memory/page.tsx         # Long-term memory manager UI
│   │   ├── globals.css             # Cybernetic HUD theme, grids & keyframe animations
│   │   ├── layout.tsx              # Root layout & viewport metadata
│   │   └── page.tsx                # Main ULTRON HUD & voice interaction controller
│   ├── components/
│   │   ├── UltronCore.tsx          # 4-state animated SVG holographic orb
│   │   ├── BriefModal.tsx          # Morning Brief & stock watchlist modal
│   │   ├── MeetingModal.tsx        # Live Meeting Mode recorder & summarizer
│   │   └── YouTubeModal.tsx        # YouTube Studio pulse & AI comment reply drafter
│   └── lib/
│       ├── automations.ts          # Persistent ~/.config/ultron-automations.json manager
│       ├── browser.ts              # Playwright persistent Firefox agent
│       ├── desktop.ts              # Spectacle, Tesseract OCR, pactl, brightnessctl, MPRIS, uinput
│       ├── desktopAgent.ts         # Ace-style Perceive-Think-Act-Verify desktop loop
│       ├── gemini.ts               # Multi-model & dual-key Gemini API client
│       ├── google.ts               # OAuth token refresh, HMAC cookie signing, Calendar/YT APIs
│       ├── memory.ts               # localStorage memory, watchlist & task persistence
│       ├── types.ts                # Shared TypeScript interfaces
│       ├── voiceFilter.ts          # Pitch-based voice profile filtering
│       └── web.ts                  # SSRF-safe URL crawler & web search
├── .env.example                    # Environment template
├── ultron                          # Bash launcher with Wayland/Ozone auto-hint
└── ultron.desktop                  # XDG desktop application entry
```

---

## 🛡️ Security & Guardrails

ULTRON enforces strict boundaries across every autonomous subsystem:

- **SSRF Protection (`src/lib/web.ts`)**: `isSafePublicUrl()` blocks `localhost`, `.local`, `::1`, link-local (`fe80:`, `169.254.x.x`), and RFC-1918 private IP ranges (`10.x`, `172.16-31.x`, `192.168.x`) before crawling.
- **Shell Safety (`src/lib/desktop.ts`)**: `runSafeShellCommand()` rejects destructive patterns (`rm -rf /`, `mkfs`, `dd if=`, fork bombs, raw power commands) and enforces a 10-second execution timeout.
- **Signed OAuth Sessions (`src/lib/google.ts`)**: Google OAuth tokens are stored in HTTP-only cookies signed with **HMAC-SHA256** and verified using `crypto.timingSafeEqual`.
- **Least-Privilege Electron (`electron/main.js`)**: `contextIsolation: true`, `nodeIntegration: false`, and strict permission scoping (`media` and `clipboard-read` only).

---

<details>
<summary><b>📡 API Endpoints Reference</b></summary>

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `POST` | `/api/chat` | Multimodal chat, audio transcription, memory extraction, and intent execution |
| `POST` | `/api/stt` | Dedicated audio-to-text transcription via Gemini |
| `GET/POST` | `/api/tts` | Streaming `audio/mpeg` synthesis via ElevenLabs `eleven_flash_v2_5` |
| `POST` | `/api/brief` | Generates Morning Brief from Calendar, YouTube, and watchlist search |
| `POST` | `/api/meeting/summarize` | Summarizes meeting transcripts into title, executive summary, and action items |
| `GET/POST` | `/api/automations` | Lists, creates, runs, or deletes saved desktop/shell automations |
| `GET` | `/api/auth/google` | Initiates Google OAuth 2.0 flow |
| `GET` | `/api/auth/google/callback` | Exchanges OAuth code and sets signed session cookie |
| `GET` | `/api/auth/status` | Checks active Google connection and scopes |
| `POST` | `/api/auth/logout` | Clears Google OAuth session cookie |
| `GET/POST` | `/api/google/calendar` | Lists today's meetings or creates a new calendar event |
| `GET` | `/api/google/youtube` | Fetches channel analytics, recent videos, and top comments |

</details>

---

<div align="center">
  <sub>Built with precision by <a href="https://github.com/Nirajmeena2008">Niraj Meena</a> • Powered by Gemini, ElevenLabs, Electron &amp; Next.js</sub>
</div>
