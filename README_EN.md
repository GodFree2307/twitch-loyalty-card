# Twitch Loyalty Card Overlay

[🇷🇺 Русская версия (README.md)](README.md)

A standalone, zero-dependency browser overlay for Twitch & OBS built with pure HTML/CSS/JS — **no backend, no build step, and no local server required** when hosted via **GitHub Pages** (or run locally with one click).

## Features
- **Channel Points Check-ins** via Twitch EventSub WebSocket with smooth card entrance, stamp impact, shake, and confetti animations.
- **5 Loyalty Tiers** based on total completed cards:
  - `1` — Normal
  - `2–4` — Bronze (metallic sheen)
  - `5–9` — Silver (metallic sheen)
  - `10–14` — Gold (metallic sheen)
  - `15+` — Diamond (iridescent flowing gradient & glow)
  - Starting from tier 2, the previous tier's card peeks out stacked behind the current one.
- **Built-in Visual Editor in `admin.html`** (**RU / EN** language toggle):
  - **5 card themes** (Pastel, Water, Fire, Space, Forest) + custom background upload.
  - **5 stamp presets** (Star, Paw, Moon, Heart, Cross X) + custom stamp & corner badge upload.
  - **Font picker** (6 clean sans-serif fonts) and **text color picker**.
  - **Sound editor**: built-in WebAudio presets for stamping (*Stamp, Paw tap, Ding*) and completion (*Fanfare, Firework, Cannon shot*), volume slider, preview button, and custom MP3/OGG/WAV upload.
- **Twitch Chat Integration**: customizable chat messages on redemption and card completion (individually toggleable) + `!card` command with per-user cooldown.

---

## One-Time Twitch App Setup

1. Go to [dev.twitch.tv/console](https://dev.twitch.tv/console) and click **Register Your Application**:
   - **Name:** anything (e.g. `My Loyalty Card`)
   - **OAuth Redirect URLs:** `http://localhost`
   - **Category:** Application Integration (or Broadcaster Suite)
   - **Client Type:** `Public`
2. Click **Manage** and copy your **Client ID**.

---

## Option 1: Host on GitHub Pages (Recommended — Zero Local Server)

The easiest way to use this overlay: no downloads, no scripts to run before streaming.

1. Click **Fork** in the top-right corner of this repository to create your own copy.
2. In your forked repo, open `config.js`, click the pencil icon (✏️ **Edit**), and set:
   - `clientId` — your Twitch Client ID;
   - `rewardTitle` — the exact title of your Channel Points reward.
   Click **Commit changes**.
3. Go to **Settings → Pages**:
   - Under **Branch**, select `main` and `/ (root)`, then click **Save**.
   - Wait 1–2 minutes for your live URL to appear: `https://<your-username>.github.io/<repo-name>/`.
4. **Add to OBS:**
   - **Browser Source:** `https://<your-username>.github.io/<repo-name>/index.html` (`1920 × 1080`).
   - **Custom Browser Dock** (*Docks → Custom Browser Docks*): `https://<your-username>.github.io/<repo-name>/admin.html` *(switch to **EN** in the top-right corner)*.
5. On first launch, an activation code will appear on screen — go to `twitch.tv/activate` and enter it **before going live**.

> **Privacy note:** Your Twitch tokens, viewer counters, custom images, and sounds are stored **strictly locally inside your OBS** (`localStorage`). Nothing is ever sent to GitHub.
>
> **Demo mode (no Twitch required):** append `?demo=1` to the overlay URL (`.../index.html?demo=1`) — click or press Space to test stamps.

---

## Option 2: Local Setup (Windows / macOS / Linux)

If you prefer running files locally from your PC:

1. Download the repository (**Code → Download ZIP**), extract it, and set `clientId` and `rewardTitle` in `config.js`.
2. Start a local HTTP server inside the project folder:
   - **Windows (no Python needed):** double-click **`start.bat`** (uses built-in PowerShell). Keep the console window open while streaming.
   - **macOS / Linux (or Python users):** run in terminal:
     ```bash
     python3 -m http.server 8090
     ```
3. Add to OBS:
   - **Browser Source:** `http://localhost:8090/index.html` (`1920 × 1080`).
   - **Custom Browser Dock:** `http://localhost:8090/admin.html`.
   - **Demo mode:** `http://localhost:8090/index.html?demo=1`.

> **Important:** Always open both `index.html` and `admin.html` from the **same origin** (both via GitHub Pages or both via `localhost:8090`) and **inside OBS**, otherwise they won't sync via `localStorage`.
