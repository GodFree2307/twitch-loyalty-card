# Twitch Loyalty Card Overlay

[🇷🇺 Русская версия (README.md)](README.md)

A standalone browser overlay for Twitch & OBS built with pure HTML/CSS/JS — **no backend, no build step, no Git, and no Twitch Developer Console registration required**.

## 1-Minute Setup (Zero Git, Zero Downloads)

Open the setup page: **[godfree2307.github.io/twitch-loyalty-card](https://godfree2307.github.io/twitch-loyalty-card/)**

1. **Add the overlay to OBS** (*Sources → + → Browser*):
   - URL: `https://godfree2307.github.io/twitch-loyalty-card/overlay.html`
   - Size: `1920 × 1080`
2. **Add the control dock to OBS** (*Docks → Custom Browser Docks*):
   - URL: `https://godfree2307.github.io/twitch-loyalty-card/admin.html`
3. **Connect Twitch & pick a reward inside the dock**:
   - Click **Connect Twitch** — scan the QR code on your phone or enter the code at `twitch.tv/activate` (activation codes never show up on your live stream).
   - Pick an existing Channel Points reward from the dropdown or create a new one in 1 click.
   - Use **Stamp** in the Test Stamp section to preview the animation.

> **Privacy note:** Your Twitch token, viewer counters, custom images, and sounds are stored **strictly locally inside your OBS** (`localStorage`). Nothing is ever sent to GitHub or any backend server.
>
> **Demo mode (no Twitch required):** open `overlay.html?demo=1` — click or press Space to test stamps.

---

## Features
- **Channel Points Check-ins** via Twitch EventSub WebSocket with smooth card entrance, stamp impact, shake, and confetti animations.
- **QR login inside `admin.html`**: 1-click reconnect & sign out, reward binding by ID, and built-in Twitch reward creator.
- **5 Loyalty Tiers** based on total completed cards:
  - `1` — Normal
  - `2–4` — Bronze (metallic sheen)
  - `5–9` — Silver (metallic sheen)
  - `10–14` — Gold (metallic sheen)
  - `15+` — Diamond (iridescent flowing gradient & glow)
  - Starting from tier 2, the previous tier's card peeks out stacked behind the current one.
- **Tabbed Visual Editor & Live Preview in `admin.html`** (**RU / EN**, built for narrow OBS docks):
  - **Live mini card preview** right inside the editor with tier & banner toggles.
  - **5 card themes** (Pastel, Water, Fire, Space, Forest) + custom background upload (IndexedDB + auto-compression).
  - **5 stamp presets** (Star, Paw, Moon, Heart, Cross X) + custom stamp & corner badge upload.
  - **Font picker** (6 sans-serif fonts), **text color**, **slot count** (`5 / 8 / 10 / 12`), **screen position**, and **scale**.
  - **Sound editor**: built-in WebAudio presets for stamping (*Stamp, Paw tap, Ding*) and completion (*Fanfare, Firework, Cannon shot*), volume slider, preview button, and custom MP3/OGG/WAV upload (up to 3 MB).
  - **Viewer tools & full backup**: search by username, `+1` manual stamp grant, card showcase (`👁`), and full `.json` file export/import (viewers, settings, and media).
- **Twitch Chat Integration**: customizable command (default `!card`) with optional **on-screen card showcase**, stamp/completion alerts, and **non-Affiliate mode** (`!отметка` / chat check-in and mod `!stamp @user`).

---

## Advanced: Self-Hosting or Custom Client ID (Optional)

A shared public `Client ID` is already built in — regular users don't need to configure anything.

### Use Your Own Client ID
1. Register an app at [dev.twitch.tv/console](https://dev.twitch.tv/console) (**OAuth Redirect URL:** `http://localhost`, **Client Type:** `Public`) and copy the **Client ID**.
2. In `admin.html`, expand **Advanced settings (custom Client ID)**, paste it, and click **Save settings**.

### Fork on GitHub Pages
1. Click **Fork**, optionally edit `config.js`, then enable **Settings → Pages** (`main`, `/ (root)`).
2. Point OBS to your own Pages URLs: `.../overlay.html` and `.../admin.html`.

### Run Locally
1. Download the repo (**Code → Download ZIP**) and extract it.
2. Start a local HTTP server in the project folder:
   - **Windows (no Python needed):** double-click **`start.bat`** (PowerShell). Keep the console window open while streaming.
   - **macOS / Linux (or Python):** `python3 -m http.server 8090`
3. Add to OBS:
   - **Browser Source:** `http://localhost:8090/overlay.html` (`1920 × 1080`).
   - **Custom Browser Dock:** `http://localhost:8090/admin.html`.
   - **Demo mode:** `http://localhost:8090/overlay.html?demo=1`.

> **Important:** Always open both `overlay.html` and `admin.html` from the **same origin** and **inside OBS**, otherwise they won't sync via `localStorage`.
